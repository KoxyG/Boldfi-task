import { isDateOnly } from './dates';
import { isDateTimeWithZone } from './validators/dates';

describe('isDateOnly', () => {
  it.each(['2026-01-10', '2024-02-29', '1900-01-01', '2199-12-31'])('accepts %s', (v) => {
    expect(isDateOnly(v)).toBe(true);
  });

  it.each(['2026-02-30', '2025-02-29', '0000-01-01', '1899-12-31', '2200-01-01', '2026-1-10', '2026-01-10T00:00:00Z', 20260110])(
    'rejects %s',
    (v) => {
      expect(isDateOnly(v)).toBe(false);
    },
  );
});

describe('isDateTimeWithZone', () => {
  it.each(['2026-03-10T10:00:00Z', '2026-03-10T10:00Z', '2026-03-10T10:00:00.123+01:00', '2026-03-10T10:00:00-05:30'])(
    'accepts %s',
    (v) => {
      expect(isDateTimeWithZone(v)).toBe(true);
    },
  );

  it.each([
    '2026-W10',
    '2026-069',
    '2026-03-10',
    '2026-03-10T10:00:00',
    '2026-13-40T10:00:00Z',
    '2026-02-31T00:00:00Z',
    '0000-01-01T00:00:00Z',
    'yesterday',
  ])('rejects %s', (v) => {
    expect(isDateTimeWithZone(v)).toBe(false);
  });
});
