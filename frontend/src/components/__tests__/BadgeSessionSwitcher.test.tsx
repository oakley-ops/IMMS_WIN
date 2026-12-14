import React from 'react';
import { act, render, screen } from '@testing-library/react';
import BadgeSessionSwitcher from '../BadgeSessionSwitcher';
import { swipe } from '../../test-utils/keyboard';

const mockUseAuth = jest.fn();
jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

const CURRENT = '3F2A91C07B44';
const OTHER = '9D8C7B6A5E41';

const badgeUser = { id: 7, username: 'tech', name: 'Ana', role: 'tech', technician_name: 'Ana', badge_id: CURRENT, auth: 'badge' };

describe('BadgeSessionSwitcher', () => {
  const loginWithBadge = jest.fn();
  const endBadgeSession = jest.fn();

  beforeEach(() => {
    jest.useFakeTimers();
    loginWithBadge.mockReset();
    endBadgeSession.mockReset();
    mockUseAuth.mockReturnValue({ user: badgeUser, loginWithBadge, endBadgeSession });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('a different badge switches the tech', async () => {
    loginWithBadge.mockResolvedValue({ token: 't', user: { ...badgeUser, technician_name: 'Ben', badge_id: OTHER } });
    render(<BadgeSessionSwitcher />);
    swipe(OTHER);
    await act(async () => {
      await Promise.resolve();
    });
    expect(loginWithBadge).toHaveBeenCalledWith(OTHER);
    expect(screen.getByText('Now checking out as Ben')).toBeInTheDocument();
    expect(endBadgeSession).not.toHaveBeenCalled();
  });

  it('the same badge does nothing', () => {
    render(<BadgeSessionSwitcher />);
    swipe(CURRENT);
    expect(loginWithBadge).not.toHaveBeenCalled();
    expect(endBadgeSession).not.toHaveBeenCalled();
  });

  it('an unknown badge ends the session with the reason', async () => {
    loginWithBadge.mockRejectedValue(new Error('Badge not registered'));
    render(<BadgeSessionSwitcher />);
    swipe(OTHER);
    await act(async () => {
      await Promise.resolve();
    });
    expect(endBadgeSession).toHaveBeenCalledWith('Badge not registered');
  });

  it('stays quiet in password sessions', () => {
    mockUseAuth.mockReturnValue({ user: { ...badgeUser, auth: undefined }, loginWithBadge, endBadgeSession });
    render(<BadgeSessionSwitcher />);
    swipe(OTHER);
    expect(loginWithBadge).not.toHaveBeenCalled();
    expect(endBadgeSession).not.toHaveBeenCalled();
  });
});
