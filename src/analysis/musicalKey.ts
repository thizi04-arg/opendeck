export interface MusicalKeyInfo {
  keyName: string;
  camelotCode: string;
  pitchClass: number; // 0 = C .. 11 = B
  mode: 'major' | 'minor';
}

/**
 * Tabla canónica de las 24 tonalidades (12 mayores + 12 menores) con su código Camelot.
 * Índices pitchClass: 0=C, 1=C#/Db, 2=D, 3=D#/Eb, 4=E, 5=F, 6=F#/Gb, 7=G, 8=G#/Ab, 9=A, 10=A#/Bb, 11=B
 */
const MAJOR_BY_PITCH_CLASS: MusicalKeyInfo[] = [
  { keyName: 'C', camelotCode: '8B', pitchClass: 0, mode: 'major' },
  { keyName: 'Db', camelotCode: '3B', pitchClass: 1, mode: 'major' },
  { keyName: 'D', camelotCode: '10B', pitchClass: 2, mode: 'major' },
  { keyName: 'Eb', camelotCode: '5B', pitchClass: 3, mode: 'major' },
  { keyName: 'E', camelotCode: '12B', pitchClass: 4, mode: 'major' },
  { keyName: 'F', camelotCode: '7B', pitchClass: 5, mode: 'major' },
  { keyName: 'F#', camelotCode: '2B', pitchClass: 6, mode: 'major' },
  { keyName: 'G', camelotCode: '9B', pitchClass: 7, mode: 'major' },
  { keyName: 'Ab', camelotCode: '4B', pitchClass: 8, mode: 'major' },
  { keyName: 'A', camelotCode: '11B', pitchClass: 9, mode: 'major' },
  { keyName: 'Bb', camelotCode: '6B', pitchClass: 10, mode: 'major' },
  { keyName: 'B', camelotCode: '1B', pitchClass: 11, mode: 'major' },
];

const MINOR_BY_PITCH_CLASS: MusicalKeyInfo[] = [
  { keyName: 'Cm', camelotCode: '5A', pitchClass: 0, mode: 'minor' },
  { keyName: 'C#m', camelotCode: '12A', pitchClass: 1, mode: 'minor' },
  { keyName: 'Dm', camelotCode: '7A', pitchClass: 2, mode: 'minor' },
  { keyName: 'Ebm', camelotCode: '2A', pitchClass: 3, mode: 'minor' },
  { keyName: 'Em', camelotCode: '9A', pitchClass: 4, mode: 'minor' },
  { keyName: 'Fm', camelotCode: '4A', pitchClass: 5, mode: 'minor' },
  { keyName: 'F#m', camelotCode: '11A', pitchClass: 6, mode: 'minor' },
  { keyName: 'Gm', camelotCode: '6A', pitchClass: 7, mode: 'minor' },
  { keyName: 'Abm', camelotCode: '1A', pitchClass: 8, mode: 'minor' },
  { keyName: 'Am', camelotCode: '8A', pitchClass: 9, mode: 'minor' },
  { keyName: 'Bbm', camelotCode: '3A', pitchClass: 10, mode: 'minor' },
  { keyName: 'Bm', camelotCode: '10A', pitchClass: 11, mode: 'minor' },
];

export const ALL_MUSICAL_KEYS: MusicalKeyInfo[] = [
  ...MINOR_BY_PITCH_CLASS,
  ...MAJOR_BY_PITCH_CLASS,
].sort((a, b) => {
  const numA = parseInt(a.camelotCode, 10);
  const numB = parseInt(b.camelotCode, 10);
  if (numA !== numB) return numA - numB;
  return a.camelotCode.localeCompare(b.camelotCode);
});

const BY_CAMELOT = new Map<string, MusicalKeyInfo>();
for (const info of ALL_MUSICAL_KEYS) {
  BY_CAMELOT.set(info.camelotCode, info);
}

const NOTE_TO_PITCH_CLASS: Record<string, number> = {
  c: 0,
  'b#': 0,
  'c#': 1,
  db: 1,
  d: 2,
  'd#': 3,
  eb: 3,
  e: 4,
  fb: 4,
  f: 5,
  'e#': 5,
  'f#': 6,
  gb: 6,
  g: 7,
  'g#': 8,
  ab: 8,
  a: 9,
  'a#': 10,
  bb: 10,
  b: 11,
  cb: 11,
};

export function keyFromPitchClass(pitchClass: number, mode: 'major' | 'minor'): MusicalKeyInfo {
  const norm = ((pitchClass % 12) + 12) % 12;
  return mode === 'major' ? MAJOR_BY_PITCH_CLASS[norm] : MINOR_BY_PITCH_CLASS[norm];
}

export function shiftCamelotCode(
  camelotCode: string | null | undefined,
  semitones: number
): string | null {
  if (!camelotCode) return null;
  const normalized = camelotCode.trim().toUpperCase();
  const info = BY_CAMELOT.get(normalized);
  if (!info || !semitones) return normalized;
  return keyFromPitchClass(info.pitchClass + Math.round(semitones), info.mode).camelotCode;
}

export function camelotSortValue(camelotCode: string | null | undefined): number {
  if (!camelotCode) return 999;
  const match = /^(\d{1,2})([AB])$/i.exec(camelotCode.trim());
  if (!match) return 999;
  const num = parseInt(match[1], 10);
  if (num < 1 || num > 12) return 999;
  const letterOffset = match[2].toUpperCase() === 'A' ? 0 : 0.5;
  return num + letterOffset;
}

export function validateBpm(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(String(value).replace(',', '.').trim());
  if (!Number.isFinite(parsed)) return null;
  if (parsed < 40 || parsed > 240) return null;
  return Math.round(parsed * 10) / 10;
}

/**
 * Normaliza etiquetas de tonalidad provenientes de tags o entrada manual:
 * - Camelot: 8A, 12B, 08A
 * - Open Key: 1m..12m, 1d..12d
 * - Estándar: Am, C#m, F# minor, G flat major, Bb, Ebm, Cmaj, Dmin
 */
export function normalizeMusicalKey(raw: string | null | undefined): MusicalKeyInfo | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .replace(/♯/g, '#')
    .replace(/♭/g, 'b')
    .replace(/\s+/g, ' ');
  if (!cleaned) return null;

  // 1) Notación Camelot (1A..12B)
  const camelotMatch = /^0?([1-9]|1[0-2])\s*([ab])$/i.exec(cleaned);
  if (camelotMatch) {
    const code = `${parseInt(camelotMatch[1], 10)}${camelotMatch[2].toUpperCase()}`;
    return BY_CAMELOT.get(code) ?? null;
  }

  // 2) Notación Open Key (1m..12m -> A, 1d..12d -> B; desplazado +7 respecto a Camelot)
  const openKeyMatch = /^0?([1-9]|1[0-2])\s*([md])$/i.exec(cleaned);
  if (openKeyMatch) {
    const okNum = parseInt(openKeyMatch[1], 10);
    const camelotNum = ((okNum - 1 + 7) % 12) + 1;
    const suffix = openKeyMatch[2].toLowerCase() === 'm' ? 'A' : 'B';
    return BY_CAMELOT.get(`${camelotNum}${suffix}`) ?? null;
  }

  // 3) Texto largo o abreviado (ej. "G flat minor", "F# min", "Am", "C major", "Bb")
  const normalizedWords = cleaned
    .replace(/\bsharp\b/gi, '#')
    .replace(/\bflat\b/gi, 'b')
    .replace(/\s*#\s*/g, '#')
    .replace(/^([a-g])\s+b(\b|\s)/i, '$1b$2')
    .trim();

  const stdMatch = /^([a-g][#b]?)\s*(m|min|minor|maj|major)?$/i.exec(normalizedWords);
  if (!stdMatch) return null;

  const noteKey = stdMatch[1].toLowerCase();
  const pitchClass = NOTE_TO_PITCH_CLASS[noteKey];
  if (pitchClass === undefined) return null;

  const modeToken = (stdMatch[2] || '').toLowerCase();
  const isMinor = modeToken === 'm' || modeToken === 'min' || modeToken === 'minor';
  return keyFromPitchClass(pitchClass, isMinor ? 'minor' : 'major');
}
