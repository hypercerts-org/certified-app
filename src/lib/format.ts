// Shared integer count formatter (`1,234`), fixed to English grouping so
// server-rendered HTML and client hydration always match.
const countFormat = new Intl.NumberFormat("en");

export function formatCount(value: number): string {
  return countFormat.format(value);
}
