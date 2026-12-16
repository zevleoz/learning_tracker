import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft } from 'lucide-react';
import { useFocusPreference } from '../../lib/dailyPlan.js';
import FocusVine from './FocusVine.jsx';
import {
  emptyFocusSession, FOCUS_HEARTBEAT_MS, FOCUS_SUSPEND_MS, FOCUS_INTERVAL_MS, FOCUS_REST_MS,
  focusElapsed, focusRecordPreset, focusStorageKey, formatFocusClock,
  getFocusSession, holdFocusThought, interruptFocus, saveFocusSession,
} from '../../lib/focusSession.js';
import '../../styles/student-focus.css';

const minute = 60_000;
const createId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;

function useFocusSlot(enabled) {
  const [slot, setSlot] = useState(null);
  useEffect(() => {
    if (!enabled) { setSlot(null); return; }
    let previous;
    const find = () => {
      const next = document.getElementById('student-focus-slot');
      if (next !== previous) { previous = next; setSlot(next); }
    };
    find();
    const observer = new MutationObserver(find);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [enabled]);
  return slot;
}

function useScreenWakeLock(active) {
  const [allowed, setAllowed] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState('off');
  const supported = Boolean(globalThis.navigator?.wakeLock);

  useEffect(() => {
    if (!active || !allowed || !supported || document.hidden) {
      setStatus('off');
      return undefined;
    }
    let stopped = false;
    let sentinel;
    setStatus('loading');
    navigator.wakeLock.request('screen').then(lock => {
      sentinel = lock;
      if (stopped) { void lock.release().catch(() => {}); return; }
      setStatus(lock.released ? 'failed' : 'on');
      lock.addEventListener('release', () => { if (!stopped) setStatus('failed'); }, { once: true });
    }).catch(() => { if (!stopped) setStatus('failed'); });

    return () => {
      stopped = true;
      if (sentinel && !sentinel.released) void sentinel.release().catch(() => {});
    };
  }, [active, allowed, attempt, supported]);

  const label = !supported ? '不支持常亮' : ({
    on: '屏幕常亮 · 已开', off: '开启屏幕常亮', failed: '重试屏幕常亮', loading: '正在开启常亮',
  })[status];
  return {
    label, pressed: status === 'on', disabled: !supported || status === 'loading',
    toggle: () => {
      if (status === 'on') setAllowed(false);
      else { setAllowed(true); setAttempt(value => value + 1); }
    },
  };
}

function ThoughtList({ thoughts }) {
  return (
    <ul className="yb-focus-thoughts">
      {thoughts.map(thought => (
        <li key={thought.id}>
          <time>{new Date(thought.at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</time>
          <span>{thought.text}</span>
        </li>
      ))}
    </ul>
  );
}

const launcherLabel = {
  ready: '开始专注', focus: '返回专注', away: '继续本轮', rest: '返回休息', review: '记录本轮',
};

function StudentFocusTimer({ userId, onRecord }) {
  const [enabled] = useFocusPreference(userId);
  const slot = useFocusSlot(enabled);
  const [session, setSession] = useState(() => getFocusSession(userId));
  const state = useRef(session);
  const tab = useRef(null);
  if (!tab.current) tab.current = createId();
  const alive = useRef(true);
  const record = useRef(onRecord);
  record.current = onRecord;
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState('');
  const [awayMinutes, setAwayMinutes] = useState('');
  const [notice, setNotice] = useState('');
  const [now, setNow] = useState(Date.now);
  const [storageFailed, setStorageFailed] = useState(false);
  const dialogRef = useRef(null);
  const returnFocus = useRef(null);
  const thoughtRef = useRef(null);
  const wakeLock = useScreenWakeLock(enabled && open && session.phase === 'focus' && session.owner === tab.current);

  function reflect(next) {
    state.current = next;
    setSession(next);
    setNow(Date.now());
  }

  function persist(next) {
    setStorageFailed(!saveFocusSession(userId, next));
    reflect(next);
  }

  function relinquish(current) {
    setOpen(false);
    setPanel('');
    setNotice('');
    reflect(current);
  }

  function owned() {
    const latest = getFocusSession(userId);
    if (latest.owner === tab.current) return state.current;
    relinquish(latest);
    return null;
  }

  function claim(callback) {
    const run = () => {
      if (alive.current) callback(getFocusSession(userId));
    };
    if (navigator.locks?.request) {
      void navigator.locks.request(focusStorageKey(userId), run).catch(error => {
        if (error?.name === 'NotSupportedError' || error?.name === 'SecurityError') run();
        else if (alive.current) setNotice('暂时无法打开专注，请重试。');
      });
    } else run();
  }

  function showRecord(current) {
    dialogRef.current?.close();
    setOpen(false);
    setPanel('');
    record.current?.(focusRecordPreset(current));
  }

  function activate(task = '') {
    returnFocus.current = document.activeElement;
    claim(current => {
      let next = { ...current, owner: tab.current };
      const at = Date.now();
      if (next.phase === 'ready') {
        next = {
          ...emptyFocusSession(), id: createId(), owner: tab.current, phase: 'focus', task,
          startedAt: at, segmentAt: at, lastSeenAt: at, thoughts: current.thoughts,
        };
      } else if (next.phase === 'focus' && (current.owner !== tab.current || at - next.lastSeenAt > FOCUS_SUSPEND_MS)) {
        // A new tab resumes from the last confirmed tick.
        next = interruptFocus(next, next.lastSeenAt);
      }
      if (next.phase === 'away' && !next.returnedAt) next.returnedAt = at;
      persist(next);
      setNotice(task && next.task !== task ? '当前专注尚未结束。' : '');
      if (next.phase === 'review') showRecord(next);
      else { setPanel(''); setOpen(true); }
    });
  }

  function resumeSession(current, extraMinutes = 0) {
    const at = Date.now();
    persist({
      ...current, owner: tab.current, phase: 'focus', segmentAt: at, lastSeenAt: at,
      workMs: current.workMs + extraMinutes * minute, returnedAt: 0,
    });
    setPanel('');
    setOpen(true);
  }

  function resume(extraMinutes = 0) {
    const current = owned();
    if (current && (current.phase === 'away' || current.phase === 'rest')) {
      resumeSession(current, extraMinutes);
    }
  }

  function rest() {
    const current = owned();
    if (!current || current.phase !== 'focus') return;
    const at = Date.now();
    const workMs = focusElapsed(current, at);
    persist({
      ...holdFocusThought(current, at), phase: 'rest', workMs, gaps: true,
      restUntil: at + FOCUS_REST_MS, nextRestAt: workMs + FOCUS_INTERVAL_MS,
    });
    setPanel('');
  }

  function finish() {
    const current = owned();
    if (!current || !['focus', 'away', 'rest'].includes(current.phase)) return;
    const at = Date.now();
    const verified = current.phase === 'focus' && at - current.lastSeenAt > FOCUS_SUSPEND_MS
      ? interruptFocus(current, at)
      : current;
    const next = { ...holdFocusThought(verified, at), phase: 'review', workMs: focusElapsed(verified, at) };
    persist(next);
    showRecord(next);
  }

  useEffect(() => {
    alive.current = enabled;
    function departure() {
      const current = state.current;
      if (current.phase !== 'focus' || getFocusSession(userId).owner !== tab.current) return;
      persist(interruptFocus(current, Date.now()));
      setPanel('');
    }
    function check() {
      if (document.hidden) return;
      const current = state.current;
      if (current.owner !== tab.current || current.phase === 'ready' || current.phase === 'review') return;
      const latest = getFocusSession(userId);
      if (latest.owner !== tab.current) { relinquish(latest); return; }
      const at = Date.now();
      const age = at - current.lastSeenAt;
      if (current.phase === 'away' && !current.returnedAt) {
        // The time spent deciding what to credit is never part of the gap.
        persist({ ...current, returnedAt: at });
      } else if (current.phase === 'focus' && age > FOCUS_SUSPEND_MS) {
        persist({ ...interruptFocus(current, at), returnedAt: at });
        setPanel('');
      }
      else if (current.phase === 'focus' && age >= FOCUS_HEARTBEAT_MS) persist({ ...current, lastSeenAt: at });
      else if (current.phase === 'focus' || current.phase === 'rest' || current.phase === 'away') setNow(at);
    }
    function visibility() {
      if (document.hidden) departure();
      else check();
    }
    function syncOtherTab(event) {
      if (event.key !== focusStorageKey(userId) && event.key !== null) return;
      const latest = getFocusSession(userId);
      if (latest.owner !== tab.current) relinquish(latest);
    }
    function plan(event) {
      if (typeof event.detail === 'string') activate(event.detail.trim().slice(0, 180));
    }
    function review(event) {
      if (typeof event.detail !== 'string') return;
      const current = getFocusSession(userId);
      if (current.id !== event.detail || current.phase !== 'review' || current.owner !== tab.current) return;
      if (event.type === 'focus-resume') resumeSession(current);
      else {
        persist({ ...emptyFocusSession(), owner: tab.current, thoughts: current.thoughts });
        setOpen(false);
      }
    }
    // A record already open in another tab can still finish saving while disabled.
    if (!enabled) {
      setOpen(false);
      setPanel('');
      const current = getFocusSession(userId);
      if (current.phase === 'focus' || (current.phase === 'away' && !current.returnedAt)) {
        const paused = interruptFocus(current, current.lastSeenAt);
        persist({ ...paused, returnedAt: paused.awayAt });
      }
      window.addEventListener('focus-saved', review);
      window.addEventListener('focus-discard', review);
      return () => {
        window.removeEventListener('focus-saved', review);
        window.removeEventListener('focus-discard', review);
      };
    }
    reflect(getFocusSession(userId));
    const interval = window.setInterval(() => {
      const { phase } = state.current;
      if (phase === 'focus' || phase === 'rest' || (phase === 'away' && dialogRef.current?.open)) check();
    }, 1000);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', departure);
    window.addEventListener('pageshow', check);
    window.addEventListener('storage', syncOtherTab);
    window.addEventListener('focus-plan', plan);
    for (const type of ['focus-resume', 'focus-saved', 'focus-discard']) window.addEventListener(type, review);
    return () => {
      if (state.current.phase === 'focus' && getFocusSession(userId).owner === tab.current) {
        saveFocusSession(userId, interruptFocus(state.current, Date.now()));
      }
      alive.current = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', departure);
      window.removeEventListener('pageshow', check);
      window.removeEventListener('storage', syncOtherTab);
      window.removeEventListener('focus-plan', plan);
      for (const type of ['focus-resume', 'focus-saved', 'focus-discard']) window.removeEventListener(type, review);
    };
    // The event handlers use state and callback refs so they stay current across navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, enabled]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
    return undefined;
  }, [open]);

  useEffect(() => {
    if (panel === 'thought') thoughtRef.current?.focus();
  }, [panel]);

  function collapse() {
    dialogRef.current?.close();
    setOpen(false);
    setPanel('');
    if (returnFocus.current?.isConnected) returnFocus.current.focus({ preventScroll: true });
  }

  function retainThought() {
    const current = owned();
    if (!current?.draft.trim()) return;
    persist(holdFocusThought(current, Date.now()));
    setPanel('');
  }

  if (!enabled) return null;

  const running = session.phase === 'focus';
  const dimmed = running && panel === 'dim';
  const resting = session.phase === 'rest';
  const away = session.phase === 'away';
  const ownTab = session.owner === tab.current;
  const elapsed = focusElapsed(session, ownTab ? now : session.lastSeenAt);
  const clock = formatFocusClock(elapsed);
  const restTime = Math.max(0, session.restUntil - now);
  const shownClock = resting ? formatFocusClock(Math.ceil(restTime / 1000) * 1000) : clock;
  const sameSessionThoughts = session.thoughts.filter(thought => thought.sessionId === session.id);
  const maxAway = Math.floor(Math.max(0, (session.returnedAt || now) - session.awayAt) / minute);
  const taskLabel = session.task || (away ? '计时已暂停' : '专注中');

  return (
    <>
      {slot && createPortal(
        <>
          <div className="yb-focus-feature">
            <div className="yb-focus-feature-art" aria-hidden="true" />
            <div className="yb-focus-feature-body">
              <time className="yb-focus-home-clock" aria-label="已专注时长">{clock}</time>
              <div className="yb-focus-controls">
                <button type="button" className="yb-focus-primary" onClick={() => activate()}>
                  {launcherLabel[session.phase]} <span aria-hidden="true">→</span>
                </button>
                {session.phase !== 'ready' && <span className="yb-focus-context">{session.task || (away ? '已暂停' : resting ? '休息中' : '')}</span>}
              </div>
              {storageFailed && <p role="status">此设备无法保存专注进度。</p>}
              {!open && notice && <p role="status">{notice}</p>}
            </div>
          </div>
          {session.thoughts.length > 0 && (
            <details className="yb-focus-notebook">
              <summary>暂存的念头 <span>{session.thoughts.length}</span></summary>
              <ThoughtList thoughts={session.thoughts} />
            </details>
          )}
        </>,
        slot,
      )}
      {createPortal(
        <dialog ref={dialogRef} className="yb-focus-overlay" role="dialog" aria-label="专注" aria-modal={open || undefined}
          data-no-swipe onCancel={event => { event.preventDefault(); if (dimmed) setPanel(''); else collapse(); }}
          onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation(); }}>
          {open && dimmed && (
            <button type="button" className="yb-focus-dim" autoFocus onClick={() => setPanel('')} aria-label="退出暗屏">
              <time className="yb-focus-digits">{clock}</time>
              <span>{wakeLock.label} · 轻触退出暗屏</span>
              {elapsed >= session.nextRestAt && <span>可以歇一会儿了</span>}
            </button>
          )}
          {open && !dimmed && (
            <div className="yb-focus-layout">
              <div className="yb-focus-landscape" aria-hidden="true"><FocusVine elapsed={elapsed} running={running} /></div>
              <div className="yb-focus-nav">
                <button type="button" onClick={collapse}><ChevronLeft size={17} aria-hidden="true" />收起</button>
                {running && !panel && <button type="button" onClick={() => setPanel('dim')}>暗屏</button>}
                {running && <button type="button" aria-pressed={wakeLock.pressed} disabled={wakeLock.disabled} onClick={wakeLock.toggle}>{wakeLock.label}</button>}
              </div>
              <div className="yb-focus-reading">
                <h2>{resting ? (restTime ? '休息中' : '准备好就继续') : taskLabel}</h2>
                <time className="yb-focus-digits" aria-label={resting ? '剩余休息时间' : '已专注时长'}>{shownClock}</time>
                {storageFailed && <p role="status">此设备无法保存专注进度。</p>}
                {notice && <p role="status">{notice}</p>}
                {resting && (
                  <>
                    <p>已专注 {clock}</p>
                    {sameSessionThoughts.length > 0 && <ThoughtList thoughts={sameSessionThoughts} />}
                    <div className="yb-focus-actions">
                      <button type="button" className="yb-focus-primary" onClick={() => resume()}>继续专注</button>
                      <button type="button" onClick={finish}>结束本次</button>
                    </div>
                  </>
                )}
                {away && (
                  <>
                    <p role="status">已暂停 · {maxAway ? `离开 ${maxAway} 分钟` : '离开不足 1 分钟'}，未计入专注。</p>
                    <div className="yb-focus-actions yb-focus-away-actions">
                      <button type="button" className="yb-focus-primary" onClick={() => resume()}>继续计时</button>
                      {maxAway > 0 && <button type="button" aria-expanded={panel === 'include'} onClick={() => { setAwayMinutes(''); setPanel(panel === 'include' ? '' : 'include'); }}>补记离开时间</button>}
                      <button type="button" onClick={finish}>结束本次</button>
                    </div>
                    {panel === 'include' && (
                      <form className="yb-focus-details" onSubmit={event => {
                        event.preventDefault();
                        const value = Number(awayMinutes);
                        if (Number.isInteger(value) && value > 0 && value <= maxAway) resume(value);
                      }}>
                        <label>离开期间实际学习了几分钟？（最多 {maxAway} 分钟）
                          <input required type="number" min="1" max={maxAway} step="1" inputMode="numeric" value={awayMinutes}
                            onChange={event => setAwayMinutes(event.target.value)} autoFocus />
                        </label>
                        <button className="yb-focus-primary" type="submit">确认并继续</button>
                      </form>
                    )}
                  </>
                )}
                {running && panel === 'thought' && (
                  <form className="yb-focus-details" onSubmit={event => { event.preventDefault(); retainThought(); }}>
                    <label>休息时再看<input ref={thoughtRef} value={session.draft} maxLength={180}
                      placeholder="记下想到的事"
                      onChange={event => {
                        const current = owned();
                        if (current?.phase === 'focus') persist({ ...current, draft: event.target.value });
                      }} />
                    </label>
                    <button type="submit" className="yb-focus-primary" disabled={!session.draft.trim()}>暂存并继续</button>
                    <button type="button" onClick={() => setPanel('')}>返回</button>
                  </form>
                )}
                {running && panel !== 'thought' && (
                  <>
                    <div className="yb-focus-actions">
                      <button type="button" className="yb-focus-quiet" onClick={rest}>歇一会儿</button>
                      <button type="button" className="yb-focus-quiet" onClick={() => setPanel('thought')}>记个念头</button>
                      <button type="button" className="yb-focus-primary" onClick={finish}>结束本次</button>
                    </div>
                    {elapsed >= session.nextRestAt && <div className="yb-focus-reminder">
                      <span>已经专注 {Math.floor(elapsed / minute)} 分钟了。</span>
                      <button type="button" onClick={() => {
                        const current = owned();
                        if (current) persist({ ...current, nextRestAt: focusElapsed(current) + FOCUS_INTERVAL_MS });
                      }}>继续学习</button>
                    </div>}
                  </>
                )}
              </div>
            </div>
          )}
        </dialog>,
        document.body,
      )}
    </>
  );
}

export default function FocusTimer({ userId, onRecord }) {
  return userId ? <StudentFocusTimer key={userId} userId={userId} onRecord={onRecord} /> : null;
}
