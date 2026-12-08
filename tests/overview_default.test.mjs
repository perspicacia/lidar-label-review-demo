import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const docs = new URL('../docs/', import.meta.url);
const read = path => readFile(new URL(path, docs), 'utf8');

for (const path of ['index.html', 'web/navy/index.html']) {
  test(`${path}: announce whole-scene view even before scripts load`, async () => {
    const html = await read(path);
    const pressed = id => html.match(new RegExp(`<button\\b[^>]*\\bid="${id}"[^>]*>`))?.[0]
      .match(/\baria-pressed="([^"]*)"/)?.[1];
    assert.equal(pressed('show-overview'), 'true', '전체 보기 must be the initial pressed control');
    assert.equal(pressed('focus-selected'), 'false', 'selecting a record is not a camera command');
  });
}

test('both HTML entries use the same version as the boot module they import', async () => {
  const version = (text, name) => text.match(new RegExp(`/${name}\\.mjs\\?v=(public\\d+)`))?.[1];
  const versionedApp = version(await read('web/navy/pages_entry.mjs'), 'app');
  assert.ok(versionedApp, 'version the nested app import so returning visitors get the camera change');
  for (const path of ['index.html', 'web/navy/index.html']) {
    assert.equal(version(await read(path), 'pages_entry'), versionedApp);
  }
});
