// All dimensions are border-box CSS pixels, in the actual point viewport (not the window).
export function clampInsetWidth(requested, viewport, card, thumb) {
  if (!Number.isFinite(requested) || ![viewport, card, thumb].every(r =>
    r && Number.isFinite(r.width) && r.width > 0 && Number.isFinite(r.height) && r.height > 0)) return null;
  const gap = 6; // The same dock gutter as #scene-photo and chooseInsetCorner.
  const chromeHeight = card.height - thumb.height, chromeWidth = card.width - thumb.width;
  const byHeight = (viewport.height - 2 * gap - chromeHeight) * (thumb.width / thumb.height) + chromeWidth;
  const max = Math.floor(Math.min((viewport.width - 2 * gap) / 2, byHeight));
  if (max <= 0) return null;
  // Keep two separate 44px header targets and a usable photo action at the native aspect ratio.
  return Math.min(max, Math.max(92, requested));
}

const covers = (r,p) => r && p && p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;
// Canvas-local rectangle. Don't strand choices below the fold when the visible strip can fit them.
function pinMenu(viewport, tools, screen, anchor, nameWidth) {
  const clamp = (n,lo,hi) => Math.max(lo,Math.min(n,hi));
  const {width:w,height:h} = tools, maxX = Math.max(0,viewport.width-w), maxY = Math.max(0,viewport.height-h);
  const first = Math.max(0,screen.top-viewport.top), last = Math.min(maxY,screen.bottom-viewport.top-h);
  const [lo,hi] = first<=last ? [first,last] : [0,maxY];
  let x = clamp(tools.left-viewport.left,0,maxX);
  const y = clamp(tools.top-viewport.top,lo,hi);
  // Don't divide the anchor's row into two strips that are both too narrow for its name.
  // A card growing in the other row could otherwise leave the name no unobstructed slot.
  if (anchor && anchor.y>=y && anchor.y<=y+h && Math.max(x,maxX-x)<nameWidth+6)
    x = anchor.x >= viewport.width/2 ? 0 : maxX;
  const rect = (left,top) => ({left,top,right:left+w,bottom:top+h});
  // Prefer the adjacent berth; if that would hide the real anchor, yield toward a clear edge.
  return [rect(x,y),rect(0,y),rect(maxX,y),rect(x,lo),rect(x,hi)].find(r=>!covers(r,anchor)) ?? rect(x,y);
}

// Page-local presentation only: no scene, camera, frame, verdict, or persistence dependencies.
export function createCameraInsetSize(panel, canvas, requestLayout, placeChoices = requestLayout) {
  const handle = panel.querySelector('#camera-resize'), thumb = panel.querySelector('.photo-thumb');
  const choices = panel.querySelector('#camera-size-controls');
  const property = '--photo-user-width';
  let preferred = null; // null lets the responsive stylesheet size the open photo.
  let drag = null, ignorePointerClick = false, menuPin = null;
  const bound = (px, viewport) => clampInsetWidth(px, viewport, panel.getBoundingClientRect(), thumb.getBoundingClientRect());
  function paintWidth(width) {
    if (width === null) panel.style.removeProperty(property);
    else if (panel.style.getPropertyValue(property) !== `${width}px`) panel.style.setProperty(property, `${width}px`);
  }
  function fit(viewport = canvas.getBoundingClientRect()) {
    if (preferred === null || !panel.open) return;
    const width = bound(preferred, viewport);
    if (width !== null) paintWidth(width); // Rotation may temporarily constrain the preference.
  }
  function resize(px) {
    if (!panel.open) return;
    if (px !== null) {
      px = bound(px, canvas.getBoundingClientRect());
      if (px === null) return;
    }
    preferred = px;
    paintWidth(px);
    if (choices.hidden) requestLayout(); else placeChoices();
  }
  const step = direction => resize(panel.getBoundingClientRect().width + direction * 24);
  function showChoices(open) {
    if (choices.hidden === !open) return;
    choices.hidden = !open;
    if (!open) unpin();
    handle.setAttribute('aria-expanded', String(open));
    // Show buttons at their final dock before the next tap can hit the cloud instead.
    if (open) {
      handle.focus({preventScroll:true}); // Assistive click may arrive with DOM focus elsewhere.
      placeChoices();
    } else requestLayout();
  }
  function finish(cancel) {
    if (!drag) return;
    const {id, before, moved} = drag;
    drag = null; // A normal release also generates lostpointercapture.
    ignorePointerClick = cancel || moved;
    if (cancel) {
      preferred = before;
      paintWidth(before);
      fit();
    }
    if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
    requestLayout(); // The dock can now yield to the selected anchor/name again.
  }
  handle.addEventListener('pointerdown', event => {
    if (!panel.open || event.button !== 0 || !event.isPrimary || drag) return;
    event.preventDefault(); event.stopPropagation();
    handle.focus({preventScroll:true});
    handle.setPointerCapture(event.pointerId);
    drag = {id:event.pointerId, corner:panel.dataset.corner, x:event.clientX, y:event.clientY,
      width:panel.getBoundingClientRect().width, before:preferred, moved:false};
    ignorePointerClick = false;
  });
  function track(event) {
    const dx = event.clientX - drag.x;
    if (!drag.moved && Math.hypot(dx, event.clientY - drag.y) < 4) return;
    drag.moved = true;
    showChoices(false);
    if (dx || preferred !== drag.before) resize(drag.width + (drag.corner.endsWith('r') ? -dx : dx));
  }
  for (const type of ['pointermove','pointerup','pointercancel','lostpointercapture']) {
    handle.addEventListener(type, event => {
      if (!drag || event.pointerId !== drag.id) return;
      event.stopPropagation();
      if (type === 'pointermove' || type === 'pointerup') track(event);
      if (type !== 'pointermove') finish(type !== 'pointerup');
    });
  }
  function escape(event) {
    if (event.key !== 'Escape' || (choices.hidden && !drag)) return;
    event.preventDefault(); event.stopPropagation();
    finish(true);
    showChoices(false); handle.focus({preventScroll:true});
  }
  handle.addEventListener('click', event => {
    event.stopPropagation();
    // Enter, Space and assistive activation do not need a preceding pointer sequence.
    if (!ignorePointerClick || !(event.detail || event.pointerType)) showChoices(choices.hidden);
    ignorePointerClick = false;
  });
  handle.addEventListener('keydown', escape);
  choices.addEventListener('keydown', escape);
  // WebKit can blur to the document on mousedown, before a button's native click.
  // Focus choices explicitly. For fold / full photo, defer focus (and redocking) until
  // that native click has its target, so the card cannot move out from under mouseup.
  panel.addEventListener('mousedown', event => {
    const action = event.target.closest('button,summary');
    if (choices.hidden || event.button !== 0 || !action || action === handle) return;
    event.preventDefault();
    if (choices.contains(action)) action.focus({preventScroll:true});
  });
  panel.ownerDocument.addEventListener('click', event => {
    if (choices.hidden || handle.contains(event.target) || choices.contains(event.target)) return;
    const action = event.target.closest?.('button,summary');
    if (action && panel.contains(action)) action.focus({preventScroll:true});
    showChoices(false); // An outside click need not have generated focusout.
  }, true);
  panel.querySelector('#camera-size-smaller').addEventListener('click', () => step(-1));
  panel.querySelector('#camera-size-larger').addEventListener('click', () => step(1));
  panel.querySelector('#camera-size-reset').addEventListener('click', () => resize(null));
  panel.addEventListener('focusout', event => {
    if (!choices.hidden && event.relatedTarget !== handle && !choices.contains(event.relatedTarget)) showChoices(false);
  });
  panel.addEventListener('toggle', () => { if (!panel.open) { finish(true); showChoices(false); } });
  handle.addEventListener('keydown', event => {
    if (drag || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.isComposing) return;
    if (event.key === 'ArrowRight') step(1);
    else if (event.key === 'ArrowLeft') step(-1);
    else if (event.key === 'Home') resize(null);
    else return;
    event.preventDefault(); event.stopPropagation();
  });
  function footprint() {
    const card = panel.getBoundingClientRect();
    if (choices.hidden || !panel.open) return card;
    const tools = choices.getBoundingClientRect();
    const left = Math.min(card.left, tools.left), right = Math.max(card.right, tools.right);
    const top = Math.min(card.top, tools.top), bottom = Math.max(card.bottom, tools.bottom);
    return {left, right, top, bottom, width:right-left, height:bottom-top};
  }
  function unpin() {
    menuPin = null;
    delete choices.dataset.pinned;
    choices.style.removeProperty('--choices-x');
    choices.style.removeProperty('--choices-y');
  }
  // Keep the native buttons in their original tab order, but pin their visible rectangle
  // to the canvas, not to a changing card edge. Reconsider on rotation or a newly occluded anchor.
  function dock(viewport, pick, anchor, nameWidth=0) {
    const card = () => panel.getBoundingClientRect();
    const setCorner = corner => { if (panel.dataset.corner !== corner) panel.dataset.corner = corner; };
    if (choices.hidden || !panel.open) {
      setCorner(drag?.corner ?? pick(card()));
      return [card()];
    }
    const tools = choices.getBoundingClientRect(), win = panel.ownerDocument.defaultView, view = win.visualViewport;
    const screenTop = view?.offsetTop ?? 0, screenHeight = view?.height ?? win.innerHeight;
    if (!menuPin || viewport.width !== menuPin.vw || viewport.height !== menuPin.vh || screenHeight !== menuPin.sh ||
        tools.width !== menuPin.w || tools.height !== menuPin.h || covers(menuPin,anchor)) {
      unpin();
      setCorner(pick(footprint())); // Pick the initial, adjacent menu and photo together.
      const adjacent = choices.getBoundingClientRect();
      menuPin = {...pinMenu(viewport,adjacent,{top:screenTop,bottom:screenTop+screenHeight},anchor,nameWidth),
        vw:viewport.width, vh:viewport.height, sh:screenHeight, w:adjacent.width, h:adjacent.height, corner:panel.dataset.corner};
    }
    setCorner(drag?.corner ?? pick(card(), menuPin));
    const box = card(), corner = panel.dataset.corner;
    // Measure from the *docked* edges: a wrapping caption or a thumbnail repaint cannot
    // move the choices between layout and the next ResizeObserver callback.
    const x = corner.endsWith('r') ? box.right-viewport.left-menuPin.right : viewport.left+menuPin.left-box.left;
    const y = corner.startsWith('b') ? box.bottom-viewport.top-menuPin.bottom : viewport.top+menuPin.top-box.top;
    choices.style.setProperty('--choices-x', `${x-panel.clientLeft}px`);
    choices.style.setProperty('--choices-y', `${y-panel.clientTop}px`);
    if (!('pinned' in choices.dataset)) choices.dataset.pinned = '';
    return [box, choices.getBoundingClientRect()];
  }
  return {fit, footprint, dock, get pinnedCorner() { return drag?.corner ?? null; }};
}
