import { createSession, TRIAGE, CATEGORIES, visibleBoxes, nextBoxId, nextUnreviewed, savedReviewMarks, nextFrameIndex, draftFor, pointRenderPlan, rebaseVerifiedDraftBases, humanProposal, humanProposalSummary, humanDecisionStatus, excludedFrameIds, sourceBadgeText, pickBoxAt, cameraShortcut, zoomDistance, publisherClassLabel, displayTriageReason } from './triage_core.mjs?v=public24';
import {createReviewAutosaver, resumeFrameIndex} from './review_autosave.mjs?v=public24';
import { boxCorners } from './core.mjs?v=2401';
import { fitSceneOverview, fitSourceCamera, sceneProjection, overviewScrollRoom, moveSceneCamera as moveCamera, focusNeighborhood, sampleProjection,
  paintCropRows, paintSourceWire, proposalWireCorners, INK, EDGES } from './mira_render.mjs?v=public24';
import { validateCameraManifest, verifyCameraResponse, cameraStatus } from './camera_core.mjs?v=2401';
import { validateProjectionIndex, segmentsForBox } from './camera_projection.mjs?v=2401';
import { validateCategoryIndex, summarizeCategories } from './category_summary.mjs?v=public24';
import { paintReviewMarks } from './review_mark_layer.mjs?v=2401';
import {createSceneTargetView} from './scene_target_view.mjs?v=public24';
import {chooseInsetCorner} from './camera_inset_layout.mjs?v=public24';
import {createCameraInsetSize} from './camera_inset_size.mjs?v=public24';
import {bindWorkspaceDivider} from './workspace_divider.mjs?v=public24';

import { loadFocusFrame, cropFocusPoints } from './focus_cloud.mjs?v=public2';
import {createFaceResizeEditor} from './face_resize.mjs?v=public24';
import { createFocusLayer, paintPhotoDetail } from './workstation_views.mjs?v=public24';

export async function loadCameraIndex(fetcher, frames) {
  const response = await fetcher('/web/cameras/selected.json?v=1', { cache: 'no-store' });
  if (!response.ok) throw new Error('사진 자료 명세를 불러올 수 없습니다.');
  return validateCameraManifest(await response.json(), frames);
}

export async function loadCameraPhoto(fetcher, record, subtle = globalThis.crypto?.subtle) {
  const response = await fetcher(record.image_path, { cache: 'no-store' });
  const blob = await verifyCameraResponse(response, record, subtle);
  return { blob, status: cameraStatus(record), record };
}

async function jsonRequest(fetcher, url, init) {
  const response = await fetcher(url, init);
  if (!response.ok) {
    const error = new Error(`요청 실패 (${response.status}). 다시 불러오거나 관리자에게 문의해 주세요.`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

// A shared view is optional. Keep sensor timestamps as strings (not JS numbers).
export function linkedTarget(fragment, frames) {
  if (typeof fragment !== 'string' || !fragment.startsWith('#') || fragment.length > 128) return null;
  const params = new URLSearchParams(fragment.slice(1));
  if (params.size !== 2 || !params.has('frame') || !params.has('box')) return null;
  const stamp = params.get('frame'), id = params.get('box');
  if (!/^\d{1,30}$/.test(stamp) || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(id)) return null;
  const index = frames.findIndex(frame => frame.timestamp_ns === stamp);
  return index < 0 ? null : {index, id};
}

function framePath(frame) {
  if (typeof frame !== 'string' || !/^\d{1,30}$/.test(frame)) throw new Error('프레임 시각이 올바르지 않습니다.');
  return encodeURIComponent(frame);
}

export function makeTransport(fetcher = fetch) {
  return {
    get: frame => jsonRequest(fetcher, `/api/review/${framePath(frame)}`),
    put: (frame, payload) => jsonRequest(fetcher, `/api/review/${framePath(frame)}`, {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
    }),
  };
}

export async function loadFrameSession(fetcher, frame) {
  const path = framePath(frame?.timestamp_ns);
  const [scene, review] = await Promise.all([
    jsonRequest(fetcher, `/api/scene/${path}`),
    jsonRequest(fetcher, `/api/review/${path}`),
  ]);
  if (review == null) throw new Error('저장된 검수 기록을 확인할 수 없습니다.');
  return createSession(frame, scene, review);
}

export async function loadVerifiedCategorySummary(fetcher, frames, annotationSha, modelSha) {
  const response = await fetcher('/web/category-index.json?v=1', { cache: 'no-store' });
  if (!response.ok) throw new Error('객체 종류 목록을 불러올 수 없습니다.');
  const text = await response.text();
  if (text.length > 300_000) throw new Error('객체 종류 목록이 너무 큽니다.');
  const index = validateCategoryIndex(JSON.parse(text), frames, annotationSha);
  const reviews = new Map();
  for (const frame of frames) {
    const record = await jsonRequest(fetcher, `/api/review/${framePath(frame.timestamp_ns)}`,
      { cache: 'no-store' });
    reviews.set(frame.timestamp_ns, record);
    summarizeCategories(index, reviews, frame.timestamp_ns, modelSha); // Verify each saved layer.
  }
  return { index, reviews };
}

export async function loadProjectionIndex(fetcher, frames, photosByFrame, currentScene) {
  const response = await fetcher('/web/cameras/projections.json?v=1', { cache: 'no-store' });
  if (!response.ok) throw new Error('카메라 보정값을 불러올 수 없습니다.');
  const text = await response.text();
  if (text.length > 500_000) throw new Error('카메라 투영 자료가 너무 큽니다.');
  return validateProjectionIndex(JSON.parse(text), frames, photosByFrame, currentScene);
}

export function wireGuideDialog(opener, closer, dialog) {
  opener.addEventListener('click', () => {
    if (dialog.open) return;
    // Native close restores the element focused at showModal(), including on
    // browsers that do not focus a clicked button. Do not refocus on a late close event.
    opener.focus({ preventScroll: true });
    dialog.showModal();
  });
  closer.addEventListener('click', () => dialog.close());
}

// Use one source of truth for a folded panel and its keyboard/screen-reader control.
export function bindDisclosure(button, panel) {
  const show = open => {
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  };
  button.addEventListener('click', () => show(panel.hidden));
  show(!panel.hidden);
  return show;
}

export function presentReviewInputs(draft, showNote, advanced) {
  const verdict = draft?.verdict;
  showNote(Boolean(draft?.note) || verdict === 'hold' || verdict === 'exclude');
  advanced.hidden = verdict !== 'correct' && verdict !== 'hold';
  // Reopening a saved correction should not push the three-view editor down the page.
  if (advanced.hidden) advanced.open = false;
}

// A face resize can change the centre even when its final size is unchanged.
// Preview and Apply use this same copy; neither may write to the publisher box.
export function withFaceGeometry(draft,size,center=draft?.center) {
  const triple=(v,min,max)=>Array.isArray(v) && v.length===3 &&
    [0,1,2].every(i=>Number.isFinite(v[i]) && v[i]>=min && v[i]<=max);
  if(!draft || !triple(size,.05,30) || !triple(center,-1000,1000))return null;
  return {...draft,size:[...size],center:[...center]};
}

// The cached public4 entry can import this module directly. Check what the editor actually
// binds or paints, not just the presence of the outer SVG group.
const shellParts = [
  ['cloud'], ['review-mark-key'], ['return-to-size'],
  ['review-workspace', ':scope > nav#review-caption + section#worklist', ':scope > #workspace-divider[role="separator"]'],
  ['rail-size-options', 'button#rail-narrower', 'button#rail-default', 'button#rail-wider'],
  ['review-caption', '#progress', 'a#open-worklist', 'button#guide-open'],
  ['worklist', 'button[data-filter="blue"][aria-label^="초록"]'],
  ['view-area', '.canvas-wrap > details#scene-photo'],
  ['scene-photo', 'summary#scene-photo-toggle', 'figure#scene-photo-content', '#camera-preview', '#camera-detail',
    '#camera-reference', '#camera-expand', '#photo-placeholder', '#camera-status', '#photo-evidence'],
  ['scene-photo-content', '.photo-thumb', 'button#camera-resize', '#camera-size-controls',
    ...['n','s','e','w','ne','nw','se','sw'].map(edge => `[data-photo-edge="${edge}"]`),
    ...['smaller', 'larger', 'shorter', 'taller', 'reset'].map(id => `#camera-size-controls button#camera-size-${id}`)],
  ['scene-locator', 'g.locator-halo path.locator-brackets-under', 'g.locator-halo path.locator-leader-under',
    'path.locator-brackets', 'path.locator-leader', 'circle.locator-pin'],
  ['canvas-target', '.locator-mode', '.locator-name', '.locator-id', '.locator-outside'],
  ['save-recovery', '#retry-save', '#open-saved-review'],
  ['object-views', '.face-display .face-strip', '.face-details #focus-evidence', '#face-edit-start', '#face-edit-apply', '#face-edit-cancel', '#face-locate', '#face-size-controls',
    '#face-size-legend', '#face-human-row', '#face-source-size', '#face-human-size', '#face-human-label',
    '#face-size-hint', '#face-size-announcement', '#face-save-state', '#face-save-retry',
    ...['top', 'front', 'side'].map(face => `canvas[data-face="${face}"]`)],
  ['face-size-controls', 'select#face-step-side', 'button#face-side-shrink', 'button#face-side-grow',
    ...['length', 'width', 'height'].flatMap(axis => [`[data-size-value="${axis}"]`,
    ...['-1', '1'].map(step => `button[data-size-axis="${axis}"][data-size-step="${step}"]`)])],
];
export function currentShell(doc, loc, currentEntry = true) {
  if (currentEntry && shellParts.every(([id, ...parts]) => {
    const parent = doc.getElementById(id);
    return parent && parts.every(selector => parent.querySelector(selector));
  })) return true;
  const url = new URL(loc.href), key = 'scene_release', release = 'public24';
  if (!url.searchParams.getAll(key).includes(release)) {
    // Mutating searchParams would re-encode the user's query or replace an older marker.
    url.search += `${url.search ? '&' : '?'}${key}=${release}`;
    loc.replace(url.href);
  } else {
    const message = doc.getElementById('canvas-empty');
    if (message) message.textContent = '이전 화면이 열렸어요. 새로고침해 주세요.';
  }
  return false;
}

export function boot(entry) {
  // A bare fetch from a cached entry can be tab-only. The current entry defers construction.
  if (!currentShell(document, location, typeof entry?.openTransport === 'function')) return;
  const fetch = entry.openTransport();
  if (typeof fetch !== 'function') throw new TypeError('검수 자료 연결이 필요합니다.');
  const $ = id => document.getElementById(id);
  bindWorkspaceDivider($('review-workspace'));
  const showNote = bindDisclosure($('note-toggle'), $('note-fields'));
  const showWorklist = bindDisclosure($('worklist-toggle'), $('worklist-body'));
  $('open-worklist').addEventListener('click', () => showWorklist(true));
  const openLinkedList = () => {
    if (['#worklist', '#worklist-toggle'].includes(window.location.hash)) showWorklist(true);
  };
  openLinkedList();
  window.addEventListener('hashchange',async event=>{
    openLinkedList();
    const url=event.newURL;
    if(url!==window.location.href)return;
    const fragment=window.location.hash;
    if(!state.frames.length){state.pendingLink=fragment;return;}
    const target=linkedTarget(fragment,state.frames);
    if(!target)return; // A worklist/guide anchor moves the page, not the selected box.
    let opened=false;
    await leave(()=>{
      if(window.location.href!==url)return;
      opened=true;state.range='overview';
      return loadFrame(target.index,{linkedId:target.id});
    });
    if(!opened && window.location.href===url)window.history.replaceState(window.history.state,'',event.oldURL);
  });
  const quickColors = [...document.querySelectorAll('[data-quick-filter]')];
  const canvas = $('cloud');
  let overviewSize = null; // Refit untouched overviews on resize; leave manual navigation alone.
  const editorPanel=$('advanced'), splitLayout=window.matchMedia('(min-width: 900px)');
  let paintedFraming=null, manualFraming=null;
  const ctx = canvas.getContext('2d');
  const markLayer = $('review-marks-layer');
  const termsUrl = $('terms-link').getAttribute('href');
  const targetView=createSceneTargetView($('scene-locator'),$('canvas-target'),canvas);
  const photoInset = $('scene-photo');
  const photoSize = createCameraInsetSize(photoInset, canvas, scheduleDraw, drawPhotoControlsNow);
  const markObstacles = [$('source-badge'), $('canvas-caveat'), $('canvas-density')];
  const transport = makeTransport(fetch);
  const state = {
    frames: [], frameIndex: 0, frameIssue: '', session: null, selectedId: null, draft: null, savedMarks: new Map(), nextUnseen: null,
    localDrafts: new Map(), localBases: new Map(), beforeExclude: new Map(), dirty: false,
    filter: 'attention', mode: 'pan', range: 'overview', camera: null, hits: [], faces: [],
    checkedScene: null, checkedProjection: null,
    pendingLink: window.location?.hash ?? '',
    queueSerial: 0, requestSerial: 0, busy: true, redrawFrame: null, pointers: new Map(), synthetic: false,
    renderPlan: null, cameraManifest: null, cameraIndex: undefined, photoTarget: null, cameraUrl: null, cameraReadyRecord: null,
    projectionIndex: null, projectionError: null, projectionPending: null,
    projectionVisible: true, projectionSerial: 0, inlineReference: null,
    categoryScope: 'all', categoryIndex: null, categoryReviews: new Map(),
    categoryLoading: false, categoryError: null, categorySerial: 0,
  };
  const autosave=createReviewAutosaver(transport,{notify:reportAutosave,committed:recordVerified});
  let navSerial=0, composing=false;
  const zoomButtons = [ ['zoom-in', '+'], ['zoom-out', '-'] ].map(([id,key]) =>
    ({ button: $(id), factor: cameraShortcut({key}).factor }));
  function syncZoomButtons() {
    const distance = state.camera?.distance;
    for (const {button, factor} of zoomButtons) {
      const disabled = state.busy || !state.session || !Number.isFinite(distance) || zoomDistance(distance, factor) === distance;
      if (button.disabled !== disabled) button.disabled = disabled;
    }
  }
  function adjustZoom(factor) {
    if (state.busy || !state.session || !state.camera) return;
    const distance = zoomDistance(state.camera.distance, factor);
    if (distance === state.camera.distance) return;
    takeCameraControl();
    state.camera.distance = distance;
    scheduleDraw();
  }
  for (const {button, factor} of zoomButtons) button.addEventListener('click', () => adjustZoom(factor));
  const draftKey = (frame, id) => `${frame}/${id}`;
  const selection = () => state.session?.scene.publisher_boxes.find(box => box.track_uuid === state.selectedId);
  const excludedIds = () => excludedFrameIds(state.session?.review, state.localDrafts);
  const filtered = () => state.session ? visibleBoxes(state.session.scene.publisher_boxes, state.filter) : [];
  const faceCanvases = [...document.querySelectorAll('[data-face]')];
  let facePreview=null;
  const faceEditor=createFaceResizeEditor({root:$('object-views'),canvases:faceCanvases,onApply:applyFaceSize,
    onPreviewChange(preview){
      facePreview=preview;
      $('face-locate').hidden=$('return-to-size').hidden=!preview;
      scheduleDraw();
    }});
  const shortId = box => box ? '#' + box.track_uuid.slice(0,8) : '';
  const focusLayer = createFocusLayer((frame, scene, signal) => loadFocusFrame(fetch,frame,scene,signal),
    cropFocusPoints, () => { renderEvidence(); scheduleDraw(); });
  function currentCrop() {
    const s=focusLayer.snapshot();
    return s.frameId===state.session?.frame.timestamp_ns && s.boxId===state.selectedId ? s.data : null;
  }
  function renderEvidence() {
    const box=selection(), crop=currentCrop(), snap=focusLayer.snapshot();
    const excluded=Boolean(box && excludedIds().has(box.track_uuid));
    const phase=!state.session?(state.frameIssue?'unavailable':'loading'):!box?'empty':state.synthetic?'synthetic':crop?'ready':snap.phase;
    const root=$('object-views');root.dataset.state=phase;
    root.dataset.frame=state.session?.frame.timestamp_ns??'';root.dataset.box=box?.track_uuid??'';
    root.dataset.inside=crop?String(crop.insideCount):'';root.dataset.shell=crop?String(crop.shellCount):'';
    root.dataset.outline=String(Boolean(crop&&!excluded));
    const feedback=$('face-save-state'),phaseText=$('saved-state').dataset.phase;
    const isCurrentDraft=!!box && state.draft?.id===box.track_uuid;
    const failed=phaseText==='failed'||phaseText==='conflict';
    feedback.textContent=isCurrentDraft && !excluded ? ({saved:'· 저장됨',saving:'· 저장 중…',pending:'· 저장 중…',failed:'· 저장하지 못했어요',conflict:'· 기록 확인 필요',legacy:'· 이전 입력'})[phaseText]??'' : '';
    $('face-save-retry').hidden=!isCurrentDraft || !failed;

    $('faces-id').textContent=box?`${box.name_ko || box.category} · ${shortId(box)}`:'';
    const label=crop?(excluded ? `제외한 상자 · 테두리 숨김 · 안쪽 ${crop.insideCount.toLocaleString('ko-KR')}점 · 바로 바깥 ${crop.shellCount.toLocaleString('ko-KR')}점` : `밝은 점: 원본 상자 안 ${crop.insideCount.toLocaleString('ko-KR')} · 흐린 점: 바로 바깥 ${crop.shellCount.toLocaleString('ko-KR')}`):({
      synthetic:'합성 연습 장면에는 원본 세 방향 보기가 없습니다.', empty:'목록에서 상자를 선택하세요.',
      unavailable:'프레임을 확인할 수 없어 원본 점을 표시하지 않습니다.',
      error:'원본 점을 확인할 수 없습니다. 장면 배경은 일부 점만 표시합니다.'}[phase]||'이 프레임의 원본 점을 확인하는 중…');
    if($('focus-evidence').textContent!==label)$('focus-evidence').textContent=label;
    $('retry-focus').hidden=phase!=='error';
    const focus=state.range==='focus';
    $('canvas-density').textContent=!state.session?'':focus&&crop?'선택 주변 · 원본 점':'장면 배경 · 일부 점';
    faceEditor.sync(box?{key:draftKey(state.session.frame.timestamp_ns,box.track_uuid),source:box,
      draft:state.draft?.id===box.track_uuid?state.draft:null,crop,excluded,locked:state.busy || !!state.session.lockReason}:null);
  }
  function startEvidence(session) {
    if(state.synthetic){focusLayer.clear();return;}
    void focusLayer.open(session.frame,session.scene);focusLayer.select(selection()??null);
  }
  const refreshEvidence=()=>{ focusLayer.select(selection()??null); renderEvidence(); };
  function renderCategorySummary() {
    const root = $('category-list');
    const compact = $('category-compact');
    root.replaceChildren();
    if (!state.session && state.frameIssue) {
      compact.textContent = '확인 필요';
      $('category-counts').textContent = '프레임을 확인할 수 없어 집계를 표시하지 않습니다.';
      return;
    }
    if (state.categoryLoading || !state.session) {
      compact.textContent = '불러오는 중';
      $('category-counts').textContent = '객체 종류를 확인하는 중…';
      return;
    }
    if (state.categoryError) {
      compact.textContent = '확인 필요';
      $('category-counts').textContent = state.categoryError;
      return;
    }
    if (!state.categoryIndex) {
      compact.textContent = '눌러서 보기';
      $('category-counts').textContent = '열면 저장된 판정을 확인해 종류별로 보여줍니다.';
      return;
    }
    try {
      const currentId = state.categoryScope === 'frame' ? state.session.frame.timestamp_ns : null;
      const summary = summarizeCategories(state.categoryIndex, state.categoryReviews,
        currentId, state.session.scene.model_snapshot_sha256);
      const format = count => count.toLocaleString('ko-KR');
      compact.textContent = `${state.categoryScope === 'frame' ? '현재' : '전체'} ${summary.kinds.length}종 · 상자 ${format(summary.visible)}개`;
      $('category-counts').textContent = `저장된 판단 ${format(summary.recorded)}/${format(summary.total)} · 상자 ${format(summary.visible)}개${
        summary.excluded ? ` (제외 ${format(summary.excluded)}개)` : ''}`;
      for (const kind of summary.kinds) {
        const row = document.createElement('li');
        const names = document.createElement('span'); names.className = 'category-name';
        const korean = document.createElement('span'); korean.textContent = kind.name;
        const code = document.createElement('span'); code.className = 'category-code'; code.textContent = kind.code;
        names.append(korean, code);
        const count = document.createElement('strong'); count.className = 'category-number';
        count.textContent = format(kind.count);
        row.append(names, count); root.append(row);
      }
    } catch (error) {
      compact.textContent = '확인 필요';
      $('category-counts').textContent = error.message;
    }
  }
  async function loadCategorySummary() {
    if (!state.session || !state.frames.length) return;
    const serial = ++state.categorySerial;
    state.categoryLoading = true; state.categoryError = null; renderCategorySummary();
    try {
      const { index, reviews } = await loadVerifiedCategorySummary(fetch, state.frames,
        state.session.scene.annotation_sha256, state.session.scene.model_snapshot_sha256);
      if (serial !== state.categorySerial) return;
      const current = state.session;
      if (current && reviews.get(current.frame.timestamp_ns)?.revision !== current.review.revision)
        throw new Error('다른 창에서 검수 기록이 바뀌었습니다. 작업 화면을 새로고침해 주세요.');
      state.categoryIndex = index; state.categoryReviews = reviews;
    } catch (error) {
      if (serial !== state.categorySerial) return;
      state.categoryIndex = null;
      state.categoryError = `종류 집계를 확인할 수 없습니다. ${error.message}`;
    } finally {
      if (serial === state.categorySerial) {
        state.categoryLoading = false;
        renderCategorySummary();
      }
    }
  }
  function refreshCategorySummaryAfterSave(session) {
    ++state.categorySerial; // Discard any GET started before our verified write.
    state.categoryLoading = false;
    if (state.categoryIndex)
      state.categoryReviews.set(session.frame.timestamp_ns, structuredClone(session.review));
    renderCategorySummary();
    if ($('category-details').open) void loadCategorySummary();
  }
  const setStatus = (message, error = false) => {
    if ($('action-status').textContent !== message) $('action-status').textContent = message;
    $('action-status').dataset.error = String(error);
    if (error && state.draft) showNote(true);
  };
  const showError = message => {
    $('load-error-text').textContent = message;
    $('load-error').hidden = false;
  };
  function resetCamera() {
    state.photoTarget?.controller.abort(); state.photoTarget = null;
    const image = $('camera-preview');
    image.onload = null; image.onerror = null;
    image.hidden = true; image.removeAttribute('src'); image.alt = '';
    clearPhotoDetail();state.inlineReference=null;
    $('camera-reference').hidden=true;$('camera-expand').hidden=false;
    $('photo-placeholder').textContent=state.frameIssue?'사진 확인 불가':'사진 확인 중'; $('photo-placeholder').hidden=false;
    $('camera-large').removeAttribute('src'); $('camera-large').alt = ''; $('camera-caption').textContent = '';
    projectionMessage('', false);
    $('camera-expand').disabled = true;
    $('camera-expand').textContent = '크게 보기';
    $('camera-expand').setAttribute('aria-label', '전방 사진 크게 보기');
    $('camera-status').textContent = state.frameIssue ? '프레임 미확인 · 사진 표시 안 함' : '사진 자료 확인 중';
    photoInset.dataset.sync = '';
    if ($('camera-dialog').open) $('camera-dialog').close();
    if (state.cameraUrl) URL.revokeObjectURL(state.cameraUrl);
    state.cameraUrl = null; state.cameraReadyRecord = null;
  }
  function positionProjection() {
    if (!$('camera-dialog').open) return;
    const image = $('camera-large').getBoundingClientRect();
    const stage = $('camera-stage').getBoundingClientRect();
    const overlay = $('camera-projection');
    overlay.style.left = `${image.left - stage.left}px`;
    overlay.style.top = `${image.top - stage.top}px`;
    overlay.style.width = `${image.width}px`;
    overlay.style.height = `${image.height}px`;
  }
  function projectionMessage(message, warning = true) {
    const svg = $('camera-projection');
    svg.replaceChildren(); svg.setAttribute('hidden', '');
    $('projection-toggle').disabled = true;
    $('projection-toggle').setAttribute('aria-pressed', 'false');
    $('projection-toggle').textContent = '표시할 선 없음';
    $('projection-status').dataset.state = warning ? 'warning' : 'ready';
    $('projection-status').textContent = message;
  }
  function clearPhotoDetail() {
    const c=$('camera-detail');if(!c.hidden)c.width=c.width; // Drop old photo pixels as well as its identity.
    c.hidden=true;c.dataset.box='';c.dataset.frame='';c.dataset.edges='0';
  }
  function checkedSegments() {
    const scene=state.session?.scene, box=selection(), index=state.projectionIndex;
    if(!scene||!box||!index)return null;
    if(state.checkedScene!==scene || state.checkedProjection!==index){
      validateProjectionIndex(index,state.frames,state.cameraIndex,scene);
      state.checkedScene=scene;state.checkedProjection=index;
    }
    return segmentsForBox(state.projectionIndex,scene.timestamp_ns,box.track_uuid);
  }
  function renderPhotoThumb() {
    const record=state.cameraReadyRecord, image=$('camera-preview'), info=$('photo-placeholder');
    clearPhotoDetail();
    const reference=$('camera-reference'), expand=$('camera-expand');
    reference.hidden=true;expand.hidden=false;
    if(!record||!image.complete||!image.naturalWidth||record.lidar_timestamp_ns!==state.session?.frame.timestamp_ns){image.hidden=true;return;}
    info.hidden=true;
    if(!record.synchronized){
      // Consent is for this exact photo and frame. An unsynchronized photo never gets box lines.
      const opened=state.inlineReference===record;image.hidden=!opened;reference.hidden=opened;expand.hidden=!opened;
      $('camera-status').textContent=`참고 사진 · ${Math.abs(record.delta_ns / 1e6).toFixed(1)}ms 차이`;return;
    }
    image.hidden=false;
    $('camera-status').textContent=cameraStatus(record);
    if(!photoInset.open)return;
    if(state.synthetic||!selection()||excludedIds().has(state.selectedId)||state.projectionError)return;
    if(!state.projectionIndex){void ensureProjectionIndex();return;}
    try {
      const seg=checkedSegments();
      if(!seg){$('camera-status').textContent='선택 상자는 전방 사진 밖';return;}
      // The caption and its line key share the user-sized window with the photo. Measure
      // only after both have their final height, not while the key is temporarily hidden.
      const c=$('camera-detail');image.hidden=true;c.hidden=false;
      $('camera-status').textContent=`상자 주변 · ${(Math.abs(record.delta_ns) / 1e6).toFixed(1)}ms 차이`;
      if(!paintPhotoDetail(c,image,seg)){
        clearPhotoDetail();image.hidden=false;$('camera-status').textContent=cameraStatus(record);return;
      }
      c.dataset.box=state.selectedId;c.dataset.frame=record.lidar_timestamp_ns;c.dataset.edges=String(seg.length);
    }catch{
      clearPhotoDetail();image.hidden=false;$('camera-status').textContent=cameraStatus(record);
      state.projectionError='원본과 보정값이 맞지 않아 사진에 선을 표시하지 않습니다.';
    }
  }
  function updatePhotoAction() {
    const record = state.cameraReadyRecord;
    if (!record) return;
    const button = $('camera-expand');
    if (!selection()) {
      button.textContent = '크게 보기';
      button.setAttribute('aria-label', '선 없이 전방 사진 크게 보기'); return;
    }
    const excluded = excludedIds().has(state.selectedId);
    button.textContent = '크게 보기';
    button.setAttribute('aria-label', excluded ? '제외한 상자의 선 없이 전방 사진 크게 보기'
      : record.synchronized ? '전방 사진 크게 보기' : '전방 참고 사진 크게 보기');
  }
  function renderProjection() {
    renderPhotoThumb();
    if (!$('camera-dialog').open) return;
    const record = state.cameraReadyRecord;
    if (!record || !state.session || state.session.frame.timestamp_ns !== record.lidar_timestamp_ns) {
      projectionMessage('원본 사진과 이 프레임의 상자를 확인하는 중…'); return;
    }
    const notice = record.synchronized ? '사진과 LiDAR 시각 확인됨' :
      '동기화 범위 밖: 이 사진은 참고용이라 상자를 겹치지 않습니다.';
    if (!record.synchronized) {
      projectionMessage(`${notice} (차이 ${Math.abs(record.delta_ns / 1e6).toFixed(1)}ms · 허용 25ms)`);
      return;
    }
    const box = selection();
    if (!box) { projectionMessage('겹쳐 볼 상자를 선택해 주세요.', false); return; }
    if (excludedIds().has(state.selectedId)) {
      projectionMessage('이 프레임에서 제외한 상자라 선 없이 원본 사진만 보여줍니다.', false); return;
    }
    if (state.synthetic) { projectionMessage('합성 연습 장면에는 원본 보정값을 적용하지 않습니다.'); return; }
    if (state.projectionError) { projectionMessage(state.projectionError); return; }
    if (!state.projectionIndex) {
      projectionMessage('공식 카메라 보정값과 원본 주석을 확인하는 중…', false);
      void ensureProjectionIndex(); return;
    }
    try {
      const segments = checkedSegments();
      if (!segments) { projectionMessage('선택한 상자는 전방 사진 시야 밖입니다. 잘못된 라벨이라는 뜻은 아닙니다.'); return; }
      const svg = $('camera-projection'), fragment = document.createDocumentFragment();
      for (const [x1, y1, x2, y2] of segments) for (const type of ['projection-shadow', 'projection-edge']) {
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('class', type);
        line.setAttribute('x1', String(x1)); line.setAttribute('y1', String(y1));
        line.setAttribute('x2', String(x2)); line.setAttribute('y2', String(y2));
        fragment.append(line);
      }
      svg.replaceChildren(fragment);
      if (state.projectionVisible) svg.removeAttribute('hidden');
      else svg.setAttribute('hidden', '');
      $('projection-toggle').disabled = false;
      $('projection-toggle').setAttribute('aria-pressed', String(state.projectionVisible));
      $('projection-toggle').textContent = state.projectionVisible ? '선 숨기기' : '선 보기';
      $('projection-status').dataset.state = 'ready';
      $('projection-status').textContent = `${notice} · ${box.name_ko || box.category} 원본 상자 · 사진 속 물체와 비교해 주세요 (자동 판정 아님).`;
      positionProjection();
    } catch (error) {
      state.projectionError = `원본과 보정값 지문이 맞지 않아 겹쳐보기를 중단했습니다. ${error.message}`;
      projectionMessage(state.projectionError);
    }
  }
  async function ensureProjectionIndex() {
    if (state.projectionPending || !state.cameraIndex || !state.session) return;
    const serial = state.projectionSerial;
    // This GET belongs to the queue. checkedSegments verifies the live scene and box before drawing.
    state.projectionPending = loadProjectionIndex(fetch, state.frames, state.cameraIndex, null);
    try {
      const index = await state.projectionPending;
      if (serial !== state.projectionSerial) return;
      state.projectionIndex = index;
      renderProjection();
    } catch (error) {
      if (serial !== state.projectionSerial) return;
      state.projectionError = `보정값·원본 지문 확인에 실패하여 겹쳐보기를 중단했습니다. ${error.message}`;
      renderProjection();
    } finally {
      if (serial === state.projectionSerial) state.projectionPending = null;
    }
  }
  // Only the active frame waits for a camera. A stalled manifest must not retain old scenes or drafts.
  async function readQueueCamera(frames) {
    state.cameraManifest?.abort();
    const controller = state.cameraManifest = new AbortController();
    state.cameraIndex = undefined; // pending, distinct from an unavailable (null) index
    let index;
    try { index = await loadCameraIndex((url, init) => fetch(url, { ...init, signal: controller.signal }), frames); }
    catch { index = null; }
    if (controller !== state.cameraManifest || frames !== state.frames) return;
    state.cameraIndex = index;
    if (state.photoTarget) void showCamera(state.photoTarget);
  }
  async function showCamera(target) {
    const { frame, sessionLoad, controller } = target;
    const current = () => state.photoTarget === target && state.frames[state.frameIndex] === frame;
    try {
      const record = state.cameraIndex?.get(frame.timestamp_ns);
      if (!record) {
        $('camera-status').textContent = '이 프레임의 사진 자료를 확인할 수 없습니다.'; $('photo-placeholder').textContent='사진 확인 불가';
        return;
      }
      $('camera-status').textContent = '원본 사진 확인 중…';
      // Fetch independently, but never display a photo against an unverified scene/review.
      const photo = loadCameraPhoto((url, init) => fetch(url, { ...init, signal: controller.signal }), record);
      const [{ blob, status }] = await Promise.all([photo, sessionLoad]);
      if (!current() || state.session?.frame !== frame) return;
      const url = URL.createObjectURL(blob);
      state.cameraUrl = url;
      const image = $('camera-preview');
      image.onload = () => {
        if (!current() || state.cameraUrl !== url || state.session?.frame !== frame) return;
        if(image.naturalWidth!==1550 || image.naturalHeight!==2048){resetCamera();$('camera-status').textContent='사진 크기가 원본과 달라 표시하지 않습니다.';$('photo-placeholder').textContent='사진 확인 불가';return;}
        state.cameraReadyRecord=record; image.hidden=!record.synchronized;
        $('camera-large').src = url;
        $('camera-large').alt = image.alt;
        $('camera-caption').textContent = `LiDAR ${frame.timestamp_ns} · 사진 ${record.camera_timestamp_ns} · ${status}`;
        $('camera-status').textContent = status;
        photoInset.dataset.sync = record.synchronized ? 'matched' : 'reference';
        updatePhotoAction();
        $('camera-expand').disabled = false;
        renderProjection();
      };
      image.onerror = () => {
        if (!current() || state.cameraUrl !== url) return;
        resetCamera();
        $('camera-status').textContent = '사진을 열 수 없습니다.'; $('photo-placeholder').textContent='사진 확인 불가';
      };
      image.alt = `AV2 ${frame.timestamp_ns} 프레임의 전방 중앙 ${record.synchronized ? '동기화' : '참고'} 사진`;
      image.src = url;
    } catch (error) {
      if (!current()) return;
      $('photo-placeholder').textContent='사진 확인 불가';
      $('camera-status').textContent = error.message.includes('지문')
        ? '사진 지문이 달라 표시하지 않습니다.' : '사진을 확인할 수 없습니다.';
    }
  }
  const setBusy = busy => {
    state.busy = busy; syncZoomButtons();
    for (const button of quickColors) button.disabled = busy || !state.session;
    $('decision-fields').disabled = busy || !state.session || !state.selectedId || Boolean(state.session.lockReason);
    $('frame-picker').disabled = busy || !state.frames.length;
    $('frame-prev').disabled = busy || !state.frames.length || state.frameIndex <= 0;
    $('frame-next').disabled = busy || state.frameIndex >= state.frames.length - 1;
    $('save-next').disabled = $('decision-fields').disabled;
    $('focus-selected').disabled = !state.selectedId; $('show-overview').disabled = !state.session;
    $('next-unreviewed').disabled = busy || !state.nextUnseen || Boolean(state.session?.lockReason);
    renderEvidence();
  };
  const storeDraft = () => {
    if (!state.dirty || !state.session || !state.selectedId || !state.draft) return;
    const key = draftKey(state.session.frame.timestamp_ns, state.selectedId);
    state.localDrafts.set(key, structuredClone(state.draft));
    if (!state.localBases.has(key)) state.localBases.set(key, {
      revision: state.session.review.revision,
      source: state.session.scene.source_sha256,
      annotation: state.session.scene.annotation_sha256,
      model: state.session.scene.model_snapshot_sha256,
    });
  };
  const markDirty = (options={}) => {
    state.dirty = true;
    storeDraft();
    showSavedState(humanDecisionStatus(state.draft, true));
    refreshHumanPreview();
    renderList();
    autosave.edit(state.session,state.draft,options);
  };
  const chooseVerdict = (verdict, immediate=true) => {
    if (!state.draft || state.busy || state.session?.lockReason) return;
    if(faceEditor.dirty){
      if(!window.confirm('적용하지 않은 크기 변경을 취소하고 판단을 바꿀까요?'))return;
      faceEditor.cancel();
    }
    const key = draftKey(state.session.frame.timestamp_ns, state.selectedId);
    if (verdict === 'exclude') {
      if (state.draft.verdict === 'exclude' && !state.session.review.legacy_tab_only_ids?.includes(state.selectedId)) return;
      if (state.draft.verdict !== 'exclude') state.beforeExclude.set(key, { draft: structuredClone(state.draft), dirty: state.dirty });
    } else state.beforeExclude.delete(key);
    // A reason belongs to the active verdict, even before its debounced write finishes.
    if (state.draft.verdict && state.draft.verdict !== verdict && ['hold','exclude'].includes(verdict)) {
      state.draft.note=''; $('review-note').value='';
    }
    if (verdict==='confirm' || verdict==='exclude') {
      const box=selection(); // These verdicts address the ORIGINAL; keep corrections only under a human edit.
      Object.assign(state.draft,{category:box.category,center:[box.tx_m,box.ty_m,box.tz_m],size:[box.length_m,box.width_m,box.height_m],quaternion:[box.qw,box.qx,box.qy,box.qz]});
      syncGeometryInputs();
    }
    state.draft.verdict = verdict;
    $('exclude-help').hidden = verdict !== 'exclude';
    updateRecoveryControls(key);
    for (const button of document.querySelectorAll('[data-verdict]'))
      button.setAttribute('aria-pressed', String(button.dataset.verdict === verdict));
    markDirty({immediate});
    refreshEvidence(); renderProjection();
    scheduleDraw();
  };
  function showSavedState(text) {
    if ($('saved-state').textContent !== text) $('saved-state').textContent = text;
  }
  function updateRecoveryControls(key) {
    const excluded = state.draft?.verdict === 'exclude';
    const canUndo = excluded && state.beforeExclude.has(key);
    $('undo-exclude').hidden = !canUndo;
    $('saved-exclude-hint').hidden = !excluded || canUndo;
    presentReviewInputs(state.draft, showNote, $('advanced'));
    $('review-note').required = excluded || state.draft?.verdict === 'hold';
    $('review-note').removeAttribute('aria-invalid');
  }
  function undoExclusion() {
    if (!state.session || state.busy || state.session.lockReason || state.draft?.verdict !== 'exclude') return;
    const key = draftKey(state.session.frame.timestamp_ns, state.selectedId);
    const previous = state.beforeExclude.get(key);
    if (!previous || autosave.active || !autosave.reset()) return;
    if (previous.dirty) state.localDrafts.set(key, previous.draft);
    else { state.localDrafts.delete(key); state.localBases.delete(key); }
    state.beforeExclude.delete(key);
    renderInspector(); renderList(); renderProjection(); scheduleDraw();
    $('verdict-exclude').focus({ preventScroll: true });
    if (state.dirty) autosave.edit(state.session,state.draft);
    else setStatus('제외하기 전 상태로 돌아왔어요.');
  }
  function fillNumbers(container, values, part, labels) {
    const fragment = document.createDocumentFragment();
    values.forEach((value, index) => {
      const label = document.createElement('label');
      const name = document.createElement('span');
      name.className = 'visually-hidden';
      name.textContent = `${part} ${labels[index]}`;
      const input = document.createElement('input');
      input.type = 'number'; input.step = 'any'; input.inputMode = 'decimal';
      input.dataset.part = part; input.dataset.index = String(index);
      input.value = String(value);
      label.append(name, input); fragment.append(label);
    });
    container.replaceChildren(fragment);
  }
  function applyFaceSize(key,size,center) {
    const box=selection();
    if(!box || !state.draft || state.busy || state.session.lockReason || excludedIds().has(box.track_uuid) ||
      key!==draftKey(state.session.frame.timestamp_ns,box.track_uuid) || state.draft.id!==box.track_uuid)return;
    const candidate=withFaceGeometry(state.draft,size,center);if(!candidate)return;
    candidate.verdict='correct';
    if(!humanProposal(box,candidate)){
      if(!window.confirm('원래 상자와 같은 크기예요. 원본이 맞다는 ‘확인’으로 기록할까요?'))return;
      chooseVerdict('confirm');return;
    }
    state.draft.size=candidate.size;state.draft.center=candidate.center;
    syncGeometryInputs();chooseVerdict('correct');
  }
  function syncGeometryInputs() {
    if(!state.draft)return;
    $('category').value=state.draft.category;
    for(const input of $('advanced').querySelectorAll('input[data-part]')) {
      const value=state.draft[input.dataset.part]?.[Number(input.dataset.index)];
      input.value=Number.isFinite(value)?String(value):'';
    }
    const box=selection();
    const rotated=!!box && state.draft.quaternion.some((n,i)=>n!==[box.qw,box.qx,box.qy,box.qz][i]);
    $('edit-rotation').checked=rotated;$('rotation-fields').hidden=!rotated;
  }
  function refreshHumanPreview() {
    updatePhotoAction();
    const box = selection();
    const proposal = humanProposal(box, state.draft);
    const card = $('human-proposal');
    card.hidden = !proposal;
    const old=state.session?.review.legacy_tab_only_ids?.includes(box?.track_uuid);
    card.textContent = proposal ? humanProposalSummary(box,state.draft,state.dirty).replace(/^저장된/,old?'이전':'저장된') : '';
    if(!box || state.draft?.verdict==='exclude')targetView.clear();
  }
  function renderInspector() {
    const box = selection();
    refreshEvidence();
    $('target-identity').textContent = shortId(box);
    $('origin-category').textContent = box?.category ?? '';
    $('raw-reason').textContent=box?.triage?.reason?`비교에 사용한 기준: ${box.triage.reason}`:'';
    if (!box) {
      state.draft = null; state.dirty = false;
      $('selected-heading').textContent = state.session ? '선택한 상자 없음' : state.frameIssue || '불러오는 중';
      $('origin-evidence').textContent = '';
      $('triage-label').textContent = '';
      $('triage-reason').textContent = '';
      $('triage-label').parentElement.dataset.level = '';
      $('saved-state').textContent = state.frameIssue ? '저장 잠금' : '';
      $('exclude-help').hidden = true;
      $('review-note').value = ''; updateRecoveryControls(null);
      $('category').value = ''; $('edit-rotation').checked = false; $('rotation-fields').hidden = true;
      for (const id of ['center-fields', 'size-fields', 'quaternion-fields']) $(id).replaceChildren();
      for (const button of document.querySelectorAll('[data-verdict]')) button.setAttribute('aria-pressed', 'false');
      refreshHumanPreview(); setBusy(state.busy); return;
    }
    const key = draftKey(state.session.frame.timestamp_ns, box.track_uuid);
    state.draft = draftFor(state.session, box.track_uuid, state.localDrafts);
    state.dirty = state.localDrafts.has(key);
    const saved = state.session.review.decisions.find(item => item.id === box.track_uuid);
    $('selected-heading').textContent = box.name_ko || box.category;
    $('origin-evidence').textContent = box.num_interior_pts == null ? '상자 안 원본 점 수 미상' : `상자 안 원본 점 ${box.num_interior_pts.toLocaleString('ko-KR')}개`;
    const triageTitle=TRIAGE[box.triage?.level]?.label;
    $('triage-label').textContent = !triageTitle ? 'AI 제안 없음' :
      box.triage.level === 'blue' ? triageTitle : `AI 제안 · ${triageTitle}`;
    $('triage-reason').textContent = displayTriageReason(box, state.session.scene);
    $('triage-label').parentElement.dataset.level = box.triage?.level || '';
    const legacy=state.session.review.legacy_tab_only_ids?.includes(box.track_uuid);
    $('saved-state').dataset.phase=state.dirty?'incomplete':legacy?'legacy':saved?'saved':'idle';
    showSavedState(state.dirty?'작성 중':legacy?'이전 입력 · 판단을 다시 누르면 저장':saved?'저장됨':'미검수');
    $('exclude-help').hidden = state.draft.verdict !== 'exclude';
    updateRecoveryControls(key);
    $('review-note').value = state.draft.note;
    for (const button of document.querySelectorAll('[data-verdict]'))
      button.setAttribute('aria-pressed', String(button.dataset.verdict === state.draft.verdict));
    $('category').value = state.draft.category;
    fillNumbers($('center-fields'), state.draft.center, 'center', ['X', 'Y', 'Z']);
    fillNumbers($('size-fields'), state.draft.size, 'size', ['길이', '너비', '높이']);
    fillNumbers($('quaternion-fields'), state.draft.quaternion, 'quaternion', ['W', 'X', 'Y', 'Z']);
    const original = [box.qw, box.qx, box.qy, box.qz];
    const rotated = state.draft.quaternion.some((n, i) => n !== original[i]);
    $('edit-rotation').checked = rotated;
    $('rotation-fields').hidden = !rotated;
    refreshHumanPreview();
    setBusy(state.busy);
  }
  function renderList() {
    const list = filtered();
    const root = $('box-list');
    const rows = new Map([...root.children].map(row => [row.querySelector('[data-id]')?.dataset.id, row]));
    for (const [index, box] of list.entries()) {
      let row = rows.get(box.track_uuid);
      if (!row) {
        const button = document.createElement('button');
        button.className = 'box-item'; button.type = 'button'; button.dataset.id = box.track_uuid;
        const dot = document.createElement('span'); dot.className = 'dot'; dot.setAttribute('aria-hidden', 'true');
        const name = document.createElement('span'); name.className = 'item-name';
        name.append(document.createElement('span'),document.createElement('small'));
        const stateText = document.createElement('span'); stateText.className = 'item-state';
        const code=document.createElement('span');code.className='object-id';code.textContent=shortId(box);
        button.append(dot, name, stateText, code);
        row = document.createElement('div'); row.setAttribute('role', 'listitem'); row.append(button);
      }
      const button = row.firstElementChild;
      const name = publisherClassLabel(box);
      const mark = state.savedMarks.get(box.track_uuid);
      const pending = state.localDrafts.get(draftKey(state.session.frame.timestamp_ns, box.track_uuid));
      const saved = pending?.verdict === 'exclude' ? '제외 · 저장 전'
        : pending ? (mark ? `${mark.label} · 변경 저장 전` : '저장 전') : mark?.label ?? (state.session.review.legacy_tab_only_ids?.includes(box.track_uuid)?'이전 입력':'미검수');
      const symbol = pending?.verdict === 'exclude' ? '' : mark?.symbol || '';
      const label = `${box.name_ko || name}, ${name}, ${shortId(box)}, ${TRIAGE[box.triage?.level]?.label || '확인 필요'}, ${saved}`;
      if (button.getAttribute('aria-current') !== String(box.track_uuid === state.selectedId))
        button.setAttribute('aria-current', String(box.track_uuid === state.selectedId));
      if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
      if (button.children[0].dataset.level !== (box.triage?.level || '')) button.children[0].dataset.level = box.triage?.level || '';
      const [localName,officialName]=button.children[1].children;
      if(localName.textContent!==(box.name_ko||name))localName.textContent=box.name_ko||name;
      if(officialName.textContent!==name)officialName.textContent=name;
      if (button.children[2].textContent !== saved) button.children[2].textContent = saved;
      if (button.children[2].dataset.mark !== symbol) button.children[2].dataset.mark = symbol;
      if (root.children[index] !== row) root.insertBefore(row, root.children[index] || null);
    }
    while (root.children.length > list.length) root.lastElementChild.remove();
    const hidden = excludedIds();
    const hiddenCount = hidden.size;
    const find = $('find-excluded');
    find.hidden = !hiddenCount;
    find.textContent = hiddenCount ? `제외 항목 찾기 (${hiddenCount})` : '제외 항목 찾기';
    const unseen = list.filter(box => !state.savedMarks.has(box.track_uuid)).length;
    state.nextUnseen = nextUnreviewed(list, state.selectedId, state.savedMarks, hidden);
    const jump = $('next-unreviewed');
    jump.disabled = state.busy || !state.nextUnseen || Boolean(state.session?.lockReason);
    jump.title = state.nextUnseen ? '현재 목록에서 다음 미검수 상자 보기' : '이 목록에서 이동할 다른 미검수 상자가 없습니다.';
    $('frame-source').textContent = state.session ? (state.synthetic ? '합성 연습' : 'AV2 Sensor') : '';
    $('frame-box-count').textContent = state.session ? `현재 프레임 상자 ${state.session.scene.publisher_boxes.length}개` : '';
    const counts = {red:0, orange:0, blue:0};
    for (const box of state.session?.scene.publisher_boxes ?? []) {
      const level = box.triage?.level;
      if (Object.hasOwn(counts, level)) counts[level]++;
    }
    for (const el of document.querySelectorAll('[data-level-count]')) {
      const text = state.session ? `${counts[el.dataset.levelCount]}개` : '—';
      if (el.textContent !== text) el.textContent = text;
    }
    $('list-count').textContent = state.session ? `필터 결과 ${list.length}개 · 미검수 ${unseen}` : '';
    $('list-empty').textContent = state.session ? '이 조건에 맞는 상자가 없습니다. 전체에서 다른 상자를 볼 수 있습니다.'
      : state.frameIssue ? '원본과 기록을 확인할 때까지 검수 목록과 저장을 잠급니다.' : '';
    $('list-empty').hidden = list.length !== 0 || (!state.session && !state.frameIssue);
    const progress = state.session ? `${state.frameIndex + 1}/${state.frames.length} · ${state.savedMarks.size}/${state.session.scene.publisher_boxes.length} 기록`
      : state.frames.length ? `${state.frameIndex + 1}/${state.frames.length} · ${state.frameIssue || '불러오는 중'}` : '';
    if ($('progress').textContent !== progress) $('progress').textContent = progress;
  }
  function selectBox(id, follow = true, revealOnMobile = true) {
    if (state.busy || !state.session || !state.session.scene.publisher_boxes.some(box => box.track_uuid === id)) return;
    storeDraft(); state.selectedId = id;
    renderInspector(); renderList(); setStatus(state.session.lockReason || '', Boolean(state.session.lockReason));
    renderProjection();
    if (follow && state.range==='focus') focusSelected(); else scheduleDraw();
    // When the inspector is below the cloud, reveal the evidence rather than the masthead.
    if (matchMedia('(max-width: 899px)').matches) {
      if (follow && revealOnMobile) $(excludedIds().has(id) ? 'inspector' : 'view-area').scrollIntoView({ block: 'start' });
    } else {
      const root=$('box-list'), row=root.querySelector('[aria-current="true"]');
      if(row){const r=row.getBoundingClientRect(), b=root.getBoundingClientRect();
        if(r.top<b.top)root.scrollTop+=r.top-b.top;else if(r.bottom>b.bottom)root.scrollTop+=r.bottom-b.bottom;}
      if(follow && revealOnMobile && $('view-area').getBoundingClientRect().top<0) window.scrollTo({top:0,behavior:'instant'});
    }
  }
  function setFilter(filter) {
    if (!state.session || state.busy || !['attention', 'red', 'orange', 'blue', 'all'].includes(filter)) return;
    storeDraft(); showFilter(filter);
    const list = filtered();
    if (!list.some(box => box.track_uuid === state.selectedId)) {
      state.selectedId = list[0]?.track_uuid ?? null;
      setStatus(state.session.lockReason || '', Boolean(state.session.lockReason));
    }
    renderInspector(); renderList();
    renderProjection();
    // A color filter keeps the current overview; a close-up follows its active box.
    if (state.range === 'focus' && state.selectedId) focusSelected();
    else if (state.range === 'focus') overview();
    else scheduleDraw();
  }
  function showFilter(filter) {
    state.filter = filter;
    for (const button of document.querySelectorAll('[data-filter]'))
      button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
    for (const button of quickColors)
      button.setAttribute('aria-pressed', String(button.dataset.quickFilter === filter));
  }
  function focusSelected() {
    const box = selection(); if (!box) return;
    overviewSize = null;
    setRange('focus');
    state.camera = fitSourceCamera(box);
    scheduleDraw();
  }
  function setRange(range) {
    state.range=range; $('focus-selected').setAttribute('aria-pressed',String(range==='focus'));
    $('show-overview').setAttribute('aria-pressed',String(range==='overview'));renderEvidence();
  }
  function overview() {
    if (!state.session) return;
    setRange('overview');
    fitOverview(canvas.getBoundingClientRect());
    scheduleDraw();
  }
  function fitOverview({width, height}) {
    paintedFraming=manualFraming=null;
    overviewSize = {width, height};
    state.camera = fitSceneOverview(state.session.scene, width, height);
  }
  function takeCameraControl() {
    manualFraming=paintedFraming; // Freeze what the user saw, not what a later resize paints.
    overviewSize=null;
  }
  function editorOffset(rect) {
    if(!state.session || !state.camera || state.range!=='overview' || !splitLayout.matches ||
      editorPanel.hidden || !editorPanel.open){manualFraming=null;return 0;}
    if(rect.height<=window.innerHeight)return 0; // Temporarily fits; keep the manual framing.
    if(!overviewSize)return manualFraming ? manualFraming.offset*(rect.height/manualFraming.height) : 0;
    if(rect.top>=0)return 0;
    // This source bound is independent of scroll. Calculate it once per fitted view, not per scroll event.
    overviewSize.room??=overviewScrollRoom(state.session.scene,state.camera,rect.width,rect.height);
    return Math.min(-rect.top,overviewSize.room);
  }
  function scheduleDraw() {
    syncZoomButtons();
    if (state.redrawFrame !== null) return;
    state.redrawFrame = requestAnimationFrame(() => { state.redrawFrame = null; draw(); });
  }
  function drawPhotoControlsNow() {
    if (state.redrawFrame !== null) cancelAnimationFrame(state.redrawFrame);
    state.redrawFrame = null;
    draw();
  }
  function draw() {
    const rect = canvas.getBoundingClientRect();
    const width = rect.width, height = rect.height;
    if (!width || !height || !ctx) return;
    photoSize.fit(rect);
    if (overviewSize && state.session && (width !== overviewSize.width || height !== overviewSize.height))
      fitOverview(rect);
    paintedFraming={offset:editorOffset(rect),height};
    const ratio = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = INK.navy; ctx.fillRect(0, 0, width, height);
    state.hits = []; state.faces = [];
    if (!state.session || !state.camera) return;
    const view = sceneProjection(state.camera,width,height,paintedFraming.offset);
    const points = state.session.scene.points || [];
    const stride = state.renderPlan?.stride ?? 1;
    const selectedBox=selection(), focused=state.range==='focus' && selectedBox;
    const region=focused ? focusNeighborhood(selectedBox) : null, crop=focused ? currentCrop() : null;
    const palette=['#586a78','#748998','#a1b2bd','#d3dce0'];
    let lastColor = -1;
    for (let i = 0; i < points.length; i += stride) {
      const point = points[i];
      const projected=sampleProjection(view,point,width,height,region,crop);if(!projected)continue;
      const band=region ? 0 : Math.max(0,Math.min(3,Math.floor((Number(point[3])||0)*4)));
      if(band!==lastColor){ctx.fillStyle=region ? INK.context : palette[band];lastColor=band;}
      const size=region ? 1.3 : projected.depth<15 ? 2 : 1.3;
      ctx.fillRect(projected.x-size/2,projected.y-size/2,size,size);
    }
    // Remove geometry before projection, strokes AND edge/face picking. Keep sensor points.
    const hidden = excludedIds();
    const bare=hidden.has(state.selectedId);
    paintCropRows(ctx,view,width,height,crop,false,bare);
    const all = state.session.scene.publisher_boxes.filter(box => !hidden.has(box.track_uuid));
    const markCandidates = [];
    let selectedCorners=null;
    const drawSourceBox = box => {
      const selected = box.track_uuid === state.selectedId;
      const corners = boxCorners(box, true).map(view.point);
      const wire=paintSourceWire(ctx,box,corners,selected,region);if(!wire)return;
      if(selected)selectedCorners=corners;
      state.hits.push(...wire.hits);state.faces.push(...wire.faces);
      const symbol = state.savedMarks.get(box.track_uuid)?.symbol;
      if (symbol) {
        const candidate = {id:box.track_uuid, symbol, corners};
        if (selected) markCandidates.unshift(candidate); else markCandidates.push(candidate);
      }
    };
    for(const box of all)if(box.track_uuid!==state.selectedId)drawSourceBox(box);
    paintCropRows(ctx,view,width,height,crop,true,bare);
    if(selectedBox&&!bare)drawSourceBox(selectedBox);
    const preview=selectedBox&&!bare && facePreview?.key===draftKey(state.session.frame.timestamp_ns,selectedBox.track_uuid)?facePreview:null;
    const selectedDraft=state.draft?.id===selectedBox?.track_uuid?state.draft:null;
    const proposal=!bare && humanProposal(selectedBox,preview?withFaceGeometry(selectedDraft,preview.size,preview.center):selectedDraft);
    if (proposal?.drawable) {
      const corners = proposalWireCorners(proposal.box).map(view.point);
      ctx.strokeStyle = '#75edcf'; ctx.lineWidth = 3; ctx.setLineDash([8, 5]);
      ctx.beginPath();
      for (const [a, b] of EDGES) {
        if (!corners[a] || !corners[b]) continue;
        ctx.moveTo(corners[a].x, corners[a].y); ctx.lineTo(corners[b].x, corners[b].y);
      }
      ctx.stroke(); ctx.setLineDash([]);
    }
    const localRect=b=>({left:b.left-rect.left,right:b.right-rect.left,top:b.top-rect.top,bottom:b.bottom-rect.top});
    const relative=el=>localRect(el.getBoundingClientRect());
    const blocked=markObstacles.filter(el=>!el.hidden).map(relative);
    const box=bare?null:selectedBox;
    const target={box,frame:state.session.frame.timestamp_ns,corners:selectedCorners??[],width,height,blocked,
      editing:!!preview || (state.dirty && selectedDraft?.verdict==='correct')};
    // A tall custom window can leave less than one single-line name beside it on a phone.
    // Let the name wrap in the actual free strip; do not move the grabbed edge or hide its ID.
    const badge=$('canvas-target');
    if(photoInset.open && photoInset.hasAttribute('data-window-height')){
      const card=relative(photoInset), free=`${Math.max(1,Math.max(card.left,width-card.right)-7)}px`;
      if(badge.style.getPropertyValue('--beside-photo')!==free)badge.style.setProperty('--beside-photo',free);
    }else if(badge.style.getPropertyValue('--beside-photo'))badge.style.removeProperty('--beside-photo');
    const plan=targetView.paint(target);
    const label=badge.hidden?null:relative(badge);
    const occupied=photoSize.dock(rect,(size,controls)=>chooseInsetCorner(width,height,size.width,size.height,
      {target:plan?.bounds,anchor:plan?.anchor,obstacles:label?[...blocked,label]:blocked,controls,
        preferred:controls?.corner}),plan?.anchor,label ? label.right-label.left : 0).map(localRect);
    blocked.push(...occupied);
    // The card and its pinned choices are separate obstacles; the gap is still usable by the name.
    if(plan && label && occupied.some(r=>label.left<r.right && r.left<label.right && label.top<r.bottom && r.top<label.bottom))targetView.paint(target);
    if(markCandidates.length && !badge.hidden)blocked.push(relative(badge));
    $('crowded-marks').hidden = !paintReviewMarks(markLayer, markCandidates, width, height, blocked);
  }
  function clearFrame(issue = '') {
    state.frameIssue = issue;
    state.session = null; state.selectedId = null; state.draft = null; state.dirty = false;
    state.checkedScene = null; state.checkedProjection = null; state.projectionError = null;
    resetCamera();
    state.savedMarks = new Map(); markLayer.replaceChildren(); targetView.clear(); $('crowded-marks').hidden = true;
    state.hits = []; state.faces = []; state.pointers.clear(); state.previousPinch = null;
    state.renderPlan = null; state.camera = null; overviewSize = null; focusLayer.clear();
    paintedFraming=manualFraming=null;
    renderCategorySummary();
    $('canvas-empty').textContent = issue || '점군을 불러오는 중입니다…'; $('canvas-empty').hidden = false;
    $('source-badge').textContent = issue ? '출처 미확인' : '출처 확인 중';
    for (const id of ['scene-info', 'point-display', 'source-credit']) $(id).textContent = '';
    for (const id of ['source-link', 'terms-link']) { $(id).hidden = true; $(id).removeAttribute('href'); }
    setStatus(issue ? `${issue} · 저장 잠금` : '', Boolean(issue)); renderInspector(); renderList(); scheduleDraw();
  }
  async function loadFrame(index, { fromQueue = false, linkedId = null } = {}) {
    if (!Number.isInteger(index) || index < 0 || index >= state.frames.length) return;
    if (!fromQueue) state.pendingLink = ''; // A manual frame choice wins even if its load fails.
    storeDraft();
    const serial = ++state.requestSerial, queue = state.queueSerial, frame = state.frames[index];
    const current = () => serial === state.requestSerial && queue === state.queueSerial;
    state.frameIndex = index; clearFrame();
    $('frame-picker').value = String(index); $('load-error').hidden = true; $('load-error-text').textContent = '';
    setBusy(true);
    try {
      const sessionLoad = loadFrameSession(fetch, frame);
      state.photoTarget = { frame, sessionLoad, controller: new AbortController() };
      if (state.cameraIndex !== undefined) void showCamera(state.photoTarget);
      const session = await sessionLoad;
      if (!current()) return;
      state.session = session;
      state.savedMarks = savedReviewMarks(session.frame.timestamp_ns, session.review);
      state.renderPlan = pointRenderPlan(frame.point_count, session.scene.points?.length ?? 0);
      $('scene-info').textContent = `원본 장면: ${session.frame.scene || '정보 없음'} · 시각: ${session.frame.timestamp_ns}`;
      const count = n => Number(n).toLocaleString('ko-KR');
      $('point-display').textContent = `원본 ${count(frame.point_count)}개 · 장면 배경 표본 ${count(state.renderPlan.shown)}개` +
        (frame.point_count > state.renderPlan.shown ? ' (일부 점)' : '');
      for (const box of session.scene.publisher_boxes) {
        const base = state.localBases.get(draftKey(session.frame.timestamp_ns, box.track_uuid));
        if (state.localDrafts.has(draftKey(session.frame.timestamp_ns, box.track_uuid)) && base &&
          (base.revision !== session.review.revision || base.source !== session.scene.source_sha256 ||
          base.annotation !== session.scene.annotation_sha256 || base.model !== session.scene.model_snapshot_sha256))
          session.lockReason = '검수본의 개정 또는 출처가 바뀌었습니다. 현재 입력을 유지한 채 저장을 잠갔습니다.';
      }
      const linked = linkedId !== null && session.scene.publisher_boxes.some(box => box.track_uuid === linkedId);
      if (linked) showFilter('all');
      const list = filtered();
      const hidden = excludedIds();
      state.selectedId = linked ? linkedId
        : nextUnreviewed(list, null, state.savedMarks, hidden) ?? (list.find(box => !hidden.has(box.track_uuid)) ?? list[0])?.track_uuid ?? null;
      $('canvas-empty').hidden = true;
      $('source-credit').textContent = state.synthetic
        ? `${session.scene.credit || '합성 연습 자료'} · ${session.scene.license_id || '시험 자료'}`
        : `${session.scene.credit || 'Argoverse 2 Sensor · © 2018–2022 Argo AI, LLC'} · ${session.scene.license_id || 'CC BY-NC-SA 4.0'}`;
      $('source-badge').textContent = sourceBadgeText(session.scene.license_id, state.synthetic);
      const sourceUrl = session.scene.source_url;
      $('source-link').hidden = state.synthetic || typeof sourceUrl !== 'string' || !/^https:\/\//.test(sourceUrl);
      $('terms-link').hidden = state.synthetic || !termsUrl;
      if (!$('source-link').hidden) $('source-link').href = sourceUrl;
      if (!$('terms-link').hidden) $('terms-link').href = termsUrl;
      if (state.categoryIndex) {
        if (state.categoryIndex.annotation_sha256 !== session.scene.annotation_sha256) {
          state.categoryIndex = null;
          state.categoryError = '원본 주석이 바뀌었습니다. 종류 집계를 다시 확인해 주세요.';
        } else state.categoryReviews.set(session.frame.timestamp_ns, structuredClone(session.review));
      }
      startEvidence(session);renderInspector(); renderList(); setBusy(false);
      renderProjection();renderCategorySummary();
      // Selecting the initial or linked record does not request a close-up.
      if (state.range === 'focus' && state.selectedId) focusSelected(); else overview();
      if (session.lockReason) setStatus(session.lockReason, true);
      else if (linkedId !== null && !linked) setStatus('링크의 상자를 찾지 못해 이 프레임의 기본 목록을 표시합니다.');
      if (!state.categoryIndex && !state.categoryError && !state.categoryLoading) void loadCategorySummary();
      state.pendingLink = ''; // Only the current, successfully opened frame can consume the link here.
      return session;
    } catch (error) {
      if (!current()) return;
      ++state.requestSerial; // Even a delayed valid photo/decode cannot reopen a failed target.
      const conflict = frame.review_status === 'conflict' || error.status === 409;
      clearFrame(conflict ? '기록 확인 필요' : '프레임 확인 필요'); setBusy(false);
      $('canvas-empty').textContent = conflict ? '기록 확인 필요 · 저장된 기록은 보존됩니다.' : '프레임을 열 수 없습니다.';
      showError(conflict
        ? `기록 확인 필요: ${frame.review_error || error.message} 이 프레임의 저장을 잠갔습니다. 다른 프레임은 계속 검수할 수 있습니다.`
        : `${error.message} 원본·검수본을 확인한 뒤 다시 불러오세요.`);
    }
  }
  async function loadQueue(index = null) {
    storeDraft();
    const queue = ++state.queueSerial, serial = ++state.requestSerial;
    const current = () => queue === state.queueSerial && serial === state.requestSerial;
    ++state.projectionSerial;
    state.projectionIndex = null; state.projectionError = null; state.projectionPending = null;
    ++state.categorySerial;
    state.categoryIndex = null; state.categoryReviews = new Map();
    state.categoryLoading = false; state.categoryError = null;
    clearFrame(); setBusy(false); // Allow navigation in the last verified list while retrying.
    try {
      const data = await jsonRequest(fetch, '/api/frames');
      if (!current()) return;
      if (!Array.isArray(data.frames) || !data.frames.length ||
          data.frames.some(frame => typeof frame.timestamp_ns !== 'string' || !/^\d{1,30}$/.test(frame.timestamp_ns)))
        throw new Error('검토할 프레임 목록이 올바르지 않습니다.');
      state.frames = data.frames;
      void readQueueCamera(data.frames);
      const sceneNames = [...new Set(data.frames.map(frame => frame.scene))];
      $('frame-picker').replaceChildren(...data.frames.map((frame, index) => {
        const option = document.createElement('option'); option.value = String(index);
        option.textContent = `${sceneNames.length > 1 ? `장면 ${sceneNames.indexOf(frame.scene) + 1} · ` : ''}프레임 ${index + 1} / ${data.frames.length}${
          frame.review_status === 'conflict' ? ' · 기록 확인 필요' : ''}`;
        return option;
      }));
      state.synthetic = data.synthetic === true;
      $('synthetic-banner').hidden = !state.synthetic;
      $('model-note').textContent = data.model_note || 'AI의 검토 우선순위는 시범 규칙이며 승인이나 검증된 정확도가 아닙니다.';
      $('load-error').hidden = true;
      const target = linkedTarget(state.pendingLink, state.frames);
      return loadFrame(target?.index ?? (index===null ? resumeFrameIndex(state.frames) : Math.min(index, state.frames.length - 1)), { fromQueue: true, linkedId: target?.id });
    } catch (error) {
      if (!current()) return;
      state.frames = []; state.cameraIndex = null; state.cameraManifest?.abort(); state.cameraManifest = null;
      state.synthetic = false; $('synthetic-banner').hidden = true; $('model-note').textContent = '';
      $('frame-picker').replaceChildren();
      clearFrame('목록 확인 필요'); setBusy(false); showError(`${error.message} 잠시 뒤 다시 시도해 주세요.`);
      $('canvas-empty').textContent = '목록을 열 수 없습니다.';
    }
  }
  function reportAutosave(phase, message) {
    const failed=phase==='failed'||phase==='conflict';
    const wasBlocked=!$('save-recovery').hidden;
    $('saved-state').dataset.phase=phase;
    showSavedState(failed?'저장하지 못했어요':phase==='incomplete'?'작성 중':message);
    $('save-recovery').hidden=!failed;
    $('open-saved-review').hidden=phase!=='conflict';
    setStatus(failed ? (phase==='conflict'?'다른 창의 기록이 바뀌었어요. 내 입력은 그대로예요.':'입력은 그대로예요. 다시 시도해 주세요.')
      : phase==='incomplete' ? readinessHint(message) : '',failed);
    // Retry can verify the old write and return to a newer unfinished reason, not just to “saved”.
    if(failed || wasBlocked || phase==='saved')setBusy(state.busy);
  }
  function readinessHint(fallback) {
    const d=state.draft;
    if(!d?.verdict)return '판단을 고르면 기록돼요.';
    if((d.verdict==='hold'||d.verdict==='exclude') && !d.note.trim())return '이유를 적으면 저장돼요.';
    if(d.verdict==='correct' && !humanProposal(selection(),d))return '크기나 분류를 바꾸면 저장돼요. 원본이 맞다면 확인을 눌러 주세요.';
    return fallback;
  }
  function recordVerified({session,draft,previousRevision,written,latest}) {
    if(session!==state.session || draft.id!==state.selectedId)return;
    if(written)rebaseVerifiedDraftBases(state.localDrafts,state.localBases,session,previousRevision);
    state.savedMarks=savedReviewMarks(session.frame.timestamp_ns,session.review);
    if(latest) {
      const key=draftKey(session.frame.timestamp_ns,draft.id);
      state.localDrafts.delete(key);state.localBases.delete(key);state.beforeExclude.delete(key);
      state.dirty=false;
      // Don't rebuild the text/number inputs here: a verified autosave must not steal the caret or close a disclosure.
      state.draft=draftFor(session,draft.id);
      if(state.draft.verdict==='exclude'){$('undo-exclude').hidden=true;$('saved-exclude-hint').hidden=false;}
    }
    refreshHumanPreview();refreshEvidence();renderProjection();renderList();scheduleDraw();
    if(written)refreshCategorySummaryAfterSave(session);
  }
  // The latest navigation request wins. Never let an earlier success release a newer edit.
  async function leave(action) {
    const serial=++navSerial;
    if(autosave.blocked)return;
    if(faceEditor?.dirty){
      if(!window.confirm('아직 적용하지 않은 상자 크기가 있어요. 이 변경을 취소하고 이동할까요?'))return;
      faceEditor.cancel();
    }
    if(autosave.active && !await autosave.flush())return;
    if(serial!==navSerial || autosave.blocked || !autosave.reset())return;
    composing=false;
    return action(); // An incomplete form stays in its own per-ID draft until revisited.
  }
  function next() {
    const session=state.session;
    if(!session || state.busy || session.lockReason)return;
    const id=nextBoxId(session.scene.publisher_boxes,state.filter,state.selectedId,new Set([...excludedIds(),...state.savedMarks.keys()]));
    if(id){selectBox(id);return;}
    const index=nextFrameIndex(state.frames,state.frameIndex,state.filter);
    if(index!==null){void loadFrame(index);return;}
    if(state.nextUnseen){selectBox(state.nextUnseen);return;}
    setStatus('이 목록에 더 이동할 상자가 없어요.');
  }
  $('face-save-retry').addEventListener('click',()=>{
    if(!autosave.blocked)return;
    $('save-recovery').scrollIntoView({block:'center'});$('retry-save').focus({preventScroll:true});
  });
  $('retry-save').addEventListener('click',async()=>{
    if(!autosave.blocked)return;
    $('retry-save').disabled=true;
    try {await autosave.retry();} finally {$('retry-save').disabled=false;}
  });
  $('open-saved-review').addEventListener('click',()=>{
    if(!autosave.blocked || !state.session || !window.confirm('이 상자의 저장되지 않은 입력을 버리고, 먼저 저장된 기록을 열까요?'))return;
    if(!autosave.abandon())return;
    const key=draftKey(state.session.frame.timestamp_ns,state.selectedId),id=state.selectedId;
    state.localDrafts.delete(key);state.localBases.delete(key);state.beforeExclude.delete(key);state.dirty=false;
    $('save-recovery').hidden=true;void loadFrame(state.frameIndex,{linkedId:id});
  });
  window.addEventListener('beforeunload',event=>{
    if(state.localDrafts.size || autosave.active || faceEditor?.dirty){event.preventDefault();event.returnValue='';}
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden && autosave.active)void autosave.flush();});
  function setMode(mode) {
    state.mode = mode;
    $('mode-pan').setAttribute('aria-pressed', String(mode === 'pan'));
    $('mode-orbit').setAttribute('aria-pressed', String(mode === 'orbit'));
  }
  for (const [id, name] of CATEGORIES) {
    const option = document.createElement('option'); option.value = id; option.textContent = `${name} (${id})`;
    $('category').append(option);
  }
  document.querySelectorAll('[data-filter]').forEach(button =>
    button.addEventListener('click', () => leave(()=>setFilter(button.dataset.filter))));
  for (const button of quickColors) button.addEventListener('click', () => {
    if (state.busy || !state.session) return;
    const level = button.dataset.quickFilter;
    showWorklist(true);
    void leave(()=>setFilter(state.filter === level ? 'all' : level));
  });
  document.querySelectorAll('[data-verdict]').forEach(button =>
    button.addEventListener('click', () => chooseVerdict(button.dataset.verdict)));
  $('undo-exclude').addEventListener('click', undoExclusion);
  $('next-unreviewed').addEventListener('click', () => {
    if (state.busy || !state.session || state.session.lockReason || !state.nextUnseen) return;
    void leave(()=>{if(state.nextUnseen)selectBox(state.nextUnseen);$('selected-heading').focus({preventScroll:true});});
  });
  $('find-excluded').addEventListener('click', () => {
    if (state.busy || !state.session) return;
    const hidden = excludedIds();
    const list = visibleBoxes(state.session.scene.publisher_boxes, 'all').filter(box => hidden.has(box.track_uuid));
    if (!list.length) return;
    const next = list[(list.findIndex(box => box.track_uuid === state.selectedId) + 1) % list.length].track_uuid;
    void leave(()=>{if (!filtered().some(box => box.track_uuid === next)) setFilter('all');
      selectBox(next,true,false);$('selected-heading').focus();});
  });
  $('box-list').addEventListener('click', event => {
    const id = event.target.closest('button[data-id]')?.dataset.id;
    if (!id) return;
    const keyboard = event.detail === 0;
    void leave(() => {
      selectBox(id);
      // Activating an item returns to its evidence, but tabbing/arrows in the list do not.
      // Never leave keyboard focus on a row that has just scrolled out of sight.
      if (keyboard && state.selectedId === id) {
        if (excludedIds().has(id)) $('selected-heading').focus();
        else canvas.focus({preventScroll:true});
      }
    });
  });
  $('review-note').addEventListener('input', event => {
    if (!state.draft || state.busy || state.session?.lockReason) return;
    state.draft.note = event.target.value;
    if (state.draft.note.trim()) event.target.removeAttribute('aria-invalid');
    markDirty({composing:composing || event.isComposing});
  });
  $('review-note').addEventListener('compositionstart',()=>{composing=true;if(state.dirty)autosave.edit(state.session,state.draft,{composing:true});});
  $('review-note').addEventListener('compositionend',event=>{composing=false;if(!state.draft || state.busy || state.session?.lockReason)return;state.draft.note=event.target.value;markDirty();});
  $('review-note').addEventListener('blur',()=>{if(!composing && autosave.active)void autosave.flush();});
  $('advanced').addEventListener('input', event => {
    if (!state.draft || state.busy || state.session?.lockReason) return;
    const target = event.target;
    if (target.id === 'category') state.draft.category = target.value;
    else if (target.dataset.part) state.draft[target.dataset.part][Number(target.dataset.index)] = target.valueAsNumber;
    else return;
    if (!['hold','correct'].includes(state.draft.verdict)) chooseVerdict('correct',false);
    else {markDirty();refreshEvidence();}
    scheduleDraw();
  });
  $('advanced').addEventListener('change',()=>{if(autosave.active)void autosave.flush();});
  $('edit-rotation').addEventListener('change', event => {
    if (!state.draft || !selection()) return;
    $('rotation-fields').hidden = !event.target.checked;
    if (!event.target.checked) {
      const box = selection();
      state.draft.quaternion = [box.qw, box.qx, box.qy, box.qz];
      fillNumbers($('quaternion-fields'), state.draft.quaternion, 'quaternion', ['W', 'X', 'Y', 'Z']);
      markDirty();
      refreshEvidence(); // Drop the face preview if its rotation changed, not just because the checkbox closed.
      scheduleDraw();
    }
  });
  $('save-next').addEventListener('click',()=>leave(next));
  $('frame-picker').addEventListener('change',event=>{const index=Number(event.target.value);event.target.value=String(state.frameIndex);void leave(()=>loadFrame(index));});
  $('frame-prev').addEventListener('click',()=>leave(()=>loadFrame(state.frameIndex-1)));
  $('frame-next').addEventListener('click',()=>leave(()=>loadFrame(state.frameIndex+1)));
  $('retry').addEventListener('click',()=>leave(()=>loadQueue(state.frameIndex)));
  $('focus-selected').addEventListener('click', focusSelected);
  $('show-overview').addEventListener('click', overview);
  photoInset.addEventListener('toggle',()=>{renderPhotoThumb();scheduleDraw();});
  $('camera-reference').addEventListener('click',()=>{
    const record=state.cameraReadyRecord;
    if(!record || record.synchronized || state.session?.frame.timestamp_ns!==record.lidar_timestamp_ns)return;
    state.inlineReference=record;renderPhotoThumb();$('camera-expand').focus({preventScroll:true});
  });
  $('camera-expand').addEventListener('click', () => {
    if (state.cameraReadyRecord && state.cameraUrl && !$('camera-dialog').open) {
      state.projectionVisible = true;
      $('camera-dialog').showModal();
      renderProjection(); // Clear old SVG lines before the first paint, even on a rapid reopen.
    }
  });
  $('projection-toggle').addEventListener('click', () => {
    if ($('projection-toggle').disabled) return;
    state.projectionVisible = !state.projectionVisible;
    renderProjection();
  });
  $('camera-large').addEventListener('load', positionProjection);
  window.addEventListener('resize', positionProjection);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(positionProjection).observe($('camera-large'));
  $('camera-close').addEventListener('click', () => $('camera-dialog').close());
  $('camera-dialog').addEventListener('close', () => {
    if (!$('camera-dialog').open) projectionMessage('', false);
  });
  wireGuideDialog($('guide-open'), $('guide-close'), $('guide-dialog'));
  $('category-details').addEventListener('toggle', () => {
    if ($('category-details').open && !state.categoryLoading) void loadCategorySummary();
  });
  document.querySelectorAll('[data-category-scope]').forEach(button => button.addEventListener('click', () => {
    state.categoryScope = button.dataset.categoryScope;
    for (const choice of document.querySelectorAll('[data-category-scope]'))
      choice.setAttribute('aria-pressed', String(choice === button));
    renderCategorySummary();
  }));
  $('mode-pan').addEventListener('click', () => { setMode('pan'); canvas.focus({ preventScroll: true }); });
  $('mode-orbit').addEventListener('click', () => { setMode('orbit'); canvas.focus({ preventScroll: true }); });
  canvas.addEventListener('wheel', event => {
    if (!state.camera) return; event.preventDefault();
    adjustZoom(Math.exp(Math.max(-20, Math.min(20, event.deltaY * .001))));
  }, { passive: false });
  canvas.addEventListener('pointerdown', event => {
    if (photoSize.pinnedCorner) return; // A second finger during an inset drag is not a cloud pick.
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    state.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, startX: event.clientX,
      startY: event.clientY, dragged: false });
  });
  canvas.addEventListener('pointermove', event => {
    const pointer = state.pointers.get(event.pointerId);
    if (!pointer || !state.camera) return;
    const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
    if (Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) > 5) pointer.dragged = true;
    pointer.x = event.clientX; pointer.y = event.clientY;
    if (state.pointers.size === 2) {
      const pair = [...state.pointers.values()];
      const distance = Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y);
      if (state.previousPinch && distance > 10) adjustZoom(state.previousPinch / distance);
      state.previousPinch = distance;
      scheduleDraw(); return;
    }
    if (!pointer.dragged) return;
    const rect = canvas.getBoundingClientRect();
    takeCameraControl();
    state.camera = moveCamera(state.camera, dx, dy, rect.width, rect.height,
      event.shiftKey ? (state.mode === 'pan' ? 'orbit' : 'pan') : state.mode);
    scheduleDraw();
  });
  const endPointer = event => {
    const pointer = state.pointers.get(event.pointerId);
    state.pointers.delete(event.pointerId); state.previousPinch = null;
    if (!pointer || pointer.dragged || state.pointers.size || !state.session) return;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    const id = pickBoxAt(x, y, event.pointerType, state.hits, state.faces);
    if (id && !state.busy && !excludedIds().has(id)) {
      void leave(()=>{if (!filtered().some(box => box.track_uuid === id)) setFilter('all');
        selectBox(id,false);});
    }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', event => { state.pointers.delete(event.pointerId); state.previousPinch = null; });
  document.addEventListener('keydown', event => {
    const target = event.target;
    if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey ||
        target?.matches?.('input, textarea, select, [contenteditable], [role=textbox]')) return;
    if (target !== canvas) return; // List and page arrows retain their native scrolling/keyboard action.
    const command = cameraShortcut({ key: event.key, code: event.code,
      shiftKey: event.shiftKey, mode: state.mode });
    if (!command || (event.repeat && command.kind === 'mode')) return;
    if (command.kind === 'mode') setMode(command.mode);
    else if (!state.camera || !state.session) return;
    else if (command.kind === 'focus') focusSelected();
    else if (command.kind === 'overview') overview();
    else if (command.kind === 'zoom') adjustZoom(command.factor);
    else if (command.kind === 'move') {
      const rect = canvas.getBoundingClientRect();
      takeCameraControl();
      state.camera = moveCamera(state.camera, command.dx, command.dy, rect.width, rect.height,
        command.mode);
    }
    event.preventDefault();
    if (command.kind === 'move') scheduleDraw();
  });
  $('face-locate').addEventListener('click',()=>{
    if(!facePreview || !state.session || facePreview.key!==draftKey(state.session.frame.timestamp_ns,state.selectedId))return;
    overview();$('view-area').scrollIntoView({block:'start'});canvas.focus({preventScroll:true});
  });
  $('return-to-size').addEventListener('click',()=>{
    if(!facePreview)return;
    $('object-views').scrollIntoView({block:'start'});$('face-edit-cancel').focus({preventScroll:true});
  });
  $('retry-focus').addEventListener('click',()=>{if(state.session)startEvidence(state.session);});
  const faceResize=new ResizeObserver(renderEvidence);for(const el of faceCanvases)faceResize.observe(el);
  // Painting changes the caption/outline key and therefore the observed parent card. Do it
  // outside ResizeObserver delivery so a real size change cannot feed back into that pass.
  new ResizeObserver(() => requestAnimationFrame(renderPhotoThumb)).observe(photoInset.querySelector('.photo-thumb'));
  const sizeChoices = photoInset.querySelector('#camera-size-controls');
  window.addEventListener('resize', () => {
    if (!sizeChoices.hidden) drawPhotoControlsNow();
    else if (manualFraming?.offset) scheduleDraw(); // The viewport can cross the canvas height without resizing the canvas.
  });
  const dockResize = new ResizeObserver(scheduleDraw);
  dockResize.observe(photoInset); dockResize.observe(canvas); dockResize.observe(sizeChoices);
  window.addEventListener('scroll',()=>{
    if(!overviewSize || !editorPanel.open || editorPanel.hidden || !splitLayout.matches)return;
    const rect=canvas.getBoundingClientRect();
    if(rect.bottom>0 && rect.top<window.innerHeight && editorOffset(rect)!==paintedFraming?.offset)scheduleDraw();
  },{passive:true});
  loadQueue();
}