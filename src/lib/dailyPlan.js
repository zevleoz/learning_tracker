import { useCallback, useSyncExternalStore } from 'react';

const event = 'yb:daily-plan';
const temporary = new Map();

function read(key) {
  if (temporary.has(key)) return temporary.get(key);
  try { return localStorage.getItem(key); } catch { return null; }
}

function subscribe(listener) {
  window.addEventListener(event, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(event, listener);
    window.removeEventListener('storage', listener);
  };
}

export function usePlanValue(key) {
  const value = useSyncExternalStore(subscribe, () => read(key));
  const write = useCallback(update => {
    const next = typeof update === 'function' ? update(read(key)) : update;
    try {
      localStorage.setItem(key, next);
      temporary.delete(key);
    } catch {
      temporary.set(key, next);
    }
    window.dispatchEvent(new Event(event));
    return !temporary.has(key);
  }, [key]);
  return [value, write];
}

export function usePlanPreference(userId) {
  const [value, write] = usePlanValue('yb.plan.visible.' + userId);
  return [value !== 'off', enabled => write(enabled ? 'on' : 'off')];
}

export function useFocusPreference(userId) {
  const [value, write] = usePlanValue('yb.focus.enabled.' + userId);
  return [value !== 'off', enabled => write(enabled ? 'on' : 'off')];
}
