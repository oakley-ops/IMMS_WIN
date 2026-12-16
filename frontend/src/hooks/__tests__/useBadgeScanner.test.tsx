import React, { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useBadgeScanner } from '../useBadgeScanner';
import { swipe, typeKeys } from '../../test-utils/keyboard';

const BADGE = '3F2A91C07B44';

function Harness({ onScan, enabled = true }: { onScan: (id: string) => void; enabled?: boolean }) {
  const [value, setValue] = useState('');
  useBadgeScanner({ onScan, enabled });
  return <input aria-label="search" value={value} onChange={(e) => setValue(e.target.value)} />;
}

describe('useBadgeScanner', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('a reader-speed burst ending in Enter is a scan', () => {
    const onScan = jest.fn();
    render(<Harness onScan={onScan} />);
    expect(swipe(BADGE)).toBe(false);
    expect(onScan).toHaveBeenCalledTimes(1);
    expect(onScan).toHaveBeenCalledWith(BADGE);
  });

  it('a burst without Enter is a scan after a short pause', () => {
    const onScan = jest.fn();
    render(<Harness onScan={onScan} />);
    typeKeys(BADGE, { gapMs: 5 });
    act(() => {
      jest.advanceTimersByTime(200);
    });
    expect(onScan).toHaveBeenCalledTimes(1);
    expect(onScan).toHaveBeenCalledWith(BADGE);
  });

  it('hand typing is never a scan', () => {
    const onScan = jest.fn();
    render(<Harness onScan={onScan} />);
    typeKeys(BADGE, { gapMs: 120 });
    fireEvent.keyDown(document.body, { key: 'Enter' });
    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(onScan).not.toHaveBeenCalled();
  });

  it('a fast seven-key burst is still too short to be a badge', () => {
    const onScan = jest.fn();
    render(<Harness onScan={onScan} />);
    expect(swipe('gaskets', { gapMs: 20 })).toBe(true);
    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(onScan).not.toHaveBeenCalled();
  });

  it('keys pressed with Ctrl, Alt or Meta are ignored', () => {
    const onScan = jest.fn();
    render(<Harness onScan={onScan} />);
    typeKeys('3F2A9', { gapMs: 5 });
    act(() => {
      jest.advanceTimersByTime(5);
    });
    fireEvent.keyDown(document.body, { key: 'r', ctrlKey: true });
    typeKeys('1C07B44', { gapMs: 5 });
    act(() => {
      jest.advanceTimersByTime(5);
    });
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(onScan).toHaveBeenCalledTimes(1);
    expect(onScan).toHaveBeenCalledWith(BADGE);
  });

  it('a swipe into a focused text box leaves the box as it was', () => {
    const onScan = jest.fn();
    render(<Harness onScan={onScan} />);
    const input = screen.getByLabelText('search') as HTMLInputElement;
    input.focus();
    typeKeys('pu', { gapMs: 150 });
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    swipe(BADGE);
    expect(input.value).toBe('pu');
    expect(onScan).toHaveBeenCalledTimes(1);
    expect(onScan).toHaveBeenCalledWith(BADGE);
  });

  it('a held key is never a scan', () => {
    const onScan = jest.fn();
    render(<Harness onScan={onScan} />);
    fireEvent.keyDown(document.body, { key: 'a' });
    for (let i = 0; i < 12; i++) {
      act(() => {
        jest.advanceTimersByTime(30);
      });
      fireEvent.keyDown(document.body, { key: 'a', repeat: true });
    }
    act(() => {
      jest.advanceTimersByTime(30);
    });
    expect(fireEvent.keyDown(document.body, { key: 'Enter' })).toBe(true);
    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(onScan).not.toHaveBeenCalled();
  });

  it('keydown events with no key (browser autofill) are skipped mid-swipe without an error', () => {
    const onScan = jest.fn();
    const uncaught: unknown[] = [];
    const onError = (e: ErrorEvent) => {
      uncaught.push(e.error);
      e.preventDefault();
    };
    window.addEventListener('error', onError);
    try {
      render(<Harness onScan={onScan} />);
      typeKeys(BADGE.slice(0, 4), { gapMs: 5 });
      // Saved-password autofill fires plain `keydown` Events (no `key`) on the first keypress
      document.body.dispatchEvent(new Event('keydown', { bubbles: true }));
      document.body.dispatchEvent(new Event('keydown', { bubbles: true }));
      expect(swipe(BADGE.slice(4))).toBe(false);
      expect(uncaught).toEqual([]);
      expect(onScan).toHaveBeenCalledTimes(1);
      expect(onScan).toHaveBeenCalledWith(BADGE);
    } finally {
      window.removeEventListener('error', onError);
    }
  });

  it('does nothing while disabled', () => {
    const onScan = jest.fn();
    render(<Harness onScan={onScan} enabled={false} />);
    expect(swipe(BADGE)).toBe(true);
    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(onScan).not.toHaveBeenCalled();
  });
});
