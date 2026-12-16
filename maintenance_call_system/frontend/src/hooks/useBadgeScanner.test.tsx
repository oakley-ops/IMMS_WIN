import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import React from 'react';
import { useBadgeScanner } from './useBadgeScanner';

function Harness({ onScan }: { onScan: (badge: string) => void }) {
  useBadgeScanner({ onScan });
  return null;
}

const press = (key: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key }));

describe('useBadgeScanner', () => {
  it('keydown events with no key (browser autofill) are skipped mid-swipe without an error', () => {
    const onScan = vi.fn();
    const uncaught: unknown[] = [];
    const onError = (e: ErrorEvent) => {
      uncaught.push(e.error);
      e.preventDefault();
    };
    window.addEventListener('error', onError);
    try {
      render(<Harness onScan={onScan} />);
      '3F2A'.split('').forEach(press);
      // Saved-password autofill fires plain `keydown` Events (no `key`) on the first keypress
      window.dispatchEvent(new Event('keydown'));
      '91C07B44'.split('').forEach(press);
      press('Enter');
      expect(uncaught).toEqual([]);
      expect(onScan).toHaveBeenCalledTimes(1);
      expect(onScan).toHaveBeenCalledWith('3F2A91C07B44');
    } finally {
      window.removeEventListener('error', onError);
    }
  });
});
