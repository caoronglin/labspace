// Keep the stored brand preference, but derive readable semantic colors.
const HEX = /^#[0-9a-f]{6}$/i;
export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX.test(value);
}
function rgb(hex: string): number[] {
  const color = isHexColor(hex) ? hex : '#2b5ce6';
  return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
}
function luminance(color: string): number {
  return rgb(color).map((n) => n / 255).map((n) => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
    .reduce((sum, n, i) => sum + n * [0.2126, 0.7152, 0.0722][i], 0);
}
export function contrastRatio(a: string, b: string): number {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export function readableBrand(preference: string, surface: string): string {
  const base = isHexColor(preference) ? preference : '#2b5ce6';
  if (contrastRatio(base, surface) >= 4.5) return base;
  const target = contrastRatio('#ffffff', surface) > contrastRatio('#000000', surface) ? 255 : 0;
  const source = rgb(base);
  for (let t = 1; t <= 100; t++) {
    const candidate = '#' + source.map((n) => Math.round(n + (target - n) * t / 100).toString(16).padStart(2, '0')).join('');
    if (contrastRatio(candidate, surface) >= 4.5) return candidate;
  }
  return target ? '#ffffff' : '#000000';
}
export function readPreference(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
export function writePreference(key: string, value: string | null) {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); }
  catch { /* Storage may be blocked; keep the current session functional. */ }
}
