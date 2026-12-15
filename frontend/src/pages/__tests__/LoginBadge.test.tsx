import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Login from '../Login';
import { swipe } from '../../test-utils/keyboard';

const mockUseAuth = jest.fn();
jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

const BADGE = '3F2A91C07B44';
const badgeUser = { id: 7, username: 'tech', name: 'Ana', role: 'tech', technician_name: 'Ana', badge_id: BADGE, auth: 'badge' };

const renderLogin = (url = '/login') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/" element={<div>dashboard page</div>} />
      </Routes>
    </MemoryRouter>
  );

describe('Login with badge login', () => {
  const loginWithBadge = jest.fn();
  const clearBadgeError = jest.fn();
  const base = {
    isAuthenticated: false,
    loading: false,
    user: null,
    login: jest.fn(),
    badgeConfig: { enabled: true, idleMinutes: 3 },
    badgeConfigLoaded: true,
    loginWithBadge,
    clearBadgeError,
    badgeError: null,
  };

  beforeEach(() => {
    jest.useFakeTimers();
    loginWithBadge.mockReset();
    clearBadgeError.mockReset();
    mockUseAuth.mockReturnValue(base);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows the swipe prompt when badge login is on', () => {
    renderLogin();
    expect(screen.getByText('Swipe your badge')).toBeInTheDocument();
    expect(screen.getByText('Hold it to the reader')).toBeInTheDocument();
    expect(screen.getByText('Sign in with username & password')).toBeInTheDocument();
  });

  it('a swipe signs in and goes to the dashboard', async () => {
    loginWithBadge.mockResolvedValue({ token: 'tok', user: badgeUser });
    renderLogin();
    swipe(BADGE);
    await act(async () => {
      await Promise.resolve();
    });
    expect(loginWithBadge).toHaveBeenCalledWith(BADGE);
    expect(screen.getByText('dashboard page')).toBeInTheDocument();
  });

  it('a refused swipe shows the reason', async () => {
    loginWithBadge.mockRejectedValue(new Error('Badge not registered'));
    renderLogin();
    swipe(BADGE);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText('Badge not registered')).toBeInTheDocument();
  });

  it('shows a stored badge error and clears it on the next swipe', async () => {
    mockUseAuth.mockReturnValue({ ...base, badgeError: 'Badge turned off' });
    loginWithBadge.mockRejectedValue(new Error('Badge not registered'));
    renderLogin();
    expect(screen.getByText('Badge turned off')).toBeInTheDocument();
    swipe(BADGE);
    expect(clearBadgeError).toHaveBeenCalled();
    await act(async () => {
      await Promise.resolve();
    });
  });

  it('the password form is one click away', () => {
    renderLogin();
    expect(screen.getByLabelText(/Username/)).not.toHaveFocus();
    fireEvent.click(screen.getByText('Sign in with username & password'));
    expect(screen.getByLabelText(/Username/)).toBeVisible();
    expect(screen.getByLabelText(/Password/)).toBeVisible();
  });

  it('with badge login off the page is the classic form', () => {
    mockUseAuth.mockReturnValue({ ...base, badgeConfig: { enabled: false, idleMinutes: 3 } });
    renderLogin();
    expect(screen.getByLabelText(/Username/)).toBeVisible();
    expect(screen.getByLabelText(/Username/)).toHaveFocus();
    expect(screen.queryByText('Swipe your badge')).not.toBeInTheDocument();
    expect(screen.queryByText('Sign in with username & password')).not.toBeInTheDocument();
  });

  it('shows Loading until the badge settings arrive', () => {
    mockUseAuth.mockReturnValue({ ...base, badgeConfigLoaded: false });
    renderLogin();
    expect(screen.getByText('Loading...')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Username/)).not.toBeInTheDocument();
  });

  describe('returnTo', () => {
    const originalLocation = window.location;
    const replace = jest.fn();
    beforeEach(() => {
      replace.mockReset();
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: { ...originalLocation, replace },
      });
    });
    afterEach(() => {
      Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
    });

    it('honors returnTo after a swipe', async () => {
      loginWithBadge.mockResolvedValue({ token: 'tok', user: { ...badgeUser, technician_name: 'Nguyễn Văn Ân', name: 'Nguyễn Văn Ân' } });
      renderLogin('/login?returnTo=' + encodeURIComponent('http://localhost:3003/'));
      swipe(BADGE);
      await act(async () => {
        await Promise.resolve();
      });
      expect(replace).toHaveBeenCalledTimes(1);
      const target = replace.mock.calls[0][0] as string;
      expect(target).toMatch(/^http:\/\/localhost:3003\/#token=tok&user=/);
      const encoded = decodeURIComponent(target.split('&user=')[1]);
      const decoded = JSON.parse(decodeURIComponent(escape(atob(encoded))));
      expect(decoded.technician_name).toBe('Nguyễn Văn Ân');
    });
  });
});

describe('Login password form refusals', () => {
  it('shows the message of a rejected password login', async () => {
    const login = jest.fn().mockRejectedValue(new Error('Techs sign in with their badge'));
    mockUseAuth.mockReturnValue({
      isAuthenticated: false,
      loading: false,
      user: null,
      login,
      badgeConfig: { enabled: false, idleMinutes: 3 },
      badgeConfigLoaded: true,
      loginWithBadge: jest.fn(),
      clearBadgeError: jest.fn(),
      badgeError: null,
    });
    renderLogin();
    fireEvent.change(screen.getByLabelText(/Username/), { target: { value: 'tech' } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: 'shared' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Login' }));
    });
    expect(login).toHaveBeenCalled();
    expect(screen.getByText('Techs sign in with their badge')).toBeInTheDocument();
  });
});
