import axios from 'axios';
import { API_URL } from '../config';

// Create axios instance with base configuration
const axiosInstance = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Check if we're in development mode
const isDev = process.env.NODE_ENV === 'development';

/**
 * Adds the stored session token as the Authorization header, unless the request already
 * carries one (for example a badge token sent on purpose for a single call).
 */
export function attachSessionToken<C extends { headers?: any }>(config: C): C {
  const headers = config.headers;
  if (headers) {
    const alreadySet =
      typeof headers.get === 'function'
        ? Boolean(headers.get('Authorization'))
        : Boolean(headers.Authorization || headers.authorization);
    if (!alreadySet) {
      const token = localStorage.getItem('token');
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }
  }

  // Only log in development, and never log sensitive data
  if (isDev) {
    const { method, url } = config as { method?: string; url?: string };
    console.log(`[API] ${method?.toUpperCase()} ${url}`);
  }

  return config;
}

// Add a request interceptor
axiosInstance.interceptors.request.use(
  attachSessionToken,
  (error) => {
    if (isDev) {
      console.error('[API] Request error:', error.message);
    }
    return Promise.reject(error);
  }
);

// Add a response interceptor
axiosInstance.interceptors.response.use(
  (response) => {
    // Only log in development
    if (isDev) {
      console.log(`[API] ${response.status} ${response.config.url}`);
    }
    return response;
  },
  (error) => {
    // Only log in development, without sensitive data
    if (isDev) {
      console.error(`[API] Error ${error.response?.status || 'NETWORK'} ${error.config?.url}: ${error.message}`);
    }

    // Handle unauthorized errors
    if (error.response?.status === 401) {
      // Only redirect to login if we're not already on the login page
      if (!window.location.pathname.includes('/login')) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = '/login';
      }
    }

    return Promise.reject(error);
  }
);

export default axiosInstance;
