import {createSession, sameDecision, saveAndVerify, validateDecision} from './triage_core.mjs?v=public20';

// No secondary position store. Bare links resume a partly reviewed frame using only verified counts.
export function resumeFrameIndex(frames) {
  const usable = f => f.review_status !== 'conflict' && f.matching_box_count > 0;
  const partial = frames.findIndex(f => usable(f) && f.reviewed_count > 0 && f.reviewed_count < f.matching_box_count);
  if (partial >= 0) return partial;
  return frames.some(f => usable(f) && f.reviewed_count > 0)
    ? Math.max(0, frames.findIndex(f => usable(f) && !f.reviewed_count)) : 0;
}
const matches = (list, expected) => list.length === expected.length && expected.every(d => sameDecision(list.find(x=>x.id===d.id), d));

// One active source/box at a time. Navigation flushes a completed edit before switching;
// unfinished input remains a draft, not a review mark. No passive write on opening or selecting.
export function createReviewAutosaver(transport, {notify=()=>{}, committed=()=>{}, delay=320}={}) {
  let latest=null, failed=null, running=null, timer=null;
  async function checkedHead(session){
    const raw=await transport.get(session.frame.timestamp_ns);
    if(!raw)throw new Error('저장 기록을 확인할 수 없어요.');
    return createSession(session.frame,session.scene,raw).review;
  }
  function stopTimer(){if(timer!==null)clearTimeout(timer);timer=null;}
  function finish(job, previousRevision, written){
    const last=latest===job;
    if (last) latest=null;
    committed({...job, latest:last, written, previousRevision});
    if(last) notify('saved','저장됨');
  }
  async function drain(){
    while(latest && !failed){
      const job=latest, {session,decision,issue}=job;
      if(issue){notify('incomplete',issue);return false;}
      const previousRevision=session.review.revision;
      const repeated=!session.review.legacy_tab_only_ids?.includes(decision.id) && sameDecision(session.review.decisions.find(d=>d.id===decision.id),decision);
      notify('saving','저장 중…');
      try{
        if(repeated){
          const head=await checkedHead(session);
          if(head.revision!==previousRevision || !matches(head.decisions,session.review.decisions)){
            const err=new Error('다른 창의 기록이 바뀌었어요.');err.status=409;throw err;
          }
        }else await saveAndVerify(session,decision,transport);
      }catch(error){failed=job;session.lockReason ||= error.message;notify(error?.status===409?'conflict':'failed',session.lockReason);return false;}
      finish(job,previousRevision,!repeated);
    }
    return !failed;
  }
  function start(fn){running=Promise.resolve().then(fn).finally(()=>{running=null;});return running;}
  async function flush(){
    do {
      stopTimer();
      if(!running && (!latest || failed))return !failed;
      if(!await (running||start(drain)))return false;
    } while(latest);
    return true;
  }
  async function recover(){
    const job=failed;if(!job)return drain();
    const {session,decision}=job, base=session.review;
    try{
      const remote=await checkedHead(session);
      const expected=base.decisions.filter(d=>d.id!==decision.id).concat(decision);
      const unchanged=remote.revision===base.revision && matches(remote.decisions,base.decisions);
      const applied=!remote.legacy_tab_only_ids?.includes(decision.id) && remote.revision===base.revision+1 && matches(remote.decisions,expected);
      if(!unchanged && !applied){notify('conflict','다른 창의 기록이 바뀌었어요. 내 입력은 덮어쓰지 않았어요.');return false;}
      delete session.lockReason;failed=null;
      if(applied){session.review=remote;finish(job,base.revision,true);}
    }catch{notify('failed','기록을 다시 확인할 수 없어요. 입력은 그대로예요.');return false;}
    return drain();
  }
  return {
    get active(){return Boolean(running || timer!==null);}, get blocked(){return Boolean(failed);},
    edit(session,draft,{immediate=false,composing=false}={}){
      if(!session || !draft || failed || session.lockReason)return;
      if(latest && (latest.session!==session || latest.draft.id!==draft.id))throw new Error('다른 상자로 이동하기 전 입력을 확인해야 합니다.');
      stopTimer();const job={session,draft:structuredClone(draft),decision:null,issue:''};latest=job;
      try{job.decision=validateDecision(session,job.draft);}catch(e){job.issue=e.message;}
      if(composing)job.issue='입력 중';
      if(job.issue){notify('incomplete',job.issue);return;}
      notify('pending','저장 중…');
      if(immediate)void flush();else if(!running)timer=setTimeout(()=>{void flush();},delay);
    },
    flush,
    retry(){stopTimer();return running || start(recover);},
    // Only discard this tab's scheduler snapshot. The caller separately retains unfinished per-ID drafts.
    reset(){if(running || failed) return false;stopTimer();latest=null;return true;},
    abandon(){if(running)return false;stopTimer();latest=failed=null;return true;},
  };
}
