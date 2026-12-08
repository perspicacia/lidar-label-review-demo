// Pure review boundaries; browser controls and network live in app.mjs.
export function proposalToBoxes(proposal) {
  return proposal.boxes.map(box => ({
    id: box.id, category: 'UNKNOWN',
    center: [...box.center_xyz_m], size: [...box.size_lwh_m], yaw: box.yaw_rad,
  }));
}

export function initialEditor({ frame, scene, review, proposal }) {
  if (!scene || scene.timestamp_ns !== frame.timestamp_ns || scene.source_sha256 !== frame.source_sha256) {
    throw new Error('점군의 프레임 또는 원본 지문이 일치하지 않습니다.');
  }
  if (review && (review.frame !== frame.timestamp_ns || review.source_sha256 !== frame.source_sha256)) {
    throw new Error('저장된 검수본의 프레임 또는 원본 지문이 다릅니다.');
  }
  if (proposal && (proposal.source_sha256 !== frame.source_sha256 || proposal.origin !== 'geometry-only/v1' ||
      proposal.reference_used_for_proposal !== false)) {
    throw new Error('기하 후보의 원본·출처가 맞지 않습니다.');
  }
  return {
    boxes: review ? structuredClone(review.boxes) : proposal ? proposalToBoxes(proposal) : [],
    note: review?.note ?? '', revision: review?.revision ?? 0, status: review?.status ?? 'unreviewed',
    proposalSource: review ? 'existing' : 'current',
    proposalSha: review?.proposal_sha256 ?? proposal?.proposal_sha256 ?? null,
  };
}

export function reviewReady({ scene, reviewLoaded, editor }) {
  return Boolean(scene && reviewLoaded && editor?.proposalSha && Array.isArray(editor.boxes));
}

// This endpoint supplies category names only; it never classifies a frame or proposal.
export function classificationLabel(box, categories) {
  if (!box) return '선택한 상자 없음';
  if (box.category === 'UNKNOWN') return '미분류 (UNKNOWN)';
  const official = categories?.find(item => item.id === box.category);
  return official ? `${official.name_ko} (${box.category})` : `미등록 코드 (${box.category})`;
}

export function classificationSummary(boxes, categories) {
  const total = boxes?.length ?? 0;
  const classified = boxes?.filter(box =>
    box.category !== 'UNKNOWN' && categories?.some(item => item.id === box.category)).length ?? 0;
  return { classified, total, unclassified: total - classified };
}

export function canApprove({ scene, reviewLoaded, editor, categories, confirmed }) {
  return reviewReady({ scene, reviewLoaded, editor }) && Boolean(confirmed) &&
    Array.isArray(categories) && categories.length > 0 &&
    editor.boxes.every(box => box.category !== 'UNKNOWN' && categories.some(item => item.id === box.category));
}

export function reviewPayload({ frame, editor, status }) {
  return {
    revision: editor.revision, status, reviewed: status === 'approved',
    proposal_source: editor.proposalSource, source_sha256: frame.source_sha256,
    proposal_sha256: editor.proposalSha, boxes: structuredClone(editor.boxes), note: editor.note,
  };
}

export const LANES = ['quality', 'metadata', 'proposal'];

export function workProgress(run, ids) {
  const result = { ready: 0, total: ids.length * LANES.length, failed: 0, pending: 0, running: 0 };
  for (const id of ids) for (const lane of LANES) {
    const state = run?.frames?.[id]?.tasks?.[lane]?.state ?? 'pending';
    if (state === 'error') result.failed++;
    else if (state in result) result[state]++;
  }
  return result;
}

export function cameraBasis(camera) {
  const { target, yaw, elevation, distance } = camera;
  const ce = Math.cos(elevation), se = Math.sin(elevation), cy = Math.cos(yaw), sy = Math.sin(yaw);
  return {
    position: { x: target.x + distance * ce * cy, y: target.y + distance * ce * sy, z: target.z + distance * se },
    forward: [-ce * cy, -ce * sy, -se], right: [-sy, cy, 0], up: [-se * cy, -se * sy, ce],
  };
}

export function projectPoint(point, basis, width, height) {
  const d = [point.x - basis.position.x, point.y - basis.position.y, point.z - basis.position.z];
  const dot = vector => d[0] * vector[0] + d[1] * vector[1] + d[2] * vector[2];
  const depth = dot(basis.forward);
  if (depth < 0.25) return null;
  const focal = Math.min(width, height) * 1.12;
  return { x: width / 2 + dot(basis.right) * focal / depth,
    y: height / 2 - dot(basis.up) * focal / depth, depth };
}

export function moveCamera(camera, dx, dy, width, height, mode) {
  const moved = { ...camera, target: { ...camera.target } };
  if (mode === 'orbit') {
    moved.yaw -= dx * 0.006;
    moved.elevation = Math.max(-1.35, Math.min(1.35, moved.elevation + dy * 0.006));
  } else {
    const { right, up } = cameraBasis(camera);
    const scale = camera.distance / (Math.min(width, height) * 1.12);
    for (const [index, key] of ['x', 'y', 'z'].entries())
      moved.target[key] += (-right[index] * dx + up[index] * dy) * scale;
  }
  return moved;
}

export function boxCorners(box, publisher = false) {
  const center = publisher ? [box.tx_m, box.ty_m, box.tz_m] : box.center;
  const size = publisher ? [box.length_m, box.width_m, box.height_m] : box.size;
  const yaw = publisher ? 0 : box.yaw;
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  return [-1, 1].flatMap(z => [-1, 1].flatMap(y => [-1, 1].map(x => {
    const a = x * size[0] / 2, b = y * size[1] / 2, c = z * size[2] / 2;
    if (!publisher) return { x: center[0] + a * cos - b * sin, y: center[1] + a * sin + b * cos, z: center[2] + c };
    const { qw: w, qx: qx, qy: qy, qz: qz } = box;
    return {
      x: center[0] + (1 - 2 * (qy*qy + qz*qz))*a + 2*(qx*qy - w*qz)*b + 2*(qx*qz + w*qy)*c,
      y: center[1] + 2*(qx*qy + w*qz)*a + (1 - 2*(qx*qx + qz*qz))*b + 2*(qy*qz - w*qx)*c,
      z: center[2] + 2*(qx*qz - w*qy)*a + 2*(qy*qz + w*qx)*b + (1 - 2*(qx*qx + qy*qy))*c,
    };
  })));
}

export function validateReview(editor) {
  if (editor.note.length > 1000) return '메모는 1,000자 이내여야 합니다.';
  if (editor.boxes.length > 100) return '검수할 상자는 최대 100개입니다.';
  const ids = new Set();
  for (const box of editor.boxes) {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(box.id) || ids.has(box.id) || !/^[A-Z_]{2,40}$/.test(box.category))
      return '상자 ID 또는 클래스가 올바르지 않습니다.';
    ids.add(box.id);
    if (!Array.isArray(box.center) || box.center.length !== 3 || box.center.some(value => !Number.isFinite(value) || Math.abs(value) > 1000))
      return `${box.id} 중심 좌표가 올바르지 않습니다.`;
    if (!Array.isArray(box.size) || box.size.length !== 3 || box.size.some(value => !Number.isFinite(value) || value < 0.05 || value > 30))
      return `${box.id} 크기가 올바르지 않습니다.`;
    if (!Number.isFinite(box.yaw) || Math.abs(box.yaw) > Math.PI) return `${box.id} 회전값이 올바르지 않습니다.`;
  }
  return null;
}

export function removeBox(editor, id) {
  const index = editor.boxes.findIndex(box => box.id === id);
  if (index < 0) throw new Error('선택한 상자를 찾을 수 없습니다.');
  editor.boxes.splice(index, 1);
}

export function addManualBox(editor, center) {
  if (editor.boxes.length >= 100) throw new Error('상자는 최대 100개입니다.');
  if (!Array.isArray(center) || center.length !== 3 || center.some(value => !Number.isFinite(value)))
    throw new Error('수동 상자의 중심 좌표가 올바르지 않습니다.');
  const existing = new Set(editor.boxes.map(box => box.id));
  let index = 1;
  while (existing.has(`H${String(index).padStart(3, '0')}`)) index++;
  const box = { id: `H${String(index).padStart(3, '0')}`, category: 'UNKNOWN',
    center: [...center], size: [4, 2, 1.5], yaw: 0 };
  editor.boxes.push(box);
  return box;
}

export function visibleProposalBoxes(proposal, editor) {
  if (!proposal || !editor) return [];
  const active = new Set(editor.boxes.map(box => box.id));
  return proposal.boxes.filter(box => active.has(box.id));
}
