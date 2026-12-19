// The database stores points as numeric(9, 3): at most 3 decimals, below 1,000,000.
export const MAX_POINTS = 999999.999;
const POINTS = /^(\d+\.?\d{0,3}|\.\d{1,3})$/;

/** Parses typed points: null for blank, 'invalid' for anything the database would not store exactly. */
export function parsePoints(text: string, max: number): number | null | 'invalid' {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (!POINTS.test(trimmed)) return 'invalid';
  const value = Number(trimmed);
  return value <= max ? value : 'invalid';
}
