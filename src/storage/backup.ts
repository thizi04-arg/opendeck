import { normalizeMusicalKey, validateBpm } from '../analysis/musicalKey';
import {
  DEFAULT_SIMPLE_CROSSFADE_SEC,
  sanitizeMasterEqConfig,
  type AutoGainLevel,
} from '../audio/masterEq';
import {
  DEFAULT_LISTENING_STATS,
  DEFAULT_USER_PROFILE,
  type AnalysisSource,
  type AutoPlaylistMode,
  type HotCuePoint,
  type ListeningStatsRecord,
  type Playlist,
  type PlaylistFolder,
  type RepeatMode,
  type TrackAnalysis,
  type TrackPlayStat,
  type UserProfile,
} from '../types/music';
import { normalizeLanguageCode, tActive } from '../i18n';
import type { UserPreferences } from './db';

export const DECKMIX_BACKUP_SCHEMA_VERSION = 1;

export interface BackupTrackAnalysisEntry {
  trackId: string;
  bpm: number | null;
  bpmSource: AnalysisSource | null;
  firstBeatOffsetSec: number | null;
  keyName: string | null;
  camelotCode: string | null;
  keySource: AnalysisSource | null;
  loudnessLufs?: number | null;
  autoGainDb?: number | null;
  cueIntroSec?: number | null;
  cueDropSec?: number | null;
  cueOutroSec?: number | null;
  hotCues?: HotCuePoint[];
  durationSec: number;
  analyzedAt: number;
}

export interface OpenDeckBackupData {
  schemaVersion: number;
  app: 'opendeck';
  exportedAt: number;
  preferences: UserPreferences;
  listeningStats: ListeningStatsRecord;
  playlists: Playlist[];
  trackAnalyses: BackupTrackAnalysisEntry[];
}

function sanitizeStringArray(raw: unknown, maxItems?: number): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.length > 0 && !seen.has(item)) {
      seen.add(item);
      out.push(item);
      if (maxItems !== undefined && out.length >= maxItems) break;
    }
  }
  return out;
}

function sanitizeProfile(raw: unknown): UserProfile {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_USER_PROFILE };
  const p = raw as Record<string, unknown>;
  return {
    displayName:
      typeof p.displayName === 'string' && p.displayName.trim()
        ? p.displayName.trim()
        : DEFAULT_USER_PROFILE.displayName,
    avatarLetter:
      typeof p.avatarLetter === 'string' && p.avatarLetter.trim()
        ? p.avatarLetter.trim().slice(0, 2).toUpperCase()
        : DEFAULT_USER_PROFILE.avatarLetter,
    avatarBgColor:
      typeof p.avatarBgColor === 'string' && /^#[0-9a-f]{3,8}$/i.test(p.avatarBgColor)
        ? p.avatarBgColor
        : DEFAULT_USER_PROFILE.avatarBgColor,
    avatarTextColor: p.avatarTextColor === 'light' ? 'light' : 'dark',
    avatarImageDataUrl:
      typeof p.avatarImageDataUrl === 'string' && p.avatarImageDataUrl.startsWith('data:image/')
        ? p.avatarImageDataUrl
        : null,
  };
}

function sanitizePreferences(raw: unknown): UserPreferences {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const validRepeat: RepeatMode[] = ['off', 'all', 'one'];
  const validLevels: AutoGainLevel[] = ['loud', 'normal', 'quiet'];
  const validAutoModes: AutoPlaylistMode[] = [
    'top-played',
    'monthly-top',
    'recent-vibe',
    'recently-played',
  ];

  const volume =
    typeof src.volume === 'number' && Number.isFinite(src.volume)
      ? Math.max(0, Math.min(1, src.volume))
      : 0.85;
  const repeatMode = validRepeat.includes(src.repeatMode as RepeatMode)
    ? (src.repeatMode as RepeatMode)
    : 'off';
  const autoGainLevel = validLevels.includes(src.autoGainLevel as AutoGainLevel)
    ? (src.autoGainLevel as AutoGainLevel)
    : 'normal';
  const simpleCrossfadeSec =
    typeof src.simpleCrossfadeSec === 'number' && Number.isFinite(src.simpleCrossfadeSec)
      ? Math.max(0, Math.min(12, Math.round(src.simpleCrossfadeSec)))
      : DEFAULT_SIMPLE_CROSSFADE_SEC;

  const playlistFolders: PlaylistFolder[] = Array.isArray(src.playlistFolders)
    ? src.playlistFolders
        .filter(
          (f): f is PlaylistFolder =>
            Boolean(f && typeof f === 'object' && typeof (f as PlaylistFolder).id === 'string' && typeof (f as PlaylistFolder).name === 'string')
        )
        .map((f) => ({
          id: f.id,
          name: f.name.trim() || 'Carpeta',
          createdAt: typeof f.createdAt === 'number' && Number.isFinite(f.createdAt) ? f.createdAt : Date.now(),
          updatedAt: typeof f.updatedAt === 'number' && Number.isFinite(f.updatedAt) ? f.updatedAt : Date.now(),
        }))
    : [];

  const rawZoom =
    typeof src.uiZoomPercent === 'number' && Number.isFinite(src.uiZoomPercent)
      ? Math.round(src.uiZoomPercent / 10) * 10
      : 100;
  const uiZoomPercent = Math.max(70, Math.min(130, rawZoom));
  const language = normalizeLanguageCode(src.language) ?? undefined;

  return {
    volume,
    muted: Boolean(src.muted),
    shuffle: Boolean(src.shuffle),
    repeatMode,
    mixedScopeIds: sanitizeStringArray(src.mixedScopeIds),
    autoGainEnabled: src.autoGainEnabled !== undefined ? Boolean(src.autoGainEnabled) : true,
    autoGainLevel,
    simpleCrossfadeSec,
    monoAudioEnabled: Boolean(src.monoAudioEnabled),
    masterEq: sanitizeMasterEqConfig(src.masterEq),
    autoplayEnabled: src.autoplayEnabled !== undefined ? Boolean(src.autoplayEnabled) : true,
    autoPlaylistsEnabled: Boolean(src.autoPlaylistsEnabled),
    autoPlaylistDismissedModes: Array.isArray(src.autoPlaylistDismissedModes)
      ? src.autoPlaylistDismissedModes.filter((m): m is AutoPlaylistMode =>
          validAutoModes.includes(m as AutoPlaylistMode)
        )
      : [],
    playlistFolders,
    likedTrackIds: sanitizeStringArray(src.likedTrackIds),
    pinnedPlaylistIds: sanitizeStringArray(src.pinnedPlaylistIds),
    recentlyPlayedTrackIds: sanitizeStringArray(src.recentlyPlayedTrackIds, 30),
    hiddenTrackIds: sanitizeStringArray(src.hiddenTrackIds),
    uiZoomPercent,
    ...(language ? { language } : {}),
    profile: sanitizeProfile(src.profile),
  };
}

function sanitizeListeningStats(raw: unknown): ListeningStatsRecord {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_LISTENING_STATS, tracks: {} };
  }
  const obj = raw as Record<string, unknown>;
  const tracksOut: Record<string, TrackPlayStat> = {};
  if (obj.tracks && typeof obj.tracks === 'object') {
    for (const [trackId, entry] of Object.entries(obj.tracks as Record<string, unknown>)) {
      if (!trackId || !entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const monthlyPlays: Record<string, number> = {};
      if (e.monthlyPlays && typeof e.monthlyPlays === 'object') {
        for (const [month, cnt] of Object.entries(e.monthlyPlays as Record<string, unknown>)) {
          if (typeof cnt === 'number' && Number.isFinite(cnt) && cnt > 0) {
            monthlyPlays[month] = Math.round(cnt);
          }
        }
      }
      tracksOut[trackId] = {
        playCount:
          typeof e.playCount === 'number' && Number.isFinite(e.playCount)
            ? Math.max(0, Math.round(e.playCount))
            : 0,
        listenedSec:
          typeof e.listenedSec === 'number' && Number.isFinite(e.listenedSec)
            ? Math.max(0, e.listenedSec)
            : 0,
        lastPlayedAt:
          typeof e.lastPlayedAt === 'number' && Number.isFinite(e.lastPlayedAt)
            ? e.lastPlayedAt
            : Date.now(),
        monthlyPlays,
      };
    }
  }
  return {
    totalListenedSec:
      typeof obj.totalListenedSec === 'number' && Number.isFinite(obj.totalListenedSec)
        ? Math.max(0, obj.totalListenedSec)
        : 0,
    totalPlays:
      typeof obj.totalPlays === 'number' && Number.isFinite(obj.totalPlays)
        ? Math.max(0, Math.round(obj.totalPlays))
        : 0,
    tracks: tracksOut,
  };
}

function sanitizePlaylists(raw: unknown): Playlist[] {
  if (!Array.isArray(raw)) return [];
  const validModes: AutoPlaylistMode[] = [
    'top-played',
    'monthly-top',
    'recent-vibe',
    'recently-played',
  ];
  const out: Playlist[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    if (typeof p.id !== 'string' || !p.id.trim() || typeof p.name !== 'string') continue;

    let autoRule: Playlist['autoRule'];
    if (p.autoRule && typeof p.autoRule === 'object') {
      const r = p.autoRule as Record<string, unknown>;
      if (validModes.includes(r.mode as AutoPlaylistMode)) {
        autoRule = {
          mode: r.mode as AutoPlaylistMode,
          autoSync: Boolean(r.autoSync),
          maxTracks:
            typeof r.maxTracks === 'number' && Number.isFinite(r.maxTracks)
              ? Math.max(5, Math.min(200, Math.round(r.maxTracks)))
              : 25,
          minPlays:
            typeof r.minPlays === 'number' && Number.isFinite(r.minPlays)
              ? Math.max(1, Math.round(r.minPlays))
              : 1,
          lastSyncedAt:
            typeof r.lastSyncedAt === 'number' && Number.isFinite(r.lastSyncedAt)
              ? r.lastSyncedAt
              : undefined,
        };
      }
    }

    out.push({
      id: p.id,
      name: p.name.trim() || 'Playlist',
      description: typeof p.description === 'string' ? p.description : undefined,
      coverImageDataUrl:
        typeof p.coverImageDataUrl === 'string' && p.coverImageDataUrl.startsWith('data:image/')
          ? p.coverImageDataUrl
          : p.coverImageDataUrl === null
            ? null
            : undefined,
      folderId: typeof p.folderId === 'string' ? p.folderId : p.folderId === null ? null : undefined,
      autoRule,
      trackIds: sanitizeStringArray(p.trackIds),
      createdAt: typeof p.createdAt === 'number' && Number.isFinite(p.createdAt) ? p.createdAt : Date.now(),
      updatedAt: typeof p.updatedAt === 'number' && Number.isFinite(p.updatedAt) ? p.updatedAt : Date.now(),
    });
  }
  return out;
}

function sanitizeTrackAnalyses(raw: unknown): BackupTrackAnalysisEntry[] {
  if (!Array.isArray(raw)) return [];
  const validSources: AnalysisSource[] = ['tag', 'dsp', 'manual'];
  const out: BackupTrackAnalysisEntry[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const a = item as Record<string, unknown>;
    if (typeof a.trackId !== 'string' || !a.trackId.trim()) continue;

    const bpm = validateBpm(a.bpm);
    const keyInfo = typeof a.keyName === 'string' ? normalizeMusicalKey(a.keyName) : null;
    const camelotFromRaw =
      typeof a.camelotCode === 'string' ? normalizeMusicalKey(a.camelotCode) : null;
    const resolvedKey = keyInfo ?? camelotFromRaw;

    const hotCues: HotCuePoint[] | undefined = Array.isArray(a.hotCues)
      ? a.hotCues
          .filter(
            (hc): hc is HotCuePoint =>
              Boolean(
                hc &&
                  typeof hc === 'object' &&
                  typeof (hc as HotCuePoint).index === 'number' &&
                  typeof (hc as HotCuePoint).timeSec === 'number' &&
                  Number.isFinite((hc as HotCuePoint).timeSec) &&
                  (hc as HotCuePoint).timeSec >= 0
              )
          )
          .slice(0, 8)
          .map((hc) => ({
            index: Math.max(0, Math.min(7, Math.round(hc.index))),
            timeSec: hc.timeSec,
            label: typeof hc.label === 'string' && hc.label.trim() ? hc.label.trim() : `C${hc.index + 1}`,
          }))
      : undefined;

    out.push({
      trackId: a.trackId,
      bpm,
      bpmSource: validSources.includes(a.bpmSource as AnalysisSource)
        ? (a.bpmSource as AnalysisSource)
        : bpm !== null
          ? 'manual'
          : null,
      firstBeatOffsetSec:
        typeof a.firstBeatOffsetSec === 'number' && Number.isFinite(a.firstBeatOffsetSec)
          ? Math.max(0, a.firstBeatOffsetSec)
          : null,
      keyName: resolvedKey?.keyName ?? null,
      camelotCode: resolvedKey?.camelotCode ?? null,
      keySource: validSources.includes(a.keySource as AnalysisSource)
        ? (a.keySource as AnalysisSource)
        : resolvedKey
          ? 'manual'
          : null,
      loudnessLufs:
        typeof a.loudnessLufs === 'number' && Number.isFinite(a.loudnessLufs)
          ? a.loudnessLufs
          : null,
      autoGainDb:
        typeof a.autoGainDb === 'number' && Number.isFinite(a.autoGainDb) ? a.autoGainDb : null,
      cueIntroSec:
        typeof a.cueIntroSec === 'number' && Number.isFinite(a.cueIntroSec) ? a.cueIntroSec : null,
      cueDropSec:
        typeof a.cueDropSec === 'number' && Number.isFinite(a.cueDropSec) ? a.cueDropSec : null,
      cueOutroSec:
        typeof a.cueOutroSec === 'number' && Number.isFinite(a.cueOutroSec) ? a.cueOutroSec : null,
      hotCues: hotCues && hotCues.length > 0 ? hotCues : undefined,
      durationSec:
        typeof a.durationSec === 'number' && Number.isFinite(a.durationSec) && a.durationSec > 0
          ? a.durationSec
          : 0,
      analyzedAt:
        typeof a.analyzedAt === 'number' && Number.isFinite(a.analyzedAt)
          ? a.analyzedAt
          : Date.now(),
    });
  }

  return out;
}

export function buildDeckMixBackupPayload(params: {
  preferences: UserPreferences;
  listeningStats: ListeningStatsRecord;
  playlists: Playlist[];
  analysesById: Map<string, TrackAnalysis>;
}): OpenDeckBackupData {
  const trackAnalyses: BackupTrackAnalysisEntry[] = [];
  for (const a of params.analysesById.values()) {
    const hasUsefulData =
      a.bpm !== null ||
      a.keyName !== null ||
      (a.hotCues && a.hotCues.length > 0) ||
      typeof a.loudnessLufs === 'number';
    if (!hasUsefulData) continue;

    trackAnalyses.push({
      trackId: a.trackId,
      bpm: a.bpm,
      bpmSource: a.bpmSource,
      firstBeatOffsetSec: a.firstBeatOffsetSec,
      keyName: a.keyName,
      camelotCode: a.camelotCode,
      keySource: a.keySource,
      loudnessLufs: a.loudnessLufs ?? null,
      autoGainDb: a.autoGainDb ?? null,
      cueIntroSec: a.cueIntroSec ?? null,
      cueDropSec: a.cueDropSec ?? null,
      cueOutroSec: a.cueOutroSec ?? null,
      hotCues: a.hotCues && a.hotCues.length > 0 ? a.hotCues : undefined,
      durationSec: a.durationSec,
      analyzedAt: a.analyzedAt,
    });
  }

  return {
    schemaVersion: DECKMIX_BACKUP_SCHEMA_VERSION,
    app: 'opendeck',
    exportedAt: Date.now(),
    preferences: params.preferences,
    listeningStats: params.listeningStats,
    playlists: params.playlists,
    trackAnalyses,
  };
}

export function downloadDeckMixBackupJson(jsonText: string, fileName?: string): void {
  const dateTag = new Date().toISOString().slice(0, 10);
  const resolvedName = fileName || `opendeck-backup-${dateTag}.json`;
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = resolvedName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function parseDeckMixBackupJson(jsonText: string): OpenDeckBackupData {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new Error(tActive('error.invalidJson'));
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(tActive('error.incompatibleBackup'));
  }

  const obj = raw as Record<string, unknown>;
  if (obj.app !== undefined && obj.app !== 'opendeck' && obj.app !== 'deckmix-player') {
    throw new Error(tActive('error.wrongAppBackup'));
  }

  const hasKnownSection =
    'preferences' in obj ||
    'listeningStats' in obj ||
    'playlists' in obj ||
    'trackAnalyses' in obj;
  if (!hasKnownSection) {
    throw new Error(tActive('error.emptyBackupSections'));
  }

  return {
    schemaVersion:
      typeof obj.schemaVersion === 'number' && Number.isFinite(obj.schemaVersion)
        ? obj.schemaVersion
        : DECKMIX_BACKUP_SCHEMA_VERSION,
    app: 'opendeck',
    exportedAt:
      typeof obj.exportedAt === 'number' && Number.isFinite(obj.exportedAt)
        ? obj.exportedAt
        : Date.now(),
    preferences: sanitizePreferences(obj.preferences),
    listeningStats: sanitizeListeningStats(obj.listeningStats),
    playlists: sanitizePlaylists(obj.playlists),
    trackAnalyses: sanitizeTrackAnalyses(obj.trackAnalyses),
  };
}
