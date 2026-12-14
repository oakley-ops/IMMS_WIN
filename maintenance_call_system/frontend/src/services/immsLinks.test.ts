import { describe, it, expect, vi, afterEach } from 'vitest';
import { immsTechniciansUrl } from './immsLinks';

describe('immsTechniciansUrl', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('points at /technicians on the IMMS origin from the login URL', () => {
    vi.stubEnv('NEXT_PUBLIC_IMMS_LOGIN_URL', 'http://localhost:3100/login');
    expect(immsTechniciansUrl()).toBe('http://localhost:3100/technicians');
  });

  it('falls back to the default IMMS dev origin when the env is unset', () => {
    vi.stubEnv('NEXT_PUBLIC_IMMS_LOGIN_URL', '');
    expect(immsTechniciansUrl()).toBe('http://localhost:3000/technicians');
  });
});
