/** Mulberry32: repeat the same generated input sequence on every run. */
export function createRng(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(items: readonly T[]): T => items[int(0, items.length - 1)];
  const string = (alphabet: string, maxLen: number) => {
    const len = int(0, maxLen);
    let out = "";
    for (let i = 0; i < len; i++) out += alphabet[int(0, alphabet.length - 1)];
    return out;
  };
  return { int, pick, string };
}
