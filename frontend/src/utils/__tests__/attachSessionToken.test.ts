import { attachSessionToken } from '../axios';

describe('attachSessionToken', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('adds the stored token when no Authorization header is set', () => {
    localStorage.setItem('token', 'stored');
    const config = attachSessionToken({ headers: {} as Record<string, string> });
    expect(config.headers.Authorization).toBe('Bearer stored');
  });

  it('keeps an explicit Authorization header', () => {
    localStorage.setItem('token', 'stored');
    const config = attachSessionToken({ headers: { Authorization: 'Bearer explicit' } as Record<string, string> });
    expect(config.headers.Authorization).toBe('Bearer explicit');
  });

  it('keeps an explicit lowercase authorization header', () => {
    localStorage.setItem('token', 'stored');
    const config = attachSessionToken({ headers: { authorization: 'Bearer explicit' } as Record<string, string> });
    expect(config.headers.authorization).toBe('Bearer explicit');
    expect(config.headers.Authorization).toBeUndefined();
  });

  it('keeps an explicit header on an AxiosHeaders-style object', () => {
    localStorage.setItem('token', 'stored');
    const set = jest.fn();
    const headers = { get: (name: string) => (name === 'Authorization' ? 'Bearer explicit' : undefined), set } as any;
    attachSessionToken({ headers });
    expect(headers.Authorization).toBeUndefined();
  });

  it('leaves the request alone when there is no stored token', () => {
    const config = attachSessionToken({ headers: {} as Record<string, string> });
    expect(config.headers.Authorization).toBeUndefined();
  });
});
