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
function rotation(q) {
  if (!vector(q, 4, -1, 1)) return false;
  const norm = q.reduce((sum, x) => sum + x * x, 0);
  return norm >= 0.99 && norm <= 1.01;
}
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
    if (!data.center.every(Number.isFinite) || !data.size.every(x => Number.isFinite(x) && x > 0) || !rotation(data.quaternion)) fail(409);
    boxes.set(b.track_uuid, data);
  }
  return boxes;
}
const errorText = { 400: '허용되지 않은 경로 또는 검수 요청입니다.', 409: '원본 또는 검수 개정이 맞지 않습니다. 다시 불러오세요.',
  503: '공개 자료 또는 이 브라우저의 저장소·저장 잠금을 확인할 수 없습니다.' };
class Failure extends Error { constructor(status, message = errorText[status]) { super(message); this.status = status; } }
const safeFailure = error => error instanceof Failure ? error : new Failure(503); // Never expose a storage error's contents.
function fail(status, message) { throw new Failure(status, message); }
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
  if (!rotation(quaternion)) fail(status);
  // Python str.strip() whitespace includes NEL and the legacy ASCII separators.
  if (['hold', 'exclude'].includes(d.verdict) && !/[^\p{White_Space}\u001c-\u001f]/u.test(d.note)) fail(status);
  const full = { ...d, quaternion };
  const changed = shape.some(k => !same(full[k], original[k]));
  if (d.verdict === 'correct' && !changed) fail(status);
  if (['confirm', 'exclude'].includes(d.verdict) && changed) fail(status);
  return full;
}
function sparse(decision, original) {
  const delta = { id: decision.id, verdict: decision.verdict };
  if (decision.note) delta.note = decision.note;
  for (const k of shape) if (!same(decision[k], original[k])) delta[k] = decision[k];
  return delta;
}
function restore(raw, ctx, receipts = null) {
  if (raw === null) return ctx.seed;
  if (typeof raw !== 'string') fail(503); // Storage.getItem only returns strings or null.
  const head = parse(raw, 1_000_000, 409);
  if (!keys(head, ['binding', 'revision', 'decisions']) || head.binding !== ctx.key ||
      !uint(head.revision, maxRevision) || !Array.isArray(head.decisions) || !head.decisions.length ||
      head.decisions.length > head.revision || !ctx.boxes || head.decisions.length > ctx.boxes.size) fail(409);
  const ids = new Set();
  const decisions = head.decisions.map(item => {
    if (!keys(item, ['id', 'verdict'], ['note', ...shape, ...(receipts ? ['prior_tab_sha256'] : [])]) ||
        ids.has(item.id) || !ctx.boxes.has(item.id)) fail(409);
    const { prior_tab_sha256: prior, ...delta } = item;
    if (prior !== undefined) {
      if (!digest(prior)) fail(409);
      receipts.set(delta.id, prior);
    }
    ids.add(delta.id);
    return checkDecision({ ...ctx.boxes.get(delta.id), note: '', ...delta }, ctx.boxes, 409);
  });
  return { ...ctx.seed, revision: head.revision, decisions };
}
function checkedEdit(ctx, payload) {
  if (!keys(payload, ['revision', ...hashes, 'decision']) || !uint(payload.revision, maxRevision - 1)) fail(400);
  if (!ctx?.boxes || hashes.some(k => payload[k] !== ctx.seed[k])) fail(409);
  return checkDecision(payload.decision, ctx.boxes, 400);
}
// Revision is the sum of the two independent heads visible in this tab. A write
// in *any* tab advances it by one, even if this tab has old tab-only decisions.
const equalDecision = (a, b) => ['id', 'verdict', 'note', ...shape].every(k => same(a[k], b[k]));
async function tabDigest(d) {
  // Bind only the explicitly superseded decision, not the other notes in its tab.
  const bytes = encoder.encode(JSON.stringify([d.id, d.verdict, d.note, ...shape.map(k => d[k])]));
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}
function project(browser, legacy, receipts, tags) {
  if (!legacy.revision) return browser;
  const latest = new Map(browser.decisions.map(d => [d.id, d]));
  const tabOnly = legacy.decisions.filter(d => {
    const saved = latest.get(d.id);
    if (!saved) return true;
    if (!equalDecision(saved, d) && (!receipts.has(d.id) || receipts.get(d.id) !== tags.get(d.id)))
      fail(409, '이 탭의 이전 판정과 브라우저 판정이 다릅니다. 두 기록을 그대로 보존했습니다. 새 탭에서 브라우저 판정을 확인하세요.');
    return false;
  });
  const revision = browser.revision + legacy.revision;
  if (!uint(revision, maxRevision)) fail(409);
  return { ...browser, revision, decisions: [...tabOnly, ...browser.decisions], legacy_tab_only_ids: tabOnly.map(d => d.id) };
}
function readHeads({ browser, legacy }, ctx) {
  return { local: browser.getItem(ctx.key), tab: legacy.getItem(ctx.key), boxes: ctx.boxes };
}
function stillCurrent(stores, ctx, before) {
  const after = readHeads(stores, ctx);
  return before.boxes === after.boxes && before.local === after.local && before.tab === after.tab;
}
async function inspect(ctx, raw, targetId) {
  const receipts = new Map(), tags = new Map(), browser = restore(raw.local, ctx, receipts), legacy = restore(raw.tab, ctx);
  // Hash only when comparing a receipt or explicitly recording this old box again.
  const needed = legacy.decisions.filter(d => d.id === targetId || receipts.has(d.id));
  if (needed.length) await Promise.all(needed.map(async d => { tags.set(d.id, await tabDigest(d)); }));
  return { browser, legacy, receipts, tags, view: project(browser, legacy, receipts, tags) };
}
async function commit(stores, ctx, payload, guard) {
  const decision = checkedEdit(ctx, payload);
  const raw = readHeads(stores, ctx);
  const { browser: current, legacy, view, receipts, tags } = await inspect(ctx, raw, decision.id);
  guard();
  // Inside the exclusive Web Lock: no await from this last CAS through readback.
  const observed = ctx.observed ?? { local: null, tab: null };
  if (!stillCurrent(stores, ctx, raw) || view.revision !== payload.revision ||
      raw.local !== observed.local || raw.tab !== observed.tab) fail(409);
  const decisions = current.decisions.filter(item => item.id !== decision.id).concat(decision);
  if (tags.has(decision.id)) receipts.set(decision.id, tags.get(decision.id));
  const head = { binding: ctx.key, revision: current.revision + 1, decisions: decisions.map(item => {
    const delta = sparse(item, ctx.boxes.get(item.id));
    if (receipts.has(item.id)) delta.prior_tab_sha256 = receipts.get(item.id);
    return delta;
  }) };
  const encoded = JSON.stringify(head);
  if (!bounded(encoded, 1_000_000)) fail(503);
  const verified = new Map();
  const next = project(restore(encoded, ctx, verified), legacy, verified, tags);
  stores.browser.setItem(ctx.key, encoded);
  const actual = stores.browser.getItem(ctx.key);
  if (actual !== encoded || stores.legacy.getItem(ctx.key) !== raw.tab) fail(503);
  ctx.observed = { local: actual, tab: raw.tab }; // Page memory only; guard same-revision replacements too.
  return next; // Exact byte-for-byte readback of the head just validated.
}

export function makePagesFetch({ base, nativeFetch, getStorage, getLegacyStorage = () => globalThis.sessionStorage,
  getLocks = () => globalThis.navigator?.locks }) {
  const root = new URL(base);
  if (!['http:', 'https:'].includes(root.protocol) || root.username || root.password || !root.href.endsWith('/') ||
      root.href !== root.origin + root.pathname || /[%\\]/.test(root.pathname) ||
      (globalThis.location?.origin && globalThis.location.origin !== root.origin) ||
      typeof nativeFetch !== 'function' || typeof getStorage !== 'function') throw new TypeError('잘못된 Pages 경로 또는 전송 설정입니다.');
  let grants = new Map(); // Frame membership from the most recently checked catalog.
  const inFlight = new Map(); // Share concurrent public reads, not private review responses.
  const frameReads = new Map(); // PUT can wait for an existing GET, but can never start one.
  const blocked = new Map(); // Per binding, in this page only. Never persist a lock/error or the pending edit.
  function remember(ctx, error) {
    const reason = safeFailure(error);
    if (reason.status !== 400) blocked.set(ctx.key, reason);
    return reason;
  }
  function stores() {
    const browser = getStorage(), legacy = getLegacyStorage();
    if (typeof browser?.getItem !== 'function' || typeof legacy?.getItem !== 'function' || browser === legacy) fail(503);
    return { browser, legacy };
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
    const data = await catalog();
    const conflict = (row, reason) => ({ ...row, reviewed_count: reason.status === 503 ? null : 0,
      review_status: 'conflict', review_error: reason.message });
    let storage;
    try { storage = stores(); }
    catch (e) { return response({ ...data, frames: data.frames.map(row => {
      const ctx = grants.get(row.timestamp_ns)?.ctx;
      return conflict(row, ctx ? remember(ctx, e) : safeFailure(e));
    }) }); }
    const contexts = await Promise.all(data.frames.map(row => identity(row).catch(safeFailure)));
    async function prepare(ctx) {
      if (ctx instanceof Failure) return ctx;
      if (blocked.has(ctx.key)) return blocked.get(ctx.key);
      try {
        let raw = readHeads(storage, ctx);
        // An empty browser needs only the small public review seeds, not every sensor scene.
        if ((raw.local !== null || raw.tab !== null) && !ctx.boxes) { await loadScene(ctx); raw = readHeads(storage, ctx); }
        const { browser, view } = await inspect(ctx, raw);
        return { raw, reviewed_count: browser.decisions.length, tabOnly: view.legacy_tab_only_ids?.length };
      } catch (e) { return remember(ctx, e); }
    }
    const prepared = await Promise.all(contexts.map(prepare));
    for (let pass = 0; ; pass++) {
      const retry = [];
      // Only count inputs that still match after all asynchronous checks.
      const frames = data.frames.map((row, i) => {
        const result = prepared[i], ctx = contexts[i];
        if (result instanceof Failure) return conflict(row, result);
        if (blocked.has(ctx.key)) return conflict(row, blocked.get(ctx.key));
        if (grants.get(row.timestamp_ns)?.ctx === ctx) {
          try {
            if (stillCurrent(storage, ctx, result.raw)) return { ...row, review_status: 'draft', reviewed_count: result.reviewed_count,
              ...(result.tabOnly !== undefined && { legacy_tab_only_count: result.tabOnly }) };
          } catch (e) { return conflict(row, remember(ctx, e)); }
          if (!pass) retry.push(i);
        }
        return conflict(row, new Failure(409));
      });
      if (!retry.length) return response({ ...data, frames });
      await Promise.all(retry.map(async i => { prepared[i] = await prepare(contexts[i]); }));
    }
  }
  async function frameData(frame, kind) {
    const row = (await catalog()).frames.find(r => r.timestamp_ns === frame);
    if (!row) fail(400);
    const ctx = await identity(row);
    const scene = kind === 'scene' || !ctx.boxes ? await loadScene(ctx) : null;
    if (grants.get(frame)?.ctx !== ctx || !ctx.boxes) fail(409);
    if (kind === 'scene') return response(scene);
    try {
      const priorBlock = blocked.get(ctx.key), storage = stores(), raw = readHeads(storage, ctx), { view } = await inspect(ctx, raw);
      if (grants.get(frame)?.ctx !== ctx || !stillCurrent(storage, ctx, raw)) fail(409);
      ctx.observed = { local: raw.local, tab: raw.tab };
      if (blocked.get(ctx.key) === priorBlock) blocked.delete(ctx.key); // Only a fresh, exact review GET releases it.
      return response(view);
    } catch (e) { throw remember(ctx, e); }
  }
  function frameGET(frame, kind) {
    const active = frameReads.get(frame) ?? new Set(), job = frameData(frame, kind);
    frameReads.set(frame, active); active.add(job);
    return job.finally(() => { active.delete(job); if (!active.size) frameReads.delete(frame); });
  }
  async function putReview(frame, payload, signal) {
    const ctx = grants.get(frame)?.ctx;
    checkedEdit(ctx, payload); // Invalid input/cold or wrong identity must not acquire a lock or block the real frame.
    let active = true, confirmed;
    const guard = () => {
      if (!active) fail(503);
      if (signal?.aborted) fail(400);
      if (grants.get(frame)?.ctx !== ctx || !ctx.boxes) fail(409);
      if (blocked.has(ctx.key)) throw blocked.get(ctx.key);
    };
    guard();
    try {
      const locks = getLocks();
      if (typeof locks?.request !== 'function') fail(503); // No uncoordinated fallback.
      await locks.request(ctx.key, { mode: 'exclusive', ...(signal && { signal }) }, async lock => {
        if (lock?.name !== ctx.key || lock.mode !== 'exclusive') fail(503);
        guard(); // Recheck after the queue, and again after any legacy digest.
        confirmed = await commit(stores(), ctx, payload, guard);
      });
      if (!confirmed) fail(503);
      return confirmed;
    } catch (e) { if (signal?.aborted && e?.name === 'AbortError') fail(400); throw remember(ctx, e); }
    finally { active = false; }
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
        return response(await putReview(m[2], payload, init.signal));
      }
      if (method !== 'GET' || init.body != null) fail(400);
      if (assetPath(path)) return await publicGET(path.slice(1), init.signal);
      if (path === '/api/frames') return await frameList();
      if (!m) fail(400);
      return await frameGET(m[2], m[1]);
    } catch (error) {
      const reason = safeFailure(error);
      return response({ error: reason.message }, reason.status);
    }
  };
}
