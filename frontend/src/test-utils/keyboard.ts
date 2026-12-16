import { act, fireEvent } from '@testing-library/react';

interface KeyOptions {
  target?: Element;
  gapMs?: number;
}

const isTextField = (el: Element): el is HTMLInputElement | HTMLTextAreaElement =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;

const defaultTarget = (): Element => document.activeElement || document.body;

function advance(ms: number): void {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
}

/**
 * Types text one key at a time, advancing jest fake timers by gapMs before each keydown.
 * When the keydown isn't prevented and the target is a text field, the character is
 * appended the way a browser would.
 */
export function typeKeys(text: string, opts: KeyOptions = {}): void {
  const { gapMs = 150 } = opts;
  for (const char of text) {
    advance(gapMs);
    const target = opts.target || defaultTarget();
    const notPrevented = fireEvent.keyDown(target, { key: char });
    if (notPrevented && isTextField(target)) {
      fireEvent.change(target, { target: { value: target.value + char } });
    }
  }
}

/** A badge reader: keys 5 ms apart, then Enter. Returns false when Enter was prevented. */
export function swipe(badge: string, opts: KeyOptions = {}): boolean {
  const { gapMs = 5 } = opts;
  typeKeys(badge, { ...opts, gapMs });
  advance(gapMs);
  return fireEvent.keyDown(opts.target || defaultTarget(), { key: 'Enter' });
}
