import { CATEGORIES } from './triage_core.mjs?v=public14';

const NAMES = new Map(CATEGORIES);
const VERDICTS = new Set(['confirm', 'correct', 'hold', 'exclude']);

// This is a source inventory: every repeated box in a later frame counts again.
export function validateCategoryIndex(index, frames, annotationSha) {
  if (index?.format_version !== 1 || index.dataset !== 'Argoverse 2 Sensor' ||
      index.license_id !== 'CC-BY-NC-SA-4.0' ||
      index.annotation_sha256 !== annotationSha || !Array.isArray(index.frames) ||
      !Array.isArray(frames) || index.frames.length !== frames.length)
    throw new Error('원본 주석과 프레임 목록을 확인할 수 없습니다.');
  for (let i = 0; i < frames.length; i += 1) {
    const source = frames[i], item = index.frames[i];
    if (item?.timestamp_ns !== source.timestamp_ns || item.source_sha256 !== source.source_sha256 ||
        index.scene !== source.scene || !Array.isArray(item.boxes))
      throw new Error('객체 종류의 원본 프레임 지문이 다릅니다.');
    if (item.boxes.length !== source.matching_box_count)
      throw new Error('객체 종류의 원본 상자 개수가 다릅니다.');
    const ids = new Set();
    for (const box of item.boxes) {
      if (typeof box?.id !== 'string' || !box.id || box.id.length > 100 || ids.has(box.id))
        throw new Error('원본 상자 ID가 없거나 중복됩니다.');
      if (!NAMES.has(box.category)) throw new Error('알 수 없는 원본 분류가 있습니다.');
      ids.add(box.id);
    }
  }
  return index;
}

// The saved human layer is read-only here. Unreviewed boxes retain their source class.
export function summarizeCategories(index, reviewsByFrame, frameId = null, modelSha) {
  const frames = frameId === null ? index.frames : index.frames.filter(item => item.timestamp_ns === frameId);
  if (!frames.length) throw new Error('집계할 프레임이 없습니다.');
  const counts = new Map();
  let total = 0, recorded = 0, excluded = 0;
  for (const frame of frames) {
    const review = reviewsByFrame.get(frame.timestamp_ns);
    if (!review || !Array.isArray(review.decisions))
      throw new Error('사람 검수 기록을 확인할 수 없습니다.');
    if (review.frame !== frame.timestamp_ns || review.source_sha256 !== frame.source_sha256 ||
        review.annotation_sha256 !== index.annotation_sha256 ||
        review.model_snapshot_sha256 !== modelSha)
      throw new Error('사람 검수 기록과 원본 지문이 다릅니다.');
    const decisions = new Map();
    const originals = new Map(frame.boxes.map(box => [box.id, box]));
    for (const decision of review.decisions) {
      if (!originals.has(decision?.id) || decisions.has(decision.id))
        throw new Error('사람 검수 기록의 상자 ID가 올바르지 않습니다.');
      if (!VERDICTS.has(decision.verdict) || !NAMES.has(decision.category))
        throw new Error('사람 검수 기록의 판정 또는 분류가 올바르지 않습니다.');
      decisions.set(decision.id, decision);
    }
    for(const id of review.legacy_tab_only_ids??[]) {if(!decisions.delete(id))throw new Error('이전 입력의 상자를 확인할 수 없습니다.');}
    total += frame.boxes.length;
    recorded += decisions.size;
    for (const box of frame.boxes) {
      const decision = decisions.get(box.id);
      if (decision?.verdict === 'exclude') { excluded += 1; continue; }
      const code = decision?.verdict === 'correct' ? decision.category : box.category;
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
  }
  const kinds = [...counts].map(([code, count]) => ({ code, name: NAMES.get(code), count }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
  return { total, recorded, excluded, visible: total - excluded, kinds };
}
