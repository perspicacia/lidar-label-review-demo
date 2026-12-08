export function validateCameraManifest(index, frames) {
  if (index?.format_version !== 1 || index.dataset !== 'Argoverse 2 Sensor' ||
      index.camera !== 'ring_front_center' || index.license_id !== 'CC-BY-NC-SA-4.0' ||
      index.sync_threshold_ns !== 25_000_000 || index.reference_limit_ns !== 51_000_000 ||
      !Array.isArray(index.frames) || !Array.isArray(frames))
    throw new Error('카메라 자료 명세가 올바르지 않습니다.');
  const byFrame = new Map(index.frames.map(photo => [photo.lidar_timestamp_ns, photo]));
  if (byFrame.size !== frames.length || index.frames.length !== frames.length ||
      frames.some(frame => frame.scene !== index.scene || !byFrame.has(frame.timestamp_ns)))
    throw new Error('카메라와 점군의 프레임 짝이 다릅니다.');
  for (const photo of index.frames) {
    const id = photo.camera_timestamp_ns;
    if (typeof id !== 'string' || !/^\d{16,20}$/.test(id) ||
        !/^\d{16,20}$/.test(photo.lidar_timestamp_ns) ||
        !Number.isInteger(photo.delta_ns) || Math.abs(photo.delta_ns) > index.reference_limit_ns ||
        BigInt(id) - BigInt(photo.lidar_timestamp_ns) !== BigInt(photo.delta_ns))
      throw new Error('사진과 점군의 시각 짝이 다릅니다.');
    if (typeof photo.synchronized !== 'boolean' ||
        photo.synchronized !== (Math.abs(photo.delta_ns) <= index.sync_threshold_ns))
      throw new Error('사진의 동기화 표기가 올바르지 않습니다.');
    const name = `${id}.jpg`;
    if (photo.image_path !== `/web/cameras/${name}` ||
        photo.source_url !== `https://s3.amazonaws.com/argoverse/datasets/av2/sensor/train/${index.scene}/sensors/cameras/ring_front_center/${name}`)
      throw new Error('사진 경로와 출처가 일치하지 않습니다.');
    if (!Number.isInteger(photo.byte_count) || photo.byte_count < 1000 || photo.byte_count > 500_000 ||
        typeof photo.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(photo.sha256))
      throw new Error('사진 크기 또는 지문 명세가 올바르지 않습니다.');
  }
  return byFrame;
}

export function cameraStatus(photo) {
  const difference = (Math.abs(photo.delta_ns) / 1_000_000).toFixed(1);
  return photo.synchronized ? `동기화 · ${difference}ms 차이` :
    `참고 사진 · ${difference}ms 차이 (동기화 범위 밖)`;
}

export async function verifyCameraResponse(response, photo, subtle = globalThis.crypto?.subtle) {
  if (!response?.ok) throw new Error('사진 요청 실패: 원본을 불러올 수 없습니다.');
  const claimed = Number(response.headers?.get('content-length'));
  if (claimed && (claimed > 500_000 || claimed !== photo.byte_count))
    throw new Error('사진 크기가 명세와 다릅니다.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length !== photo.byte_count || bytes.length > 500_000)
    throw new Error('사진 크기가 명세와 다릅니다.');
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9)
    throw new Error('사진 형식이 JPEG가 아닙니다.');
  if (!subtle) throw new Error('사진 지문을 검증할 수 없습니다.');
  const digest = [...new Uint8Array(await subtle.digest('SHA-256', bytes))]
    .map(part => part.toString(16).padStart(2, '0')).join('');
  if (digest !== photo.sha256) throw new Error('사진 지문이 원본과 다릅니다.');
  return new Blob([bytes], { type: 'image/jpeg' });
}
