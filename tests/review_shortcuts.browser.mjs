// Run after openFaces() with a real, write-guarded page and the selected source frame ready.
import assert from 'node:assert/strict';

export async function readShortcuts(page) {
  return page.evaluate(() => {
    const el = id => document.getElementById(id);
    const rect = element => {
      const {left, top, right, bottom, width, height} = element.getBoundingClientRect();
      return {left, top, right, bottom, width, height};
    };
    const follows = (earlier, later) => Boolean(el(earlier).compareDocumentPosition(el(later)) & Node.DOCUMENT_POSITION_FOLLOWING);
    const mast = el('masthead'), width = document.documentElement.clientWidth;
    return {
      head: rect(mast), title: mast.querySelector('h1').textContent, navy: getComputedStyle(mast).backgroundColor,
      headAtTop: [1,width/2,width-2].every(x => mast.contains(document.elementFromPoint(x, 1))),
      frameControls: ['frame-prev','frame-picker','frame-next'].every(id => mast.contains(el(id))),
      row: rect(el('review-caption')), cloud: rect(el('cloud')), plots: rect(document.querySelector('.face-display')),
      inspector: rect(el('inspector')), list: rect(el('worklist')), buttons: ['open-worklist','guide-open'].map(id => rect(el(id))),
      inOrder: ['view-area','object-views','inspector'].every(id => follows(id,'review-caption')) && follows('review-caption','worklist'),
      width, scroll: scrollY, progress: el('progress').textContent,
      box: el('object-views').dataset.box, writes: locQA.writes, net: locQA.netWrites, errors: locQA.errors,
    };
  });
}

// Keep every ID; an older document can put the right controls in the wrong place.
export async function checkShortcutShellRecovery(page) {
  const result = await page.evaluate(async () => {
    const entry = document.querySelector('script[type=module]').src;
    const {currentShell} = await import(entry); // Already evaluated on this loaded page.
    const doc = document.cloneNode(true), start = location.origin + location.pathname + '?v=%2f&bare' + location.hash;
    const moves = [], loc = {href:start, replace(url){ moves.push(url); this.href = url; }};
    const intact = currentShell(doc, loc), ids = () => [...doc.querySelectorAll('[id]')].map(el => el.id).sort();
    const before = ids();
    doc.getElementById('masthead').append(doc.getElementById('review-caption'));
    const misplaced = currentShell(doc, loc), repeat = currentShell(doc, loc);
    return {intact, misplaced, repeat, sameIds: JSON.stringify(ids()) === JSON.stringify(before), moves,
      expected: start.replace('&bare', '&bare&scene_release=' + new URL(entry).searchParams.get('v')),
      hint: doc.getElementById('canvas-empty').textContent, guard:[locQA.writes,locQA.netWrites,locQA.errors]};
  });
  assert.ok(result.intact && result.sameIds);
  assert.equal(result.misplaced, false, 'reject a header shortcut row even with all IDs present');
  assert.equal(result.repeat, false);
  assert.deepEqual(result.moves, [result.expected]);
  assert.match(result.hint, /새로고침/);
  assert.deepEqual(result.guard, [[],[],[]]);
  return {sameIds: result.sameIds, recoveries: result.moves.length};
}

export function assertShortcutLayout(s) {
  assert.ok(s.inOrder, 'progress and shortcuts follow evidence and verdict in document order');
  assert.equal(s.scroll, 0);
  assert.equal(s.title, 'LiDAR 3D Label Review Assistant');
  assert.ok(s.frameControls && s.headAtTop, 'only the navy title and frame header occupies the top edge');
  assert.equal(s.navy, 'rgb(22, 44, 78)');
  assert.ok(s.head.top <= .6 && s.head.left <= .6 && s.head.right >= s.width-1);
  assert.ok(s.row.top+.8 >= Math.max(s.cloud.bottom,s.plots.bottom,s.inspector.bottom));
  assert.ok(Math.abs(s.list.top-s.row.bottom) <= 2, 'the worklist begins immediately after the shortcuts');
  for(const b of s.buttons) assert.ok(b.width >= 44 && b.height >= 44 && b.left >= 0 && b.right <= s.width+.6);
  assert.deepEqual([s.writes,s.net,s.errors],[[],[],[]]);
}

// Replay the native close-event ordering observed after Escape then a quick Tab.
// close() restores focus immediately, but its close event arrives in a later task.
export async function checkGuideFocusAfterClose(page) {
  await page.focus('#guide-open');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.getElementById('guide-dialog').open);
  const state = await page.evaluate(async () => {
    const guide = document.getElementById('guide-dialog');
    const closed = new Promise(resolve => guide.addEventListener('close', resolve, {once:true}));
    guide.close();
    const restored = document.activeElement.id;
    document.getElementById('worklist-toggle').focus({preventScroll:true});
    await closed;
    return {restored, after:document.activeElement.id, guard:[locQA.writes,locQA.netWrites,locQA.errors]};
  });
  assert.equal(state.restored, 'guide-open');
  assert.equal(state.after, 'worklist-toggle', 'a late close event must not take focus back from the list');
  assert.deepEqual(state.guard, [[],[],[]]);
  return state;
}

async function tapVisible(page, id) {
  const point = await page.evaluate(async id => {
    const button = document.getElementById(id);
    button.scrollIntoView({block: 'center'});
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const r = button.getBoundingClientRect(), x = r.left + r.width/2, y = r.top + r.height/2;
    return button.contains(document.elementFromPoint(x, y)) ? {x, y} : null;
  }, id);
  assert.ok(point, `tap must reach ${id} in the viewport`);
  await page.cdp('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[point]});
  await page.cdp('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
}

export async function exerciseShortcuts(page, {touch=false}={}) {
  const start = await readShortcuts(page);
  assertShortcutLayout(start);
  const active = () => page.evaluate(() => document.activeElement.id);
  await page.focus('#save-next'); // Do not activate a human verdict or move to another box.
  await page.keyboard.press('Tab');
  assert.equal(await active(), 'open-worklist');
  await page.keyboard.press('Tab');
  assert.equal(await active(), 'guide-open');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.getElementById('guide-dialog').open);
  await page.keyboard.press('Escape');
  assert.equal(await active(), 'guide-open');
  await page.keyboard.press('Tab');
  assert.equal(await active(), 'worklist-toggle');
  if(touch) {
    await page.cdp('Emulation.setTouchEmulationEnabled', {enabled:true,maxTouchPoints:2});
    try {
      await tapVisible(page,'guide-open');
      await page.waitForFunction(() => document.getElementById('guide-dialog').open);
      await tapVisible(page,'guide-close');
      await page.waitForFunction(() => !document.getElementById('guide-dialog').open);
      assert.equal(await active(), 'guide-open');
      await tapVisible(page,'open-worklist');
    } finally {
      await page.cdp('Emulation.setTouchEmulationEnabled', {enabled:false});
    }
  } else {
    await page.press('#open-worklist', 'Enter');
  }
  await page.waitForFunction(() => document.getElementById('worklist-toggle').getAttribute('aria-expanded') === 'true');
  const end = await readShortcuts(page);
  const list = await page.evaluate(() => ({fragment: location.hash, rows: document.querySelectorAll('#box-list [data-id]').length}));
  assert.equal(list.fragment, '#worklist-toggle');
  assert.ok(list.rows > 0);
  assert.equal(end.progress, start.progress);
  assert.equal(end.box, start.box);
  assert.deepEqual([end.writes,end.net,end.errors],[[],[],[]]);
  return {head: start.head, row: start.row, worklist: start.list, openedRows: list.rows, writes: end.writes};
}
