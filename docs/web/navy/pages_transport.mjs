// Transport for the Navy Pages demo. The native fetch function is only reachable
// from the public GET side; the write side uses previously checked public inputs.
const hashes = ['source_sha256', 'annotation_sha256', 'model_snapshot_sha256'];
const shape = ['category', 'center', 'size', 'quaternion'];
// Navy triage_core.mjs CATEGORIES / ReviewStore._decision. Model names are not aliases.
const categories = new Set(`REGULAR_VEHICLE PEDESTRIAN BOLLARD CONSTRUCTION_CONE CONSTRUCTION_BARREL STOP_SIGN
  BICYCLE LARGE_VEHICLE WHEELED_DEVICE BUS BOX_TRUCK SIGN TRUCK MOTORCYCLE BICYCLIST VEHICULAR_TRAILER
  TRUCK_CAB MOTORCYCLIST DOG SCHOOL_BUS WHEELED_RIDER STROLLER ARTICULATED_BUS MESSAGE_BOARD_TRAILER
  MOBILE_PEDESTRIAN_CROSSING_SIGN WHEELCHAIR RAILED_VEHICLE OFFICIAL_SIGNALER TRAFFIC_LIGHT_TRAILER ANIMAL`.split(/\s+/));
const maxRevision = 1_000_000, encoder = new TextEncoder();
const uint = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max;
const bounded = (s, limit) => typeof s === 'string' && s.length <= limit && encoder.encode(s).length <= limit;
const record = o => o !== null && typeof o === 'object' && !Array.isArray(o);
const keys = (o, required, optional = []) => record(o) && required.every(k => Object.hasOwn(o, k)) &&
  Object.keys(o).every(k => required.includes(k) || optional.includes(k));
const vector = (v, n, lo, hi) => Array.isArray(v) && v.length === n && v.every(x => Number.isFinite(x) && lo <= x && x <= hi);
const same = (a, b) => Array.isArray(a) && Array.isArray(b)
  ? a.length === b.length && a.every((v, i) => v === b[i]) : a === b;
const fields = b => ({ category: b.category, center: [b.tx_m, b.ty_m, b.tz_m],
  size: [b.length_m, b.width_m, b.height_m], quaternion: [b.qw, b.qx, b.qy, b.qz] });
const digest = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const stamp = s => typeof s === 'string' && /^\d{1,30}$/.test(s);
function boxIndex(list, count) {
  if (!Array.isArray(list) || list.length > 10_000 || (count !== undefined && list.length !== count)) fail(409);
  const boxes = new Map();
  for (const b of list) {
    if (!record(b) || typeof b.track_uuid !== 'string' || !b.track_uuid || b.track_uuid.length > 128 ||
        boxes.has(b.track_uuid) || !categories.has(b.category)) fail(409);
    const data = fields(b);
    if (![...data.center, ...data.size, ...data.quaternion].every(Number.isFinite)) fail(409);
    boxes.set(b.track_uuid, data);
  }
  return boxes;
}
const errorText = { 400: '허용되지 않은 경로 또는 검수 요청입니다.', 409: '원본 또는 검수 개정이 맞지 않습니다. 다시 불러오세요.',
  503: '공개 자료 또는 이 탭의 저장소를 확인할 수 없습니다.' };
class Failure extends Error { constructor(status) { super(errorText[status]); this.status = status; } }
function fail(status) { throw new Failure(status); }
function parse(raw, limit, status) {
  if (!bounded(raw, limit)) fail(status);
  try { return JSON.parse(raw); } catch { fail(status); }
}
async function publicJSON(r, limit) {
  // Content-Length is optional and can refer to compressed bytes. Bound decoded chunks too.
  if (Number(r.headers.get('content-length')) > limit || !r.body) fail(503);
  const reader = r.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0, text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((bytes += value.byteLength) > limit) fail(503);
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch {
    void reader.cancel().catch(() => {});
    fail(503);
  } finally { reader.releaseLock(); }
}
// Check the literal spelling BEFORE constructing a URL: URL parsers normalize dot segments.
function assetPath(raw) {
  const m = /^\/web\/([A-Za-z0-9._~/-]+)(?:\?v=[A-Za-z0-9._-]{1,64})?$/.exec(raw);
  return m && m[1].split('/').every(part => part && part !== '.' && part !== '..');
}
function response(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}
function checkDecision(d, boxes, status) {
  if (!keys(d, ['id', 'verdict', 'category', 'center', 'size', 'note'], ['quaternion'])) fail(status);
  const original = boxes.get(d.id);
  if (!original || !['confirm', 'correct', 'hold', 'exclude'].includes(d.verdict) || !categories.has(d.category) ||
      !vector(d.center, 3, -1000, 1000) || !vector(d.size, 3, 0.05, 30) ||
      typeof d.note !== 'string' || d.note.length > 2000 || [...d.note].length > 1000 || /[\ud800-\udfff]/u.test(d.note)) fail(status);
  const quaternion = Object.hasOwn(d, 'quaternion') ? d.quaternion : original.quaternion;
  if (!vector(quaternion, 4, -1, 1)) fail(status);
  const norm = quaternion.reduce((sum, x) => sum + x * x, 0);
  if (norm < 0.99 || norm > 1.01) fail(status);
  // Python str.strip() whitespace includes NEL and the legacy ASCII separators.
  if (['hold', 'exclude'].includes(d.verdict) && !/[^\p{White_Space}\u001c-\u001f]/u.test(d.note)) fail(status);
  const full = { ...d, quaternion };
  if (['confirm', 'exclude'].includes(d.verdict) && shape.some(k => !same(full[k], original[k]))) fail(status);
  return full;
}
function sparse(decision, original) {
  const delta = { id: decision.id, verdict: decision.verdict };
  if (decision.note) delta.note = decision.note;
  for (const k of shape) if (!same(decision[k], original[k])) delta[k] = decision[k];
  return delta;
}
function restore(raw, ctx) {
  if (raw === null) return ctx.seed;
  if (typeof raw !== 'string') fail(503); // Storage.getItem only returns strings or null.
  const head = parse(raw, 1_000_000, 409);
  if (!keys(head, ['binding', 'revision', 'decisions']) || head.binding !== ctx.key ||
      !uint(head.revision, maxRevision) || !Array.isArray(head.decisions) || !head.decisions.length ||
      head.decisions.length > head.revision || !ctx.boxes || head.decisions.length > ctx.boxes.size) fail(409);
  const ids = new Set();
  const decisions = head.decisions.map(delta => {
    if (!keys(delta, ['id', 'verdict'], ['note', ...shape]) || ids.has(delta.id) || !ctx.boxes.has(delta.id)) fail(409);
    ids.add(delta.id);
    return checkDecision({ ...ctx.boxes.get(delta.id), note: '', ...delta }, ctx.boxes, 409);
  });
  return { ...ctx.seed, revision: head.revision, decisions };
}
function commit(storage, ctx, payload) {
  if (!keys(payload, ['revision', ...hashes, 'decision']) || !uint(payload.revision, maxRevision - 1)) fail(400);
  if (!ctx?.boxes || hashes.some(k => payload[k] !== ctx.seed[k])) fail(409);
  const decision = checkDecision(payload.decision, ctx.boxes, 400);
  // No await from the latest revision read through replacement and readback.
  const current = restore(storage.getItem(ctx.key), ctx);
  if (current.revision !== payload.revision) fail(409);
  const decisions = current.decisions.filter(item => item.id !== decision.id).concat(decision);
  const head = { binding: ctx.key, revision: current.revision + 1, decisions: decisions.map(item => sparse(item, ctx.boxes.get(item.id))) };
  const encoded = JSON.stringify(head);
  if (!bounded(encoded, 1_000_000)) fail(503);
  storage.setItem(ctx.key, encoded);
  const actual = storage.getItem(ctx.key);
  if (actual !== encoded) fail(503);
  return restore(actual, ctx);
}

export function makePagesFetch({ base, nativeFetch, getStorage }) {
  const root = new URL(base);
  if (!['http:', 'https:'].includes(root.protocol) || root.username || root.password || !root.href.endsWith('/') ||
      root.href !== root.origin + root.pathname || /[%\\]/.test(root.pathname) ||
      (globalThis.location?.origin && globalThis.location.origin !== root.origin) ||
      typeof nativeFetch !== 'function' || typeof getStorage !== 'function') throw new TypeError('잘못된 Pages 경로 또는 전송 설정입니다.');
  let grants = new Map(); // Frame membership from the most recently checked catalog.
  const inFlight = new Map(); // Share concurrent public reads, not private review responses.
  const frameReads = new Map(); // PUT can wait for an existing GET, but can never start one.
  function tab() {
    const storage = getStorage();
    if (typeof storage?.getItem !== 'function') fail(503);
    return storage;
  }
  async function publicGET(path, signal) {
    const url = new URL(path, root);
    if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) fail(400);
    const r = await nativeFetch(url.href, { method: 'GET', credentials: 'omit', mode: 'same-origin', redirect: 'error',
      referrerPolicy: 'no-referrer', cache: 'no-store', signal });
    if (r.redirected || (r.url && r.url !== url.href) || !r.ok) fail(503);
    return r;
  }
  function file(path, limit) {
    if (!inFlight.has(path)) inFlight.set(path, (async () => {
      const r = await publicGET(path);
      return await publicJSON(r, limit);
    })().finally(() => inFlight.delete(path)));
    return inFlight.get(path);
  }
  async function catalog() {
    try {
      const data = await file('demo/frames.json', 1_000_000);
      if (!Array.isArray(data?.frames) || data.frames.length > 1024) fail(409);
      const next = new Map();
      for (const row of data.frames) {
        const f = row?.timestamp_ns;
        if (!stamp(f) || next.has(f) || !digest(row.source_sha256) ||
            (Object.hasOwn(row, 'matching_box_count') && !uint(row.matching_box_count, 10_000)) ||
            (Object.hasOwn(row, 'reviewed_count') && row.reviewed_count !== 0) ||
            (Object.hasOwn(row, 'review_status') && row.review_status !== 'draft') || Object.hasOwn(row, 'review_error')) fail(409);
        const old = grants.get(f);
        next.set(f, old?.source === row.source_sha256 && old.count === row.matching_box_count ? old :
          { source: row.source_sha256, count: row.matching_box_count, ctx: null });
      }
      grants = next;
      return data;
    } catch (error) { grants.clear(); throw error; }
  }
  async function identity(row) {
    const frame = row.timestamp_ns, grant = grants.get(frame);
    if (!grant || row.source_sha256 !== grant.source || row.matching_box_count !== grant.count) fail(409);
    try {
      const seed = await file(`demo/reviews/${frame}.json`, 16_384);
      if (grants.get(frame) !== grant || !keys(seed, ['frame', ...hashes, 'revision', 'status', 'human_approved', 'decisions']) ||
          seed.frame !== frame || seed.source_sha256 !== grant.source || hashes.some(k => !digest(seed[k])) ||
          seed.status !== 'draft' || seed.human_approved !== false || seed.revision !== 0 ||
          !Array.isArray(seed.decisions) || seed.decisions.length !== 0) fail(409);
      const key = ['navy.pages.review.v1', root.href, frame, ...hashes.map(k => seed[k])].join('|');
      if (grant.ctx?.key !== key) grant.ctx = { key, seed, count: grant.count, boxes: null };
      return grant.ctx;
    } catch (error) { grant.ctx = null; throw error; }
  }
  async function loadScene(ctx) {
    ctx.boxes = null; // A failed public refresh must not leave old geometry writable.
    const f = ctx.seed.frame, scene = await file(`demo/scenes/${f}.json`, 16_777_216);
    if (grants.get(f)?.ctx !== ctx || scene?.timestamp_ns !== f || hashes.some(k => scene[k] !== ctx.seed[k])) fail(409);
    ctx.boxes = boxIndex(scene.publisher_boxes, ctx.count);
    return scene;
  }
  async function frameList() {
    const data = await catalog(), storage = tab();
    const onConflict = (error, fallback) => { if (error instanceof Failure && error.status === 409) return fallback; throw error; };
    const contexts = await Promise.all(data.frames.map(row => identity(row).catch(error => onConflict(error, null))));
    const tried = new Set();
    for (;;) {
      const needsScene = [];
      // Count only after async preparation. This last pass is one synchronous storage snapshot.
      const frames = data.frames.map((row, i) => {
        const ctx = contexts[i], conflict = () => ({ ...row, reviewed_count: 0, review_status: 'conflict', review_error: errorText[409] });
        if (!ctx || grants.get(row.timestamp_ns)?.ctx !== ctx) return conflict();
        const raw = storage.getItem(ctx.key);
        if (raw !== null && !ctx.boxes) {
          if (tried.has(ctx)) return conflict();
          needsScene.push(i); tried.add(ctx); return null;
        }
        try { return { ...row, reviewed_count: restore(raw, ctx).decisions.length, review_status: 'draft' }; }
        catch (error) { return onConflict(error, conflict()); }
      });
      if (!needsScene.length) return response({ ...data, frames });
      // Empty tabs need only small empty-review documents, not a whole sensor scene per row.
      await Promise.all(needsScene.map(i => loadScene(contexts[i]).catch(error => { contexts[i] = onConflict(error, null); })));
    }
  }
  async function frameData(frame, kind) {
    const row = (await catalog()).frames.find(r => r.timestamp_ns === frame);
    if (!row) fail(400);
    const ctx = await identity(row);
    const scene = kind === 'scene' || !ctx.boxes ? await loadScene(ctx) : null;
    if (grants.get(frame)?.ctx !== ctx || !ctx.boxes) fail(409);
    return response(kind === 'scene' ? scene : restore(tab().getItem(ctx.key), ctx));
  }
  function frameGET(frame, kind) {
    const active = frameReads.get(frame) ?? new Set(), job = frameData(frame, kind);
    frameReads.set(frame, active); active.add(job);
    return job.finally(() => { active.delete(job); if (!active.size) frameReads.delete(frame); });
  }
  return async function pagesFetch(path, init = {}) {
    try {
      if (typeof path !== 'string' || path.length > 2048 || /[\s\\]/.test(path) || !record(init)) fail(400);
      const verb = init.method === undefined ? 'GET' : init.method;
      if (typeof verb !== 'string') fail(400);
      const method = verb.toUpperCase();
      const m = /^\/api\/(scene|review)\/(\d{1,30})$/.exec(path);
      if (method === 'PUT' && m?.[1] === 'review') {
        const payload = parse(init.body, 16_384, 400), active = frameReads.get(m[2]);
        if (active) await Promise.all([...active]); // Only existing GETs; never pass their caller's init or the private payload.
        if (init.signal?.aborted) fail(400);
        return response(commit(tab(), grants.get(m[2])?.ctx, payload));
      }
      if (method !== 'GET' || init.body != null) fail(400);
      if (assetPath(path)) return await publicGET(path.slice(1), init.signal);
      if (path === '/api/frames') return await frameList();
      if (!m) fail(400);
      return await frameGET(m[2], m[1]);
    } catch (error) {
      const status = error instanceof Failure ? error.status : 503;
      return response({ error: errorText[status] }, status);
    }
  };
}
