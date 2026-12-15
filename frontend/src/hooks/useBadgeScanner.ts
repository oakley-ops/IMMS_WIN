import { useEffect, useRef } from 'react';

export const BADGE_MIN_LENGTH = 8;
export const BADGE_MAX_GAP_MS = 50;
export const BADGE_IDLE_SUBMIT_MS = 150;

export interface BadgeScannerOptions {
  onScan: (badgeId: string) => void;
  enabled?: boolean;
}

type TextField = HTMLInputElement | HTMLTextAreaElement;

interface Burst {
  chars: string;
  lastAt: number;
  field: TextField | null;
}

const isTextField = (el: Element | null): el is TextField =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;

// Sets the value through the native setter and fires `input`, so React state follows.
function setFieldValue(field: TextField, value: string): void {
  const proto = field instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(field, value);
  else field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Detects a badge reader (a very fast keyboard) and reports the badge number.
 * Keys typed by hand are too slow to qualify, and a swipe into a focused text box
 * is removed from the box again.
 */
export function useBadgeScanner({ onScan, enabled = true }: BadgeScannerOptions): void {
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!enabled) return undefined;

    let burst: Burst | null = null;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;

    const clearIdle = () => {
      if (idleTimer !== null) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
    };

    const complete = () => {
      clearIdle();
      const finished = burst;
      burst = null;
      if (!finished || finished.chars.length < BADGE_MIN_LENGTH) return;
      const { field, chars } = finished;
      const head = chars.slice(0, BADGE_MIN_LENGTH);
      if (field && field.value.endsWith(head)) {
        setFieldValue(field, field.value.slice(0, field.value.length - head.length));
      }
      onScanRef.current(chars.trim());
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      // A held key auto-repeats faster than a reader types; readers send discrete presses
      if (event.repeat) return;
      // Saved-password autofill and some extensions fire keydown Events that carry no key
      if (typeof event.key !== 'string') return;
      const isEnter = event.key === 'Enter';
      if (!isEnter && event.key.length !== 1) return;

      const now = Date.now();
      if (burst && now - burst.lastAt > BADGE_MAX_GAP_MS) {
        clearIdle();
        burst = null;
      }

      if (isEnter) {
        if (burst && burst.chars.length >= BADGE_MIN_LENGTH) {
          event.preventDefault();
          complete();
        } else {
          clearIdle();
          burst = null;
        }
        return;
      }

      if (!burst) {
        const active = document.activeElement;
        burst = { chars: '', lastAt: now, field: isTextField(active) ? active : null };
      }
      if (burst.chars.length >= BADGE_MIN_LENGTH) event.preventDefault();
      burst.chars += event.key;
      burst.lastAt = now;

      clearIdle();
      idleTimer = setTimeout(complete, BADGE_IDLE_SUBMIT_MS);
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      clearIdle();
    };
  }, [enabled]);
}
