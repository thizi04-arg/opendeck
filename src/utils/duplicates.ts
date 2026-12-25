import type { ListeningStatsRecord, TrackAnalysis, TrackRecord } from '../types/music';

export interface DuplicateGroup {
  id: string;
  displayTitle: string;
  displayArtist: string;
  matchType: 'exact' | 'similar';
  recommendedKeepId: string;
  tracks: TrackRecord[];
}

const EDITION_NOISE_RE =
  /\s*[\(\[](?:[^)\]]*\b(?:remaster(?:ed)?|explicit|clean|deluxe|bonus track|album version|single version|radio edit|mono|stereo|\d{4})\b[^)\]]*)[\)\]]/gi;
const TRAILING_REMASTER_DASH_RE = /\s+-\s*(?:remaster(?:ed)?(?:\s+\d{4})?|\d{4}\s+remaster(?:ed)?)$/i;

const FORMAT_QUALITY_RANK: Record<string, number> = {
  wav: 6,
  flac: 5,
  m4a: 4,
  mp4: 4,
  opus: 3,
  aac: 3,
  ogg: 2,
  mp3: 1,
  webm: 1,
};

function stripDiacritics(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizeTextBase(value: string): string {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/['"`´’]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeArtistKey(artist: string): string {
  const base = normalizeTextBase(artist);
  if (!base || base === 'artista desconocido' || base === 'unknown artist') return '';
  return base;
}

function normalizeExactTitle(title: string): string {
  return normalizeTextBase(title);
}

function normalizeFuzzyTitle(title: string): string {
  const withoutNoise = title
    .replace(EDITION_NOISE_RE, ' ')
    .replace(TRAILING_REMASTER_DASH_RE, '');
  const stripped = normalizeTextBase(withoutNoise);
  return stripped || normalizeExactTitle(title);
}

function scoreTrackQuality(
  track: TrackRecord,
  availableTrackIds: Set<string>,
  analysesById: Map<string, TrackAnalysis>,
  listeningStats: ListeningStatsRecord
): number {
  let score = 0;
  if (availableTrackIds.has(track.id)) score += 1_000_000;
  const fmtRank = FORMAT_QUALITY_RANK[track.format.toLowerCase()] ?? 0;
  score += fmtRank * 10_000;

  if (track.duration > 1 && track.fileSize > 0) {
    const kbps = (track.fileSize * 8) / (track.duration * 1000);
    score += Math.min(4000, Math.round(kbps));
  }
  if (track.hasCover) score += 500;
  const analysis = analysesById.get(track.id);
  if (analysis?.bpm) score += 100;
  if (analysis?.hotCues && analysis.hotCues.length > 0) score += 250;
  score += Math.min(500, (listeningStats.tracks[track.id]?.playCount ?? 0) * 40);
  return score;
}

/**
 * Agrupa pistas potencialmente duplicadas comparando artista/título normalizados
 * y sugiere cuál copia conservar según disponibilidad, formato sin pérdida, bitrate, portada y uso.
 */
export function findDuplicateTrackGroups(params: {
  tracks: TrackRecord[];
  availableTrackIds: Set<string>;
  analysesById: Map<string, TrackAnalysis>;
  listeningStats: ListeningStatsRecord;
}): DuplicateGroup[] {
  const { tracks, availableTrackIds, analysesById, listeningStats } = params;
  if (tracks.length < 2) return [];

  const buckets = new Map<string, TrackRecord[]>();

  for (const track of tracks) {
    const artistKey = normalizeArtistKey(track.artist);
    const fuzzyTitle = normalizeFuzzyTitle(track.title);
    if (!fuzzyTitle) continue;
    const key = artistKey ? `${artistKey}::${fuzzyTitle}` : `unknown::${fuzzyTitle}`;
    const list = buckets.get(key);
    if (list) list.push(track);
    else buckets.set(key, [track]);
  }

  const groups: DuplicateGroup[] = [];

  for (const [key, rawGroup] of buckets.entries()) {
    if (rawGroup.length < 2) continue;

    // Para artistas desconocidos exigimos que título exacto y duración (<=4 s) coincidan para evitar falsos positivos.
    const candidates = key.startsWith('unknown::')
      ? rawGroup.filter((tr, _, arr) =>
          arr.some(
            (other) =>
              other.id !== tr.id &&
              normalizeExactTitle(other.title) === normalizeExactTitle(tr.title) &&
              (tr.duration <= 0 || other.duration <= 0 || Math.abs(tr.duration - other.duration) <= 4)
          )
        )
      : rawGroup;

    if (candidates.length < 2) continue;

    const sorted = [...candidates].sort((a, b) => {
      const scoreDiff =
        scoreTrackQuality(b, availableTrackIds, analysesById, listeningStats) -
        scoreTrackQuality(a, availableTrackIds, analysesById, listeningStats);
      if (scoreDiff !== 0) return scoreDiff;
      return b.fileSize - a.fileSize;
    });

    const firstExact = normalizeExactTitle(sorted[0].title);
    const allExactTitle = sorted.every((t) => normalizeExactTitle(t.title) === firstExact);

    groups.push({
      id: key,
      displayTitle: sorted[0].title,
      displayArtist: sorted[0].artist,
      matchType: allExactTitle ? 'exact' : 'similar',
      recommendedKeepId: sorted[0].id,
      tracks: sorted,
    });
  }

  return groups.sort((a, b) => {
    if (a.matchType !== b.matchType) return a.matchType === 'exact' ? -1 : 1;
    if (a.tracks.length !== b.tracks.length) return b.tracks.length - a.tracks.length;
    return a.displayTitle.localeCompare(b.displayTitle, 'es', { sensitivity: 'base' });
  });
}
