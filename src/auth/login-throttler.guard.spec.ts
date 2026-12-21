import { loginAccountKey, loginThrottleKey } from './login-throttler.guard';

describe('loginAccountKey', () => {
  it('is the lowercased, trimmed email, whatever the IP', () => {
    expect(loginAccountKey('  Admin@Demo.Local ')).toBe('admin@demo.local');
  });

  it('maps a missing or non-string email to an empty key', () => {
    expect(loginAccountKey(undefined)).toBe('');
    expect(loginAccountKey(42)).toBe('');
  });
});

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
