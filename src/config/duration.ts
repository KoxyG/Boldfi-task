const UNIT_SECONDS = { s: 1, m: 60, h: 3600, d: 86400 } as const;

/** '900s' → 900, '15m' → 900, '1h' → 3600. The format is validated at startup (env.validation.ts). */
export function durationToSeconds(value: string): number {
  const match = /^(\d+)([smhd])$/.exec(value);
  if (!match) throw new Error(`Invalid duration "${value}"`);
  return Number(match[1]) * UNIT_SECONDS[match[2] as keyof typeof UNIT_SECONDS];
}
