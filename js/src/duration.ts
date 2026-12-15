const DURATION_PART = /(\d+(?:\.\d+)?)(ms|h|m|s)/g;
const UNIT_MS: Record<string, number> = { h: 3_600_000, m: 60_000, s: 1_000, ms: 1 };

/**
 * Parse Go-style durations such as "7.66s", "2m59.56s" or "500ms" into
 * milliseconds. Groq and OpenAI send `x-ratelimit-reset-*` headers this way.
 */
export function parseDurationMs(value: string): number | undefined {
  const text = value.trim().toLowerCase();
  const parts = [...text.matchAll(DURATION_PART)];
  if (parts.length === 0 || parts.map((part) => part[0]).join('') !== text) return undefined;
  return parts.reduce((total, part) => total + Number(part[1]) * UNIT_MS[part[2]], 0);
}
