const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar date written as YYYY-MM-DD (so 2026-02-30 is rejected). */
export function isDateOnly(v: unknown): v is string {
  if (typeof v !== 'string' || !DATE_ONLY.test(v)) return false;
  const year = Number(v.slice(0, 4));
  if (year < 1900 || year > 2199) return false; // Postgres cannot store year 0; nothing real lies outside this range
  const t = Date.parse(`${v}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(v);
}

/** "2026-03-10" → Date at 00:00 UTC, the form Prisma uses for @db.Date. */
export const parseDateOnly = (v: string): Date => new Date(`${v}T00:00:00.000Z`);

/** A @db.Date value → "2026-03-10". */
export const toDateOnly = (d: Date): string => d.toISOString().slice(0, 10);

/** Today in UTC as YYYY-MM-DD. */
export const todayUtc = (now = new Date()): string => toDateOnly(now);
