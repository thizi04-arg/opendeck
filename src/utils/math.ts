export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export type HarmonicCompatibilityLevel = 'perfect' | 'harmonic' | 'energy' | 'clash' | 'unknown';

export function parseCamelot(code: string | null | undefined): { num: number; letter: 'A' | 'B' } | null {
  if (!code) return null;
  const match = /^(\d{1,2})([AB])$/i.exec(code.trim());
  if (!match) return null;
  const num = Number(match[1]);
  if (num < 1 || num > 12) return null;
  return { num, letter: match[2].toUpperCase() as 'A' | 'B' };
}

export function checkHarmonicCompatibility(
  camelotA: string | null | undefined,
  camelotB: string | null | undefined
): { level: HarmonicCompatibilityLevel; label: string } {
  const a = parseCamelot(camelotA);
  const b = parseCamelot(camelotB);
  if (!a || !b) return { level: 'unknown', label: 'N/A' };

  if (a.num === b.num && a.letter === b.letter) {
    return { level: 'perfect', label: 'Same key' };
  }
  const dist = Math.min((a.num - b.num + 12) % 12, (b.num - a.num + 12) % 12);
  if ((a.num === b.num && a.letter !== b.letter) || (dist === 1 && a.letter === b.letter)) {
    return { level: 'harmonic', label: 'Compatible' };
  }
  if (dist === 2 && a.letter === b.letter) {
    return { level: 'energy', label: 'Energy shift' };
  }
  return { level: 'clash', label: 'Different key' };
}
