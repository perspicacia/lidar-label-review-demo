import test from 'node:test';
import assert from 'node:assert/strict';
import { makePagesFetch } from '../docs/web/navy/pages_transport.mjs';

// TEST FIXTURES ONLY. No real review, sensor file, browser storage or network.
const BASE = new URL('https://example.invalid/qa/navy/');
const FRAME = '90071992547409931';
const BOX = '00000000-0000-0000-0000-000000000001';
const SHA = { source_sha256: 'a'.repeat(64), annotation_sha256: 'b'.repeat(64), model_snapshot_sha256: 'c'.repeat(64) };
const EMPTY = { frame: FRAME, ...SHA, revision: 0, status: 'draft', human_approved: false, decisions: [] };
const ORIGINAL = { id: BOX, category: 'BICYCLE', center: [1.25, -4, 2], size: [2.5, 0.75, 1.5], quaternion: [0.6, 0, 0, 0.8] };
const HOLD = { ...ORIGINAL, verdict: 'hold', note: '테스트 전용 비공개 메모' };
const publisherBox = (id = BOX) => ({ track_uuid: id, category: 'BICYCLE', tx_m: 1.25, ty_m: -4, tz_m: 2,
  length_m: 2.5, width_m: 0.75, height_m: 1.5, qw: 0.6, qx: 0, qy: 0, qz: 0.8,
  triage: { level: 'red', reason: 'synthetic only' }, num_interior_pts: 0 });
const row = (frame = FRAME, count = 1) => ({ timestamp_ns: frame, scene: 'synthetic', source_sha256: SHA.source_sha256,
  point_count: 1, matching_box_count: count, triage_counts: { red: count, orange: 0, blue: 0 }, reviewed_count: 0, review_status: 'draft' });
const pathFor = { frames: 'demo/frames.json', scene: f => `demo/scenes/${f}.json`, review: f => `demo/reviews/${f}.json` };
function fixtures() {
  return new Map([
    [pathFor.frames, { frames: [row()], license_id: 'TEST-ONLY', credit: 'Synthetic test only', model_note: 'test' }],
    [pathFor.review(FRAME), structuredClone(EMPTY)],
    [pathFor.scene(FRAME), { timestamp_ns: FRAME, ...SHA, points: [[0, 0, 0, 0]], publisher_boxes: [publisherBox()] }],
  ]);
}
function memory() {
  const data = new Map();
  return { data, getItem: key => data.has(key) ? data.get(key) : null, setItem: (key, value) => data.set(key, value) };
}
function harness({ storage = memory(), files = fixtures(), base = BASE, getStorage = () => storage, beforeGet } = {}) {
  const calls = [];
  const nativeFetch = async (url, init) => {
    const href = String(url);
    calls.push({ href, init });
    assert.ok(href.startsWith(base.href));
    const path = href.slice(base.href.length);
    await beforeGet?.(path, init);
    if (!files.has(path)) return new Response(null, { status: 404 });
    const data = files.get(path);
    return data instanceof Response ? data.clone() : Response.json(data);
  };
  return { fetch: makePagesFetch({ base, nativeFetch, getStorage }), calls, files, storage };
}
const reviewPath = (frame = FRAME) => `/api/review/${frame}`;
const scenePath = (frame = FRAME) => `/api/scene/${frame}`;
const payload = (revision = 0, decision = HOLD) => ({ revision, ...SHA, decision });
const put = (h, data, frame = FRAME) => h.fetch(reviewPath(frame), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
async function ok(res) {
  assert.equal(res.status, 200, `expected 200; got ${res.status}`);
  return res.json();
}

test('empty public GET → private hold PUT → exact GET and same-tab reload; a separate store stays empty', async () => {
  const h = harness();
  assert.deepEqual(await ok(await h.fetch(reviewPath())), EMPTY);
  assert.equal(h.storage.data.size, 0, 'public reads must never initialize storage');
  const before = h.calls.length;
  const next = { ...EMPTY, revision: 1, decisions: [HOLD] };
  assert.deepEqual(await ok(await put(h, payload())), next);
  assert.equal(h.calls.length, before, 'not even a public GET is started by PUT');
  assert.deepEqual(await ok(await h.fetch(reviewPath())), next);
  const reload = harness({ storage: h.storage });
  assert.deepEqual(await ok(await reload.fetch(reviewPath())), next);
  assert.equal((await ok(await reload.fetch('/api/frames'))).frames[0].reviewed_count, 1);
  assert.deepEqual(await ok(await harness().fetch(reviewPath())), EMPTY);
  assert.equal(h.storage.data.size, 1);
  const [[key, value]] = h.storage.data;
  for (const identity of [BASE.pathname, FRAME, ...Object.values(SHA)]) assert.ok(key.includes(identity));
  assert.ok(value.includes(HOLD.note));
  assert.doesNotMatch(value, /BICYCLE|quaternion|center|size|publisher_boxes|points/);
  for (const { href, init } of [...h.calls, ...reload.calls]) {
    assert.equal(init.method, 'GET'); assert.equal(init.credentials, 'omit'); assert.equal(init.body, undefined);
    assert.ok(!href.includes(HOLD.note)); assert.ok(!JSON.stringify(init).includes(HOLD.note));
  }
});

test('opaque sensor bytes and versioned web indexes map below the repository; only a clean GET leaves', async () => {
  const h = harness({ getStorage() { throw Error('static GET should not use storage'); } });
  const path = 'web/cameras/test-only.jpg?v=1';
  h.files.set(path, new Response(Uint8Array.of(255, 216, 0, 217), { headers: { 'content-type': 'image/jpeg' } }));
  const { signal } = new AbortController();
  const r = await h.fetch('/' + path, { method: 'get', credentials: 'include', redirect: 'follow', signal,
    referrer: 'https://example.invalid/private', headers: { authorization: HOLD.note } });
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), Uint8Array.of(255, 216, 0, 217));
  assert.equal(h.calls.length, 1);
  const { href, init } = h.calls[0];
  assert.equal(href, BASE.href + path); assert.equal(init.signal, signal);
  assert.equal(init.credentials, 'omit'); assert.equal(init.method, 'GET'); assert.equal(init.redirect, 'error');
  assert.equal(init.mode, 'same-origin'); assert.equal(init.referrerPolicy, 'no-referrer');
  for (const field of ['body', 'headers', 'referrer']) assert.equal(init[field], undefined);
  h.files.set('web/category-index.json?v=1', { synthetic: true });
  assert.deepEqual(await ok(await h.fetch('/web/category-index.json?v=1')), { synthetic: true });
});

test('rejects paths before URL normalization and unsupported methods before any native fetch', async () => {
  const h = harness();
  for (const p of ['https://other.invalid/web/f', '//other.invalid/web/f', BASE.href + 'web/f', './web/f',
    '/web/../outside', '/web/x/./f', '/web/%2e%2e/f', '/web/%252e%252e/f', '/web/x%2ff', '/web/x\\f',
    '/web//f', '/web/f#frag', '/web/f\n', '/web/', '/web/f?note=private', '/api/review/12?x=y',
    '/api/scene/12x', '/api/scene/-1', '/api/review/' + '1'.repeat(31), '/demo/frames.json', '/private',
    new Request(BASE.href + 'web/f', { method: 'POST' }), new URL(BASE.href + 'web/f')]) {
    assert.equal((await h.fetch(p)).status, 400, String(p));
  }
  for (const method of ['POST', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'PUT']) {
    for (const p of ['/web/asset.bin', scenePath(), '/api/frames']) assert.equal((await h.fetch(p, { method })).status, 400);
  }
  assert.equal((await h.fetch('/web/a', { method: 'GET', body: HOLD.note })).status, 400);
  assert.equal(h.calls.length, 0);
});

test('base must be an http(s) deployment directory without userinfo, query or fragment', () => {
  for (const raw of ['file:///demo/', 'https://name:pass@example.invalid/demo/', 'https://example.invalid/demo',
    'https://example.invalid/demo/?q=1', 'https://example.invalid/demo/#f']) {
    assert.throws(() => harness({ base: new URL(raw) }), undefined, raw);
  }
});

const BOX2 = '00000000-0000-0000-0000-000000000002';
test('append, revise one ID, preserve other IDs and their order; only changed source fields persist', async () => {
  const h = harness();
  h.files.get(pathFor.scene(FRAME)).publisher_boxes.push(publisherBox(BOX2));
  h.files.get(pathFor.frames).frames[0] = row(FRAME, 2);
  await ok(await h.fetch(scenePath()));
  const edit = { ...HOLD, verdict: 'correct', category: 'WHEELCHAIR', center: [-1000, 1000, 0], note: '' };
  await ok(await put(h, payload(0, edit)));
  const raw = [...h.storage.data.values()][0];
  assert.match(raw, /WHEELCHAIR/); assert.match(raw, /center/); assert.doesNotMatch(raw, /quaternion|size/);
  const hold2 = { ...HOLD, id: BOX2, size: [0.05, 30, 0.75] };
  assert.deepEqual((await ok(await put(h, payload(1, hold2)))).decisions, [edit, hold2]);
  const exclude = { ...ORIGINAL, verdict: 'exclude', note: '테스트용 제외 이유' };
  const { quaternion: _omit, ...omitted } = exclude;
  assert.deepEqual(await ok(await put(h, payload(2, omitted))), { ...EMPTY, revision: 3, decisions: [hold2, exclude] });
  assert.equal((await ok(await h.fetch('/api/frames'))).frames[0].reviewed_count, 2);
  assert.deepEqual((await ok(await h.fetch(reviewPath()))).decisions, [hold2, exclude]);
  const confirm = { ...ORIGINAL, verdict: 'confirm', note: '' };
  assert.deepEqual((await ok(await put(h, payload(3, confirm)))).decisions, [hold2, confirm]);
});

// Invalid edits must preserve a verified existing head, not replace it with an empty draft.
for (const [name, patch] of Object.entries({
  'unknown publisher ID': { id: 'absent' }, 'unknown verdict': { verdict: 'auto' }, 'model-only class': { category: 'CAR' },
  'blank hold reason': { note: ' \n\t' }, 'blank exclude reason': { verdict: 'exclude', note: '\u0085' }, 'non-string note': { note: false },
  'oversized note': { note: '가'.repeat(1001) }, 'unpaired surrogate': { note: '\ud800' },
  'changed confirm': { verdict: 'confirm', center: [9, 9, 9] }, 'changed exclude': { verdict: 'exclude', quaternion: [1, 0, 0, 0] },
  'non-numeric center': { center: [true, 3, 4] }, 'out-of-range center': { center: [1001, 0, 0] },
  'short size': { size: [1, 1] }, 'out-of-range size': { size: [1, 1, 30.001] }, 'null rotation': { quaternion: null },
  'non-unit rotation': { quaternion: [0, 0, 0, 0] }, 'forged decision fields': { human_approved: true }, 'omitted category': { category: undefined },
})) test(`invalid edit: ${name}`, async () => {
  const h = harness(); await ok(await h.fetch(reviewPath())); await ok(await put(h, payload()));
  const saved = [...h.storage.data]; const before = h.calls.length;
  assert.equal((await put(h, payload(1, { ...HOLD, ...patch }))).status, 400);
  assert.deepEqual([...h.storage.data], saved); assert.equal(h.calls.length, before);
});

test('payload keys, all three fingerprints, revision and UTF-8 request byte cap are checked before writing', async () => {
  const h = harness(); await ok(await h.fetch(reviewPath())); const calls = h.calls.length;
  for (const key of Object.keys(SHA)) assert.equal((await put(h, { ...payload(), [key]: 'd'.repeat(64) })).status, 409, key);
  for (const revision of [-1, 0.5, '0', true, 1_000_000]) assert.equal((await put(h, payload(revision))).status, 400, String(revision));
  for (const data of [null, [], {}, { ...payload(), extra: 1 }, { ...payload(), decision: null }, { ...payload(), revision: undefined }]) {
    assert.equal((await put(h, data)).status, 400);
  }
  const valid = JSON.stringify(payload());
  const padded = ' '.repeat(16384 - Buffer.byteLength(valid) + 1) + valid;
  assert.ok(padded.length < 16384, 'cap is UTF-8 bytes, not UTF-16 length');
  for (const body of ['{', padded, new Blob([valid]), new URLSearchParams('x=y')]) {
    assert.equal((await h.fetch(reviewPath(), { method: 'PUT', body })).status, 400);
  }
  assert.equal(h.calls.length, calls); assert.equal(h.storage.data.size, 0);
  const full = { ...HOLD, note: '🙂'.repeat(1000) };
  assert.deepEqual((await ok(await put(h, payload(0, full)))).decisions, [full]);
});

test('only an exact empty public review can seed a private draft; failed refresh revokes a previously warm PUT', async () => {
  for (const patch of [{ revision: 1 }, { status: 'approved' }, { human_approved: true }, { decisions: [HOLD] },
    { frame: '0000' }, { annotation_sha256: 'bad' }, { source_sha256: 'd'.repeat(64) }, { note: HOLD.note }]) {
    const h = harness(); await ok(await h.fetch(reviewPath()));
    h.files.set(pathFor.review(FRAME), { ...EMPTY, ...patch });
    const bad = await h.fetch(reviewPath()); assert.equal(bad.status, 409, Object.keys(patch)[0]);
    assert.ok(!(await bad.text()).includes(HOLD.note));
    const before = h.calls.length; assert.equal((await put(h, payload())).status, 409);
    assert.equal(h.calls.length, before); assert.equal(h.storage.data.size, 0);
  }
});

test('manifest is an allowlist, not a URL source; a removed frame cannot use an earlier scene', async () => {
  const h = harness(); assert.equal((await h.fetch(reviewPath('1234'))).status, 400);
  assert.deepEqual(h.calls.map(c => c.href), [BASE.href + pathFor.frames]);
  await ok(await h.fetch(reviewPath())); h.files.get(pathFor.frames).frames = [];
  await h.fetch('/api/frames');
  assert.equal((await put(h, payload())).status, 409);
  for (const frames of [[row(), row()], [{ ...row(), timestamp_ns: '../web/f' }], [{ ...row(), timestamp_ns: 12 }],
    [{ ...row(), source_sha256: 'not-a-sha' }], [{ ...row(), reviewed_count: 1 }]]) {
    const invalid = harness(); invalid.files.get(pathFor.frames).frames = frames;
    assert.equal((await invalid.fetch('/api/frames')).status, 409);
    assert.deepEqual(invalid.calls.map(c => c.href), [BASE.href + pathFor.frames]);
  }
});

test('all scene fingerprints, box identity and original geometry are checked; no warm writes after a broken scene', async () => {
  for (const invalid of [{ timestamp_ns: '03' }, ...Object.keys(SHA).map(k => ({ [k]: 'e'.repeat(64) })),
    { publisher_boxes: [] }, { publisher_boxes: [publisherBox(), publisherBox()] }, { publisher_boxes: [{ ...publisherBox(), track_uuid: '' }] },
    { publisher_boxes: [{ ...publisherBox(), ty_m: '2' }] }]) {
    const h = harness(); await ok(await h.fetch(scenePath()));
    Object.assign(h.files.get(pathFor.scene(FRAME)), invalid);
    assert.equal((await h.fetch(scenePath())).status, 409, Object.keys(invalid)[0]);
    assert.equal((await put(h, payload())).status, 409); assert.equal(h.storage.data.size, 0);
  }
});

test('each app path, frame and fingerprint scopes storage, even with the same track ID', async () => {
  const a = harness(); await ok(await a.fetch(reviewPath())); await ok(await put(a, payload()));
  const other = harness({ storage: a.storage, base: new URL('https://example.invalid/qa/other/') });
  assert.deepEqual(await ok(await other.fetch(reviewPath())), EMPTY);
  const b = '90071992547409932';
  a.files.get(pathFor.frames).frames.push(row(b));
  a.files.set(pathFor.scene(b), { ...a.files.get(pathFor.scene(FRAME)), timestamp_ns: b }); a.files.set(pathFor.review(b), { ...EMPTY, frame: b });
  assert.deepEqual(await ok(await a.fetch(reviewPath(b))), { ...EMPTY, frame: b });
  assert.deepEqual((await ok(await a.fetch('/api/frames'))).frames.map(r => r.reviewed_count), [1, 0]);
  for (const k of Object.keys(SHA)) {
    const h = harness({ storage: a.storage }), sha = 'f'.repeat(64);
    if (k === 'source_sha256') h.files.get(pathFor.frames).frames[0].source_sha256 = sha;
    h.files.get(pathFor.scene(FRAME))[k] = sha; h.files.get(pathFor.review(FRAME))[k] = sha;
    assert.deepEqual(await ok(await h.fetch(reviewPath())), { ...EMPTY, [k]: sha }, k);
    assert.equal((await put(h, payload())).status, 409);
  }
  assert.equal(a.storage.data.size, 1);
});

test('concurrent writers from two warm instances compare the latest storage revision and never send requests', async () => {
  const a = harness(), b = harness({ storage: a.storage });
  assert.equal((await put(b, payload())).status, 409, 'cold PUT fails closed without a network lookup');
  assert.equal(b.calls.length, 0);
  await Promise.all([a.fetch(reviewPath()).then(ok), b.fetch(reviewPath()).then(ok)]);
  const lengths = [a.calls.length, b.calls.length];
  const verdicts = [HOLD, { ...HOLD, note: '두 번째 합성 메모' }];
  const outcomes = await Promise.all([a, b].map((h, i) => Promise.resolve().then(() => put(h, payload(0, verdicts[i])))));
  assert.deepEqual(outcomes.map(r => r.status).sort(), [200, 409]);
  const winner = verdicts[outcomes.findIndex(r => r.ok)];
  assert.deepEqual([a.calls.length, b.calls.length], lengths);
  const snapshot = [...a.storage.data];
  assert.equal((await put(a, payload(0))).status, 409); assert.deepEqual([...a.storage.data], snapshot);
  assert.deepEqual(await ok(await b.fetch(reviewPath())), { ...EMPTY, revision: 1, decisions: [winner] });
});

test('inaccessible reads, quota failures, silent writes and failed readback never claim success', async () => {
  const no = () => { throw Error('storage inaccessible: synthetic'); };
  for (const getStorage of [no, () => ({ getItem: no }), () => null]) {
    const h = harness({ getStorage });
    assert.equal((await h.fetch(reviewPath())).status, 503); assert.equal((await h.fetch('/api/frames')).status, 503);
    assert.equal((await put(h, payload())).status, 503);
  }
  for (const how of ['throw', 'drop', 'damaged', 'unreadable']) {
    const storage = memory(), h = harness({ storage }); await ok(await h.fetch(reviewPath())); await ok(await put(h, payload()));
    const before = [...storage.data], calls = h.calls.length;
    storage.setItem = (key, value) => {
      if (how === 'throw') no();
      if (how === 'damaged') storage.data.set(key, 'not the written bytes');
      if (how === 'unreadable') { storage.data.set(key, value); storage.getItem = no; }
    };
    assert.equal((await put(h, payload(1))).status, 503, how); assert.equal(h.calls.length, calls);
    if (how === 'throw' || how === 'drop') assert.deepEqual([...storage.data], before);
  }
});

test('corrupt local head is preserved, never listed as a successful zero or copied into another frame', async () => {
  const h = harness(); const other = '90071992547409932';
  h.files.get(pathFor.frames).frames.push(row(other));
  h.files.set(pathFor.review(other), { ...EMPTY, frame: other });
  h.files.set(pathFor.scene(other), { ...h.files.get(pathFor.scene(FRAME)), timestamp_ns: other });
  await ok(await h.fetch(reviewPath())); await ok(await put(h, payload()));
  const [[key, raw]] = h.storage.data, head = JSON.parse(raw);
  const badHeads = ['{', '', ' '.repeat(1_000_001), ...[
    { revision: 0 }, { revision: 1_000_001 }, { revision: '1' }, { decisions: [] }, { extra: false }, { binding: key + 'other' },
    { decisions: [head.decisions[0], head.decisions[0]] }, { decisions: [{ ...head.decisions[0], id: 'missing' }] },
    { decisions: [{ ...head.decisions[0], verdict: 'approved' }] }, { decisions: [{ ...head.decisions[0], note: '' }] },
    { decisions: [{ ...head.decisions[0], yaw: 0 }] }, { decisions: [{ ...head.decisions[0], size: [0, 0, 0] }] },
  ].map(patch => JSON.stringify({ ...head, ...patch }))];
  for (const bad of badHeads) {
    h.storage.data.set(key, bad);
    assert.equal((await h.fetch(reviewPath())).status, 409); assert.equal((await put(h, payload(1))).status, 409);
    const rows = (await ok(await h.fetch('/api/frames'))).frames;
    assert.deepEqual(rows.map(r => [r.review_status, r.reviewed_count]), [['conflict', 0], ['draft', 0]]);
    assert.equal(typeof rows[0].review_error, 'string'); assert.ok(!rows[0].review_error.includes(HOLD.note));
    assert.equal(h.storage.data.get(key), bad); assert.equal(h.storage.data.size, 1);
  }
  assert.deepEqual(await ok(await h.fetch(reviewPath(other))), { ...EMPTY, frame: other });
});

test('listing finishes asynchronous public checks before reporting the current counts', async () => {
  const other = '90071992547409932', start = deferred(), gate = deferred(); let held = false;
  const h = harness({ beforeGet: async path => { if (held && path === pathFor.review(other)) { start.resolve(); await gate.promise; } } });
  await ok(await h.fetch(reviewPath()));
  h.files.get(pathFor.frames).frames.push(row(other)); h.files.set(pathFor.review(other), { ...EMPTY, frame: other });
  held = true; const listing = h.fetch('/api/frames'); await start.promise;
  await new Promise(resolve => setImmediate(resolve));
  await ok(await put(h, payload())); gate.resolve();
  assert.deepEqual((await ok(await listing)).frames.map(r => r.reviewed_count), [1, 0]);
});

test('two writes during an already-started scene read await validation, then exactly one revision-zero write succeeds', async () => {
  const start = deferred(), gate = deferred(); let held = false;
  const h = harness({ beforeGet: async path => { if (held && path === pathFor.scene(FRAME)) { start.resolve(); await gate.promise; } } });
  await ok(await h.fetch(reviewPath())); held = true;
  const refresh = h.fetch(scenePath()); await start.promise;
  const before = h.calls.length, a = put(h, payload()), b = put(h, payload(0, { ...HOLD, note: '두 번째' }));
  assert.equal(h.storage.data.size, 0); gate.resolve(); await ok(await refresh);
  const results = await Promise.all([a, b]); assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal(h.calls.length, before); assert.deepEqual(await ok(results.find(r => r.ok)), await ok(await h.fetch(reviewPath())));
});

test('missing, malformed or oversized public seed cannot become an apparently empty review', async () => {
  const valid = JSON.stringify(EMPTY);
  for (const bad of [null, new Response('not JSON'), new Response(valid, { headers: { 'content-length': '1000000000' } }),
    new Response(' '.repeat(16385) + valid)]) {
    const h = harness(); await ok(await h.fetch(reviewPath()));
    if (bad) h.files.set(pathFor.review(FRAME), bad); else h.files.delete(pathFor.review(FRAME));
    assert.equal((await h.fetch(reviewPath())).status, 503);
    const calls = h.calls.length; assert.equal((await put(h, payload())).status, 409); assert.equal(h.calls.length, calls);
  }
});

test('malformed init never falls back to a network GET; redirects cannot escape the site', async () => {
  const h = harness();
  for (const init of [null, 'GET', { method: null }, { method: 0 }, { method: {} }]) {
    assert.equal((await h.fetch('/web/doc.json', init)).status, 400);
  }
  assert.equal(h.calls.length, 0);
  h.files.set('web/doc.json', Response.redirect('https://outside.invalid/private'));
  assert.equal((await h.fetch('/web/doc.json')).status, 503);
  assert.deepEqual(h.calls.map(c => c.href), [BASE.href + 'web/doc.json']);
});

test('a valid edit that would exceed the UTF-8 local head limit preserves the previous head', async () => {
  const h = harness(), ids = Array.from({ length: 300 }, (_, i) => `synthetic-box-${i}`);
  h.files.get(pathFor.frames).frames[0] = row(FRAME, ids.length);
  h.files.get(pathFor.scene(FRAME)).publisher_boxes = ids.map(publisherBox);
  await ok(await h.fetch(reviewPath())); await ok(await put(h, payload(0, { ...HOLD, id: ids[0] })));
  const [[key]] = h.storage.data, note = '🙂'.repeat(1000), deltas = ids.map(id => ({ id, verdict: 'hold', note }));
  const encoded = n => JSON.stringify({ binding: key, revision: n, decisions: deltas.slice(0, n) });
  let lo = 1, hi = ids.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (Buffer.byteLength(encoded(mid)) <= 1_000_000) lo = mid; else hi = mid;
  }
  const before = encoded(lo); assert.ok(Buffer.byteLength(encoded(lo + 1)) > 1_000_000);
  h.storage.data.set(key, before);
  assert.equal((await put(h, payload(lo, { ...HOLD, id: ids[lo], note }))).status, 503);
  assert.equal(h.storage.data.get(key), before);
});

// Optional contract smoke against the caller's read-only, import-free Navy core.
// Only synthetic fixtures are inputs; no live server, sensor data, or review store is opened.
test('unmodified Navy core accepts the adapter and round-trips its official classes', async () => {
  const url = new URL('../docs/web/navy/triage_core.mjs', import.meta.url);
  const { createSession, draftFor, saveAndVerify, CATEGORIES } = await import(url.href);
  const h = harness();
  const [meta, scene, review] = await Promise.all(['/api/frames', scenePath(), reviewPath()].map(p => h.fetch(p).then(ok)));
  const s = createSession(meta.frames[0], scene, review), adapter = {
    put: (f, data) => put(h, data, f).then(ok), get: f => h.fetch(reviewPath(f)).then(ok),
  };
  await saveAndVerify(s, { ...draftFor(s, BOX), verdict: 'hold', note: HOLD.note }, adapter);
  assert.deepEqual(s.review, { ...EMPTY, revision: 1, decisions: [HOLD] });
  for (const [category] of CATEGORIES) {
    await saveAndVerify(s, { ...draftFor(s, BOX), verdict: 'correct', category, center: [3, 2, 1] }, adapter);
    assert.equal(s.review.decisions[0].category, category);
  }
  assert.equal(s.review.revision, 1 + CATEGORIES.length); assert.equal(s.review.human_approved, false);
});
