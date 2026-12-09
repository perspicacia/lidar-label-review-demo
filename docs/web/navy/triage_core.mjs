import {geometryEvidence} from './geometry_evidence.mjs?v=public24';

export function pointRenderPlan(sourceCount, deliveredCount) {
  const stride = Math.max(1, Math.ceil(deliveredCount / 90000));
  const shown = Math.ceil(deliveredCount / stride);
  const format = count => Number(count).toLocaleString('ko-KR');
  return { stride, shown, label: `원본 ${format(sourceCount)}개 중 화면 ${format(shown)}개 표시${
    sourceCount > shown ? ' · 일부 점만 미리 보기' : ''}` };
}

export function sourceBadgeText(licenseId, synthetic = false) {
  if (synthetic) return '합성 자료 · 실제 AV2 아님';
  return /^CC[\s-]BY-NC-SA\b/i.test(String(licenseId ?? ''))
    ? '© Argo AI · 비상업' : '© Argo AI · 이용 조건 확인';
}

export function pickBoxAt(x, y, pointerType, edges, faces) {
  const threshold = pointerType === 'touch' ? 22 : 10;
  const nearestEdge = edges.map(edge => {
    const dx = edge.b.x - edge.a.x, dy = edge.b.y - edge.a.y;
    const t = Math.max(0, Math.min(1, ((x - edge.a.x) * dx + (y - edge.a.y) * dy) /
      (dx * dx + dy * dy || 1)));
    return { id: edge.id, distance: Math.hypot(x - edge.a.x - t * dx, y - edge.a.y - t * dy) };
  }).sort((a, b) => a.distance - b.distance)[0];
  if (nearestEdge && nearestEdge.distance < threshold) return nearestEdge.id;
  const contains = polygon => {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[i], b = polygon[j];
      if ((a.y > y) !== (b.y > y) &&
          x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  };
  return faces.filter(face => face.polygon.length >= 3 && contains(face.polygon))
    .sort((a, b) => a.depth - b.depth)[0]?.id ?? null;
}

const ZOOM_IN_FACTOR = .88;
export function zoomDistance(distance, factor) {
  if (!Number.isFinite(distance) || distance <= 0 || !Number.isFinite(factor) || factor <= 0 || factor === 1) return distance;
  // A fitted wide scene can initially lie beyond the manual range. Never move
  // *towards* it when the reviewer presses minus (or away when pressing plus).
  return factor < 1 ? Math.min(distance, Math.max(2, distance * factor))
                    : Math.max(distance, Math.min(500, distance * factor));
}

export function cameraShortcut({ key, code, shiftKey = false, mode = 'pan' }) {
  const lower = String(key ?? '').toLowerCase();
  if (lower === 'm' || code === 'KeyM') return { kind: 'mode', mode: 'pan' };
  if (lower === 'r' || code === 'KeyR') return { kind: 'mode', mode: 'orbit' };
  if (lower === 'f' || code === 'KeyF') return { kind: 'focus' };
  if (lower === 'o' || code === 'KeyO') return { kind: 'overview' };
  if (lower === '+' || lower === '=' || code === 'NumpadAdd') return { kind: 'zoom', factor: ZOOM_IN_FACTOR };
  if (lower === '-' || lower === '_' || code === 'NumpadSubtract') return { kind: 'zoom', factor: 1 / ZOOM_IN_FACTOR };
  const direction = lower.startsWith('arrow') ? lower.slice(5) :
    ({ KeyW: 'up', KeyA: 'left', KeyS: 'down', KeyD: 'right' })[code] ||
    ({ w: 'up', a: 'left', s: 'down', d: 'right' })[lower];
  if (!['up', 'left', 'down', 'right'].includes(direction)) return null;
  return { kind: 'move', dx: direction === 'right' ? 26 : direction === 'left' ? -26 : 0,
    dy: direction === 'down' ? 26 : direction === 'up' ? -26 : 0,
    mode: shiftKey ? (mode === 'pan' ? 'orbit' : 'pan') : mode };
}

// A triage color is a review priority, never a person's verdict.
export const TRIAGE = Object.freeze({
  red: { label: '빨강 · 판단 근거 부족', approved: false, order: 0 },
  orange: { label: '주황 · 확인 필요', approved: false, order: 1 },
  blue: { label: '초록 · 맞을 가능성 높음 (AI 제안)', approved: false, order: 2 },
});

const geometryLabels = {position:'위치', length:'길이', width:'너비', height:'높이'};

function geometryReason(box, scene) {
  // A track and a model ID can each recur in other frames. No verified pair, no axis claim.
  const frame = typeof scene?.timestamp_ns === 'string' && Object.hasOwn(geometryEvidence.frames, scene.timestamp_ns)
    ? geometryEvidence.frames[scene.timestamp_ns] : null;
  const row = frame?.boxes?.[box.track_uuid];
  if (scene?.model_snapshot_sha256 !== geometryEvidence.snapshot ||
      scene.annotation_sha256 !== geometryEvidence.annotation || frame?.source !== scene.source_sha256 ||
      !Array.isArray(scene.publisher_boxes) || !scene.publisher_boxes.includes(box) ||
      !Array.isArray(row) || row[0] !== box.triage.model_id || row[1] !== box.category ||
      row[1] !== box.triage.model_class) {
    return '기존 상자와 AI의 예상이 달라요. 실제 점을 보고 기존 상자를 확인해 주세요.';
  }
  const names = row[2].map(field => geometryLabels[field]);
  if (names.length === 1) {
    const name = names[0];
    return `기존 상자의 ${name}가 AI가 예상한 ${name}와 달라요. 실제 점을 보고 ${name}를 확인해 주세요.`;
  }
  const joined = names.slice(0,-1).join('·') + '와 ' + names.at(-1);
  return `AI가 예상한 ${joined}가 기존 상자와 달라요. 실제 점을 보고 확인해 주세요.`;
}

export function displayTriageReason(box, scene) {
  const t=box?.triage;
  if(t?.level==='blue') return 'AI 결과와 기존 라벨이 비슷합니다. 자동 승인된 것은 아닙니다.';
  if(t?.level==='red' && Number.isInteger(box?.num_interior_pts))return `상자 안에 찍힌 점이 ${box.num_interior_pts}개라 모양을 판단하기 어려워요.`;
  if(t?.level==='orange'){
    if(t.model_class && t.model_class!==box.category)return 'AI와 원본의 분류 이름이 달라요. 같은 종류인지 확인하세요.';
    if(t.reason?.includes('모델 짝이 없'))return 'AI가 이 위치에서 비교할 상자를 찾지 못했어요.';
    if(t.reason?.includes('중심(>1m)'))return geometryReason(box, scene);
    if(t.reason?.includes('(<10)'))return '상자 안의 점이 적어요. 바로 바깥의 점도 같이 보세요.';
    if(t.reason?.includes('스냅샷 검증 실패'))return 'AI 비교 자료를 확인하지 못했어요. 원본을 직접 살펴보세요.';
  }
  return t?.reason || '사람의 확인이 필요합니다.';
}

export function publisherClassLabel(box) {
  return typeof box?.category === 'string' && box.category ? box.category : 'UNKNOWN';
}

export function orderedBoxes(boxes) {
  const volume = box => (box.length_m || 0) * (box.width_m || 0) * (box.height_m || 0);
  return [...boxes].sort((a, b) => {
    const priority = (TRIAGE[a.triage?.level]?.order ?? 3) - (TRIAGE[b.triage?.level]?.order ?? 3);
    return priority || (a.triage?.level === 'red' ? volume(b) - volume(a) : 0);
  });
}

export function visibleBoxes(boxes, filter = 'attention') {
  return orderedBoxes(boxes).filter(box => filter === 'all' ||
    (filter === 'attention' ? box.triage?.level !== 'blue' :
      ['red', 'orange', 'blue'].includes(filter) && box.triage?.level === filter));
}

export function nextBoxId(boxes, filter, currentId, excludedIds = new Set()) {
  const list = visibleBoxes(boxes, filter);
  const start = list.findIndex(box => box.track_uuid === currentId) + 1;
  return list.slice(start).find(box => !excludedIds.has(box.track_uuid))?.track_uuid ?? null;
}

// The caller supplies the current frame's *filtered* order. A pending exclusion
// is hidden, not saved; skip it as a navigation target without changing the count.
export function nextUnreviewed(list, currentId, savedMarks, hidden = new Set()) {
  const start = list.findIndex(box => box.track_uuid === currentId);
  for (let step = 1; step <= list.length; step++) {
    const id = list[(start + step) % list.length].track_uuid;
    if (id !== currentId && !savedMarks.has(id) && !hidden.has(id)) return id;
  }
  return null;
}

export function nextFrameIndex(frames, currentIndex, filter) {
  for (let index = currentIndex + 1; index < frames.length; index++) {
    const frame = frames[index];
    if (frame.review_status === 'conflict') continue;
    const counts = frame.triage_counts || {};
    const candidates = ['red', 'orange', 'blue'].includes(filter) ? counts[filter] || 0 :
      filter === 'attention' ? (counts.red || 0) + (counts.orange || 0) :
      filter === 'all' ? (counts.red || 0) + (counts.orange || 0) + (counts.blue || 0) : 0;
    if (candidates > 0) return index;
  }
  return null;
}

export function createSession(frame, scene, review = null) {
  if (!frame || !scene || scene.timestamp_ns !== frame.timestamp_ns ||
      scene.source_sha256 !== frame.source_sha256 || !scene.annotation_sha256 ||
      !scene.model_snapshot_sha256 || !Array.isArray(scene.publisher_boxes)) {
    throw new Error('프레임의 원본 지문 또는 주석을 확인할 수 없습니다.');
  }
  const baselineIds = new Set(scene.publisher_boxes.map(box => box.track_uuid));
  if (baselineIds.size !== scene.publisher_boxes.length) throw new Error('원본 상자 ID가 중복되었습니다.');
  const record = review ?? {
    frame: frame.timestamp_ns, revision: 0,
    source_sha256: scene.source_sha256, annotation_sha256: scene.annotation_sha256,
    model_snapshot_sha256: scene.model_snapshot_sha256,
    status: 'draft', human_approved: false, decisions: [],
  };
  if (record.frame !== frame.timestamp_ns || record.source_sha256 !== scene.source_sha256)
    throw new Error('저장된 검수본의 프레임 또는 원본 지문이 다릅니다.');
  if (record.annotation_sha256 !== scene.annotation_sha256) throw new Error('주석 지문이 달라 저장할 수 없습니다.');
  if (record.model_snapshot_sha256 !== scene.model_snapshot_sha256) throw new Error('모델 지문이 달라 저장할 수 없습니다.');
  if (record.status !== 'draft' || record.human_approved !== false ||
      !Number.isSafeInteger(record.revision) || record.revision < 0 || !Array.isArray(record.decisions))
    throw new Error('승인되지 않은 검수 초안만 열 수 있습니다.');
  const ids = new Set();
  for (const decision of record.decisions) {
    if (!baselineIds.has(decision?.id) || ids.has(decision.id)) throw new Error('검수 상자 ID가 맞지 않습니다.');
    if (!SAVED_MARKS.has(decision.verdict)) throw new Error('저장된 사람 판정을 확인할 수 없습니다.');
    ids.add(decision.id);
  }
  if(record.legacy_tab_only_ids!==undefined && (!Array.isArray(record.legacy_tab_only_ids) ||
    new Set(record.legacy_tab_only_ids).size!==record.legacy_tab_only_ids.length || record.legacy_tab_only_ids.some(id=>!ids.has(id))))
    throw new Error('이전 입력의 상자를 확인할 수 없습니다.');
  return { frame, scene, review: structuredClone(record) };
}

// Only a confirmed same-tab PUT + GET may advance the base of still-unsaved drafts.
export function rebaseVerifiedDraftBases(localDrafts, localBases, session, previousRevision) {
  if (session.lockReason || session.review.revision !== previousRevision + 1) return;
  const prefix = `${session.frame.timestamp_ns}/`;
  for (const [key, base] of localBases) {
    if (!key.startsWith(prefix) || !localDrafts.has(key) || base.revision !== previousRevision ||
        base.source !== session.scene.source_sha256 ||
        base.annotation !== session.scene.annotation_sha256 ||
        base.model !== session.scene.model_snapshot_sha256) continue;
    localBases.set(key, { revision: session.review.revision, source: session.scene.source_sha256,
      annotation: session.scene.annotation_sha256, model: session.scene.model_snapshot_sha256 });
  }
}

export function draftFor(session, id, localDrafts = null) {
  const box = session.scene.publisher_boxes.find(item => item.track_uuid === id);
  if (!box) throw new Error('원본 상자 ID가 맞지 않습니다.');
  const saved = session.review.decisions.find(item => item.id === id);
  return structuredClone(localDrafts?.get(`${session.frame.timestamp_ns}/${id}`) ?? saved ?? {
    id, verdict: null, category: box.category,
    center: [box.tx_m, box.ty_m, box.tz_m],
    size: [box.length_m, box.width_m, box.height_m],
    quaternion: [box.qw, box.qx, box.qy, box.qz], note: '',
  });
}

// Review progress is derived from the last verified frame record, never a visit or AI color.
const SAVED_MARKS = new Map([
  ['confirm', Object.freeze({symbol:'check', label:'검수함 · 확인'})],
  ['correct', Object.freeze({symbol:'check', label:'검수함 · 수정'})],
  ['hold', Object.freeze({symbol:'hold', label:'판단 보류'})],
  ['exclude', Object.freeze({symbol:null, label:'제외 · 저장됨'})],
]);
export function savedReviewMarks(frame, review) {
  const marks = new Map();
  if (!review || review.frame !== frame) return marks;
  const old=new Set(review.legacy_tab_only_ids??[]);
  for (const d of review.decisions) if (!old.has(d.id) && SAVED_MARKS.has(d.verdict)) marks.set(d.id, SAVED_MARKS.get(d.verdict));
  return marks;
}

export function humanDecisionStatus(decision, dirty = false) {
  if (dirty) return decision?.verdict === 'exclude' ? '상자 제외 · 저장 전' : '저장 전 변경';
  if (decision?.verdict === 'exclude') return '상자 제외 기록됨';
  if (decision?.verdict === 'hold') return '판단 보류 · 저장됨';
  return SAVED_MARKS.get(decision?.verdict)?.label ?? '미검수';
}

// Kept for older open workbench clients; new views use excludedFrameIds for all pending drafts.
export function boxExcluded(review, boxId, selectedDraft = null, dirty = false) {
  if (dirty && selectedDraft?.id === boxId) return selectedDraft.verdict === 'exclude';
  return review?.decisions?.find(item => item.id === boxId)?.verdict === 'exclude';
}

// Workbench visibility is frame-local. A track can legitimately reappear in the next frame.
export function excludedFrameIds(review, drafts = new Map()) {
  const hidden = new Set((review?.decisions ?? []).filter(d => d.verdict === 'exclude').map(d => d.id));
  for (const [key, draft] of drafts) {
    if (!review || key !== `${review.frame}/${draft.id}`) continue;
    if (draft.verdict === 'exclude') hidden.add(draft.id); else hidden.delete(draft.id);
  }
  return hidden;
}

// Official AV2 Sensor IDs; Korean names are UI aids, not inferred classifications.
export const CATEGORIES = [
  ['REGULAR_VEHICLE', '일반 차량'], ['PEDESTRIAN', '보행자'], ['BOLLARD', '볼라드'],
  ['CONSTRUCTION_CONE', '공사 콘'], ['CONSTRUCTION_BARREL', '공사 배럴'],
  ['STOP_SIGN', '정지 표지'], ['BICYCLE', '자전거'], ['LARGE_VEHICLE', '대형 차량'],
  ['WHEELED_DEVICE', '바퀴 달린 이동 기구'], ['BUS', '버스'], ['BOX_TRUCK', '탑차'],
  ['SIGN', '도로 표지'], ['TRUCK', '트럭'], ['MOTORCYCLE', '오토바이'],
  ['BICYCLIST', '자전거 탑승자'], ['VEHICULAR_TRAILER', '차량 트레일러'],
  ['TRUCK_CAB', '트럭 운전석'], ['MOTORCYCLIST', '오토바이 탑승자'], ['DOG', '개'],
  ['SCHOOL_BUS', '통학 버스'], ['WHEELED_RIDER', '바퀴 기구 탑승자'], ['STROLLER', '유모차'],
  ['ARTICULATED_BUS', '굴절 버스'], ['MESSAGE_BOARD_TRAILER', '전광판 트레일러'],
  ['MOBILE_PEDESTRIAN_CROSSING_SIGN', '이동식 보행자 횡단 표지'],
  ['WHEELCHAIR', '휠체어'], ['RAILED_VEHICLE', '철도 차량'],
  ['OFFICIAL_SIGNALER', '교통 통제 요원'], ['TRAFFIC_LIGHT_TRAILER', '이동식 신호등 트레일러'],
  ['ANIMAL', '동물'],
];
const OFFICIAL_IDS = new Set(CATEGORIES.map(([id]) => id));
const arraysEqual = (a, b) => Array.isArray(a) && Array.isArray(b) &&
  a.length === b.length && a.every((value, index) => value === b[index]);

// A selected person's correction never mutates the publisher box or its quaternion.
export function humanProposal(box, draft) {
  if (!box || !draft || draft.verdict === 'exclude') return null;
  const originalCenter = [box.tx_m, box.ty_m, box.tz_m];
  const originalSize = [box.length_m, box.width_m, box.height_m];
  const originalRotation = [box.qw, box.qx, box.qy, box.qz];
  const geometryChanged = !arraysEqual(draft.center, originalCenter) ||
    !arraysEqual(draft.size, originalSize) || !arraysEqual(draft.quaternion, originalRotation);
  if (!geometryChanged && draft.category === box.category) return null;
  const numeric = (values, count) => Array.isArray(values) && values.length === count &&
    values.every(n => typeof n === 'number' && Number.isFinite(n));
  const drawable = geometryChanged && numeric(draft.center, 3) && numeric(draft.size, 3) &&
    draft.size.every(n => n > 0) && numeric(draft.quaternion, 4) &&
    Math.abs(draft.quaternion.reduce((sum, n) => sum + n * n, 0) - 1) <= .01;
  return { geometryChanged, drawable, box: {
    category: draft.category,
    tx_m: draft.center[0], ty_m: draft.center[1], tz_m: draft.center[2],
    length_m: draft.size[0], width_m: draft.size[1], height_m: draft.size[2],
    qw: draft.quaternion[0], qx: draft.quaternion[1], qy: draft.quaternion[2], qz: draft.quaternion[3],
  } };
}


export function humanProposalSummary(box, draft, dirty) {
  if (!humanProposal(box, draft)) return '';
  const format = value => Number.isFinite(value) ? String(Number(value.toFixed(2))) : '입력 중';
  const fields = [];
  if (draft.category !== box.category)
    fields.push(`분류 ${CATEGORIES.find(([id]) => id === draft.category)?.[1] || draft.category}`);
  if (!arraysEqual(draft.center, [box.tx_m, box.ty_m, box.tz_m]))
    fields.push(`중심 ${draft.center.map(format).join(' / ')}m`);
  if (!arraysEqual(draft.size, [box.length_m, box.width_m, box.height_m]))
    fields.push(`크기 ${draft.size.map(format).join(' / ')}m`);
  if (!arraysEqual(draft.quaternion, [box.qw, box.qx, box.qy, box.qz]))
    fields.push('회전 조정');
  return `${dirty ? '저장 전' : '저장된'} 내 수정안 · ${fields.join(' · ')}`;
}

export function validateDecision(session, draft) {
  const box = session.scene.publisher_boxes.find(item => item.track_uuid === draft?.id);
  if (!box) throw new Error('원본 상자 ID가 맞지 않습니다.');
  if (!['confirm', 'correct', 'hold', 'exclude'].includes(draft.verdict)) throw new Error('사람의 판정을 선택하세요.');
  if (typeof draft.note !== 'string' || draft.note.length > 1000) throw new Error('메모는 1,000자 이내로 적어 주세요.');
  if (draft.verdict === 'exclude') {
    if (!draft.note.trim()) throw new Error('상자 제외 이유를 메모에 적어 주세요.');
    return { id: box.track_uuid, verdict: 'exclude', category: box.category,
      center: [box.tx_m, box.ty_m, box.tz_m],
      size: [box.length_m, box.width_m, box.height_m],
      quaternion: [box.qw, box.qx, box.qy, box.qz], note: draft.note };
  }
  if (!OFFICIAL_IDS.has(draft.category)) throw new Error('공식 분류를 선택하세요.');
  if (!Array.isArray(draft.center) || draft.center.length !== 3 ||
      draft.center.some(n => typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 1000))
    throw new Error('상자 중심 좌표가 올바르지 않습니다.');
  if (!Array.isArray(draft.size) || draft.size.length !== 3 ||
      draft.size.some(n => typeof n !== 'number' || !Number.isFinite(n) || n < 0.05 || n > 30))
    throw new Error('상자 크기가 올바르지 않습니다.');
  if (!Array.isArray(draft.quaternion) || draft.quaternion.length !== 4 ||
      draft.quaternion.some(n => typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 1) ||
      Math.abs(draft.quaternion.reduce((sum, n) => sum + n * n, 0) - 1) > 0.01)
    throw new Error('상자 회전값이 올바르지 않습니다.');
  if (draft.verdict === 'hold' && !draft.note.trim()) throw new Error('판단 보류 이유를 메모에 적어 주세요.');
  const original = { category: box.category, center: [box.tx_m, box.ty_m, box.tz_m],
    size: [box.length_m, box.width_m, box.height_m], quaternion: [box.qw, box.qx, box.qy, box.qz] };
  const changed = draft.category !== original.category ||
    !arraysEqual(draft.center, original.center) || !arraysEqual(draft.size, original.size) ||
    !arraysEqual(draft.quaternion, original.quaternion);
  if (draft.verdict === 'confirm' && changed) throw new Error('원본을 수정했다면 판정을 수정으로 바꿔 주세요.');
  if (draft.verdict === 'correct' && !changed) throw new Error('수정할 분류 또는 상자 값을 바꿔 주세요.');
  return { id: box.track_uuid, verdict: draft.verdict, category: draft.category,
    center: [...draft.center], size: [...draft.size], quaternion: [...draft.quaternion], note: draft.note };
}

export function sameDecision(a, b) {
  return a?.id === b.id && a.verdict === b.verdict && a.category === b.category &&
    a.note === b.note && arraysEqual(a.center, b.center) && arraysEqual(a.size, b.size) &&
    arraysEqual(a.quaternion, b.quaternion);
}

export async function saveAndVerify(session, draft, transport) {
  if (session.lockReason) throw new Error('저장이 잠겼습니다. 프레임을 새로고침해 주세요.');
  const decision = validateDecision(session, draft);
  const payload = { revision: session.review.revision,
    source_sha256: session.scene.source_sha256,
    annotation_sha256: session.scene.annotation_sha256,
    model_snapshot_sha256: session.scene.model_snapshot_sha256,
    decision };
  const expectedRevision = session.review.revision + 1;
  const previousDecisions = session.review.decisions.filter(item => item.id !== decision.id);
  const check = record => {
    const inspected = createSession(session.frame, session.scene, record);
    if (inspected.review.legacy_tab_only_ids?.includes(decision.id) || inspected.review.revision !== expectedRevision ||
        inspected.review.decisions.length !== previousDecisions.length + 1 ||
        !sameDecision(inspected.review.decisions.find(item => item.id === decision.id), decision) ||
        previousDecisions.some(item => !sameDecision(
          inspected.review.decisions.find(saved => saved.id === item.id), item)))
      throw new Error('저장 결과가 사람 판정 또는 개정 번호와 다릅니다.');
    return inspected.review;
  };
  try {
    const written = check(await transport.put(session.frame.timestamp_ns, payload));
    const record = check(await transport.get(session.frame.timestamp_ns));
    if (written.decisions.some(item => !sameDecision(
      record.decisions.find(saved => saved.id === item.id), item)))
      throw new Error('재조회한 검수 결과가 저장 응답과 다릅니다.');
    session.review = record;
    return record;
  } catch (error) {
    session.lockReason = error?.status === 409
      ? '다른 곳에서 검수본이 바뀌었습니다. 현재 입력은 유지하고 프레임을 새로고침해 주세요.'
      : '저장 결과를 확인할 수 없어 잠겼습니다. 현재 입력은 유지하고 프레임을 새로고침해 주세요.';
    throw error;
  }
}