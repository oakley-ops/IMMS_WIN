import { badgeErrorMessage } from '../badgeApi';

describe('badgeErrorMessage', () => {
  const failure = (data: unknown) => ({ message: 'Request failed with status code 403', response: { data } });

  it('prefers data.error', () => {
    expect(badgeErrorMessage(failure({ error: 'Taken', message: 'other' }), 'fallback')).toBe('Taken');
  });

  it('uses data.message when there is no error', () => {
    expect(badgeErrorMessage(failure({ message: 'Badge not registered', code: 'X' }), 'fallback')).toBe(
      'Badge not registered'
    );
  });

  it('uses the fallback when the body has neither', () => {
    expect(badgeErrorMessage(failure({}), 'fallback')).toBe('fallback');
    expect(badgeErrorMessage(failure({ error: '' }), 'fallback')).toBe('fallback');
  });

  it('uses the fallback for a non-axios value', () => {
    expect(badgeErrorMessage(new Error('boom'), 'fallback')).toBe('fallback');
    expect(badgeErrorMessage(null, 'fallback')).toBe('fallback');
    expect(badgeErrorMessage('text', 'fallback')).toBe('fallback');
  });
});
