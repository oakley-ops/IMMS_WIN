import { useEffect, useRef } from 'react';

export const BADGE_ACTIVITY_KEY = 'badgeLastActivity';

const ACTIVITY_EVENTS = ['keydown', 'mousedown', 'touchstart', 'wheel'] as const;
const WRITE_THROTTLE_MS = 5000;
const CHECK_INTERVAL_MS = 10000;

/** The stored last-activity time, or 0 when it is missing, corrupt or storage is unreadable. */
function readStamp(): number {
  try {
    const value = Number(localStorage.getItem(BADGE_ACTIVITY_KEY));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

function writeStamp(time: number): void {
  try {
    localStorage.setItem(BADGE_ACTIVITY_KEY, String(time));
  } catch {
    /* storage unavailable: the in-memory clock still enforces the limit */
  }
}

/**
 * Ends a badge session after `idleMinutes` without input. The last-activity time lives in
 * localStorage so the kiosk's periodic page reload can't reset (or dodge) the idle clock;
 * an in-memory copy keeps the limit enforced if storage is unreadable or corrupt.
 * Key presses with Ctrl, Alt or Meta held (like the kiosk's Ctrl+R) are not activity.
 * `onIdle` fires at most once per activation.
 */
export function useBadgeIdleLogout(opts: { active: boolean; idleMinutes: number; onIdle: () => void }): void {
  const { active, idleMinutes } = opts;
  const onIdleRef = useRef(opts.onIdle);
  onIdleRef.current = opts.onIdle;

  useEffect(() => {
    if (!active) return;

    const limitMs = idleMinutes * 60 * 1000;
    let fired = false;
    let lastWrite = 0;

    // A valid stored time (possibly stale after a reload) wins; otherwise start the clock now.
    const stored = readStamp();
    let lastActivity = stored || Date.now();
    if (!stored) writeStamp(lastActivity);

    const check = () => {
      if (fired) return;
      if (Date.now() - Math.max(readStamp(), lastActivity) > limitMs) {
        fired = true;
        onIdleRef.current();
      }
    };

    check();

    const onActivity = (event: Event) => {
      // The kiosk's periodic Ctrl+R is not a person at the station (same rule as useBadgeScanner)
      if (event instanceof KeyboardEvent && (event.ctrlKey || event.altKey || event.metaKey)) return;
      const now = Date.now();
      lastActivity = now;
      if (now - lastWrite < WRITE_THROTTLE_MS) return;
      lastWrite = now;
      writeStamp(now);
    };

    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, onActivity));
    const timer = window.setInterval(check, CHECK_INTERVAL_MS);

    return () => {
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity));
      window.clearInterval(timer);
    };
  }, [active, idleMinutes]);
}
