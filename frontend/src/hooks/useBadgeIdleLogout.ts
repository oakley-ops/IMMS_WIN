import { useEffect, useRef } from 'react';

export const BADGE_ACTIVITY_KEY = 'badgeLastActivity';

const ACTIVITY_EVENTS = ['keydown', 'mousedown', 'touchstart', 'wheel'] as const;
const WRITE_THROTTLE_MS = 5000;
const CHECK_INTERVAL_MS = 10000;

/**
 * Ends a badge session after `idleMinutes` without input. The last-activity time lives in
 * localStorage so the kiosk's periodic page reload can't reset (or dodge) the idle clock.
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

    const stamp = () => {
      try {
        localStorage.setItem(BADGE_ACTIVITY_KEY, String(Date.now()));
      } catch {
        /* storage unavailable: idle check below treats it as no timestamp */
      }
    };

    const check = () => {
      if (fired) return;
      const stored = Number(localStorage.getItem(BADGE_ACTIVITY_KEY));
      if (stored && Date.now() - stored > limitMs) {
        fired = true;
        onIdleRef.current();
      }
    };

    if (!localStorage.getItem(BADGE_ACTIVITY_KEY)) stamp();
    check();

    const onActivity = () => {
      const now = Date.now();
      if (now - lastWrite < WRITE_THROTTLE_MS) return;
      lastWrite = now;
      stamp();
    };

    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, onActivity));
    const timer = window.setInterval(check, CHECK_INTERVAL_MS);

    return () => {
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity));
      window.clearInterval(timer);
    };
  }, [active, idleMinutes]);
}
