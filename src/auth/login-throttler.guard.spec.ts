import { loginThrottleKey } from './login-throttler.guard';

describe('loginThrottleKey', () => {
  it('combines IP and lowercased, trimmed email', () => {
    expect(loginThrottleKey('10.0.0.1', '  Admin@Demo.Local ')).toBe('10.0.0.1|admin@demo.local');
  });

  it('treats the same email in different case as one key', () => {
    expect(loginThrottleKey('10.0.0.1', 'A@B.C')).toBe(loginThrottleKey('10.0.0.1', 'a@b.c'));
  });

  it('separates different IPs for the same email', () => {
    expect(loginThrottleKey('10.0.0.1', 'a@b.c')).not.toBe(loginThrottleKey('10.0.0.2', 'a@b.c'));
  });

  it('handles a missing or non-string email', () => {
    expect(loginThrottleKey('10.0.0.1', undefined)).toBe('10.0.0.1|');
    expect(loginThrottleKey(undefined, 42)).toBe('unknown|');
  });
});
