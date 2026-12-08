// Real-browser regression. Pass a page with goto/evaluate/click/waitForFunction
// methods and a public or locally served Pages URL. It does not save judgments.
export async function checkOpeningView(page, url, expectedTrack = null) {
  await page.goto('about:blank'); // A different hash alone is not a cold start.
  await page.goto(url);
  await page.waitForFunction(() => document.querySelector('#object-views')?.dataset.state === 'ready'
    && document.querySelector('#box-list [aria-current="true"]') && !document.getElementById('show-overview').disabled,
    undefined, {timeout: 40000});

  async function inspect() {
    return page.evaluate(async () => {
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      const el = id => document.getElementById(id);
      const c = el('cloud');
      // Live getImageData calls can change the renderer's GPU/CPU raster path.
      // Compare lossless snapshots without the partly covered outermost CSS pixels.
      const image = await createImageBitmap(await new Promise(resolve => c.toBlob(resolve)));
      const w = image.width - 2, h = image.height - 2;
      const ctx = new OffscreenCanvas(w, h).getContext('2d', {willReadFrequently: true});
      ctx.drawImage(image, 1, 1, w, h, 0, 0, w, h);
      image.close();
      const pixels = ctx.getImageData(0, 0, w, h).data;
      const digest = await crypto.subtle.digest('SHA-256', pixels);
      return {
        overview: el('show-overview').getAttribute('aria-pressed'), focus: el('focus-selected').getAttribute('aria-pressed'),
        evidence: el('canvas-density').textContent, frame: el('frame-picker').selectedIndex,
        track: document.querySelector('#box-list [aria-current="true"]').dataset.id,
        pixels: Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join(''),
      };
    });
  }
  const initial = await inspect();
  if (initial.overview !== 'true' || initial.focus !== 'false' || initial.evidence !== '장면 배경 · 일부 점')
    throw new Error(`Opening camera is not the scene overview (${initial.overview}, ${initial.focus}, ${initial.evidence})`);
  if (expectedTrack && initial.track !== expectedTrack) throw new Error('Linked selection changed');
  await page.click('#focus-selected');
  const focused = await inspect();
  if (focused.overview !== 'false' || focused.focus !== 'true' || focused.evidence !== '선택 주변 · 원본 점'
      || focused.pixels === initial.pixels) throw new Error('Manual focus did not change the rendered view');
  await page.click('#show-overview');
  const restored = await inspect();
  if (restored.overview !== 'true' || restored.focus !== 'false' || restored.evidence !== initial.evidence
      || restored.pixels !== initial.pixels) throw new Error('Opening pixels do not match explicit whole-scene framing');
  if ([focused, restored].some(s => s.frame !== initial.frame || s.track !== initial.track))
    throw new Error('Changing the view changed the review target');
  return {frame: initial.frame, track: initial.track, overviewPixels: initial.pixels, focusedPixels: focused.pixels};
}
