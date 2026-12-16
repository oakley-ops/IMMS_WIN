import { describe, it, expect } from 'vitest';

const { stripBadgeNumbers } = require('./stripBadgeNumbers');

describe('stripBadgeNumbers', () => {
  it('removes the badge numbers a call row carries and keeps everything else', () => {
    const calledAt = new Date('2026-12-14T10:00:00Z');
    const out = stripBadgeNumbers({
      call_id: 7,
      status: 'in_progress',
      operator_badge_id: 'OP-SECRET-1',
      operator_name: 'Joe',
      technician_badge_id: 'TECH-SECRET-1',
      technician_id: 3,
      technician_name: 'Tech A',
      resolved_at: null,
      called_at: calledAt,
    });
    expect(out).toEqual({
      call_id: 7,
      status: 'in_progress',
      operator_name: 'Joe',
      technician_id: 3,
      technician_name: 'Tech A',
      resolved_at: null,
      called_at: calledAt,
    });
    expect(out.called_at).toBeInstanceOf(Date);
  });

  it('removes a badge_id inside a nested object, and works through arrays', () => {
    const out = stripBadgeNumbers({
      action: 'call_created',
      call: { call_id: 7, operator_badge_id: 'OP-SECRET-1', badge: { badge_id: 'OP-SECRET-1', person_name: 'Joe' } },
      history: [{ call_id: 6, technician_badge_id: 'TECH-SECRET-1' }],
    });
    expect(out).toEqual({
      action: 'call_created',
      call: { call_id: 7, badge: { person_name: 'Joe' } },
      history: [{ call_id: 6 }],
    });
  });

  it('does not change its input', () => {
    const row = { call_id: 7, operator_badge_id: 'OP-SECRET-1' };
    stripBadgeNumbers(row);
    expect(row).toEqual({ call_id: 7, operator_badge_id: 'OP-SECRET-1' });
  });

  it('passes through values that are not objects', () => {
    expect(stripBadgeNumbers(null)).toBeNull();
    expect(stripBadgeNumbers(undefined)).toBeUndefined();
    expect(stripBadgeNumbers(5)).toBe(5);
    expect(stripBadgeNumbers('text')).toBe('text');
  });
});
