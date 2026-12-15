import { renderHook, act } from '@testing-library/react';
import { useBadgeIdleLogout, BADGE_ACTIVITY_KEY } from '../useBadgeIdleLogout';

const MIN = 60 * 1000;

describe('useBadgeIdleLogout', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    localStorage.clear();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('logs out after the idle minutes pass with no activity', () => {
    const onIdle = jest.fn();
    renderHook(() => useBadgeIdleLogout({ active: true, idleMinutes: 3, onIdle }));
    act(() => {
      jest.advanceTimersByTime(3 * MIN + 10 * 1000);
    });
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('activity keeps the session alive', () => {
    const onIdle = jest.fn();
    renderHook(() => useBadgeIdleLogout({ active: true, idleMinutes: 3, onIdle }));
    act(() => {
      jest.advanceTimersByTime(2 * MIN);
      window.dispatchEvent(new Event('keydown'));
      jest.advanceTimersByTime(2 * MIN);
    });
    expect(onIdle).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(MIN + 10 * 1000);
    });
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("the kiosk's Ctrl+R refresh neither refreshes the stored time nor postpones the logout", () => {
    const onIdle = jest.fn();
    renderHook(() => useBadgeIdleLogout({ active: true, idleMinutes: 3, onIdle }));
    const stamped = localStorage.getItem(BADGE_ACTIVITY_KEY);
    act(() => {
      jest.advanceTimersByTime(2 * MIN);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', ctrlKey: true }));
    });
    expect(localStorage.getItem(BADGE_ACTIVITY_KEY)).toBe(stamped);
    act(() => {
      jest.advanceTimersByTime(MIN + 10 * 1000);
    });
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it.each(['altKey', 'metaKey'])('a key pressed with %s is not activity either', (modifier) => {
    const onIdle = jest.fn();
    renderHook(() => useBadgeIdleLogout({ active: true, idleMinutes: 3, onIdle }));
    act(() => {
      jest.advanceTimersByTime(2 * MIN);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', [modifier]: true }));
      jest.advanceTimersByTime(MIN + 10 * 1000);
    });
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('a plain key press refreshes the stored time and postpones the logout', () => {
    const onIdle = jest.fn();
    renderHook(() => useBadgeIdleLogout({ active: true, idleMinutes: 3, onIdle }));
    const stamped = localStorage.getItem(BADGE_ACTIVITY_KEY);
    act(() => {
      jest.advanceTimersByTime(2 * MIN);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' }));
    });
    expect(localStorage.getItem(BADGE_ACTIVITY_KEY)).not.toBe(stamped);
    act(() => {
      jest.advanceTimersByTime(MIN + 10 * 1000);
    });
    expect(onIdle).not.toHaveBeenCalled();
  });

  it('a click with Ctrl held still counts as activity (only key presses are filtered)', () => {
    const onIdle = jest.fn();
    renderHook(() => useBadgeIdleLogout({ active: true, idleMinutes: 3, onIdle }));
    act(() => {
      jest.advanceTimersByTime(2 * MIN);
      window.dispatchEvent(new MouseEvent('mousedown', { ctrlKey: true }));
      jest.advanceTimersByTime(MIN + 10 * 1000);
    });
    expect(onIdle).not.toHaveBeenCalled();
  });

  it('writes activity at most once every 5 seconds', () => {
    renderHook(() => useBadgeIdleLogout({ active: true, idleMinutes: 3, onIdle: jest.fn() }));
    act(() => {
      jest.advanceTimersByTime(1000);
      window.dispatchEvent(new Event('mousedown'));
    });
    const first = localStorage.getItem(BADGE_ACTIVITY_KEY);
    act(() => {
      jest.advanceTimersByTime(2000);
      window.dispatchEvent(new Event('wheel'));
    });
    expect(localStorage.getItem(BADGE_ACTIVITY_KEY)).toBe(first);
    act(() => {
      jest.advanceTimersByTime(4000);
      window.dispatchEvent(new Event('touchstart'));
    });
    expect(localStorage.getItem(BADGE_ACTIVITY_KEY)).not.toBe(first);
  });

  it('a reload with recent activity keeps the session', () => {
    localStorage.setItem(BADGE_ACTIVITY_KEY, String(Date.now() - 60 * 1000));
    const onIdle = jest.fn();
    renderHook(() => useBadgeIdleLogout({ active: true, idleMinutes: 3, onIdle }));
    expect(onIdle).not.toHaveBeenCalled();
  });

  it('a reload after the idle limit logs out at once', () => {
    localStorage.setItem(BADGE_ACTIVITY_KEY, String(Date.now() - 4 * MIN));
    const onIdle = jest.fn();
    renderHook(() => useBadgeIdleLogout({ active: true, idleMinutes: 3, onIdle }));
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('calls onIdle only once per activation', () => {
    localStorage.setItem(BADGE_ACTIVITY_KEY, String(Date.now() - 4 * MIN));
    const onIdle = jest.fn();
    renderHook(() => useBadgeIdleLogout({ active: true, idleMinutes: 3, onIdle }));
    act(() => {
      jest.advanceTimersByTime(60 * 1000);
    });
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('does nothing for password sessions', () => {
    localStorage.setItem(BADGE_ACTIVITY_KEY, String(Date.now() - 10 * MIN));
    const onIdle = jest.fn();
    renderHook(() => useBadgeIdleLogout({ active: false, idleMinutes: 3, onIdle }));
    act(() => {
      jest.advanceTimersByTime(10 * MIN);
    });
    expect(onIdle).not.toHaveBeenCalled();
  });

  it('a missing timestamp is set to now on mount', () => {
    renderHook(() => useBadgeIdleLogout({ active: true, idleMinutes: 3, onIdle: jest.fn() }));
    expect(localStorage.getItem(BADGE_ACTIVITY_KEY)).toBe(String(Date.now()));
  });

  it('a corrupt stored value is restamped and the session still logs out after the limit', () => {
    localStorage.setItem(BADGE_ACTIVITY_KEY, 'abc');
    const onIdle = jest.fn();
    renderHook(() => useBadgeIdleLogout({ active: true, idleMinutes: 3, onIdle }));
    expect(Number.isFinite(Number(localStorage.getItem(BADGE_ACTIVITY_KEY)))).toBe(true);
    expect(onIdle).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(3 * MIN + 10 * 1000);
    });
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('unreadable storage does not crash and still logs out after the limit', () => {
    const spy = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    try {
      const onIdle = jest.fn();
      renderHook(() => useBadgeIdleLogout({ active: true, idleMinutes: 3, onIdle }));
      act(() => {
        jest.advanceTimersByTime(3 * MIN + 10 * 1000);
      });
      expect(onIdle).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });
});
