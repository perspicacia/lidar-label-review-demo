// Validate the read-only AV2 publisher-cuboid photo projection before drawing it.
const SHA = /^[0-9a-f]{64}$/;

export function validateProjectionIndex(index, frames, photosByFrame, currentScene) {
  if (index?.format_version !== 1 || index.dataset !== 'Argoverse 2 Sensor' ||
      index.camera !== 'ring_front_center' || index.license_id !== 'CC-BY-NC-SA-4.0' ||
      index.width_px !== 1550 || index.height_px !== 2048 ||
      !Array.isArray(index.frames) || !Array.isArray(frames) ||
      index.frames.length !== frames.length || !(photosByFrame instanceof Map))
    throw new Error('카메라 투영 자료의 형식·장면을 확인할 수 없습니다.');
  if (!index.calibration_sha256 ||
      ['extrinsics', 'intrinsics', 'ego_poses'].some(name => !SHA.test(index.calibration_sha256[name])))
    throw new Error('카메라 보정값의 지문을 확인할 수 없습니다.');
  const currentIds = new Set(currentScene?.publisher_boxes?.map(box => box.track_uuid) ?? []);
  for (let n = 0; n < frames.length; n += 1) {
    const source = frames[n], entry = index.frames[n];
    const photo = photosByFrame.get(source.timestamp_ns);
    if (!entry || !photo || source.scene !== index.scene ||
        entry.lidar_timestamp_ns !== source.timestamp_ns ||
        entry.source_sha256 !== source.source_sha256 ||
        (currentScene?.timestamp_ns === source.timestamp_ns &&
          (entry.annotation_sha256 !== currentScene.annotation_sha256 ||
           entry.source_sha256 !== currentScene.source_sha256)))
      throw new Error('카메라 투영 자료의 원본·주석 지문이 다릅니다.');
    if (entry.camera_timestamp_ns !== photo.camera_timestamp_ns ||
        entry.image_sha256 !== photo.sha256 || entry.delta_ns !== photo.delta_ns)
      throw new Error('카메라 투영 자료의 사진 지문 또는 시각이 다릅니다.');
    if (entry.status !== (photo.synchronized ? 'projected' : 'out_of_sync') ||
        !entry.boxes || Array.isArray(entry.boxes) || typeof entry.boxes !== 'object' ||
        (!photo.synchronized && Object.keys(entry.boxes).length))
      throw new Error('사진 동기화 범위 밖에서는 상자를 투영할 수 없습니다.');
    if (Object.keys(entry.boxes).length > source.matching_box_count)
      throw new Error('투영 상자 개수가 원본보다 많습니다.');
    for (const [id, segments] of Object.entries(entry.boxes)) {
      if (!id || id.length > 100 ||
          (currentScene?.timestamp_ns === source.timestamp_ns && !currentIds.has(id)))
        throw new Error('투영 상자 ID가 원본에 없습니다.');
      if (!Array.isArray(segments) || !segments.length || segments.length > 12)
        throw new Error('카메라 투영 선분을 확인할 수 없습니다.');
      for (const segment of segments) {
        if (!Array.isArray(segment) || segment.length !== 4 || segment.some((v, i) =>
          typeof v !== 'number' || !Number.isFinite(v) || v < 0 ||
          v > (i % 2 === 0 ? index.width_px - 1 : index.height_px - 1)))
          throw new Error('카메라 투영 화소 좌표가 올바르지 않습니다.');
      }
    }
  }
  return index;
}

export function segmentsForBox(index, frameId, boxId) {
  const frame = index?.frames?.find(item => item.lidar_timestamp_ns === frameId);
  return frame?.status === 'projected' ? frame.boxes?.[boxId] ?? null : null;
}
