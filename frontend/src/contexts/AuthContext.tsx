import React, { createContext, useContext, useState, useEffect } from 'react';
import axiosInstance from '../utils/axios';
import { hasPermission, getPermissionsForRole } from '../utils/permissions';
import { badgeApi, badgeErrorMessage, BadgeConfig } from '../services/badgeApi';
import { useBadgeIdleLogout, BADGE_ACTIVITY_KEY } from '../hooks/useBadgeIdleLogout';

interface User {
  id: number;
  username: string;
  name: string;
  role: string;
  technician_id?: number;
  technician_name?: string;
  badge_id?: string;
  auth?: 'badge';
}

interface AuthContextType {
  isAuthenticated: boolean;
  user: User | null;
  login: (username: string, password: string, rememberMe?: boolean) => Promise<{ token: string; user: User }>;
  logout: () => void;
  loading: boolean;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  hasPermission: (permission: string) => boolean;
  userRole: string | null;
  badgeConfig: BadgeConfig;
  badgeConfigLoaded: boolean;
  loginWithBadge: (badgeId: string) => Promise<{ token: string; user: User }>;
  endBadgeSession: (message?: string) => void;
  badgeError: string | null;
  clearBadgeError: () => void;
}

const DEFAULT_BADGE_CONFIG: BadgeConfig = { enabled: false, idleMinutes: 3 };

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [badgeConfig, setBadgeConfig] = useState<BadgeConfig>(DEFAULT_BADGE_CONFIG);
  const [badgeConfigLoaded, setBadgeConfigLoaded] = useState(false);
  const [badgeError, setBadgeError] = useState<string | null>(null);

  // Get the user's role as a convenience property
  const userRole = user?.role || null;

  useEffect(() => {
    // Only clear token on page close if "Remember Me" was not checked
    // and this isn't a badge session (the kiosk reloads itself periodically)
    const handleUnload = () => {
      const rememberMe = localStorage.getItem('rememberMe') === 'true';
      const badgeSession = localStorage.getItem('authMethod') === 'badge';
      if (!rememberMe && !badgeSession) {
        localStorage.removeItem('token');
      }
    };

    window.addEventListener('beforeunload', handleUnload);

    checkAuthStatus();

    // Badge settings never block the app: any failure leaves badge login off
    let cancelled = false;
    badgeApi
      .getConfig()
      .then((config) => {
        if (!cancelled) setBadgeConfig(config);
      })
      .catch(() => {})
      .then(() => {
        if (!cancelled) setBadgeConfigLoaded(true);
      });

    // Cleanup
    return () => {
      cancelled = true;
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, []);

  const checkAuthStatus = async () => {
    try {
      const token = localStorage.getItem('token');
      if (token) {
        axiosInstance.defaults.headers.common['Authorization'] = `Bearer ${token}`;
        const response = await axiosInstance.get('/api/v1/auth/verify');
        const verified = response.data.user;
        setUser(verified.auth === 'badge' ? { ...verified, name: verified.technician_name } : verified);
        setIsAuthenticated(true);
      }
    } catch (error) {
      console.error('Auth check error:', error);
      handleLogout();
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('rememberMe');
    localStorage.removeItem('authMethod');
    localStorage.removeItem(BADGE_ACTIVITY_KEY);
    delete axiosInstance.defaults.headers.common['Authorization'];
    setUser(null);
    setIsAuthenticated(false);
  };

  const login = async (username: string, password: string, rememberMe: boolean = false) => {
    try {
      const response = await axiosInstance.post('/api/v1/auth/login', { username, password });
      const { token, user } = response.data;
      localStorage.setItem('token', token);
      localStorage.setItem('rememberMe', rememberMe.toString());
      localStorage.removeItem('authMethod');
      axiosInstance.defaults.headers.common['Authorization'] = `Bearer ${token}`;
      setUser(user);
      setIsAuthenticated(true);
      return { token, user };
    } catch (error: any) {
      console.error('Login error:', error);
      throw new Error(error.response?.data?.message || 'Login failed');
    }
  };

  const loginWithBadge = async (badgeId: string) => {
    try {
      const { token, user: badgeUser } = await badgeApi.login(badgeId);
      const signedIn: User = { ...badgeUser, name: badgeUser.technician_name };
      localStorage.setItem('token', token);
      localStorage.setItem('authMethod', 'badge');
      localStorage.setItem(BADGE_ACTIVITY_KEY, String(Date.now()));
      axiosInstance.defaults.headers.common['Authorization'] = `Bearer ${token}`;
      setBadgeError(null);
      setUser(signedIn);
      setIsAuthenticated(true);
      return { token, user: signedIn };
    } catch (error: any) {
      throw new Error(badgeErrorMessage(error, 'Badge login failed'));
    }
  };

  const endBadgeSession = (message?: string) => {
    if (message) setBadgeError(message);
    handleLogout();
  };

  const clearBadgeError = () => setBadgeError(null);

  // Badge sessions end after a few idle minutes (no warning countdown)
  useBadgeIdleLogout({
    // Wait for the configured limit so a reload can't be judged against the 3-minute default
    active: user?.auth === 'badge' && badgeConfigLoaded,
    idleMinutes: badgeConfig.idleMinutes,
    onIdle: handleLogout,
  });

  const changePassword = async (currentPassword: string, newPassword: string) => {
    try {
      await axiosInstance.post('/api/v1/auth/change-password', {
        currentPassword,
        newPassword
      });
    } catch (error: any) {
      console.error('Change password error:', error);
      throw new Error(error.response?.data?.message || 'Failed to change password');
    }
  };

  // Permission check function that uses the hasPermission utility
  const checkPermission = (permission: string): boolean => {
    return hasPermission(userRole || undefined, permission);
  };

  // Set up axios interceptor for token expiration
  useEffect(() => {
    const interceptor = axiosInstance.interceptors.response.use(
      response => response,
      error => {
        if (error.response?.status === 401) {
          handleLogout();
        }
        return Promise.reject(error);
      }
    );

    return () => {
      axiosInstance.interceptors.response.eject(interceptor);
    };
  }, []);

  return (
    <AuthContext.Provider value={{
      isAuthenticated,
      user,
      login,
      logout: handleLogout,
      loading,
      changePassword,
      hasPermission: checkPermission,
      userRole,
      badgeConfig,
      badgeConfigLoaded,
      loginWithBadge,
      endBadgeSession,
      badgeError,
      clearBadgeError
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
