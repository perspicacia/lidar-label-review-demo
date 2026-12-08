const ROOT = '/web/focus-points/';
const MAX_INDEX_BYTES = 64 * 1024;
const MAX_POINTS = 300_000;
const isTimestamp = id => typeof id === 'string' && /^[0-9]{16,20}$/.test(id);
const isHash = sha => typeof sha === 'string' && /^[0-9a-f]{64}$/.test(sha);
const isCount = n => Number.isSafeInteger(n) && n > 0 && n <= MAX_POINTS;

// Enforce the cap during transfer, even without a trustworthy Content-Length.
async function readBounded(response, limit, exact, signal) {
  const reader = response?.body?.getReader();
  if (!reader) throw new Error('점군 응답을 읽을 수 없습니다.');
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    signal?.throwIfAborted();
    if (!response.ok || response.redirected) throw new Error('점군 자료 요청에 실패했습니다.');
    const header = response.headers.get('content-length');
    const declared = header === null ? null : Number(header);
    // Fetch decodes gzip/br; Content-Length may still describe the wire bytes.
    const coding = (response.headers.get('content-encoding') || 'identity').trim().toLowerCase();
    const identity = coding === 'identity';
    const wireLimit = identity ? limit : limit + 64 * 1024;
    if (header !== null && (!/^[0-9]+$/.test(header) || !Number.isSafeInteger(declared) ||
        declared > wireLimit || (identity && exact && declared !== limit)))
      throw new Error('점군 응답의 선언된 크기가 올바르지 않습니다.');
    // Keep the decoded cap and exact XYZ size independent of HTTP transfer encoding.
    const expected = exact ? limit : (identity ? declared : null);
    const bytes = new Uint8Array(expected ?? limit);
    let length = 0;
    while (true) {
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      if (!(value instanceof Uint8Array) || value.byteLength > bytes.length - length)
        throw new Error('점군 응답이 허용 크기를 초과했습니다.');
      bytes.set(value, length);
      length += value.byteLength;
    }
    if (expected !== null && length !== expected) throw new Error('점군 응답의 실제 크기가 다릅니다.');
    return bytes.subarray(0, length);
  } catch (error) {
    cancel();
    throw error;
  } finally {
    signal?.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

function selectRow(index, id, sceneId, annotation) {
  if (index?.version !== 1 || index.encoding !== 'xyz-f32le' || index.scene !== sceneId ||
      index.annotation_sha256 !== annotation || !Array.isArray(index.frames) ||
      !index.frames.length || index.frames.length > 40)
    throw new Error('점군 목록의 형식·장면·주석 지문이 일치하지 않습니다.');
  const ids = new Set();
  let selected;
  for (const row of index.frames) {
    if (!isTimestamp(row?.timestamp_ns) || ids.has(row.timestamp_ns) ||
        !isHash(row.source_sha256) || !isHash(row.sha256) || !isCount(row.point_count) ||
        row.byte_count !== row.point_count * 12)
      throw new Error('점군 목록의 시각·지문·크기가 올바르지 않습니다.');
    ids.add(row.timestamp_ns);
    if (row.timestamp_ns === id) selected = row;
  }
  return selected;
}

export async function loadFocusFrame(fetcher, frame, scene, signal) {
  signal?.throwIfAborted();
  const { timestamp_ns: id, scene: sceneId, source_sha256: source, point_count: count } = frame ?? {};
  const annotation = scene?.annotation_sha256;
  if (!isTimestamp(id) || scene?.timestamp_ns !== id || typeof sceneId !== 'string' || !sceneId.trim() ||
      !isCount(count) || !isHash(source) || scene.source_sha256 !== source || !isHash(annotation))
    throw new Error('현재 프레임의 시각·장면·점 수·원본 지문이 올바르지 않습니다.');
  const init = { method: 'GET', redirect: 'error', cache: 'no-store', signal };
  const indexBytes = await readBounded(await fetcher(`${ROOT}index.json`, init), MAX_INDEX_BYTES, false, signal);
  const index = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(indexBytes));
  const row = selectRow(index, id, sceneId, annotation);
  if (row?.source_sha256 !== source || row.point_count !== count)
    throw new Error('선택 프레임의 원본 지문 또는 점 수가 점군 목록과 다릅니다.');
  signal?.throwIfAborted();
  const response = await fetcher(`${ROOT}${id}.xyz`, init);
  const bytes = await readBounded(response, row.byte_count, true, signal);
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('점군 SHA-256 지문을 검증할 수 없습니다.');
  const digest = new Uint8Array(await subtle.digest('SHA-256', bytes));
  signal?.throwIfAborted();
  const sha = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
  if (sha !== row.sha256) throw new Error('점군 바이트의 SHA-256 지문이 다릅니다.');

  // Decode the same verified bytes; Float32Array(buffer) would assume host endianness.
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const xyz = new Float32Array(count * 3);
  for (let i = 0; i < xyz.length; i++) {
    const value = view.getFloat32(i * 4, true);
    if (!Number.isFinite(value)) throw new Error('점군에 유한하지 않은 좌표가 있습니다.');
    xyz[i] = value;
  }
  return xyz;
}

const within = (x, y, z, half) =>
  Math.abs(x) <= half[0] && Math.abs(y) <= half[1] && Math.abs(z) <= half[2];
const dot = (axis, x, y, z) => axis[0]*x + axis[1]*y + axis[2]*z;
const finite3 = (x, y, z) => Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z);

export function cropFocusPoints(xyz, box) {
  if (!(xyz instanceof Float32Array) || xyz.length % 3 !== 0 || xyz.length > MAX_POINTS * 3)
    throw new Error('점군은 순서가 보존된 Float32 XYZ 행이어야 합니다.');
  const { tx_m: cx, ty_m: cy, tz_m: cz, qw: w, qx: x, qy: y, qz: z } = box ?? {};
  const dimensions = [box?.length_m, box?.width_m, box?.height_m];
  if (typeof box?.track_uuid !== 'string' || !box.track_uuid.trim() || !finite3(cx, cy, cz) ||
      !dimensions.every(v => Number.isFinite(v) && v > 0) || ![w, x, y, z].every(Number.isFinite))
    throw new Error('원본 상자의 ID·중심·크기·회전이 올바르지 않습니다.');
  const norm2 = w*w + x*x + y*y + z*z;
  if (Math.abs(Math.sqrt(norm2) - 1) > 1e-3) throw new Error('원본 상자의 회전이 올바르지 않습니다.');
  const half = dimensions.map(v => v / 2);
  const margin = Math.max(0.35, Math.min(1, Math.max(...half) * 0.25));
  const outer = half.map(h => h + margin);

  // Columns of the local-to-world rotation: dot with each to apply Rᵀ (world − center).
  const s = 2 / norm2; // normalize publisher rounding without modifying its quaternion
  const axisX = [1 - s*(y*y + z*z), s*(x*y + w*z), s*(x*z - w*y)];
  const axisY = [s*(x*y - w*z), 1 - s*(x*x + z*z), s*(y*z + w*x)];
  const axisZ = [s*(x*z + w*y), s*(y*z - w*x), 1 - s*(x*x + y*y)];
  function visitExpanded(wx, wy, wz, onHit) {
    const dx = wx - cx, dy = wy - cy, dz = wz - cz;
    const lx = dot(axisX, dx, dy, dz), ly = dot(axisY, dx, dy, dz), lz = dot(axisZ, dx, dy, dz);
    if (!within(lx, ly, lz, outer)) return false;
    onHit?.(wx, wy, wz, lx, ly, lz);
    return true;
  }

  const points = [];
  let insideCount = 0;
  function collect(wx, wy, wz, lx, ly, lz) {
    const inside = within(lx, ly, lz, half);
    if (inside) insideCount++;
    points.push([wx, wy, wz, lx, ly, lz, inside]);
  }
  for (let i = 0; i < xyz.length; i += 3) {
    const wx = xyz[i], wy = xyz[i+1], wz = xyz[i+2];
    if (!finite3(wx, wy, wz)) throw new Error('점군에 유한하지 않은 좌표가 있습니다.');
    visitExpanded(wx, wy, wz, collect);
  }
  return { points, insideCount, shellCount: points.length - insideCount, half, margin,
    containsWorld: (wx, wy, wz) => finite3(wx, wy, wz) && visitExpanded(wx, wy, wz) };
}
