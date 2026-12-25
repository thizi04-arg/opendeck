import type { LyricLine } from '../types/lyrics';

const LINE_TIMESTAMP_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const OFFSET_TAG_RE = /^\[offset:\s*([+-]?\d+)\s*\]$/i;
const INLINE_WORD_TIMESTAMP_RE = /<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g;

function parseTimestampToSec(minsStr: string, secsStr: string, fracStr?: string): number {
  const mins = parseInt(minsStr, 10);
  const secs = parseInt(secsStr, 10);
  let frac = 0;
  if (fracStr) {
    if (fracStr.length === 1) frac = parseInt(fracStr, 10) / 10;
    else if (fracStr.length === 2) frac = parseInt(fracStr, 10) / 100;
    else frac = parseInt(fracStr.slice(0, 3), 10) / 1000;
  }
  return mins * 60 + secs + frac;
}

/**
 * Parsea texto en formato LRC estándar o enhanced LRC (incluyendo múltiples timestamps
 * por línea y etiquetas [offset:ms]), limpiando timestamps inline por palabra <mm:ss.xx>.
 */
export function parseLrc(rawLrc: string): LyricLine[] {
  if (!rawLrc || !rawLrc.trim()) return [];

  const rawLines = rawLrc.replace(/\r\n?/g, '\n').split('\n');
  let globalOffsetSec = 0;
  const parsed: LyricLine[] = [];

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const offsetMatch = OFFSET_TAG_RE.exec(trimmed);
    if (offsetMatch) {
      const ms = parseInt(offsetMatch[1], 10);
      if (Number.isFinite(ms)) {
        // En LRC estándar, offset positivo adelanta la letra (resta tiempo al timestamp).
        globalOffsetSec = -ms / 1000;
      }
      continue;
    }

    LINE_TIMESTAMP_RE.lastIndex = 0;
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = LINE_TIMESTAMP_RE.exec(trimmed)) !== null) {
      timestamps.push(parseTimestampToSec(match[1], match[2], match[3]));
    }

    if (timestamps.length === 0) continue;

    const cleanText = trimmed
      .replace(LINE_TIMESTAMP_RE, '')
      .replace(INLINE_WORD_TIMESTAMP_RE, '')
      .replace(/\s{2,}/g, ' ')
      .trim();

    for (const ts of timestamps) {
      const adjusted = Math.max(0, ts + globalOffsetSec);
      parsed.push({
        timeSec: Math.round(adjusted * 1000) / 1000,
        text: cleanText,
      });
    }
  }

  parsed.sort((a, b) => a.timeSec - b.timeSec);

  // Compactar líneas instrumentales vacías duplicadas consecutivas
  const compact: LyricLine[] = [];
  for (const item of parsed) {
    const prev = compact[compact.length - 1];
    if (prev && prev.text === '' && item.text === '' && item.timeSec - prev.timeSec < 1.5) {
      continue;
    }
    compact.push(item);
  }

  return compact;
}

/**
 * Búsqueda binaria O(log N) para hallar el índice de la línea activa en el instante dado.
 * Devuelve -1 si la reproducción aún no llegó a la primera línea.
 */
export function findActiveLyricIndex(lines: LyricLine[], currentTimeSec: number): number {
  if (lines.length === 0 || !Number.isFinite(currentTimeSec)) return -1;
  if (currentTimeSec < lines[0].timeSec) return -1;

  let lo = 0;
  let hi = lines.length - 1;
  let ans = 0;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (lines[mid].timeSec <= currentTimeSec) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return ans;
}
