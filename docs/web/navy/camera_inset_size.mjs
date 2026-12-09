import {clearDock,containsPin,resizeWindow} from './camera_window_geometry.mjs?v=public19';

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
const localRect = (box,view) => ({left:box.left-view.left,top:box.top-view.top,width:box.width,height:box.height});
const localPointer = (event,view) => ({x:event.clientX-(view.left ?? 0),y:event.clientY-(view.top ?? 0)});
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
  let preferred = {}; // Missing axes/position belong to the responsive stylesheet.
  let drag = null, ignorePointerClick = false, menuPin = null, selectedPin = null;
  const bound = (px, viewport) => clampInsetWidth(px, viewport, panel.getBoundingClientRect(), thumb.getBoundingClientRect());
  function paint(key, px) {
    const name = `--photo-${key}`, old = panel.style.getPropertyValue(name);
    if (px == null) { if (old) panel.style.removeProperty(name); }
    else if (old !== `${px}px`) panel.style.setProperty(name, `${px}px`);
  }
  function flag(key, on) {
    if (on && !(key in panel.dataset)) panel.dataset[key] = '';
    else if (!on && key in panel.dataset) delete panel.dataset[key];
  }
  function paintSize({width, height, left, top, corner}) {
    paint('user-width',width); paint('user-height',height); paint('left',left); paint('top',top);
    flag('windowHeight',height != null); flag('windowRect',left != null);
    if (corner && panel.dataset.corner !== corner) panel.dataset.corner = corner;
  }
  function minimumHeightAt(width) {
    paint('user-width',width);
    let photo = thumb.getBoundingClientRect();
    if ('windowHeight' in panel.dataset && photo.height <= 44) {
      // A squeezed flex thumbnail can already be at its floor while the caption overflows.
      // Measure natural chrome at the new width, then paint the final height before returning.
      paint('user-height',null); flag('windowHeight',false);
      photo = thumb.getBoundingClientRect();
    }
    return Math.max(0,panel.getBoundingClientRect().height-photo.height)+44;
  }
  function constrained(size, viewport) {
    if (size.height != null) {
      const start = {left:6,top:6,...size,width:size.width ?? panel.getBoundingClientRect().width};
      const rect = resizeWindow(start,'',0,0,viewport,w=>minimumHeightAt(size.width == null ? null : w));
      if (!rect) return null;
      if (size.left != null) return {...rect,corner:size.corner};
      return {width:size.width == null ? null : rect.width,height:rect.height}; // Keep CSS docking.
    }
    if (size.width == null) return {};
    const width = bound(size.width, viewport); // The legacy header drag can still use the natural photo aspect.
    return width === null ? null : {width};
  }
  function fit(viewport = canvas.getBoundingClientRect()) {
    if (!panel.open || (preferred.width == null && preferred.height == null)) return;
    const next = constrained(preferred,viewport);
    if (next) paintSize(next); // Rotation may temporarily constrain the preference.
  }
  function resize(px, axis='width', height=preferred.height) {
    if (!panel.open) return;
    const view = canvas.getBoundingClientRect();
    let next;
    if (px === null) next = {};
    else if (preferred.left == null) next = constrained({...preferred,height,[axis]:px},view);
    else {
      const start = localRect(panel.getBoundingClientRect(),view), corner = preferred.corner;
      const edge = axis === 'width' ? (corner.endsWith('r') ? 'w' : 'e') : (corner.startsWith('b') ? 'n' : 's');
      const delta = (px-start[axis]) * (edge === 'w' || edge === 'n' ? -1 : 1);
      const rect = resizeWindow(start,edge,delta,delta,view,minimumHeightAt,selectedPin);
      if (rect) next = {...rect,corner};
    }
    if (!next) return;
    preferred = next;
    paintSize(preferred);
    if (choices.hidden) requestLayout(); else placeChoices();
  }
  function step(direction,axis='width') {
    const card = panel.getBoundingClientRect();
    // Take the height before changing the width: the untouched thumbnail has a CSS aspect ratio.
    resize(card[axis]+direction*24,axis,card.height);
  }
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
    const {id, target, before, moved} = drag;
    drag = null; // A normal release also generates lostpointercapture.
    if (target === handle) ignorePointerClick = cancel || moved;
    if (cancel) {
      preferred = before;
      paintSize(before);
      fit();
    }
    if (target.hasPointerCapture(id)) target.releasePointerCapture(id);
    requestLayout();
  }
  function track(event) {
    const view = canvas.getBoundingClientRect(), {x,y} = localPointer(event,view), {edge,start} = drag;
    const dx = x-drag.x, dy = y-drag.y;
    if (edge) {
      if (!drag.moved && !(/[ew]/.test(edge) && dx) && !(/[ns]/.test(edge) && dy)) return;
      const next = resizeWindow(start,edge,dx,dy,view,minimumHeightAt,selectedPin,drag.last);
      if (!next) return;
      drag.moved = true; drag.last = next;
      preferred = {...next,corner:drag.corner};
      paintSize(preferred); requestLayout();
    } else {
      if (!drag.moved && Math.hypot(dx,dy) < 4) return;
      drag.moved = true;
      showChoices(false);
      if (dx || preferred !== drag.before) resize(start.width + (drag.corner.endsWith('r') ? -dx : dx));
    }
  }
  function bindGrip(target, edge) {
    target.addEventListener('pointerdown', event => {
      if (!panel.open || event.button !== 0 || !event.isPrimary || drag) return;
      event.preventDefault(); event.stopPropagation();
      const view = canvas.getBoundingClientRect();
      drag = {id:event.pointerId,target,edge,corner:panel.dataset.corner,...localPointer(event,view),
        start:localRect(panel.getBoundingClientRect(),view),before:preferred,moved:false};
      handle.focus({preventScroll:true}); target.setPointerCapture(event.pointerId);
      if (edge) showChoices(false); else ignorePointerClick = false;
    });
    for (const type of ['pointermove','pointerup','pointercancel','lostpointercapture']) {
      target.addEventListener(type, event => {
        if (drag?.target !== target || event.pointerId !== drag.id) return;
        event.stopPropagation();
        if (type === 'pointermove' || type === 'pointerup') track(event);
        if (type !== 'pointermove') finish(type !== 'pointerup');
      });
    }
  }
  bindGrip(handle,null);
  for (const target of panel.querySelectorAll?.('#scene-photo-content > [data-photo-edge]') ?? []) {
    target.style.touchAction = 'none';
    bindGrip(target,target.dataset.photoEdge);
    target.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); });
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
  panel.querySelector('#camera-size-shorter')?.addEventListener('click', () => step(-1,'height'));
  panel.querySelector('#camera-size-taller')?.addEventListener('click', () => step(1,'height'));
  panel.querySelector('#camera-size-reset').addEventListener('click', () => resize(null));
  panel.addEventListener('focusout', event => {
    if (!choices.hidden && event.relatedTarget !== handle && !choices.contains(event.relatedTarget)) showChoices(false);
  });
  panel.addEventListener('toggle', () => {
    if (panel.open) fit();
    else { finish(true); showChoices(false); paintSize({}); } // Compact CSS dock; keep the open preference.
    requestLayout();
  });
  handle.addEventListener('keydown', event => {
    if (drag || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.isComposing) return;
    if (event.key === 'ArrowRight') step(1);
    else if (event.key === 'ArrowLeft') step(-1);
    else if (event.key === 'ArrowDown') step(1,'height');
    else if (event.key === 'ArrowUp') step(-1,'height');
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
    selectedPin = anchor;
    const card = () => panel.getBoundingClientRect();
    const setCorner = corner => { if (panel.dataset.corner !== corner) panel.dataset.corner = corner; };
    const manual = panel.open && preferred.left != null;
    if (manual && !drag && anchor) {
      const box = card();
      if (containsPin(localRect(box,viewport),anchor)) {
        // A reprojected pin might already be inside the starting box. Yield once, not on every draw.
        const {left,top,corner,width} = clearDock(box,viewport,pick(box,menuPin),anchor);
        preferred = {...preferred,left,top,corner};
        if (width < box.width) preferred.width = width;
        fit(viewport);
      }
    }
    if (choices.hidden || !panel.open) {
      if (!manual) setCorner(drag?.corner ?? pick(card()));
      return [card()];
    }
    const tools = choices.getBoundingClientRect(), win = panel.ownerDocument.defaultView, view = win.visualViewport;
    const screenTop = view?.offsetTop ?? 0, screenHeight = view?.height ?? win.innerHeight;
    if (!menuPin || viewport.width !== menuPin.vw || viewport.height !== menuPin.vh || screenHeight !== menuPin.sh ||
        tools.width !== menuPin.w || tools.height !== menuPin.h || covers(menuPin,anchor)) {
      unpin();
      if (!manual) setCorner(pick(footprint())); // Pick the initial, adjacent menu and photo together.
      const adjacent = choices.getBoundingClientRect();
      menuPin = {...pinMenu(viewport,adjacent,{top:screenTop,bottom:screenTop+screenHeight},anchor,nameWidth),
        vw:viewport.width, vh:viewport.height, sh:screenHeight, w:adjacent.width, h:adjacent.height, corner:panel.dataset.corner};
    }
    if (!manual) setCorner(drag?.corner ?? pick(card(), menuPin));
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
