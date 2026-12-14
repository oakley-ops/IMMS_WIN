import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { AuthProvider, useAuth } from '../AuthContext';
import mockAxios from '../../__mocks__/axios';
import { badgeApi } from '../../services/badgeApi';
import { BADGE_ACTIVITY_KEY } from '../../hooks/useBadgeIdleLogout';

jest.mock('../../services/badgeApi', () => ({
  badgeApi: { getConfig: jest.fn(), login: jest.fn() },
  badgeErrorMessage: (err: any, fallback: string) =>
    err?.response?.data?.error || err?.response?.data?.message || fallback,
}));

const mockedBadgeApi = badgeApi as jest.Mocked<typeof badgeApi>;

let auth: ReturnType<typeof useAuth>;
const Probe: React.FC = () => {
  auth = useAuth();
  return (
    <div>
      <span data-testid="loading">{String(auth.loading)}</span>
      <span data-testid="authed">{String(auth.isAuthenticated)}</span>
    </div>
  );
};

const badgeUser = {
  id: 3,
  username: 'tech',
  role: 'tech',
  technician_id: 12,
  technician_name: 'Pat Tech',
  badge_id: '123456789012',
  auth: 'badge' as const,
};

const renderAuth = async () => {
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>
  );
  await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
};

describe('AuthContext badge sessions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    mockedBadgeApi.getConfig.mockResolvedValue({ enabled: true, idleMinutes: 5 });
  });

  it('loginWithBadge signs in as the technician', async () => {
    mockedBadgeApi.login.mockResolvedValue({ token: 'badge-token', user: badgeUser });
    await renderAuth();

    await act(async () => {
      await auth.loginWithBadge('123456789012');
    });

    expect(auth.user?.technician_name).toBe('Pat Tech');
    expect(auth.user?.name).toBe('Pat Tech');
    expect(auth.isAuthenticated).toBe(true);
    expect(localStorage.getItem('authMethod')).toBe('badge');
    expect(localStorage.getItem('token')).toBe('badge-token');
    expect(localStorage.getItem(BADGE_ACTIVITY_KEY)).not.toBeNull();
    expect(mockAxios.defaults.headers.common['Authorization']).toBe('Bearer badge-token');
    expect(auth.badgeConfig).toEqual({ enabled: true, idleMinutes: 5 });
  });

  it('a page unload keeps a badge session', async () => {
    mockedBadgeApi.login.mockResolvedValue({ token: 'badge-token', user: badgeUser });
    await renderAuth();
    await act(async () => {
      await auth.loginWithBadge('123456789012');
    });

    window.dispatchEvent(new Event('beforeunload'));
    expect(localStorage.getItem('token')).toBe('badge-token');
  });

  it('a page unload still drops a password session without remember me', async () => {
    localStorage.setItem('token', 'pw-token');
    mockAxios.get.mockResolvedValue({ data: { user: { id: 1, username: 'a', name: 'A', role: 'admin' } } });
    await renderAuth();

    window.dispatchEvent(new Event('beforeunload'));
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('a refused badge throws the server message and stays signed out', async () => {
    mockedBadgeApi.login.mockRejectedValue({
      response: { status: 403, data: { message: 'Badge not registered', code: 'badge_unknown' } },
    });
    await renderAuth();

    await act(async () => {
      await expect(auth.loginWithBadge('nope')).rejects.toThrow('Badge not registered');
    });

    expect(auth.isAuthenticated).toBe(false);
    expect(auth.user).toBeNull();
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('badge config falls back to off when the API fails', async () => {
    mockedBadgeApi.getConfig.mockRejectedValue(new Error('network'));
    await renderAuth();

    expect(auth.badgeConfig).toEqual({ enabled: false, idleMinutes: 3 });
  });

  it('endBadgeSession signs out and keeps the message for the login page', async () => {
    mockedBadgeApi.login.mockResolvedValue({ token: 'badge-token', user: badgeUser });
    await renderAuth();
    await act(async () => {
      await auth.loginWithBadge('123456789012');
    });

    act(() => {
      auth.endBadgeSession('Badge turned off');
    });

    expect(auth.isAuthenticated).toBe(false);
    expect(auth.badgeError).toBe('Badge turned off');
    expect(localStorage.getItem('token')).toBeNull();
    expect(localStorage.getItem('authMethod')).toBeNull();
    expect(localStorage.getItem(BADGE_ACTIVITY_KEY)).toBeNull();

    act(() => {
      auth.clearBadgeError();
    });
    expect(auth.badgeError).toBeNull();
  });

  it('does not idle-log-out a reloaded session on the default limit while the config is still loading', async () => {
    jest.useFakeTimers();
    try {
      localStorage.setItem('token', 'badge-token');
      localStorage.setItem('authMethod', 'badge');
      localStorage.setItem(BADGE_ACTIVITY_KEY, String(Date.now() - 4 * 60 * 1000));
      mockAxios.get.mockResolvedValue({ data: { user: badgeUser } });
      let resolveConfig: (c: { enabled: boolean; idleMinutes: number }) => void = () => {};
      mockedBadgeApi.getConfig.mockReturnValue(new Promise((res) => { resolveConfig = res; }));

      await renderAuth();
      expect(auth.isAuthenticated).toBe(true);

      await act(async () => {
        jest.advanceTimersByTime(20 * 1000);
      });
      expect(auth.isAuthenticated).toBe(true);

      await act(async () => {
        resolveConfig({ enabled: true, idleMinutes: 10 });
      });
      expect(auth.isAuthenticated).toBe(true);

      await act(async () => {
        jest.advanceTimersByTime(10 * 60 * 1000 + 10 * 1000);
      });
      expect(auth.isAuthenticated).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });
});
