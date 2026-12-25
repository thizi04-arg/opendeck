import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { AutoGainLevel, MasterEqConfig } from '../audio/masterEq';
import type { TrackLyricsRecord } from '../types/lyrics';
import {
  DEFAULT_LISTENING_STATS,
  type AutoPlaylistMode,
  type HotCuePoint,
  type ListeningStatsRecord,
  type Playlist,
  type PlaylistFolder,
  type RepeatMode,
  type TrackAnalysis,
  type TrackRecord,
  type UserProfile,
} from '../types/music';
import type { LanguageCode } from '../i18n/types';

export interface UserPreferences {
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  autoMixEnabled?: boolean;
  mixedScopeIds?: string[];
  autoGainEnabled?: boolean;
  autoGainLevel?: AutoGainLevel;
  simpleCrossfadeSec?: number;
  monoAudioEnabled?: boolean;
  masterEq?: MasterEqConfig;
  autoplayEnabled?: boolean;
  autoPlaylistsEnabled?: boolean;
  autoPlaylistDismissedModes?: AutoPlaylistMode[];
  playlistFolders?: PlaylistFolder[];
  likedTrackIds?: string[];
  pinnedPlaylistIds?: string[];
  recentlyPlayedTrackIds?: string[];
  hiddenTrackIds?: string[];
  uiZoomPercent?: number;
  language?: LanguageCode;
  profile?: UserProfile;
}

interface DeckMixDBSchema extends DBSchema {
  tracks: {
    key: string;
    value: TrackRecord;
  };
  covers: {
    key: string;
    value: Blob;
  };
  playlists: {
    key: string;
    value: Playlist;
  };
  handles: {
    key: string;
    value: FileSystemDirectoryHandle;
  };
  settings: {
    key: string;
    value: UserPreferences | ListeningStatsRecord;
  };
  analysis: {
    key: string;
    value: TrackAnalysis;
  };
  lyrics: {
    key: string;
    value: TrackLyricsRecord;
  };
}

const DB_NAME = 'opendeck-player-db';
const DB_VERSION = 4;
const PRIMARY_FOLDER_KEY = 'primary-folder';
const PREFS_KEY = 'player-preferences';
const LISTENING_STATS_KEY = 'listening-stats';

let dbPromise: Promise<IDBPDatabase<DeckMixDBSchema>> | null = null;

function getDb(): Promise<IDBPDatabase<DeckMixDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<DeckMixDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('tracks')) {
          db.createObjectStore('tracks', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('covers')) {
          db.createObjectStore('covers');
        }
        if (!db.objectStoreNames.contains('playlists')) {
          db.createObjectStore('playlists', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('handles')) {
          db.createObjectStore('handles');
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings');
        }
        if (!db.objectStoreNames.contains('analysis')) {
          db.createObjectStore('analysis', { keyPath: 'trackId' });
        }
        if (!db.objectStoreNames.contains('lyrics')) {
          db.createObjectStore('lyrics', { keyPath: 'trackId' });
        }
      },
      terminated() {
        dbPromise = null;
      },
    }).catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

export async function getAllTracks(): Promise<TrackRecord[]> {
  const db = await getDb();
  return db.getAll('tracks');
}

export async function upsertTracks(tracks: TrackRecord[]): Promise<void> {
  if (tracks.length === 0) return;
  const db = await getDb();
  const tx = db.transaction('tracks', 'readwrite');
  await Promise.all([...tracks.map((track) => tx.store.put(track)), tx.done]);
}

export async function updateTrackDuration(trackId: string, duration: number): Promise<void> {
  if (!Number.isFinite(duration) || duration <= 0) return;
  const db = await getDb();
  const tx = db.transaction('tracks', 'readwrite');
  const existing = await tx.store.get(trackId);
  if (existing && Math.abs(existing.duration - duration) >= 0.25) {
    await tx.store.put({ ...existing, duration });
  }
  await tx.done;
}

export async function saveCoverBlob(trackId: string, blob: Blob): Promise<void> {
  const db = await getDb();
  await db.put('covers', blob, trackId);
}

export async function saveCoverBlobs(covers: Map<string, Blob>): Promise<void> {
  if (covers.size === 0) return;
  const db = await getDb();
  const tx = db.transaction('covers', 'readwrite');
  const ops: Array<Promise<unknown>> = [];
  for (const [trackId, blob] of covers.entries()) {
    ops.push(tx.store.put(blob, trackId));
  }
  ops.push(tx.done);
  await Promise.all(ops);
}

export async function getCoverBlob(trackId: string): Promise<Blob | undefined> {
  const db = await getDb();
  return db.get('covers', trackId);
}

export async function getAllCovers(): Promise<Map<string, Blob>> {
  const db = await getDb();
  const tx = db.transaction('covers', 'readonly');
  const [keys, values] = await Promise.all([tx.store.getAllKeys(), tx.store.getAll()]);
  await tx.done;

  const map = new Map<string, Blob>();
  for (let i = 0; i < keys.length; i++) {
    map.set(keys[i], values[i]);
  }
  return map;
}

export async function clearLibraryStorage(): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(
    ['tracks', 'covers', 'handles', 'analysis', 'lyrics', 'settings'],
    'readwrite'
  );
  await Promise.all([
    tx.objectStore('tracks').clear(),
    tx.objectStore('covers').clear(),
    tx.objectStore('handles').clear(),
    tx.objectStore('analysis').clear(),
    tx.objectStore('lyrics').clear(),
  ]);
  const settingsStore = tx.objectStore('settings');
  const existingPrefs = (await settingsStore.get(PREFS_KEY)) as UserPreferences | undefined;
  if (existingPrefs) {
    await settingsStore.put(
      {
        ...existingPrefs,
        likedTrackIds: [],
        recentlyPlayedTrackIds: [],
      },
      PREFS_KEY
    );
  }
  await tx.done;
}

export async function getAllPlaylists(): Promise<Playlist[]> {
  const db = await getDb();
  const list = await db.getAll('playlists');
  return list.sort((a, b) => a.createdAt - b.createdAt);
}

export async function savePlaylist(playlist: Playlist): Promise<void> {
  const db = await getDb();
  await db.put('playlists', playlist);
}

export async function savePlaylists(playlists: Playlist[]): Promise<void> {
  if (playlists.length === 0) return;
  const db = await getDb();
  const tx = db.transaction('playlists', 'readwrite');
  await Promise.all([...playlists.map((pl) => tx.store.put(pl)), tx.done]);
}

export async function deletePlaylistById(playlistId: string): Promise<void> {
  const db = await getDb();
  await db.delete('playlists', playlistId);
}

export async function savePrimaryFolderHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  const db = await getDb();
  await db.put('handles', handle, PRIMARY_FOLDER_KEY);
}

export async function getPrimaryFolderHandle(): Promise<FileSystemDirectoryHandle | undefined> {
  const db = await getDb();
  return db.get('handles', PRIMARY_FOLDER_KEY);
}

export async function clearPrimaryFolderHandle(): Promise<void> {
  const db = await getDb();
  await db.delete('handles', PRIMARY_FOLDER_KEY);
}

export async function getPlayerPreferences(): Promise<UserPreferences | undefined> {
  const db = await getDb();
  return (await db.get('settings', PREFS_KEY)) as UserPreferences | undefined;
}

export async function savePlayerPreferences(prefs: UserPreferences): Promise<void> {
  const db = await getDb();
  await db.put('settings', prefs, PREFS_KEY);
}

export async function getListeningStats(): Promise<ListeningStatsRecord> {
  const db = await getDb();
  const raw = (await db.get('settings', LISTENING_STATS_KEY)) as ListeningStatsRecord | undefined;
  if (!raw || typeof raw !== 'object' || typeof raw.tracks !== 'object') {
    return { ...DEFAULT_LISTENING_STATS, tracks: {} };
  }
  return {
    totalListenedSec: Number.isFinite(raw.totalListenedSec) ? raw.totalListenedSec : 0,
    totalPlays: Number.isFinite(raw.totalPlays) ? raw.totalPlays : 0,
    tracks: raw.tracks ?? {},
  };
}

export async function saveListeningStats(stats: ListeningStatsRecord): Promise<void> {
  const db = await getDb();
  await db.put('settings', stats, LISTENING_STATS_KEY);
}

export async function getAllAnalyses(): Promise<TrackAnalysis[]> {
  const db = await getDb();
  return db.getAll('analysis');
}

export async function getAnalysisByTrackId(trackId: string): Promise<TrackAnalysis | undefined> {
  const db = await getDb();
  return db.get('analysis', trackId);
}

/**
 * Fusiona un análisis entrante (tag o dsp) respetando estrictamente las ediciones manuales
 * y preservando tags válidos cuando el pase DSP solo completa offset y waveformPeaks.
 */
export async function mergeTrackAnalysis(
  incoming: Partial<TrackAnalysis> & { trackId: string },
  options: { allowOverwriteTag?: boolean; allowOverwriteManual?: boolean } = {}
): Promise<TrackAnalysis> {
  const db = await getDb();
  const tx = db.transaction('analysis', 'readwrite');
  const existing = await tx.store.get(incoming.trackId);

  const base: TrackAnalysis = existing ?? {
    trackId: incoming.trackId,
    analysisVersion: 0,
    bpm: null,
    bpmConfidence: null,
    firstBeatOffsetSec: null,
    bpmSource: null,
    keyName: null,
    camelotCode: null,
    keyConfidence: null,
    keySource: null,
    waveformPeaks: null,
    durationSec: incoming.durationSec ?? 0,
    analyzedAt: Date.now(),
  };

  const keepBpmManual = base.bpmSource === 'manual' && !options.allowOverwriteManual;
  const keepBpmTag =
    base.bpmSource === 'tag' &&
    base.bpm !== null &&
    incoming.bpmSource === 'dsp' &&
    !options.allowOverwriteTag;

  const keepKeyManual = base.keySource === 'manual' && !options.allowOverwriteManual;
  const keepKeyTag =
    base.keySource === 'tag' &&
    base.keyName !== null &&
    incoming.keySource === 'dsp' &&
    !options.allowOverwriteTag;

  const nextBpm =
    keepBpmManual || keepBpmTag
      ? base.bpm
      : incoming.bpm !== undefined
        ? incoming.bpm
        : base.bpm;

  const nextBpmSource =
    keepBpmManual || keepBpmTag
      ? base.bpmSource
      : incoming.bpmSource !== undefined
        ? incoming.bpmSource
        : base.bpmSource;

  const nextBpmConfidence =
    keepBpmManual || keepBpmTag
      ? base.bpmConfidence
      : incoming.bpmConfidence !== undefined
        ? incoming.bpmConfidence
        : base.bpmConfidence;

  const nextKeyName =
    keepKeyManual || keepKeyTag
      ? base.keyName
      : incoming.keyName !== undefined
        ? incoming.keyName
        : base.keyName;

  const nextCamelot =
    keepKeyManual || keepKeyTag
      ? base.camelotCode
      : incoming.camelotCode !== undefined
        ? incoming.camelotCode
        : base.camelotCode;

  const nextKeySource =
    keepKeyManual || keepKeyTag
      ? base.keySource
      : incoming.keySource !== undefined
        ? incoming.keySource
        : base.keySource;

  const nextKeyConfidence =
    keepKeyManual || keepKeyTag
      ? base.keyConfidence
      : incoming.keyConfidence !== undefined
        ? incoming.keyConfidence
        : base.keyConfidence;

  const merged: TrackAnalysis = {
    trackId: incoming.trackId,
    analysisVersion:
      incoming.analysisVersion !== undefined
        ? Math.max(base.analysisVersion, incoming.analysisVersion)
        : base.analysisVersion,
    bpm: nextBpm,
    bpmConfidence: nextBpmConfidence,
    firstBeatOffsetSec:
      incoming.firstBeatOffsetSec !== undefined
        ? incoming.firstBeatOffsetSec
        : base.firstBeatOffsetSec,
    bpmSource: nextBpmSource,
    keyName: nextKeyName,
    camelotCode: nextCamelot,
    keyConfidence: nextKeyConfidence,
    keySource: nextKeySource,
    waveformPeaks:
      incoming.waveformPeaks !== undefined && incoming.waveformPeaks !== null
        ? incoming.waveformPeaks
        : base.waveformPeaks,
    waveformRgbBands:
      incoming.waveformRgbBands !== undefined && incoming.waveformRgbBands !== null
        ? incoming.waveformRgbBands
        : base.waveformRgbBands,
    vocalProfile:
      incoming.vocalProfile !== undefined && incoming.vocalProfile !== null
        ? incoming.vocalProfile
        : base.vocalProfile,
    loudnessLufs:
      incoming.loudnessLufs !== undefined ? incoming.loudnessLufs : base.loudnessLufs,
    autoGainDb:
      incoming.autoGainDb !== undefined ? incoming.autoGainDb : base.autoGainDb,
    cueIntroSec:
      incoming.cueIntroSec !== undefined ? incoming.cueIntroSec : base.cueIntroSec,
    cueDropSec:
      incoming.cueDropSec !== undefined ? incoming.cueDropSec : base.cueDropSec,
    cueOutroSec:
      incoming.cueOutroSec !== undefined ? incoming.cueOutroSec : base.cueOutroSec,
    hotCues: incoming.hotCues !== undefined ? incoming.hotCues : base.hotCues,
    durationSec:
      incoming.durationSec && incoming.durationSec > 0
        ? incoming.durationSec
        : base.durationSec,
    analyzedAt: incoming.analyzedAt ?? Date.now(),
  };

  await tx.store.put(merged);
  await tx.done;
  return merged;
}

export async function restoreAnalysesBatch(
  entries: Array<Partial<TrackAnalysis> & { trackId: string }>
): Promise<TrackAnalysis[]> {
  if (entries.length === 0) return [];
  const db = await getDb();
  const tx = db.transaction('analysis', 'readwrite');
  const existingList = await Promise.all(entries.map((e) => tx.store.get(e.trackId)));
  const results: TrackAnalysis[] = [];
  const puts: Array<Promise<unknown>> = [];

  for (let i = 0; i < entries.length; i++) {
    const incoming = entries[i];
    const base: TrackAnalysis = existingList[i] ?? {
      trackId: incoming.trackId,
      analysisVersion: 0,
      bpm: null,
      bpmConfidence: null,
      firstBeatOffsetSec: null,
      bpmSource: null,
      keyName: null,
      camelotCode: null,
      keyConfidence: null,
      keySource: null,
      waveformPeaks: null,
      durationSec: incoming.durationSec ?? 0,
      analyzedAt: Date.now(),
    };

    const merged: TrackAnalysis = {
      ...base,
      analysisVersion:
        incoming.analysisVersion !== undefined
          ? Math.max(base.analysisVersion, incoming.analysisVersion)
          : base.analysisVersion,
      bpm: incoming.bpm !== undefined ? incoming.bpm : base.bpm,
      bpmSource: incoming.bpmSource !== undefined ? incoming.bpmSource : base.bpmSource,
      firstBeatOffsetSec:
        incoming.firstBeatOffsetSec !== undefined
          ? incoming.firstBeatOffsetSec
          : base.firstBeatOffsetSec,
      keyName: incoming.keyName !== undefined ? incoming.keyName : base.keyName,
      camelotCode: incoming.camelotCode !== undefined ? incoming.camelotCode : base.camelotCode,
      keySource: incoming.keySource !== undefined ? incoming.keySource : base.keySource,
      loudnessLufs:
        incoming.loudnessLufs !== undefined ? incoming.loudnessLufs : base.loudnessLufs,
      autoGainDb: incoming.autoGainDb !== undefined ? incoming.autoGainDb : base.autoGainDb,
      cueIntroSec: incoming.cueIntroSec !== undefined ? incoming.cueIntroSec : base.cueIntroSec,
      cueDropSec: incoming.cueDropSec !== undefined ? incoming.cueDropSec : base.cueDropSec,
      cueOutroSec: incoming.cueOutroSec !== undefined ? incoming.cueOutroSec : base.cueOutroSec,
      hotCues: incoming.hotCues !== undefined ? incoming.hotCues : base.hotCues,
      durationSec:
        incoming.durationSec && incoming.durationSec > 0 ? incoming.durationSec : base.durationSec,
      analyzedAt: incoming.analyzedAt ?? Date.now(),
    };
    results.push(merged);
    puts.push(tx.store.put(merged));
  }

  await Promise.all([...puts, tx.done]);
  return results;
}

export async function saveTrackHotCues(
  trackId: string,
  hotCues: HotCuePoint[],
  durationSec = 0
): Promise<TrackAnalysis> {
  const db = await getDb();
  const tx = db.transaction('analysis', 'readwrite');
  const existing = await tx.store.get(trackId);
  const base: TrackAnalysis = existing ?? {
    trackId,
    analysisVersion: 0,
    bpm: null,
    bpmConfidence: null,
    firstBeatOffsetSec: null,
    bpmSource: null,
    keyName: null,
    camelotCode: null,
    keyConfidence: null,
    keySource: null,
    waveformPeaks: null,
    durationSec,
    analyzedAt: Date.now(),
  };
  const next: TrackAnalysis = {
    ...base,
    hotCues,
    analyzedAt: Date.now(),
  };
  await tx.store.put(next);
  await tx.done;
  return next;
}

export async function saveManualTrackAnalysis(
  trackId: string,
  updates: {
    bpm?: number | null;
    keyName?: string | null;
    camelotCode?: string | null;
    durationSec?: number;
  }
): Promise<TrackAnalysis> {
  const db = await getDb();
  const tx = db.transaction('analysis', 'readwrite');
  const existing = await tx.store.get(trackId);

  const base: TrackAnalysis = existing ?? {
    trackId,
    analysisVersion: 0,
    bpm: null,
    bpmConfidence: null,
    firstBeatOffsetSec: null,
    bpmSource: null,
    keyName: null,
    camelotCode: null,
    keyConfidence: null,
    keySource: null,
    waveformPeaks: null,
    durationSec: updates.durationSec ?? 0,
    analyzedAt: Date.now(),
  };

  const next: TrackAnalysis = { ...base, analyzedAt: Date.now() };

  if (updates.bpm !== undefined) {
    next.bpm = updates.bpm;
    next.bpmConfidence = null;
    next.bpmSource = updates.bpm !== null ? 'manual' : null;
    if (updates.bpm !== null && updates.bpm > 0 && next.firstBeatOffsetSec !== null) {
      const period = 60 / updates.bpm;
      next.firstBeatOffsetSec = ((next.firstBeatOffsetSec % period) + period) % period;
    }
  }

  if (updates.keyName !== undefined) {
    next.keyName = updates.keyName;
    next.camelotCode = updates.camelotCode ?? null;
    next.keyConfidence = null;
    next.keySource = updates.keyName !== null ? 'manual' : null;
  }

  await tx.store.put(next);
  await tx.done;
  return next;
}

export async function getTrackLyrics(trackId: string): Promise<TrackLyricsRecord | undefined> {
  const db = await getDb();
  return db.get('lyrics', trackId);
}

export async function saveTrackLyrics(record: TrackLyricsRecord): Promise<void> {
  const db = await getDb();
  await db.put('lyrics', record);
}

export async function deleteTrackLyrics(trackId: string): Promise<void> {
  const db = await getDb();
  await db.delete('lyrics', trackId);
}
