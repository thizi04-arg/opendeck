import {
  formatArtistDisplay,
  getActiveLanguage,
  getLocaleForLanguage,
  isUnknownArtistLabel,
  tActive,
  translate,
  type LanguageCode,
  type TranslationKey,
  type TranslationParams,
} from '../i18n';
import type {
  AutoPlaylistMode,
  DailyMixDefinition,
  ListeningStatsRecord,
  RecommendedTrackSuggestion,
  TrackAnalysis,
  TrackRecord,
} from '../types/music';
import { checkHarmonicCompatibility } from './math';

function getLocalizedMonthStrings(date: Date): { titleCase: string; inline: string } {
  const lang = getActiveLanguage();
  const raw = new Intl.DateTimeFormat(getLocaleForLanguage(lang), { month: 'long' }).format(date);
  const titleCase = raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : '';
  const inline = lang === 'es' ? raw.toLowerCase() : titleCase;
  return { titleCase, inline };
}

export interface AutoPlaylistPresetMeta {
  mode: AutoPlaylistMode;
  name: string;
  description: string;
  shortHint: string;
}

export function getAutoPlaylistPresetMeta(
  mode: AutoPlaylistMode,
  date = new Date()
): AutoPlaylistPresetMeta {
  switch (mode) {
    case 'top-played':
      return {
        mode,
        name: tActive('library.rec.auto.topPlayedName'),
        description: tActive('library.rec.auto.topPlayedDesc'),
        shortHint: tActive('library.rec.auto.topPlayedHint'),
      };
    case 'monthly-top': {
      const month = getLocalizedMonthStrings(date);
      return {
        mode,
        name: tActive('library.rec.auto.monthlyTopName', {
          month: month.titleCase,
          year: date.getFullYear(),
        }),
        description: tActive('library.rec.auto.monthlyTopDesc', {
          month: month.inline,
          year: date.getFullYear(),
        }),
        shortHint: tActive('library.rec.auto.monthlyTopHint', { month: month.inline }),
      };
    }
    case 'recent-vibe':
      return {
        mode,
        name: tActive('library.rec.auto.recentVibeName'),
        description: tActive('library.rec.auto.recentVibeDesc'),
        shortHint: tActive('library.rec.auto.recentVibeHint'),
      };
    case 'recently-played':
      return {
        mode,
        name: tActive('library.rec.auto.recentlyPlayedName'),
        description: tActive('library.rec.auto.recentlyPlayedDesc'),
        shortHint: tActive('library.rec.auto.recentlyPlayedHint'),
      };
  }
}

export function buildAutoPlaylistTrackIds(params: {
  mode: AutoPlaylistMode;
  tracks: TrackRecord[];
  analysesById: Map<string, TrackAnalysis>;
  listeningStats: ListeningStatsRecord;
  recentlyPlayedIds: string[];
  maxTracks?: number;
  minPlays?: number;
}): string[] {
  const {
    mode,
    tracks,
    analysesById,
    listeningStats,
    recentlyPlayedIds,
    maxTracks = 25,
    minPlays = 1,
  } = params;

  if (tracks.length === 0) return [];

  const safeLimit = Math.max(1, Math.min(100, Math.round(maxTracks)));
  const safeMinPlays = Math.max(1, Math.round(minPlays));
  const byId = new Map(tracks.map((t) => [t.id, t]));

  if (mode === 'top-played') {
    const eligible = tracks
      .map((t) => ({ track: t, stat: listeningStats.tracks[t.id] }))
      .filter(({ stat }) => {
        if (!stat) return false;
        if (stat.playCount >= safeMinPlays) return true;
        return safeMinPlays <= 1 && stat.listenedSec >= 10;
      })
      .sort((a, b) => {
        const sA = a.stat!;
        const sB = b.stat!;
        const rankA = sA.playCount * 180 + sA.listenedSec;
        const rankB = sB.playCount * 180 + sB.listenedSec;
        if (rankB !== rankA) return rankB - rankA;
        return (sB.lastPlayedAt ?? 0) - (sA.lastPlayedAt ?? 0);
      });

    return eligible.slice(0, safeLimit).map((x) => x.track.id);
  }

  if (mode === 'monthly-top') {
    const monthKey = getCurrentMonthKey();
    const eligible = tracks
      .map((t) => {
        const stat = listeningStats.tracks[t.id];
        const monthly = stat?.monthlyPlays?.[monthKey] ?? 0;
        const playedThisMonth =
          Boolean(stat?.lastPlayedAt) &&
          getCurrentMonthKey(new Date(stat!.lastPlayedAt)) === monthKey;
        return { track: t, stat, monthly, playedThisMonth };
      })
      .filter(({ stat, monthly, playedThisMonth }) => {
        if (!stat) return false;
        if (monthly >= safeMinPlays) return true;
        return safeMinPlays <= 1 && monthly === 0 && playedThisMonth && stat.listenedSec >= 10;
      })
      .sort((a, b) => {
        if (b.monthly !== a.monthly) return b.monthly - a.monthly;
        const secDiff = (b.stat?.listenedSec ?? 0) - (a.stat?.listenedSec ?? 0);
        if (secDiff !== 0) return secDiff;
        return (b.stat?.lastPlayedAt ?? 0) - (a.stat?.lastPlayedAt ?? 0);
      });

    return eligible.slice(0, safeLimit).map((x) => x.track.id);
  }

  if (mode === 'recently-played') {
    const orderedIds: string[] = [];
    const seen = new Set<string>();

    const pushIfValid = (id: string) => {
      if (seen.has(id) || !byId.has(id)) return;
      if (safeMinPlays > 1) {
        const plays = listeningStats.tracks[id]?.playCount ?? 0;
        if (plays < safeMinPlays) return;
      }
      seen.add(id);
      orderedIds.push(id);
    };

    for (const id of recentlyPlayedIds) {
      pushIfValid(id);
      if (orderedIds.length >= safeLimit) return orderedIds;
    }

    const fromStats = Object.entries(listeningStats.tracks)
      .filter(([, stat]) => (stat?.lastPlayedAt ?? 0) > 0)
      .sort((a, b) => (b[1].lastPlayedAt ?? 0) - (a[1].lastPlayedAt ?? 0));

    for (const [id] of fromStats) {
      pushIfValid(id);
      if (orderedIds.length >= safeLimit) break;
    }

    return orderedIds;
  }

  // Modo 'recent-vibe': combina tus últimas escuchadas como semillas + afinidad DSP/musical
  const seedIds: string[] = [];
  const seedSet = new Set<string>();

  for (const id of recentlyPlayedIds) {
    if (!byId.has(id) || seedSet.has(id)) continue;
    seedSet.add(id);
    seedIds.push(id);
    if (seedIds.length >= 8) break;
  }

  if (seedIds.length < 8) {
    const byRecentStats = Object.entries(listeningStats.tracks)
      .filter(([, stat]) => (stat?.lastPlayedAt ?? 0) > 0)
      .sort((a, b) => (b[1].lastPlayedAt ?? 0) - (a[1].lastPlayedAt ?? 0));
    for (const [id] of byRecentStats) {
      if (!byId.has(id) || seedSet.has(id)) continue;
      seedSet.add(id);
      seedIds.push(id);
      if (seedIds.length >= 8) break;
    }
  }

  if (seedIds.length === 0) return [];

  const seedTracks = seedIds
    .map((id) => byId.get(id))
    .filter((t): t is TrackRecord => Boolean(t));

  const coreSeedLimit = Math.min(
    seedTracks.length,
    Math.min(safeLimit, Math.max(4, Math.floor(safeLimit * 0.45)))
  );

  const chosen: string[] = [];
  const chosenSet = new Set<string>();
  const artistCounts = new Map<string, number>();

  for (let i = 0; i < coreSeedLimit; i++) {
    const tr = seedTracks[i];
    chosen.push(tr.id);
    chosenSet.add(tr.id);
    const artKey = tr.artist.trim().toLowerCase();
    if (artKey) artistCounts.set(artKey, (artistCounts.get(artKey) ?? 0) + 1);
  }

  if (chosen.length >= safeLimit) return chosen;

  const remainingCandidates = tracks
    .filter((t) => !chosenSet.has(t.id))
    .map((cand) => {
      const candAnalysis = analysesById.get(cand.id);
      let sum = 0;
      let max = -1;
      for (const seed of seedTracks) {
        const res = scoreTrackSimilarity(seed, analysesById.get(seed.id), cand, candAnalysis, {
          penalizeSameArtist: true,
        });
        sum += res.score;
        if (res.score > max) max = res.score;
      }
      const baseScore = (sum / seedTracks.length) * 0.55 + max * 0.45;
      return { track: cand, baseScore };
    });

  const usedIdx = new Set<number>();
  while (chosen.length < safeLimit && usedIdx.size < remainingCandidates.length) {
    let bestIdx = -1;
    let bestAdjusted = -Infinity;

    for (let i = 0; i < remainingCandidates.length; i++) {
      if (usedIdx.has(i)) continue;
      const cand = remainingCandidates[i];
      const artKey = cand.track.artist.trim().toLowerCase();
      const penalty = artKey ? (artistCounts.get(artKey) ?? 0) * 7 : 0;
      const adjusted = cand.baseScore - penalty;
      if (adjusted > bestAdjusted) {
        bestAdjusted = adjusted;
        bestIdx = i;
      }
    }

    if (bestIdx === -1) break;
    usedIdx.add(bestIdx);
    const picked = remainingCandidates[bestIdx].track;
    chosen.push(picked.id);
    const artKey = picked.artist.trim().toLowerCase();
    if (artKey) artistCounts.set(artKey, (artistCounts.get(artKey) ?? 0) + 1);
  }

  return chosen;
}

export function getCurrentMonthKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

const SPECTRAL_TRIPLET_CACHE = new WeakMap<Uint8Array, [number, number, number]>();

function meanSpectralTriplet(analysis: TrackAnalysis | undefined): [number, number, number] | null {
  const rgb = analysis?.waveformRgbBands;
  if (!rgb || rgb.length < 24) return null;
  const cached = SPECTRAL_TRIPLET_CACHE.get(rgb);
  if (cached) return cached;
  const bins = Math.floor(rgb.length / 3);
  const step = Math.max(1, Math.floor(bins / 12));
  let l = 0;
  let m = 0;
  let h = 0;
  for (let b = 0; b < bins; b += step) {
    l += rgb[b * 3];
    m += rgb[b * 3 + 1];
    h += rgb[b * 3 + 2];
  }
  const sum = l + m + h + 1e-5;
  const triplet: [number, number, number] = [l / sum, m / sum, h / sum];
  SPECTRAL_TRIPLET_CACHE.set(rgb, triplet);
  return triplet;
}

/**
 * Puntúa afinidad entre una canción semilla y una candidata (0..100, mayor = más compatible)
 * combinando rueda de Camelot, cercanía de BPM, continuidad de sonoridad LUFS, timbre RGB y metadatos.
 */
export function scoreTrackSimilarity(
  seedTrack: TrackRecord,
  seedAnalysis: TrackAnalysis | undefined,
  candTrack: TrackRecord,
  candAnalysis: TrackAnalysis | undefined,
  options: { penalizeSameArtist?: boolean } = {}
): { score: number; reason: string } {
  let score = 35;
  const reasons: string[] = [];

  // 1. Armonía Camelot (hasta +26)
  const harmonic = checkHarmonicCompatibility(seedAnalysis?.camelotCode, candAnalysis?.camelotCode);
  if (harmonic.level === 'perfect') {
    score += 26;
    if (candAnalysis?.camelotCode) {
      reasons.push(tActive('library.rec.reason.key', { code: candAnalysis.camelotCode }));
    }
  } else if (harmonic.level === 'harmonic') {
    score += 20;
    if (candAnalysis?.camelotCode) {
      reasons.push(tActive('library.rec.reason.harmonic', { code: candAnalysis.camelotCode }));
    }
  } else if (harmonic.level === 'energy') {
    score += 12;
  } else if (harmonic.level === 'clash') {
    score -= 8;
  }

  // 2. Cercanía de BPM considerando half/double time (hasta +24)
  const bpmA = seedAnalysis?.bpm;
  const bpmB = candAnalysis?.bpm;
  if (bpmA && bpmA > 40 && bpmB && bpmB > 40) {
    const diff = Math.min(
      Math.abs(bpmA - bpmB),
      Math.abs(bpmA - bpmB * 2),
      Math.abs(bpmA - bpmB * 0.5)
    );
    const pct = (diff / Math.max(bpmA, 60)) * 100;
    if (pct <= 3) {
      score += 24;
      reasons.push(`${Math.round(bpmB)} BPM`);
    } else if (pct <= 7) {
      score += 16;
      reasons.push(`${Math.round(bpmB)} BPM`);
    } else if (pct <= 14) {
      score += 7;
    } else {
      score -= Math.min(18, (pct - 14) * 0.6);
    }
  }

  // 3. Continuidad de energía / sonoridad LUFS (hasta +10)
  const lufsA = seedAnalysis?.loudnessLufs;
  const lufsB = candAnalysis?.loudnessLufs;
  if (
    typeof lufsA === 'number' &&
    Number.isFinite(lufsA) &&
    typeof lufsB === 'number' &&
    Number.isFinite(lufsB)
  ) {
    const dLufs = Math.abs(lufsA - lufsB);
    if (dLufs <= 2.5) score += 10;
    else if (dLufs <= 5) score += 4;
    else score -= Math.min(10, (dLufs - 5) * 1.4);
  }

  // 4. Similitud tímbrica espectral RGB (hasta +12)
  const specA = meanSpectralTriplet(seedAnalysis);
  const specB = meanSpectralTriplet(candAnalysis);
  if (specA && specB) {
    const dist = Math.sqrt(
      (specA[0] - specB[0]) ** 2 + (specA[1] - specB[1]) ** 2 + (specA[2] - specB[2]) ** 2
    );
    score += Math.max(-6, 12 - dist * 42);
  }

  // 5. Género y artista
  const gA = (seedTrack.genre ?? '').trim().toLowerCase();
  const gB = (candTrack.genre ?? '').trim().toLowerCase();
  if (gA && gB && gA === gB) {
    score += 10;
    if (reasons.length < 2) reasons.push(candTrack.genre!.trim());
  }

  const artA = seedTrack.artist.trim().toLowerCase();
  const artB = candTrack.artist.trim().toLowerCase();
  if (artA && artB && artA === artB) {
    if (options.penalizeSameArtist) {
      score -= 4;
    } else {
      score += 11;
      reasons.unshift(tActive('library.rec.reason.sameArtist'));
    }
  }

  const finalScore = Math.max(0, Math.min(100, Math.round(score)));
  const reason =
    reasons.length > 0
      ? reasons.slice(0, 2).join(' · ')
      : candAnalysis?.bpm
        ? `${Math.round(candAnalysis.bpm)} BPM`
        : tActive('library.rec.reason.localAffinity');

  return { score: finalScore, reason };
}

/**
 * Elige la mejor canción siguiente para Autoplay / Radio evitando repeticiones recientes.
 */
export function pickAutoplayNextTrack(params: {
  seedTrack: TrackRecord;
  allTracks: TrackRecord[];
  analysesById: Map<string, TrackAnalysis>;
  availableTrackIds: Set<string>;
  excludeIds: Set<string>;
}): TrackRecord | null {
  const { seedTrack, allTracks, analysesById, availableTrackIds, excludeIds } = params;
  const seedAnalysis = analysesById.get(seedTrack.id);

  const candidates: Array<{ track: TrackRecord; score: number }> = [];
  for (const cand of allTracks) {
    if (cand.id === seedTrack.id) continue;
    if (!availableTrackIds.has(cand.id)) continue;
    if (excludeIds.has(cand.id)) continue;
    const { score } = scoreTrackSimilarity(
      seedTrack,
      seedAnalysis,
      cand,
      analysesById.get(cand.id),
      { penalizeSameArtist: true }
    );
    candidates.push({ track: cand, score });
  }

  // Si excluimos demasiadas (biblioteca chica), relajamos exclusión manteniendo != seedTrack
  if (candidates.length === 0) {
    for (const cand of allTracks) {
      if (cand.id === seedTrack.id || !availableTrackIds.has(cand.id)) continue;
      const { score } = scoreTrackSimilarity(
        seedTrack,
        seedAnalysis,
        cand,
        analysesById.get(cand.id)
      );
      candidates.push({ track: cand, score });
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);

  // Pequeña selección entre el top 4 para mantener variedad natural sin perder compatibilidad
  const topPool = candidates.slice(0, Math.min(4, candidates.length));
  const seedHash =
    seedTrack.id.split('').reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 0) +
    excludeIds.size * 7;
  return topPool[Math.abs(seedHash) % topPool.length].track;
}

/**
 * Genera una cola de Radio de canción de hasta `maxTracks` temas encadenados por afinidad.
 */
export function buildTrackRadioQueue(params: {
  seedTrackId: string;
  allTracks: TrackRecord[];
  analysesById: Map<string, TrackAnalysis>;
  availableTrackIds: Set<string>;
  maxTracks?: number;
}): string[] {
  const { seedTrackId, allTracks, analysesById, availableTrackIds, maxTracks = 25 } = params;
  const byId = new Map(allTracks.map((t) => [t.id, t]));
  const seed = byId.get(seedTrackId);
  if (!seed) return [seedTrackId];

  const queue: string[] = [seedTrackId];
  const used = new Set<string>([seedTrackId]);
  const artistCounts = new Map<string, number>();
  const seedArt = seed.artist.trim().toLowerCase();
  if (seedArt) artistCounts.set(seedArt, 1);

  let current = seed;
  while (queue.length < maxTracks) {
    const currentAnalysis = analysesById.get(current.id);
    let best: TrackRecord | null = null;
    let bestScore = -Infinity;

    for (const cand of allTracks) {
      if (used.has(cand.id) || !availableTrackIds.has(cand.id)) continue;
      const { score } = scoreTrackSimilarity(
        current,
        currentAnalysis,
        cand,
        analysesById.get(cand.id),
        { penalizeSameArtist: true }
      );
      const artKey = cand.artist.trim().toLowerCase();
      const artPenalty = (artistCounts.get(artKey) ?? 0) * 8;
      const adjusted = score - artPenalty;
      if (adjusted > bestScore) {
        bestScore = adjusted;
        best = cand;
      }
    }

    if (!best) break;
    queue.push(best.id);
    used.add(best.id);
    const artKey = best.artist.trim().toLowerCase();
    if (artKey) artistCounts.set(artKey, (artistCounts.get(artKey) ?? 0) + 1);
    current = best;
  }

  return queue;
}

/**
 * Sugiere canciones locales de tu biblioteca compatibles con las que ya están en una playlist.
 */
export function buildRecommendedTracksForPlaylist(params: {
  playlistTrackIds: string[];
  allTracks: TrackRecord[];
  analysesById: Map<string, TrackAnalysis>;
  limit?: number;
  rotationSeed?: number;
}): RecommendedTrackSuggestion[] {
  const { playlistTrackIds, allTracks, analysesById, limit = 8, rotationSeed = 0 } = params;
  const inPlaylist = new Set(playlistTrackIds);
  const candidates = allTracks.filter((t) => !inPlaylist.has(t.id));
  if (candidates.length === 0) return [];

  const byId = new Map(allTracks.map((t) => [t.id, t]));
  const seedTracks = playlistTrackIds
    .map((id) => byId.get(id))
    .filter((t): t is TrackRecord => Boolean(t));

  // Si la playlist está vacía, sugerimos temas variados de la biblioteca
  if (seedTracks.length === 0) {
    const rotated = [...candidates];
    const len = rotated.length;
    const start = (((rotationSeed * limit) % len) + len) % len;
    const slice: RecommendedTrackSuggestion[] = [];
    for (let i = 0; i < Math.min(limit, len); i++) {
      const tr = rotated[(start + i) % len];
      const an = analysesById.get(tr.id);
      slice.push({
        track: tr,
        score: 70,
        reason: an?.bpm
          ? `${Math.round(an.bpm)} BPM${an.camelotCode ? ` · ${an.camelotCode}` : ''}`
          : formatArtistDisplay(tr.artist, getActiveLanguage()),
      });
    }
    return slice;
  }

  // Tomamos hasta las últimas 10 canciones de la playlist como semillas representativas
  const activeSeeds = seedTracks.slice(-10);
  const scored: RecommendedTrackSuggestion[] = [];

  for (const cand of candidates) {
    const candAnalysis = analysesById.get(cand.id);
    let bestSeedScore = -1;
    let bestReason = '';
    let sumScore = 0;

    for (const seed of activeSeeds) {
      const res = scoreTrackSimilarity(seed, analysesById.get(seed.id), cand, candAnalysis);
      sumScore += res.score;
      if (res.score > bestSeedScore) {
        bestSeedScore = res.score;
        bestReason = res.reason;
      }
    }

    const avgScore = sumScore / activeSeeds.length;
    const blended = Math.round(avgScore * 0.55 + bestSeedScore * 0.45);
    scored.push({
      track: cand,
      score: blended,
      reason: bestReason,
    });
  }

  scored.sort((a, b) => b.score - a.score);
  const poolSize = Math.min(scored.length, Math.max(limit * 3, 24));
  const pool = scored.slice(0, poolSize);
  if (pool.length <= limit) return pool;

  const poolLen = pool.length;
  const offset = (((rotationSeed * limit) % poolLen) + poolLen) % poolLen;
  const result: RecommendedTrackSuggestion[] = [];
  for (let i = 0; i < limit; i++) {
    result.push(pool[(offset + i) % poolLen]);
  }
  return result;
}

/**
 * Construye Daily Mixes 100% locales agrupando por energía, BPM, tonalidad y artistas principales.
 */
export function buildLocalDailyMixes(
  tracks: TrackRecord[],
  analysesById: Map<string, TrackAnalysis>,
  listeningStats: ListeningStatsRecord,
  lang?: LanguageCode
): DailyMixDefinition[] {
  if (tracks.length < 4) return [];

  const resolvedLang = lang ?? getActiveLanguage();
  const tr = (key: TranslationKey, params?: TranslationParams) =>
    translate(resolvedLang, key, params);

  const mixes: DailyMixDefinition[] = [];
  const analyzed = tracks.filter((t) => Boolean(analysesById.get(t.id)?.bpm));

  // 1. Mix Energía Alta (BPM >= 118 o mayor sonoridad LUFS)
  if (analyzed.length >= 4) {
    const highEnergy = [...analyzed]
      .sort((a, b) => {
        const anA = analysesById.get(a.id);
        const anB = analysesById.get(b.id);
        const scoreA = (anA?.bpm ?? 100) + ((anA?.loudnessLufs ?? -14) + 20) * 3.2;
        const scoreB = (anB?.bpm ?? 100) + ((anB?.loudnessLufs ?? -14) + 20) * 3.2;
        return scoreB - scoreA;
      })
      .slice(0, Math.min(25, Math.max(8, Math.floor(analyzed.length * 0.35))));

    if (highEnergy.length >= 4) {
      const avgBpm = Math.round(
        highEnergy.reduce((acc, t) => acc + (analysesById.get(t.id)?.bpm ?? 120), 0) /
          highEnergy.length
      );
      mixes.push({
        id: 'daily-high-energy',
        title: tr('library.rec.daily.highEnergyTitle'),
        subtitle: tr('library.rec.daily.highEnergySubtitle', {
          bpm: avgBpm,
          count: highEnergy.length,
        }),
        badge: tr('library.rec.daily.highEnergyBadge'),
        accentColor: '#f43f5e',
        trackIds: highEnergy.map((t) => t.id),
      });
    }

    // 2. Mix Chill / Baja Energía
    const chill = [...analyzed]
      .sort((a, b) => {
        const anA = analysesById.get(a.id);
        const anB = analysesById.get(b.id);
        const scoreA = (anA?.bpm ?? 110) + ((anA?.loudnessLufs ?? -14) + 20) * 2.4;
        const scoreB = (anB?.bpm ?? 110) + ((anB?.loudnessLufs ?? -14) + 20) * 2.4;
        return scoreA - scoreB;
      })
      .slice(0, Math.min(25, Math.max(8, Math.floor(analyzed.length * 0.35))));

    if (chill.length >= 4) {
      const avgBpm = Math.round(
        chill.reduce((acc, t) => acc + (analysesById.get(t.id)?.bpm ?? 95), 0) / chill.length
      );
      mixes.push({
        id: 'daily-chill',
        title: tr('library.rec.daily.chillTitle'),
        subtitle: tr('library.rec.daily.chillSubtitle', {
          bpm: avgBpm,
          count: chill.length,
        }),
        badge: tr('library.rec.daily.chillBadge'),
        accentColor: '#38bdf8',
        trackIds: chill.map((t) => t.id),
      });
    }
  }

  // 3. Mix Armónico (mayor grupo compatible en rueda de Camelot)
  const keyed = tracks.filter((t) => Boolean(analysesById.get(t.id)?.camelotCode));
  if (keyed.length >= 6) {
    const byCode = new Map<string, TrackRecord[]>();
    for (const t of keyed) {
      const code = analysesById.get(t.id)!.camelotCode!;
      const arr = byCode.get(code) ?? [];
      arr.push(t);
      byCode.set(code, arr);
    }
    let bestAnchor = '';
    let bestCluster: TrackRecord[] = [];
    const codeEntries = Array.from(byCode.entries());
    for (const [code] of codeEntries) {
      let clusterSize = 0;
      const matchedGroups: TrackRecord[][] = [];
      for (const [otherCode, group] of codeEntries) {
        const level = checkHarmonicCompatibility(code, otherCode).level;
        if (level === 'perfect' || level === 'harmonic') {
          matchedGroups.push(group);
          clusterSize += group.length;
        }
      }
      if (clusterSize > bestCluster.length) {
        bestCluster = matchedGroups.flat();
        bestAnchor = code;
      }
    }
    if (bestCluster.length >= 5) {
      const ordered = [...bestCluster]
        .sort((a, b) => (analysesById.get(a.id)?.bpm ?? 120) - (analysesById.get(b.id)?.bpm ?? 120))
        .slice(0, 25);
      mixes.push({
        id: 'daily-harmonic',
        title: tr('library.rec.daily.harmonicTitle', { code: bestAnchor }),
        subtitle: tr('library.rec.daily.harmonicSubtitle', { code: bestAnchor }),
        badge: tr('library.rec.daily.harmonicBadge'),
        accentColor: '#a855f7',
        trackIds: ordered.map((t) => t.id),
      });
    }
  }

  // 4. Tus más escuchadas (cuando hay historial real)
  const playedTracks = tracks
    .map((t) => ({ track: t, stat: listeningStats.tracks[t.id] }))
    .filter((x) => x.stat && x.stat.playCount > 0)
    .sort((a, b) => (b.stat!.playCount - a.stat!.playCount) || (b.stat!.listenedSec - a.stat!.listenedSec))
    .slice(0, 25);

  if (playedTracks.length >= 4) {
    mixes.push({
      id: 'daily-most-played',
      title: tr('library.rec.daily.mostPlayedTitle'),
      subtitle: tr('library.rec.daily.mostPlayedSubtitle', { count: playedTracks.length }),
      badge: tr('library.rec.daily.mostPlayedBadge'),
      accentColor: '#1ed760',
      trackIds: playedTracks.map((x) => x.track.id),
    });
  }

  // 5. Daily Mixes por artistas principales (hasta 3 mixes)
  const artistBuckets = new Map<string, { displayName: string; tracks: TrackRecord[]; plays: number }>();
  for (const t of tracks) {
    const clean = t.artist.trim();
    if (isUnknownArtistLabel(clean)) continue;
    const key = clean.toLowerCase();
    const entry = artistBuckets.get(key) ?? { displayName: clean, tracks: [], plays: 0 };
    entry.tracks.push(t);
    entry.plays += listeningStats.tracks[t.id]?.playCount ?? 0;
    artistBuckets.set(key, entry);
  }

  const topArtists = Array.from(artistBuckets.values())
    .filter((a) => a.tracks.length >= 3)
    .sort((a, b) => b.plays * 8 + b.tracks.length - (a.plays * 8 + a.tracks.length))
    .slice(0, 3);

  const artistColors = ['#f59e0b', '#2dd4bf', '#6366f1'];
  topArtists.forEach((artist, idx) => {
    // Mezclamos canciones del artista + temas afines de otros artistas (hasta 20)
    const ids = new Set<string>(artist.tracks.slice(0, 12).map((t) => t.id));
    const seed = artist.tracks[0];
    const seedAn = analysesById.get(seed.id);
    const extras = tracks
      .filter((t) => !ids.has(t.id))
      .map((t) => ({
        track: t,
        score: scoreTrackSimilarity(seed, seedAn, t, analysesById.get(t.id), {
          penalizeSameArtist: true,
        }).score,
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(0, 18 - ids.size));

    const combinedIds = [...Array.from(ids), ...extras.map((e) => e.track.id)];
    const otherArtists = Array.from(
      new Set(
        extras
          .map((e) => e.track.artist.trim())
          .filter(
            (n) =>
              !isUnknownArtistLabel(n) && n.toLowerCase() !== artist.displayName.toLowerCase()
          )
      )
    ).slice(0, 2);

    mixes.push({
      id: `daily-mix-${idx + 1}`,
      title: tr('library.rec.daily.artistMixTitle', { index: idx + 1 }),
      subtitle:
        otherArtists.length > 0
          ? tr('library.rec.daily.artistMixWithOthers', {
              artist: artist.displayName,
              others: otherArtists.join(', '),
            })
          : tr('library.rec.daily.artistMixBestOf', { artist: artist.displayName }),
      badge: tr('library.rec.daily.artistMixBadge', { index: idx + 1 }),
      accentColor: artistColors[idx % artistColors.length],
      trackIds: combinedIds,
    });
  });

  return mixes;
}
