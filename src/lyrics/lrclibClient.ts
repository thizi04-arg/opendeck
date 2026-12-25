import { isUnknownAlbumLabel, isUnknownArtistLabel, tActive } from '../i18n';
import type { LyricCandidate, LyricLine, TrackLyricsRecord } from '../types/lyrics';
import type { TrackRecord } from '../types/music';
import { isBridgeAudioSource, type AudioSource } from '../utils/audioSource';
import { parseLrc } from './lrcParser';

const LRCLIB_BASE = 'https://lrclib.net/api';

/**
 * Tolerancia máxima estricta (en segundos) entre la duración del archivo local
 * y la duración del candidato en LRCLIB para aceptar letras sincronizadas automáticamente.
 * Evita elegir versiones Extended / Radio Edit / Mix / Live que se desincronicen.
 */
export const STRICT_SYNCED_MAX_DELTA_SEC = 4.0;

const VERSION_KEYWORDS = [
  'remix',
  'extended',
  'live',
  'acoustic',
  'acustico',
  'club',
  'dub',
  'radio edit',
  'demo',
  'instrumental',
  'karaoke',
  'sped up',
  'slowed',
  'vip',
  'rework',
  'medley',
  'mashup',
  'mix',
  'en vivo',
  'unplugged',
];

const VERSION_KEYWORD_PATTERNS: Array<{ kw: string; re: RegExp }> = VERSION_KEYWORDS.map((kw) => ({
  kw,
  re: new RegExp(`\\b${kw.replace(/\s+/g, '\\s+')}\\b`, 'i'),
}));

const LRCLIB_FETCH_TIMEOUT_MS = 10000;

function createAbortError(): DOMException {
  return new DOMException('Consulta de letras cancelada.', 'AbortError');
}

async function fetchWithAbortAndTimeout(
  url: string,
  init: RequestInit = {},
  signal?: AbortSignal,
  timeoutMs = LRCLIB_FETCH_TIMEOUT_MS
): Promise<Response> {
  if (signal?.aborted) {
    throw createAbortError();
  }

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  const timerId = window.setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (signal?.aborted) {
      throw createAbortError();
    }
    throw err;
  } finally {
    window.clearTimeout(timerId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

const NOISE_PARENS_RE =
  /\s*[\[(][^)\]]*(?:remaster(?:ed)?|official|audio|video|lyric|hd|hq|explicit|clean|bonus|deluxe|edition|anniversary|mono|stereo|single|album version)[^)\]]*[\])]/gi;

const TRAILING_REMASTER_RE =
  /\s*[-–—]\s*(?:\d{4}\s*)?(?:remaster(?:ed)?|mono|stereo|single version|album version).*$/i;

interface LrcLibApiItem {
  id: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

function normalizeForCompare(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanTrackTitleForSearch(rawTitle: string, rawArtist: string): string {
  let title = rawTitle.trim();
  // Quitar guiones o números de pista iniciales (ej. "- 2 Bad - Michael Jackson" o "01 - Bad")
  title = title.replace(/^\d{1,3}\s*[-._)]\s*/, '').replace(/^[-–—]+\s*/, '').trim();

  // Si el título trae " - Artista" pegado al final (común en archivos sin tags), quitarlo
  const cleanArtist = normalizeForCompare(rawArtist);
  if (cleanArtist && !isUnknownArtistLabel(rawArtist)) {
    const parts = title.split(/\s+[-–—]\s+/);
    if (parts.length >= 2) {
      const lastNorm = normalizeForCompare(parts[parts.length - 1]);
      if (lastNorm === cleanArtist || lastNorm.includes(cleanArtist)) {
        title = parts.slice(0, -1).join(' - ').trim();
      }
    }
  }

  title = title.replace(NOISE_PARENS_RE, '').replace(TRAILING_REMASTER_RE, '').trim();
  return title || rawTitle.trim();
}

function cleanArtistForSearch(rawArtist: string): string {
  const trimmed = rawArtist.trim();
  if (isUnknownArtistLabel(trimmed)) return '';
  // Tomar artista principal si hay múltiples separados por coma/feat
  return trimmed
    .replace(/\s*(?:feat\.?|ft\.?|featuring)\s+.+$/i, '')
    .split(/[,;&/]/)[0]
    .trim();
}

function extractVersionTokens(text: string): Set<string> {
  const norm = normalizeForCompare(text);
  const found = new Set<string>();
  for (const { kw, re } of VERSION_KEYWORD_PATTERNS) {
    if (re.test(norm)) {
      found.add(kw);
    }
  }
  return found;
}

function checkVersionCompatibility(localText: string, candidateText: string): boolean {
  const localTokens = extractVersionTokens(localText);
  const candTokens = extractVersionTokens(candidateText);

  // Si el archivo local es estándar (sin remix/extended/live), rechazar candidatos que sí sean remix/extended/live
  if (localTokens.size === 0 && candTokens.size > 0) {
    return false;
  }

  // Si el archivo local ES una versión especial (ej. "Refugee Camp Mix" o "Extended"), exigir al menos coincidencia
  if (localTokens.size > 0) {
    if (candTokens.size === 0) return false;
    for (const tok of localTokens) {
      if (candTokens.has(tok)) return true;
    }
    return false;
  }

  return true;
}

function hasValidSyncedTimeline(lines: LyricLine[], trackDurationSec: number): boolean {
  if (lines.length < 3) return false;
  if (trackDurationSec <= 0) return true;
  const lastTime = lines[lines.length - 1].timeSec;
  // Si la letra continúa más allá del final real del archivo (> +3.5s), es de otra versión más larga.
  return lastTime <= trackDurationSec + 3.5;
}

function scoreCandidate(
  item: LrcLibApiItem,
  track: TrackRecord,
  cleanTitle: string,
  cleanArtist: string,
  trackDurationSec: number
): LyricCandidate {
  const trackName = item.trackName?.trim() || '';
  const artistName = item.artistName?.trim() || '';
  const albumName = item.albumName?.trim() || '';
  const durationSec = typeof item.duration === 'number' && Number.isFinite(item.duration) ? item.duration : 0;
  const durationDeltaSec =
    trackDurationSec > 0 && durationSec > 0
      ? Math.round(Math.abs(durationSec - trackDurationSec) * 10) / 10
      : 999;

  const durationMatched =
    trackDurationSec > 0 && durationSec > 0
      ? durationDeltaSec <= STRICT_SYNCED_MAX_DELTA_SEC
      : true;

  const localVersionScope = `${track.title} ${track.album}`;
  const candVersionScope = `${trackName} ${albumName}`;
  const versionMatched = checkVersionCompatibility(localVersionScope, candVersionScope);

  const parsedLines = item.syncedLyrics ? parseLrc(item.syncedLyrics) : [];
  const timelineValid =
    parsedLines.length > 0 && hasValidSyncedTimeline(parsedLines, trackDurationSec);
  const hasSynced = Boolean(item.syncedLyrics && timelineValid);
  const hasPlain = Boolean(item.plainLyrics && item.plainLyrics.trim().length > 0);

  let score = 0;

  // 1. Puntuación por coincidencia de duración (peso máximo para evitar desincronización)
  if (trackDurationSec > 0 && durationSec > 0) {
    if (durationDeltaSec <= 1.0) score += 120;
    else if (durationDeltaSec <= 2.0) score += 95;
    else if (durationDeltaSec <= 3.0) score += 70;
    else if (durationDeltaSec <= STRICT_SYNCED_MAX_DELTA_SEC) score += 40;
    else score -= Math.min(200, durationDeltaSec * 5);
  }

  // 2. Puntuación por compatibilidad de versión (estándar vs mix/extended/live)
  if (versionMatched) {
    score += 60;
  } else {
    score -= 90;
  }

  // 3. Coincidencia de título, artista y álbum
  const normLocalTitle = normalizeForCompare(cleanTitle);
  const normCandTitle = normalizeForCompare(trackName);
  if (normCandTitle === normLocalTitle) score += 45;
  else if (normCandTitle.includes(normLocalTitle) || normLocalTitle.includes(normCandTitle)) score += 20;

  const normLocalArtist = normalizeForCompare(cleanArtist);
  const normCandArtist = normalizeForCompare(artistName);
  if (normLocalArtist) {
    if (normCandArtist === normLocalArtist) score += 40;
    else if (normCandArtist.includes(normLocalArtist) || normLocalArtist.includes(normCandArtist)) {
      score += 22;
    } else {
      score -= 40;
    }
  }

  const normLocalAlbum = normalizeForCompare(track.album);
  const normCandAlbum = normalizeForCompare(albumName);
  if (
    normLocalAlbum &&
    normLocalAlbum !== 'album desconocido' &&
    normCandAlbum &&
    (normCandAlbum === normLocalAlbum ||
      normCandAlbum.includes(normLocalAlbum) ||
      normLocalAlbum.includes(normCandAlbum))
  ) {
    score += 25;
  }

  // 4. Bonus por tener letra sincronizada válida
  if (hasSynced) score += 50;
  else if (hasPlain) score += 10;

  return {
    id: item.id,
    trackName,
    artistName,
    albumName,
    durationSec,
    durationDeltaSec,
    durationMatched,
    versionMatched,
    instrumental: Boolean(item.instrumental),
    hasSynced,
    hasPlain,
    syncedLyrics: item.syncedLyrics ?? null,
    plainLyrics: item.plainLyrics ?? null,
    score,
  };
}

export function buildRecordFromCandidate(
  trackId: string,
  trackDurationSec: number,
  candidate: LyricCandidate,
  allowOutOfToleranceSync = false
): TrackLyricsRecord {
  if (candidate.instrumental && !candidate.hasSynced && !candidate.hasPlain) {
    return {
      trackId,
      mode: 'instrumental',
      source: 'lrclib',
      syncedLines: [],
      plainLyrics: null,
      matchedTitle: candidate.trackName,
      matchedArtist: candidate.artistName,
      matchedAlbum: candidate.albumName || null,
      matchedDurationSec: candidate.durationSec || null,
      trackDurationSec,
      durationDeltaSec: candidate.durationDeltaSec < 900 ? candidate.durationDeltaSec : null,
      offsetSec: 0,
      lrclibId: candidate.id,
      fetchedAt: Date.now(),
    };
  }

  const rawSyncedLines = candidate.syncedLyrics ? parseLrc(candidate.syncedLyrics) : [];
  const canUseSynced =
    rawSyncedLines.length > 0 &&
    (allowOutOfToleranceSync || (candidate.durationMatched && candidate.versionMatched && candidate.hasSynced));

  if (canUseSynced) {
    return {
      trackId,
      mode: 'synced',
      source: 'lrclib',
      syncedLines: rawSyncedLines,
      plainLyrics: candidate.plainLyrics,
      matchedTitle: candidate.trackName,
      matchedArtist: candidate.artistName,
      matchedAlbum: candidate.albumName || null,
      matchedDurationSec: candidate.durationSec || null,
      trackDurationSec,
      durationDeltaSec: candidate.durationDeltaSec < 900 ? candidate.durationDeltaSec : null,
      offsetSec: 0,
      mismatchReason:
        !candidate.durationMatched && allowOutOfToleranceSync
          ? tActive('lyrics.manualDeltaReason', { delta: candidate.durationDeltaSec.toFixed(1) })
          : null,
      lrclibId: candidate.id,
      fetchedAt: Date.now(),
    };
  }

  if (candidate.hasPlain && candidate.plainLyrics) {
    return {
      trackId,
      mode: 'plain',
      source: 'lrclib',
      syncedLines: [],
      plainLyrics: candidate.plainLyrics,
      matchedTitle: candidate.trackName,
      matchedArtist: candidate.artistName,
      matchedAlbum: candidate.albumName || null,
      matchedDurationSec: candidate.durationSec || null,
      trackDurationSec,
      durationDeltaSec: candidate.durationDeltaSec < 900 ? candidate.durationDeltaSec : null,
      offsetSec: 0,
      mismatchReason:
        rawSyncedLines.length > 0 && !candidate.durationMatched
          ? `Se omitió la sincronización porque la duración difiere en ${candidate.durationDeltaSec.toFixed(1)}s (evita desfasaje con versión extendida/mix).`
          : null,
      lrclibId: candidate.id,
      fetchedAt: Date.now(),
    };
  }

  return {
    trackId,
    mode: 'not_found',
    source: 'none',
    syncedLines: [],
    plainLyrics: null,
    matchedTitle: null,
    matchedArtist: null,
    matchedAlbum: null,
    matchedDurationSec: null,
    trackDurationSec,
    durationDeltaSec: null,
    offsetSec: 0,
    fetchedAt: Date.now(),
  };
}

async function tryLoadLocalSidecarLrc(
  track: TrackRecord,
  source: AudioSource | undefined,
  trackDurationSec: number,
  signal?: AbortSignal
): Promise<TrackLyricsRecord | null> {
  if (!source || !isBridgeAudioSource(source)) return null;
  if (signal?.aborted) throw createAbortError();
  try {
    const res = await fetchWithAbortAndTimeout(
      `/api/local-library/lyrics?rel=${encodeURIComponent(source.relativePath)}`,
      { cache: 'no-store' },
      signal,
      5000
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { found?: boolean; lrc?: string };
    if (signal?.aborted) throw createAbortError();
    if (!data.found || !data.lrc) return null;

    const lines = parseLrc(data.lrc);
    if (lines.length > 0) {
      return {
        trackId: track.id,
        mode: 'synced',
        source: 'local-lrc',
        syncedLines: lines,
        plainLyrics: lines.map((l) => l.text).join('\n'),
        matchedTitle: track.title,
        matchedArtist: track.artist,
        matchedAlbum: track.album,
        matchedDurationSec: trackDurationSec || null,
        trackDurationSec,
        durationDeltaSec: 0,
        offsetSec: 0,
        fetchedAt: Date.now(),
      };
    }

    const plain = data.lrc.trim();
    if (plain.length > 0) {
      return {
        trackId: track.id,
        mode: 'plain',
        source: 'local-lrc',
        syncedLines: [],
        plainLyrics: plain,
        matchedTitle: track.title,
        matchedArtist: track.artist,
        matchedAlbum: track.album,
        matchedDurationSec: trackDurationSec || null,
        trackDurationSec,
        durationDeltaSec: 0,
        offsetSec: 0,
        fetchedAt: Date.now(),
      };
    }
  } catch (err) {
    if (signal?.aborted) throw err;
    // El puente local no tiene sidecar .lrc; continuamos con LRCLIB.
  }
  return null;
}

export async function searchLrcLibCandidates(
  track: TrackRecord,
  trackDurationSec: number,
  signal?: AbortSignal
): Promise<LyricCandidate[]> {
  if (signal?.aborted) throw createAbortError();
  const cleanTitle = cleanTrackTitleForSearch(track.title, track.artist);
  const cleanArtist = cleanArtistForSearch(track.artist);
  const seenIds = new Set<number>();
  const rawItems: LrcLibApiItem[] = [];

  const pushUnique = (item: LrcLibApiItem | null | undefined) => {
    if (!item || typeof item.id !== 'number' || seenIds.has(item.id)) return;
    seenIds.add(item.id);
    rawItems.push(item);
  };

  // 1 y 2) Ejecutar en paralelo la consulta exacta por duración (/api/get) y la búsqueda (/api/search)
  const primaryRequests: Array<Promise<void>> = [];

  if (cleanTitle && cleanArtist && trackDurationSec > 0) {
    primaryRequests.push(
      (async () => {
        try {
          const params = new URLSearchParams({
            track_name: cleanTitle,
            artist_name: cleanArtist,
            duration: String(Math.round(trackDurationSec)),
          });
          if (track.album && !isUnknownAlbumLabel(track.album)) {
            params.set('album_name', track.album);
          }
          const res = await fetchWithAbortAndTimeout(
            `${LRCLIB_BASE}/get?${params.toString()}`,
            {},
            signal
          );
          if (res.ok) {
            pushUnique((await res.json()) as LrcLibApiItem);
          }
        } catch (err) {
          if (signal?.aborted) throw err;
          // Continuamos con los resultados de /api/search
        }
      })()
    );
  }

  if (cleanTitle) {
    primaryRequests.push(
      (async () => {
        try {
          const params = new URLSearchParams({ track_name: cleanTitle });
          if (cleanArtist) params.set('artist_name', cleanArtist);
          const res = await fetchWithAbortAndTimeout(
            `${LRCLIB_BASE}/search?${params.toString()}`,
            {},
            signal
          );
          if (res.ok) {
            const list = (await res.json()) as LrcLibApiItem[];
            if (Array.isArray(list)) {
              for (const item of list) pushUnique(item);
            }
          }
        } catch (err) {
          if (signal?.aborted) throw err;
          // Ignorar fallo temporal
        }
      })()
    );
  }

  if (primaryRequests.length > 0) {
    await Promise.all(primaryRequests);
  }

  if (signal?.aborted) throw createAbortError();

  // 3) Respaldo con query libre si no hubo resultados (útil cuando los tags están en el nombre de archivo)
  if (rawItems.length === 0 && cleanTitle) {
    try {
      const q = cleanArtist ? `${cleanTitle} ${cleanArtist}` : cleanTitle;
      const res = await fetchWithAbortAndTimeout(
        `${LRCLIB_BASE}/search?q=${encodeURIComponent(q)}`,
        {},
        signal
      );
      if (res.ok) {
        const list = (await res.json()) as LrcLibApiItem[];
        if (Array.isArray(list)) {
          for (const item of list) pushUnique(item);
        }
      }
    } catch (err) {
      if (signal?.aborted) throw err;
      // Sin resultados
    }
  }

  if (signal?.aborted) throw createAbortError();

  return rawItems
    .map((item) => scoreCandidate(item, track, cleanTitle, cleanArtist, trackDurationSec))
    .sort((a, b) => b.score - a.score);
}

/**
 * Resuelve la letra sincronizada para un track priorizando:
 * 1) Archivo .lrc local junto a la canción (si existe en la carpeta vinculada)
 * 2) LRCLIB con validación estricta de duración (±4.0s) y versión (evita desincronización con extended/mix/live)
 * 3) Respaldo a letra plana sin sincronizar si solo hay versiones de otra duración
 */
export async function fetchBestLyricsForTrack(params: {
  track: TrackRecord;
  file?: AudioSource;
  actualDurationSec?: number;
  skipLocalSidecar?: boolean;
  signal?: AbortSignal;
}): Promise<{ record: TrackLyricsRecord; candidates: LyricCandidate[] }> {
  const { track, file, actualDurationSec, skipLocalSidecar = false, signal } = params;
  if (signal?.aborted) throw createAbortError();
  const trackDurationSec =
    actualDurationSec && actualDurationSec > 0 ? actualDurationSec : track.duration || 0;

  if (!skipLocalSidecar) {
    const localRecord = await tryLoadLocalSidecarLrc(track, file, trackDurationSec, signal);
    if (localRecord) {
      return { record: localRecord, candidates: [] };
    }
  }

  const candidates = await searchLrcLibCandidates(track, trackDurationSec, signal);
  if (candidates.length === 0) {
    return {
      record: {
        trackId: track.id,
        mode: 'not_found',
        source: 'none',
        syncedLines: [],
        plainLyrics: null,
        matchedTitle: null,
        matchedArtist: null,
        matchedAlbum: null,
        matchedDurationSec: null,
        trackDurationSec,
        durationDeltaSec: null,
        offsetSec: 0,
        fetchedAt: Date.now(),
      },
      candidates: [],
    };
  }

  // Prioridad 1: Sincronizada con duración exacta (±4.0s) y versión compatible
  const bestStrictSynced = candidates.find(
    (c) => c.hasSynced && c.durationMatched && c.versionMatched
  );
  if (bestStrictSynced) {
    return {
      record: buildRecordFromCandidate(track.id, trackDurationSec, bestStrictSynced, false),
      candidates,
    };
  }

  // Prioridad 2: Instrumental con duración coincidente
  const bestInstrumental = candidates.find(
    (c) => c.instrumental && c.durationMatched && c.versionMatched
  );
  if (bestInstrumental) {
    return {
      record: buildRecordFromCandidate(track.id, trackDurationSec, bestInstrumental, false),
      candidates,
    };
  }

  // Prioridad 3: Letra plana (sin sincronizar) en vez de mostrar timestamps desfasados de otra versión
  const bestPlain =
    candidates.find((c) => c.hasPlain && c.versionMatched) ??
    candidates.find((c) => c.hasPlain);
  if (bestPlain) {
    return {
      record: buildRecordFromCandidate(track.id, trackDurationSec, bestPlain, false),
      candidates,
    };
  }

  return {
    record: {
      trackId: track.id,
      mode: 'not_found',
      source: 'none',
      syncedLines: [],
      plainLyrics: null,
      matchedTitle: null,
      matchedArtist: null,
      matchedAlbum: null,
      matchedDurationSec: null,
      trackDurationSec,
      durationDeltaSec: null,
      offsetSec: 0,
      mismatchReason: tActive('lyrics.noMatchingDuration'),
      fetchedAt: Date.now(),
    },
    candidates,
  };
}
