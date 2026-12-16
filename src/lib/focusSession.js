const minute = 60_000;

export const FOCUS_HEARTBEAT_MS = 4000;
export const FOCUS_SUSPEND_MS = 12000;
export const FOCUS_INTERVAL_MS = 25 * minute;
export const FOCUS_REST_MS = 5 * minute;

export const emptyFocusSession = () => ({
  id: '', owner: '', phase: 'ready', task: '', startedAt: 0,
  segmentAt: 0, lastSeenAt: 0, awayAt: 0, restUntil: 0,
  workMs: 0, nextRestAt: FOCUS_INTERVAL_MS, gaps: false, thoughts: [], draft: '',
});

export function readFocusSession(value) {
  try {
    const stored = JSON.parse(value);
    if (!stored || !['ready', 'focus', 'away', 'rest', 'review'].includes(stored.phase)) {
      return emptyFocusSession();
    }
    return { ...emptyFocusSession(), ...stored };
  } catch {
    return emptyFocusSession();
  }
}

export function focusElapsed(session, now = Date.now()) {
  return Math.max(0, session.workMs +
    (session.phase === 'focus' ? Math.max(0, now - session.segmentAt) : 0));
}

export function interruptFocus(session, now) {
  if (session.phase !== 'focus') return session;
  const end = now - session.lastSeenAt > FOCUS_SUSPEND_MS ? session.lastSeenAt : now;
  return { ...session, workMs: focusElapsed(session, end), phase: 'away', awayAt: end, gaps: true };
}

export function holdFocusThought(session, now) {
  const text = session.draft.trim();
  if (!text) return session;
  return {
    ...session, draft: '',
    thoughts: [{ id: String(now), text, at: now, sessionId: session.id }, ...session.thoughts].slice(0, 100),
  };
}

const pad = value => String(value).padStart(2, '0');
const time = date => `${pad(date.getHours())}:${pad(date.getMinutes())}`;

export function formatFocusClock(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
}

export function focusRecordPreset(session) {
  const start = new Date(session.startedAt);
  const minutes = Math.floor(session.workMs / minute);
  // Record times use minute precision, and choosing the same time would mean a full day.
  const end = new Date(start);
  end.setMinutes(start.getMinutes() + minutes);
  return {
    dateStr: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
    startStr: time(start),
    endStr: minutes > 0 && minutes < 1440 ? time(end) : '',
    notes: session.task, focusTask: session.task,
    focusId: session.id, focusOwner: session.owner, focusMinutes: minutes, focusGaps: session.gaps,
  };
}

export const focusStorageKey = userId => `yb-focus-session-v1:${userId}`;
const unsaved = new Map();

export function getFocusSession(userId) {
  const key = focusStorageKey(userId);
  if (unsaved.has(key)) return unsaved.get(key);
  try { return readFocusSession(localStorage.getItem(key)); } catch { return emptyFocusSession(); }
}

export function saveFocusSession(userId, session) {
  const key = focusStorageKey(userId);
  try {
    localStorage.setItem(key, JSON.stringify(session));
    unsaved.delete(key);
    return true;
  } catch {
    unsaved.set(key, session);
    return false;
  }
}

export function isCurrentFocusReview(userId, focusId, focusOwner) {
  if (!userId || !focusId) return false;
  const session = getFocusSession(userId);
  return session.phase === 'review' && session.id === focusId && (!focusOwner || session.owner === focusOwner);
}
