import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
// DSP analysis removed in OpenDeck.
import { normalizeMusicalKey, validateBpm } from '../analysis/musicalKey';
import { audioEngine } from '../audio/AudioEngine';
import {
  computeEffectiveAutoGainDb,
  DEFAULT_MASTER_EQ,
  DEFAULT_SIMPLE_CROSSFADE_SEC,
  MASTER_EQ_PRESETS,
  sanitizeMasterEqConfig,
  type AutoGainLevel,
  type MasterEqConfig,
  type MasterEqPresetId,
} from '../audio/masterEq';
import type { EngineStateSnapshot } from '../audio/types';
import {
  checkHarmonicCompatibility,
  makeTransitionId,
} from '../audio/audioCurves';
import type { MixTransitionConfig } from '../audio/audioTypes';
import {
  buildAutoPlaylistTrackIds,
  buildLocalDailyMixes,
  buildTrackRadioQueue,
  getAutoPlaylistPresetMeta,
  getCurrentMonthKey,
  pickAutoplayNextTrack,
} from '../utils/recommendations';
import {
  clearLibraryStorage,
  clearPrimaryFolderHandle,
  deletePlaylistById,
  getAllAnalyses,
  getAllCovers,
  getAllPlaylists,
  getAllTracks,
  getListeningStats,
  getPlayerPreferences,
  getPrimaryFolderHandle,
  mergeTrackAnalysis,
  restoreAnalysesBatch,
  saveCoverBlobs,
  saveListeningStats,
  saveManualTrackAnalysis,
  savePlayerPreferences,
  savePlaylist,
  savePlaylists,
  savePrimaryFolderHandle,
  saveTrackHotCues,
  updateTrackDuration,
  upsertTracks,
  type UserPreferences,
} from '../storage/db';
import {
  buildDeckMixBackupPayload,
  parseDeckMixBackupJson,
} from '../storage/backup';
import {
  getLocaleForLanguage,
  normalizeLanguageCode,
  readStoredLanguage,
  setActiveLanguageExternal,
  translate,
  writeStoredLanguage,
  type LanguageCode,
  type TranslationKey,
  type TranslationParams,
} from '../i18n';
import { computeBridgeTrackFingerprint } from '../storage/fingerprint';
import {
  clearLocalBridgeFolderPath,
  fetchBridgeTrackCoverBlob,
  fetchBridgeTrackMetadata,
  getLocalBridgeStatus,
  pickLocalBridgeFolder,
  scanLocalBridgeFolder,
  setLocalBridgeFolderPath,
  toBridgeAudioSource,
} from '../storage/localBridge';
import {
  collectFilesFromCapturedDrop,
  collectFilesFromDirectoryHandle,
  collectFilesFromFileList,
  pickDirectoryHandle,
  queryFolderPermission,
  requestFolderPermission,
  scanAudioFiles,
  type CapturedDropData,
  type CollectionResult,
  type CollectionStats,
  type ScanResult,
} from '../storage/libraryScanner';
import {
  DEFAULT_LISTENING_STATS,
  DEFAULT_USER_PROFILE,
  type ActiveView,
  type AlbumSummary,
  type AnalysisProgress,
  type ArtistSummary,
  type AutoPlaylistMode,
  type DailyMixDefinition,
  type FolderPermissionState,
  type HotCuePoint,
  type ListeningStatsRecord,
  type Playlist,
  type PlaylistFolder,
  type RepeatMode,
  type ScanProgress,
  type SortDirection,
  type SortField,
  type TrackAnalysis,
  type TrackRecord,
  type UserProfile,
} from '../types/music';
import { isBridgeAudioSource, type AudioSource } from '../utils/audioSource';
import {
  getAlbumDisplayArtist,
  getAudioExtension,
  makeAlbumKey,
  stripAudioExtension,
} from '../utils/formatTime';

const esCollator = new Intl.Collator('es', { sensitivity: 'base' });
const MAX_RECENTLY_PLAYED = 30;
const UI_ZOOM_STORAGE_KEY = 'deckmix:uiZoomPercent';
const LAST_PLAYBACK_STORAGE_KEY = 'deckmix:lastPlaybackSession_v1';

export const UI_ZOOM_LEVELS = [70, 80, 90, 100, 110, 120, 130] as const;
export type UiZoomPercent = (typeof UI_ZOOM_LEVELS)[number];

interface StoredPlaybackSession {
  trackId: string;
  currentTime: number;
  duration: number;
  playlistId?: string;
}

export function normalizeUiZoomPercent(value: unknown): UiZoomPercent {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 100;
  const rounded = Math.round(value / 10) * 10;
  const clamped = Math.max(70, Math.min(130, rounded));
  return clamped as UiZoomPercent;
}

function readStoredUiZoomPercent(): UiZoomPercent {
  try {
    const raw = window.localStorage.getItem(UI_ZOOM_STORAGE_KEY);
    if (!raw) return 100;
    return normalizeUiZoomPercent(Number(raw));
  } catch {
    return 100;
  }
}

function readStoredPlaybackSession(): StoredPlaybackSession | null {
  try {
    const raw = window.localStorage.getItem(LAST_PLAYBACK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPlaybackSession>;
    if (!parsed || typeof parsed.trackId !== 'string' || !parsed.trackId) return null;
    const currentTime =
      typeof parsed.currentTime === 'number' && Number.isFinite(parsed.currentTime)
        ? Math.max(0, parsed.currentTime)
        : 0;
    const duration =
      typeof parsed.duration === 'number' && Number.isFinite(parsed.duration)
        ? Math.max(0, parsed.duration)
        : 0;
    return {
      trackId: parsed.trackId,
      currentTime,
      duration,
      playlistId: typeof parsed.playlistId === 'string' && parsed.playlistId ? parsed.playlistId : undefined,
    };
  } catch {
    return null;
  }
}

function writeStoredPlaybackSession(session: StoredPlaybackSession | null): void {
  try {
    if (!session) {
      window.localStorage.removeItem(LAST_PLAYBACK_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(LAST_PLAYBACK_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota errors
  }
}

export type RightPanelTab = 'nowPlaying' | 'queue';
export type LyricsOverlayMode = 'none' | 'cinema' | 'fullscreen';
export type StageOverlayTab = 'nowPlaying' | 'lyrics';

function dedupeStringIds(raw: unknown, maxItems?: number): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.length > 0 && !seen.has(item)) {
      seen.add(item);
      result.push(item);
      if (maxItems !== undefined && result.length >= maxItems) {
        break;
      }
    }
  }
  return result;
}

function computeMeanSpectralBalance(
  analysis: TrackAnalysis | undefined
): [number, number, number] | null {
  const rgb = analysis?.waveformRgbBands;
  if (!rgb || rgb.length < 24) return null;
  const bins = Math.floor(rgb.length / 3);
  const step = Math.max(1, Math.floor(bins / 12));
  let sumL = 0;
  let sumM = 0;
  let sumH = 0;
  for (let b = 0; b < bins; b += step) {
    sumL += rgb[b * 3];
    sumM += rgb[b * 3 + 1];
    sumH += rgb[b * 3 + 2];
  }
  const total = sumL + sumM + sumH + 1e-5;
  return [sumL / total, sumM / total, sumH / total];
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function computeSmartTransitionCost(
  analysisA: TrackAnalysis | undefined,
  analysisB: TrackAnalysis | undefined,
  balA: [number, number, number] | null,
  balB: [number, number, number] | null
): number {
  const harmonic = checkHarmonicCompatibility(analysisA?.camelotCode, analysisB?.camelotCode);
  let harmonicPenalty = 6;
  switch (harmonic.level) {
    case 'perfect':
      harmonicPenalty = 0;
      break;
    case 'harmonic':
      harmonicPenalty = 1.5;
      break;
    case 'energy':
      harmonicPenalty = 4;
      break;
    case 'unknown':
      harmonicPenalty = 6;
      break;
    case 'clash':
      harmonicPenalty = 12;
      break;
  }

  let bpmPenalty = 15;
  const bpmA = analysisA?.bpm;
  const bpmB = analysisB?.bpm;
  if (bpmA && bpmA > 0 && bpmB && bpmB > 0) {
    const bestDiff = Math.min(
      Math.abs(bpmA - bpmB),
      Math.abs(bpmA - bpmB * 2),
      Math.abs(bpmA - bpmB * 0.5)
    );
    const deltaPct = (bestDiff / Math.max(bpmA, 60)) * 100;
    bpmPenalty = deltaPct <= 6 ? deltaPct * 1.2 : deltaPct * 2.5;
  }

  // Continuidad energética (Arco de energía estilo Spotify Sequencing):
  // penaliza saltos bruscos de sonoridad LUFS, favoreciendo transiciones progresivas.
  let energyPenalty = 0;
  const lufsA = analysisA?.loudnessLufs;
  const lufsB = analysisB?.loudnessLufs;
  if (
    typeof lufsA === 'number' &&
    Number.isFinite(lufsA) &&
    typeof lufsB === 'number' &&
    Number.isFinite(lufsB)
  ) {
    const diff = lufsB - lufsA;
    energyPenalty = diff >= 0 ? Math.min(8, Math.abs(diff) * 0.9) : Math.min(10, Math.abs(diff) * 1.35);
  }

  // Continuidad tímbrica/espectral media entre pistas (bajos/medios/agudos)
  let timbrePenalty = 0;
  if (balA && balB) {
    const dl = balA[0] - balB[0];
    const dm = balA[1] - balB[1];
    const dh = balA[2] - balB[2];
    timbrePenalty = Math.sqrt(dl * dl + dm * dm + dh * dh) * 10;
  }

  return harmonicPenalty + bpmPenalty + energyPenalty + timbrePenalty;
}

function buildSmartPlaylistOrder(
  trackIds: string[],
  analysesById: Map<string, TrackAnalysis>
): string[] {
  const n = trackIds.length;
  if (n < 3) return [...trackIds];

  const analyses = trackIds.map((id) => analysesById.get(id));
  const balances = analyses.map((an) => computeMeanSpectralBalance(an));

  // Precalcular matriz de costos n x n una sola vez (O(n^2) en vez de recalcular en cada inicio candidato)
  const costMatrix = new Float32Array(n * n);
  for (let i = 0; i < n; i++) {
    const rowOffset = i * n;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      costMatrix[rowOffset + j] = computeSmartTransitionCost(
        analyses[i],
        analyses[j],
        balances[i],
        balances[j]
      );
    }
  }

  const candidateStarts: number[] = [];
  if (n <= 80) {
    for (let i = 0; i < n; i++) candidateStarts.push(i);
  } else {
    candidateStarts.push(0);
    const firstAnalyzed = analyses.findIndex((a) => Boolean(a?.bpm || a?.camelotCode));
    if (firstAnalyzed > 0) candidateStarts.push(firstAnalyzed);
  }

  let bestOrder: number[] | null = null;
  let bestTotalCost = Infinity;

  for (const startIdx of candidateStarts) {
    const used = new Uint8Array(n);
    const order: number[] = [startIdx];
    used[startIdx] = 1;
    let totalCost = 0;

    for (let step = 1; step < n; step++) {
      const current = order[order.length - 1];
      const rowOffset = current * n;
      let bestNext = -1;
      let bestEdgeCost = Infinity;
      for (let cand = 0; cand < n; cand++) {
        if (used[cand]) continue;
        const cost = costMatrix[rowOffset + cand];
        if (cost < bestEdgeCost) {
          bestEdgeCost = cost;
          bestNext = cand;
        }
      }
      if (bestNext === -1) break;
      used[bestNext] = 1;
      order.push(bestNext);
      totalCost += bestEdgeCost;
    }

    if (totalCost < bestTotalCost) {
      bestTotalCost = totalCost;
      bestOrder = order;
    }
  }

  if (!bestOrder) return [...trackIds];
  return bestOrder.map((idx) => trackIds[idx]);
}

function isSameActiveView(a: ActiveView, b: ActiveView): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'home':
    case 'library':
    case 'search':
    case 'liked':
    case 'profile':
    case 'settings':
      return true;
    case 'artists':
      return b.kind === 'artists' && (a.selectedArtist ?? undefined) === (b.selectedArtist ?? undefined);
    case 'albums':
      return b.kind === 'albums' && (a.selectedAlbumKey ?? undefined) === (b.selectedAlbumKey ?? undefined);
    case 'playlist':
      return b.kind === 'playlist' && a.playlistId === b.playlistId;
    case 'dailyMix':
      return b.kind === 'dailyMix' && a.mixId === b.mixId;
  }
}

interface NavigationState {
  history: ActiveView[];
  index: number;
}

function fisherYatesShuffle(items: string[], keepFirstId?: string | null): string[] {
  const pool = keepFirstId ? items.filter((id) => id !== keepFirstId) : [...items];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  if (keepFirstId && items.includes(keepFirstId)) {
    return [keepFirstId, ...pool];
  }
  return pool;
}

export type SleepTimerMode = 'off' | 'minutes' | 'end-of-track';

export interface ActiveMixTarget {
  fromTrackId: string;
  toTrackId: string;
  playlistId?: string;
  contextLabel?: string;
  contextTrackIds?: string[];
}

export interface PlayerContextValue {
  tracks: TrackRecord[];
  tracksById: Map<string, TrackRecord>;
  analysesById: Map<string, TrackAnalysis>;
  mixTransitions: Map<string, MixTransitionConfig>;
  autoMixEnabled: boolean;
  toggleAutoMix: () => void;
  autoGainEnabled: boolean;
  toggleAutoGain: () => void;
  autoGainLevel: AutoGainLevel;
  setAutoGainLevel: (level: AutoGainLevel) => void;
  simpleCrossfadeSec: number;
  setSimpleCrossfadeSec: (sec: number) => void;
  monoAudioEnabled: boolean;
  toggleMonoAudio: () => void;
  masterEq: MasterEqConfig;
  setMasterEqEnabled: (enabled: boolean) => void;
  setMasterEqPreset: (preset: Exclude<MasterEqPresetId, 'custom'>) => void;
  setMasterEqBand: (bandIndex: number, db: number) => void;
  resetMasterEq: () => void;
  sleepTimerMode: SleepTimerMode;
  sleepTimerRemainingSec: number | null;
  setSleepTimerMinutes: (minutes: number | null) => void;
  setSleepTimerEndOfTrack: () => void;
  autoplayEnabled: boolean;
  toggleAutoplay: () => void;
  autoPlaylistsEnabled: boolean;
  toggleAutoPlaylists: () => void;
  createAutoPlaylist: (options: {
    mode: AutoPlaylistMode;
    name?: string;
    maxTracks?: number;
    minPlays?: number;
    autoSync?: boolean;
  }) => Promise<Playlist | null>;
  syncAutoPlaylistsNow: (options?: {
    createMissingDefaults?: boolean;
    silent?: boolean;
  }) => Promise<{ created: number; updated: number }>;
  refreshAutoPlaylist: (playlistId: string) => Promise<number>;
  togglePlaylistAutoSync: (playlistId: string) => Promise<void>;
  startTrackRadio: (trackId: string) => Promise<void>;
  dailyMixes: DailyMixDefinition[];
  listeningStats: ListeningStatsRecord;
  playlistFolders: PlaylistFolder[];
  createPlaylistFolder: (name: string) => PlaylistFolder;
  renamePlaylistFolder: (folderId: string, name: string) => void;
  deletePlaylistFolder: (folderId: string) => Promise<void>;
  movePlaylistToFolder: (playlistId: string, folderId: string | null) => Promise<void>;
  updateTrackHotCues: (trackId: string, hotCues: HotCuePoint[]) => Promise<void>;
  getTrackFile: (trackId: string) => AudioSource | undefined;
  findTransitionForPair: (
    fromTrackId: string,
    toTrackId: string,
    playlistId?: string
  ) => MixTransitionConfig | undefined;
  saveMixTransitionConfig: (config: MixTransitionConfig) => Promise<void>;
  deleteMixTransitionConfig: (transitionId: string) => Promise<boolean>;
  importMixTransitionsFromJson: (jsonText: string) => Promise<number>;
  artistsSummary: ArtistSummary[];
  albumsSummary: AlbumSummary[];
  playlists: Playlist[];
  coverUrls: Map<string, string>;
  availableTrackIds: Set<string>;
  activeView: ActiveView;
  setActiveView: (view: ActiveView) => void;
  canGoBack: boolean;
  canGoForward: boolean;
  goBack: () => void;
  goForward: () => void;
  navigateToArtist: (artistName: string) => void;
  navigateToAlbum: (track: TrackRecord) => void;
  rightPanelOpen: boolean;
  setRightPanelOpen: (open: boolean) => void;
  toggleRightPanel: () => void;
  rightPanelTab: RightPanelTab;
  setRightPanelTab: (tab: RightPanelTab) => void;
  openQueuePanel: () => void;
  fullscreenOpen: boolean;
  setFullscreenOpen: (open: boolean) => void;
  lyricsOverlayMode: LyricsOverlayMode;
  setLyricsOverlayMode: (mode: LyricsOverlayMode) => void;
  stageTab: StageOverlayTab;
  setStageTab: (tab: StageOverlayTab) => void;
  stageScrollToArtistTick: number;
  requestStageScrollToArtist: () => void;
  openStageView: (mode: Exclude<LyricsOverlayMode, 'none'>, tab?: StageOverlayTab) => void;
  mixedScopeIds: Set<string>;
  isScopeMixed: (scopeId: string) => boolean;
  setScopeMixed: (scopeId: string, active: boolean) => void;
  toggleScopeMixed: (scopeId: string) => void;
  clearAllMixedScopes: () => void;
  userProfile: UserProfile;
  updateUserProfile: (updates: Partial<UserProfile>) => void;
  activeMixTarget: ActiveMixTarget | null;
  openMixTransitionEditor: (
    target: ActiveMixTarget,
    options?: { expanded?: boolean }
  ) => void;
  closeMixTransitionEditor: () => void;
  upNextTrackIds: string[];
  manualQueueIds: string[];
  addToQueue: (trackId: string) => void;
  playNextInQueue: (trackId: string) => void;
  removeFromManualQueue: (index: number) => void;
  reorderManualQueue: (fromIndex: number, toIndex: number) => void;
  clearManualQueue: () => void;
  likedTrackIds: Set<string>;
  likedTracksOrdered: string[];
  toggleLikeTrack: (trackId: string) => void;
  pinnedPlaylistIds: Set<string>;
  togglePinPlaylist: (playlistId: string) => void;
  recentlyPlayedIds: string[];
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  sortField: SortField;
  setSortField: (field: SortField) => void;
  sortDirection: SortDirection;
  setSortDirection: (dir: SortDirection) => void;
  engineState: EngineStateSnapshot;
  shuffle: boolean;
  repeatMode: RepeatMode;
  folderName: string | null;
  folderPermission: FolderPermissionState;
  bridgeAvailable: boolean;
  bridgeNativePickerAvailable: boolean;
  bridgeFolderPath: string | null;
  bridgeFolderPaths: string[];
  scanProgress: ScanProgress;
  analysisProgress: AnalysisProgress;
  statusBanner: string | null;
  dismissStatusBanner: () => void;

  // Vinculación persistente en disco (evita recargar tras F5)
  linkFolderWithNativePicker: () => Promise<boolean>;
  addFolderWithNativePicker: () => Promise<boolean>;
  linkFolderByPath: (folderPath: string) => Promise<void>;
  addFolderByPath: (folderPath: string) => Promise<void>;
  removeBridgeFolderPath: (folderPath: string) => Promise<void>;
  unlinkBridgeFolder: () => Promise<void>;
  rescanBridgeFolder: () => Promise<void>;
  repairLibraryMetadataAndCovers: (forceAll?: boolean) => Promise<void>;

  // Análisis DSP (BPM, Key, Camelot, waveformPeaks)
  analyzeTracksBatch: (trackIds: string[]) => void;
  reanalyzeTrackDsp: (trackId: string) => void;
  cancelAnalysisBatch: () => void;
  updateTrackAnalysisManual: (
    trackId: string,
    updates: { bpm?: number | null; keyRaw?: string | null }
  ) => Promise<void>;

  // Carga de archivos y mantenimiento de biblioteca
  selectFolderWithPicker: () => Promise<boolean>;
  importFromFileList: (files: FileList | File[]) => Promise<void>;
  importCapturedDrop: (captured: CapturedDropData) => Promise<void>;
  reconnectSavedFolder: () => Promise<void>;
  clearLibrary: () => Promise<void>;
  hiddenTrackIds: Set<string>;
  hideDuplicateTracks: (
    keepTrackId: string,
    duplicateTrackIds: string[]
  ) => Promise<{ hiddenCount: number; updatedPlaylists: number }>;
  restoreHiddenTracks: () => number;

  // Respaldo y migración de perfil
  exportFullBackupJson: () => string;
  importFullBackupJson: (
    jsonText: string
  ) => Promise<{ playlists: number; transitions: number; analyses: number; liked: number }>;

  // Nivel de zoom de interfaz (70% - 130%)
  uiZoomPercent: UiZoomPercent;
  setUiZoomPercent: (percent: number) => void;
  stepUiZoom: (direction: -1 | 1) => void;
  resetUiZoom: () => void;

  // Internacionalización (EN / ES)
  language: LanguageCode;
  locale: string;
  setLanguage: (lang: LanguageCode) => void;
  t: (key: TranslationKey, params?: TranslationParams) => string;

  // Reproducción
  playTrackFromList: (
    trackId: string,
    orderedContextIds: string[],
    playlistId?: string
  ) => Promise<void>;
  togglePlayPause: () => Promise<void>;
  playNext: () => Promise<void>;
  playPrevious: () => Promise<void>;
  seek: (seconds: number) => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeatMode: () => void;

  // Playlists
  createPlaylist: (name: string, initialTrackId?: string) => Promise<Playlist>;
  createPlaylistFromTracks: (
    name: string,
    trackIds: string[],
    description?: string
  ) => Promise<Playlist>;
  renamePlaylist: (playlistId: string, name: string) => Promise<void>;
  updatePlaylistDetails: (
    playlistId: string,
    updates: { name: string; description?: string; coverImageDataUrl?: string | null }
  ) => Promise<void>;
  deletePlaylist: (playlistId: string) => Promise<void>;
  addTrackToPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  reorderPlaylistTracks: (playlistId: string, fromIndex: number, toIndex: number) => Promise<void>;
  smartReorderPlaylist: (playlistId: string) => Promise<void>;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export const PlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [allTracks, setAllTracks] = useState<TrackRecord[]>([]);
  const [hiddenTrackOrder, setHiddenTrackOrder] = useState<string[]>([]);
  const hiddenTrackIds = useMemo(() => new Set(hiddenTrackOrder), [hiddenTrackOrder]);
  const tracks = useMemo(
    () => (hiddenTrackIds.size === 0 ? allTracks : allTracks.filter((t) => !hiddenTrackIds.has(t.id))),
    [allTracks, hiddenTrackIds]
  );
  const [analysesById, setAnalysesById] = useState<Map<string, TrackAnalysis>>(new Map());
  const [mixTransitions, setMixTransitions] = useState<Map<string, MixTransitionConfig>>(new Map());
  const [autoGainEnabled, setAutoGainEnabled] = useState(true);
  const autoGainEnabledRef = useRef(true);
  const [autoGainLevel, setAutoGainLevelState] = useState<AutoGainLevel>('normal');
  const autoGainLevelRef = useRef<AutoGainLevel>('normal');
  const [simpleCrossfadeSec, setSimpleCrossfadeSecState] = useState<number>(
    DEFAULT_SIMPLE_CROSSFADE_SEC
  );
  const [monoAudioEnabled, setMonoAudioEnabled] = useState(false);
  const monoAudioEnabledRef = useRef(false);
  const [masterEq, setMasterEq] = useState<MasterEqConfig>(() => ({
    ...DEFAULT_MASTER_EQ,
    bands: [...DEFAULT_MASTER_EQ.bands],
  }));
  const masterEqRef = useRef<MasterEqConfig>(masterEq);
  masterEqRef.current = masterEq;
  const [sleepTimerMode, setSleepTimerMode] = useState<SleepTimerMode>('off');
  const sleepTimerModeRef = useRef<SleepTimerMode>('off');
  const [sleepTimerEndsAt, setSleepTimerEndsAt] = useState<number | null>(null);
  const [sleepTimerRemainingSec, setSleepTimerRemainingSec] = useState<number | null>(null);
  const [autoplayEnabled, setAutoplayEnabled] = useState<boolean>(true);
  const autoplayEnabledRef = useRef<boolean>(true);
  const autoplayNextCacheRef = useRef<{ forTrackId: string; pickedId: string } | null>(null);
  const [playlistFolders, setPlaylistFolders] = useState<PlaylistFolder[]>([]);
  const playlistFoldersRef = useRef<PlaylistFolder[]>(playlistFolders);
  playlistFoldersRef.current = playlistFolders;
  const [listeningStats, setListeningStats] = useState<ListeningStatsRecord>(() => ({
    ...DEFAULT_LISTENING_STATS,
    tracks: {},
  }));
  const listeningStatsRef = useRef<ListeningStatsRecord>(listeningStats);
  const listeningStatsDirtyRef = useRef(false);
  const trackListenAccRef = useRef<{ trackId: string | null; accSec: number; counted: boolean }>({
    trackId: null,
    accSec: 0,
    counted: false,
  });
  const [queuePlaylistId, setQueuePlaylistId] = useState<string | undefined>(undefined);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [coverUrls, setCoverUrls] = useState<Map<string, string>>(new Map());
  const [rawAvailableTrackIds, setAvailableTrackIds] = useState<Set<string>>(new Set());
  const availableTrackIds = useMemo(() => {
    if (hiddenTrackIds.size === 0) return rawAvailableTrackIds;
    const next = new Set<string>();
    for (const id of rawAvailableTrackIds) {
      if (!hiddenTrackIds.has(id)) next.add(id);
    }
    return next;
  }, [rawAvailableTrackIds, hiddenTrackIds]);
  const availableTrackIdsRef = useRef<Set<string>>(availableTrackIds);
  availableTrackIdsRef.current = availableTrackIds;
  const [navState, setNavState] = useState<NavigationState>({
    history: [{ kind: 'home' }],
    index: 0,
  });
  const [rightPanelOpen, setRightPanelOpen] = useState<boolean>(true);
  const [rightPanelTab, setRightPanelTab] = useState<RightPanelTab>('nowPlaying');
  const [lyricsOverlayMode, setLyricsOverlayModeState] = useState<LyricsOverlayMode>('none');
  const lyricsOverlayModeRef = useRef<LyricsOverlayMode>('none');
  lyricsOverlayModeRef.current = lyricsOverlayMode;
  const [stageTab, setStageTab] = useState<StageOverlayTab>('nowPlaying');
  const [stageScrollToArtistTick, setStageScrollToArtistTick] = useState<number>(0);
  const fullscreenOpen = lyricsOverlayMode === 'fullscreen';
  // Scopes con "Mixear" activado (por playlist, Biblioteca local, Tus me gusta o álbum). Apagado por defecto.
  const [mixedScopeOrder, setMixedScopeOrder] = useState<string[]>([]);
  const mixedScopeIds = useMemo(() => new Set(mixedScopeOrder), [mixedScopeOrder]);
  const autoMixEnabled = Boolean(queuePlaylistId && mixedScopeIds.has(queuePlaylistId));
  const [activeMixTarget, setActiveMixTarget] = useState<ActiveMixTarget | null>(null);
  const activeMixTargetRef = useRef<ActiveMixTarget | null>(null);
  activeMixTargetRef.current = activeMixTarget;
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState<SortField>('title');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

  const [engineState, setEngineState] = useState<EngineStateSnapshot>(() => audioEngine.getState());
  const [shuffle, setShuffle] = useState(false);
  const shuffleRef = useRef(false);
  shuffleRef.current = shuffle;
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');

  const [baseQueueIds, setBaseQueueIds] = useState<string[]>([]);
  const baseQueueIdsRef = useRef<string[]>(baseQueueIds);
  baseQueueIdsRef.current = baseQueueIds;
  const [playQueueIds, setPlayQueueIds] = useState<string[]>([]);
  const [manualQueueIds, setManualQueueIds] = useState<string[]>([]);
  const manualQueueIdsRef = useRef<string[]>([]);
  const [contextAnchorTrackId, setContextAnchorTrackId] = useState<string | null>(null);
  const contextAnchorTrackIdRef = useRef<string | null>(null);

  const [likedTracksOrdered, setLikedTracksOrdered] = useState<string[]>([]);
  const [pinnedPlaylistOrder, setPinnedPlaylistOrder] = useState<string[]>([]);
  const [recentlyPlayedIds, setRecentlyPlayedIds] = useState<string[]>([]);
  const tracksRef = useRef<TrackRecord[]>(tracks);
  tracksRef.current = tracks;
  const playlistsRef = useRef<Playlist[]>(playlists);
  playlistsRef.current = playlists;
  const recentlyPlayedIdsRef = useRef<string[]>(recentlyPlayedIds);
  recentlyPlayedIdsRef.current = recentlyPlayedIds;
  const [autoPlaylistsEnabled, setAutoPlaylistsEnabled] = useState<boolean>(false);
  const autoPlaylistsEnabledRef = useRef<boolean>(false);
  const [autoPlaylistDismissedModes, setAutoPlaylistDismissedModes] = useState<AutoPlaylistMode[]>([]);
  const autoPlaylistDismissedModesRef = useRef<AutoPlaylistMode[]>([]);
  const autoSyncInFlightRef = useRef<boolean>(false);
  const [userProfile, setUserProfile] = useState<UserProfile>(DEFAULT_USER_PROFILE);
  const [uiZoomPercent, setUiZoomPercentState] = useState<UiZoomPercent>(() =>
    readStoredUiZoomPercent()
  );
  const [language, setLanguageState] = useState<LanguageCode>(() => readStoredLanguage());
  const languageRef = useRef<LanguageCode>(language);
  languageRef.current = language;
  setActiveLanguageExternal(language);
  const locale = useMemo(() => getLocaleForLanguage(language), [language]);
  const [prefsLoaded, setPrefsLoaded] = useState<boolean>(false);
  const restoredPlaybackSessionRef = useRef<boolean>(false);
  const queuePlaylistIdRef = useRef<string | undefined>(queuePlaylistId);
  queuePlaylistIdRef.current = queuePlaylistId;

  const setLanguage = useCallback((nextLang: LanguageCode) => {
    languageRef.current = nextLang;
    setActiveLanguageExternal(nextLang);
    setLanguageState(nextLang);
  }, []);

  const t = useCallback(
    (key: TranslationKey, params?: TranslationParams) => translate(language, key, params),
    [language]
  );

  useEffect(() => {
    document.documentElement.lang = language;
    setActiveLanguageExternal(language);
    writeStoredLanguage(language);
  }, [language]);

  const setUiZoomPercent = useCallback((percent: number) => {
    setUiZoomPercentState(normalizeUiZoomPercent(percent));
  }, []);

  const stepUiZoom = useCallback((direction: -1 | 1) => {
    setUiZoomPercentState((prev) => {
      const idx = UI_ZOOM_LEVELS.indexOf(prev);
      const nextIdx = Math.max(0, Math.min(UI_ZOOM_LEVELS.length - 1, (idx === -1 ? 3 : idx) + direction));
      return UI_ZOOM_LEVELS[nextIdx];
    });
  }, []);

  const resetUiZoom = useCallback(() => {
    setUiZoomPercentState(100);
  }, []);

  useEffect(() => {
    document.documentElement.style.fontSize = `${uiZoomPercent}%`;
    try {
      window.localStorage.setItem(UI_ZOOM_STORAGE_KEY, String(uiZoomPercent));
    } catch {
      // Ignore storage errors
    }
  }, [uiZoomPercent]);

  useEffect(() => {
    return () => {
      document.documentElement.style.fontSize = '';
    };
  }, []);

  const likedTrackIds = useMemo(() => new Set(likedTracksOrdered), [likedTracksOrdered]);
  const pinnedPlaylistIds = useMemo(() => new Set(pinnedPlaylistOrder), [pinnedPlaylistOrder]);

  const [folderHandle, setFolderHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [folderPermission, setFolderPermission] = useState<FolderPermissionState>('none');
  const [bridgeAvailable, setBridgeAvailable] = useState(false);
  const [bridgeNativePickerAvailable, setBridgeNativePickerAvailable] = useState(false);
  const [bridgeFolderPath, setBridgeFolderPath] = useState<string | null>(null);
  const [bridgeFolderPaths, setBridgeFolderPaths] = useState<string[]>([]);
  const [bridgeFolderName, setBridgeFolderName] = useState<string | null>(null);
  const [scanProgress, setScanProgress] = useState<ScanProgress>({
    scanning: false,
    processed: 0,
    total: 0,
    currentFile: '',
  });
  const [analysisProgress] = useState<AnalysisProgress>({
    analyzing: false,
    completed: 0,
    total: 0,
    currentTrackId: null,
    currentTitle: '',
  });
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const activeView = navState.history[navState.index] ?? { kind: 'home' };
  const canGoBack = navState.index > 0;
  const canGoForward = navState.index < navState.history.length - 1;

  const setLyricsOverlayMode = useCallback((mode: LyricsOverlayMode) => {
    lyricsOverlayModeRef.current = mode;
    setLyricsOverlayModeState(mode);
    if (mode === 'fullscreen') {
      if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen?.().catch(() => {});
      }
    } else if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  const setFullscreenOpen = useCallback(
    (open: boolean) => {
      if (open) {
        setStageTab('nowPlaying');
        setLyricsOverlayMode('fullscreen');
      } else {
        setLyricsOverlayMode('none');
      }
    },
    [setLyricsOverlayMode]
  );

  const openStageView = useCallback(
    (mode: Exclude<LyricsOverlayMode, 'none'>, tab?: StageOverlayTab) => {
      if (tab) {
        setStageTab(tab);
      }
      setLyricsOverlayMode(mode);
    },
    [setLyricsOverlayMode]
  );

  const requestStageScrollToArtist = useCallback(() => {
    setStageTab('nowPlaying');
    setStageScrollToArtistTick((n) => n + 1);
  }, []);

  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setLyricsOverlayModeState((prev) => {
          const next = prev === 'fullscreen' ? 'none' : prev;
          lyricsOverlayModeRef.current = next;
          return next;
        });
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const setActiveView = useCallback(
    (view: ActiveView) => {
      if (lyricsOverlayModeRef.current !== 'none') {
        setLyricsOverlayMode('none');
      }
      setNavState((prev) => {
        const current = prev.history[prev.index];
        if (current && isSameActiveView(current, view)) {
          return prev;
        }
        const nextHistory = prev.history.slice(0, prev.index + 1);
        nextHistory.push(view);
        return {
          history: nextHistory,
          index: nextHistory.length - 1,
        };
      });
    },
    [setLyricsOverlayMode]
  );

  const goBack = useCallback(() => {
    setNavState((prev) => (prev.index > 0 ? { ...prev, index: prev.index - 1 } : prev));
  }, []);

  const goForward = useCallback(() => {
    setNavState((prev) =>
      prev.index < prev.history.length - 1 ? { ...prev, index: prev.index + 1 } : prev
    );
  }, []);

  const navigateToArtist = useCallback(
    (artistName: string) => {
      const trimmed = artistName.trim();
      setLyricsOverlayMode('none');
      if (!trimmed) {
        setActiveView({ kind: 'artists' });
        return;
      }
      setActiveView({ kind: 'artists', selectedArtist: trimmed });
    },
    [setActiveView, setLyricsOverlayMode]
  );

  const navigateToAlbum = useCallback(
    (track: TrackRecord) => {
      const albumKey = makeAlbumKey(track);
      setLyricsOverlayMode('none');
      setActiveView({ kind: 'albums', selectedAlbumKey: albumKey });
    },
    [setActiveView, setLyricsOverlayMode]
  );

  const toggleRightPanel = useCallback(() => {
    setRightPanelOpen((prev) => !prev);
  }, []);

  const openQueuePanel = useCallback(() => {
    audioEngine.stopMixPreview();
    setActiveMixTarget(null);
    setRightPanelOpen(true);
    setRightPanelTab('queue');
  }, []);

  const isScopeMixed = useCallback(
    (scopeId: string) => mixedScopeIds.has(scopeId),
    [mixedScopeIds]
  );

  const setScopeMixed = useCallback(
    (scopeId: string, active: boolean) => {
      setMixedScopeOrder((prev) => {
        const exists = prev.includes(scopeId);
        if (active) {
          return exists ? prev : [...prev, scopeId];
        }
        return exists ? prev.filter((id) => id !== scopeId) : prev;
      });
      if (!active) {
        if (activeMixTargetRef.current?.playlistId === scopeId) {
          audioEngine.stopMixPreview();
          activeMixTargetRef.current = null;
          setActiveMixTarget(null);
        }
        if (queuePlaylistId === scopeId) {
          audioEngine.clearAutoMixTransition();
        }
      }
    },
    [queuePlaylistId]
  );

  const toggleScopeMixed = useCallback(
    (scopeId: string) => {
      setScopeMixed(scopeId, !mixedScopeIds.has(scopeId));
    },
    [mixedScopeIds, setScopeMixed]
  );

  const clearAllMixedScopes = useCallback(() => {
    setMixedScopeOrder([]);
    audioEngine.stopMixPreview();
    audioEngine.clearAutoMixTransition();
    setActiveMixTarget(null);
  }, []);

  const updateUserProfile = useCallback((updates: Partial<UserProfile>) => {
    setUserProfile((prev) => {
      const nextName =
        updates.displayName !== undefined ? updates.displayName.trim() || 'Usuario' : prev.displayName;
      const rawLetter =
        updates.avatarLetter !== undefined
          ? updates.avatarLetter.trim().slice(0, 2).toUpperCase()
          : prev.avatarLetter;
      const nextLetter = rawLetter || nextName.slice(0, 1).toUpperCase() || 'U';
      return {
        displayName: nextName,
        avatarLetter: nextLetter,
        avatarBgColor: updates.avatarBgColor ?? prev.avatarBgColor,
        avatarTextColor: updates.avatarTextColor ?? prev.avatarTextColor,
        avatarImageDataUrl:
          updates.avatarImageDataUrl !== undefined
            ? updates.avatarImageDataUrl
            : prev.avatarImageDataUrl,
      };
    });
  }, []);

  const openMixTransitionEditor = useCallback(
    (target: ActiveMixTarget, _options?: { expanded?: boolean }) => {
      setActiveMixTarget(target);
      setRightPanelOpen(true);
      if (target.playlistId) {
        setMixedScopeOrder((prev) =>
          prev.includes(target.playlistId!) ? prev : [...prev, target.playlistId!]
        );
      }
    },
    []
  );

  const closeMixTransitionEditor = useCallback(() => {
    audioEngine.stopMixPreview();
    setActiveMixTarget(null);
  }, []);

  const updateManualQueue = useCallback((updater: (prev: string[]) => string[]) => {
    const next = updater(manualQueueIdsRef.current);
    manualQueueIdsRef.current = next;
    setManualQueueIds(next);
  }, []);

  const addToQueue = useCallback(
    (trackId: string) => {
      updateManualQueue((prev) => [...prev, trackId]);
    },
    [updateManualQueue]
  );

  const playNextInQueue = useCallback(
    (trackId: string) => {
      updateManualQueue((prev) => [trackId, ...prev]);
    },
    [updateManualQueue]
  );

  const removeFromManualQueue = useCallback(
    (index: number) => {
      updateManualQueue((prev) => {
        if (index < 0 || index >= prev.length) return prev;
        return prev.filter((_, i) => i !== index);
      });
    },
    [updateManualQueue]
  );

  const reorderManualQueue = useCallback(
    (fromIndex: number, toIndex: number) => {
      updateManualQueue((prev) => {
        if (
          fromIndex === toIndex ||
          fromIndex < 0 ||
          toIndex < 0 ||
          fromIndex >= prev.length ||
          toIndex >= prev.length
        ) {
          return prev;
        }
        const next = [...prev];
        const [moved] = next.splice(fromIndex, 1);
        next.splice(toIndex, 0, moved);
        return next;
      });
    },
    [updateManualQueue]
  );

  const clearManualQueue = useCallback(() => {
    updateManualQueue(() => []);
  }, [updateManualQueue]);

  const toggleLikeTrack = useCallback((trackId: string) => {
    setLikedTracksOrdered((prev) =>
      prev.includes(trackId) ? prev.filter((id) => id !== trackId) : [trackId, ...prev]
    );
  }, []);

  const togglePinPlaylist = useCallback((playlistId: string) => {
    setPinnedPlaylistOrder((prev) =>
      prev.includes(playlistId)
        ? prev.filter((id) => id !== playlistId)
        : [playlistId, ...prev]
    );
  }, []);

  const upNextTrackIds = useMemo<string[]>(() => {
    const contextUpcoming: string[] = [];
    if (playQueueIds.length > 0) {
      const anchorId = contextAnchorTrackId ?? engineState.currentTrackId;
      const idx = anchorId ? playQueueIds.indexOf(anchorId) : -1;
      if (idx !== -1) {
        const after = playQueueIds.slice(idx + 1, idx + 11);
        contextUpcoming.push(...after);
        if (after.length < 10 && repeatMode === 'all' && playQueueIds.length > 1) {
          const needed = 10 - after.length;
          const wrapped = playQueueIds.slice(0, Math.min(idx, needed));
          contextUpcoming.push(...wrapped);
        }
      } else if (engineState.currentTrackId) {
        contextUpcoming.push(...playQueueIds.slice(0, 10));
      }
    }
    return [...manualQueueIds, ...contextUpcoming];
  }, [contextAnchorTrackId, engineState.currentTrackId, manualQueueIds, playQueueIds, repeatMode]);

  const fileMapRef = useRef<Map<string, AudioSource>>(new Map());
  const coverUrlsRef = useRef<Map<string, string>>(new Map());
  const allTracksByIdRef = useRef<Map<string, TrackRecord>>(new Map());
  const tracksByIdRef = useRef<Map<string, TrackRecord>>(new Map());
  const analysesByIdRef = useRef<Map<string, TrackAnalysis>>(new Map());
  const pickerBusyRef = useRef(false);

  const allTracksById = useMemo(() => {
    const map = new Map<string, TrackRecord>();
    for (const track of allTracks) {
      map.set(track.id, track);
    }
    return map;
  }, [allTracks]);

  const tracksById = useMemo(() => {
    const map = new Map<string, TrackRecord>();
    for (const track of tracks) {
      map.set(track.id, track);
    }
    return map;
  }, [tracks]);

  useEffect(() => {
    allTracksByIdRef.current = allTracksById;
  }, [allTracksById]);

  useEffect(() => {
    tracksByIdRef.current = tracksById;
  }, [tracksById]);

  useEffect(() => {
    analysesByIdRef.current = analysesById;
  }, [analysesById]);

  useEffect(() => {
    return () => {
      for (const url of coverUrlsRef.current.values()) {
        URL.revokeObjectURL(url);
      }
      coverUrlsRef.current = new Map();
    };
  }, []);

  const artistsSummary = useMemo<ArtistSummary[]>(() => {
    const map = new Map<
      string,
      { name: string; trackCount: number; albums: Set<string>; coverTrackId?: string }
    >();

    for (const track of tracks) {
      const displayName = track.artist.trim() || 'Artista desconocido';
      const key = displayName.toLowerCase();
      let entry = map.get(key);
      if (!entry) {
        entry = {
          name: displayName,
          trackCount: 0,
          albums: new Set<string>(),
          coverTrackId: track.hasCover ? track.id : undefined,
        };
        map.set(key, entry);
      }
      entry.trackCount += 1;
      entry.albums.add(track.album.trim().toLowerCase());
      if (!entry.coverTrackId && track.hasCover) {
        entry.coverTrackId = track.id;
      }
    }

    return Array.from(map.values())
      .map((item) => ({
        name: item.name,
        trackCount: item.trackCount,
        albumCount: item.albums.size,
        coverTrackId: item.coverTrackId,
      }))
      .sort((a, b) => esCollator.compare(a.name, b.name));
  }, [tracks]);

  const albumsSummary = useMemo<AlbumSummary[]>(() => {
    const map = new Map<string, AlbumSummary>();

    for (const track of tracks) {
      const key = makeAlbumKey(track);
      let entry = map.get(key);
      if (!entry) {
        entry = {
          key,
          album: track.album.trim() || 'Álbum desconocido',
          artist: getAlbumDisplayArtist(track),
          trackCount: 0,
          coverTrackId: track.hasCover ? track.id : undefined,
        };
        map.set(key, entry);
      }
      entry.trackCount += 1;
      if (!entry.coverTrackId && track.hasCover) {
        entry.coverTrackId = track.id;
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      const byAlbum = esCollator.compare(a.album, b.album);
      if (byAlbum !== 0) return byAlbum;
      return esCollator.compare(a.artist, b.artist);
    });
  }, [tracks]);

  const registerCovers = useCallback((coverBlobs: Map<string, Blob>) => {
    if (coverBlobs.size === 0) return;
    const next = new Map(coverUrlsRef.current);
    for (const [trackId, blob] of coverBlobs.entries()) {
      const oldUrl = next.get(trackId);
      if (oldUrl) URL.revokeObjectURL(oldUrl);
      next.set(trackId, URL.createObjectURL(blob));
    }
    coverUrlsRef.current = next;
    setCoverUrls(next);
  }, []);

  const reportFolderProgress = useCallback((folderPath: string, stats: CollectionStats) => {
    setScanProgress({
      scanning: true,
      processed: 0,
      total: 0,
      currentFile: translate(languageRef.current, 'scan.exploringFolder', {
        folder: folderPath,
        count: stats.audioFilesFound,
      }),
    });
  }, []);

  const ingestCollectionResult = useCallback(
    async (collection: CollectionResult): Promise<ScanResult | null> => {
      const { entries, stats } = collection;
      if (entries.length === 0) {
        const extList = Array.from(stats.ignoredExtensions).slice(0, 6).join(', ');
        const extsSuffix = extList
          ? translate(languageRef.current, 'scan.detectedSuffix', { exts: extList })
          : '';
        const detail =
          stats.totalFilesSeen > 0
            ? translate(languageRef.current, 'scan.noAudioMatch', {
                folders: stats.foldersVisited,
                files: stats.totalFilesSeen,
                exts: extsSuffix,
              })
            : translate(languageRef.current, 'scan.noFilesDetected', {
                folders: stats.foldersVisited || 1,
              });
        setStatusBanner(detail);
        return null;
      }

      const scanResult = await scanAudioFiles(entries, allTracksByIdRef.current, {
        onProgress: setScanProgress,
        onBatch: (batchTracks, batchFiles, batchCovers, batchAnalyses) => {
          for (const [id, file] of batchFiles.entries()) {
            fileMapRef.current.set(id, file);
          }
          setAvailableTrackIds(new Set(fileMapRef.current.keys()));
          registerCovers(batchCovers);

          if (batchAnalyses.length > 0) {
            const nextAnalyses = new Map(analysesByIdRef.current);
            for (const item of batchAnalyses) {
              nextAnalyses.set(item.trackId, item);
            }
            analysesByIdRef.current = nextAnalyses;
            setAnalysesById(nextAnalyses);
          }

          setAllTracks((prev) => {
            const merged = new Map<string, TrackRecord>();
            for (const t of prev) merged.set(t.id, t);
            for (const t of batchTracks) merged.set(t.id, t);
            allTracksByIdRef.current = merged;
            return Array.from(merged.values()).sort((a, b) =>
              esCollator.compare(a.title, b.title)
            );
          });
        },
      });

      setStatusBanner(null);
      return scanResult;
    },
    [registerCovers]
  );

  const repairBridgeMetadataAndCovers = useCallback(
    async (options: {
      forceAll?: boolean;
      knownCoverIds?: Set<string>;
      skipTrackIds?: Set<string>;
      isCancelled?: () => boolean;
    } = {}) => {
      const { forceAll = false, knownCoverIds, skipTrackIds, isCancelled } = options;
      const existingCoverSet = knownCoverIds ?? new Set(coverUrlsRef.current.keys());
      const targets: Array<{ track: TrackRecord; relPath: string }> = [];

      for (const track of allTracksByIdRef.current.values()) {
        if (!forceAll && skipTrackIds?.has(track.id)) continue;
        const src = fileMapRef.current.get(track.id);
        if (!src || !isBridgeAudioSource(src)) continue;
        const missingCover = !track.hasCover || !existingCoverSet.has(track.id);
        const missingDuration = !Number.isFinite(track.duration) || track.duration <= 0;
        if (forceAll || missingCover || missingDuration) {
          targets.push({ track, relPath: src.relativePath });
        }
      }

      if (targets.length === 0) return;

      const BATCH_SIZE = 4;
      let processed = 0;
      let lastProgressAt = 0;

      for (let i = 0; i < targets.length; i += BATCH_SIZE) {
        if (isCancelled?.()) return;
        const chunk = targets.slice(i, i + BATCH_SIZE);
        const updatedTracks: TrackRecord[] = [];
        const newCoverBlobs = new Map<string, Blob>();
        const updatedAnalyses: TrackAnalysis[] = [];

        await Promise.all(
          chunk.map(async ({ track, relPath }) => {
            try {
              const meta = await fetchBridgeTrackMetadata(relPath);
              if (isCancelled?.()) return;

              let hasCoverNow = track.hasCover && existingCoverSet.has(track.id);
              const shouldFetchCover =
                Boolean(meta?.hasCover) && (forceAll || !existingCoverSet.has(track.id));

              if (shouldFetchCover) {
                const coverBlob = await fetchBridgeTrackCoverBlob(relPath);
                if (isCancelled?.()) return;
                if (coverBlob && coverBlob.size > 0) {
                  newCoverBlobs.set(track.id, coverBlob);
                  existingCoverSet.add(track.id);
                  hasCoverNow = true;
                }
              }

              const nextTrack: TrackRecord = {
                ...track,
                title: meta?.title || track.title,
                artist: meta?.artist || track.artist,
                album: meta?.album || track.album,
                albumArtist: meta?.albumArtist ?? track.albumArtist,
                genre: meta?.genre ?? track.genre,
                trackNumber: meta?.trackNumber ?? track.trackNumber,
                discNumber: meta?.discNumber ?? track.discNumber,
                duration: meta?.duration && meta.duration > 0 ? meta.duration : track.duration,
                hasCover: hasCoverNow,
              };

              const changed =
                nextTrack.title !== track.title ||
                nextTrack.artist !== track.artist ||
                nextTrack.album !== track.album ||
                nextTrack.genre !== track.genre ||
                nextTrack.trackNumber !== track.trackNumber ||
                nextTrack.discNumber !== track.discNumber ||
                Math.abs(nextTrack.duration - track.duration) >= 0.25 ||
                nextTrack.hasCover !== track.hasCover;

              if (changed) {
                updatedTracks.push(nextTrack);
              }

              if (meta && (meta.bpm !== null || meta.keyRaw !== null)) {
                const validBpm = validateBpm(meta.bpm);
                const keyInfo = normalizeMusicalKey(meta.keyRaw);
                if (validBpm !== null || keyInfo !== null) {
                  const mergedAn = await mergeTrackAnalysis({
                    trackId: track.id,
                    analysisVersion: 0,
                    bpm: validBpm ?? undefined,
                    bpmSource: validBpm !== null ? 'tag' : undefined,
                    keyName: keyInfo?.keyName ?? undefined,
                    camelotCode: keyInfo?.camelotCode ?? undefined,
                    keySource: keyInfo !== null ? 'tag' : undefined,
                    durationSec: nextTrack.duration,
                    analyzedAt: Date.now(),
                  });
                  updatedAnalyses.push(mergedAn);
                }
              }
            } catch {
              // Un archivo problemático no detiene la reparación del resto
            } finally {
              processed += 1;
              const now = performance.now();
              if (
                !isCancelled?.() &&
                (processed === 1 || processed === targets.length || now - lastProgressAt >= 80)
              ) {
                lastProgressAt = now;
                setScanProgress({
                  scanning: true,
                  processed,
                  total: targets.length,
                  currentFile: `Actualizando portadas y metadatos: ${track.fileName}`,
                });
              }
            }
          })
        );

        if (isCancelled?.()) return;

        if (newCoverBlobs.size > 0) {
          await saveCoverBlobs(newCoverBlobs);
          if (isCancelled?.()) return;
          registerCovers(newCoverBlobs);
        }

        if (updatedTracks.length > 0) {
          await upsertTracks(updatedTracks);
          if (isCancelled?.()) return;
          setAllTracks((prev) => {
            const merged = new Map<string, TrackRecord>();
            for (const t of prev) merged.set(t.id, t);
            for (const t of updatedTracks) merged.set(t.id, t);
            allTracksByIdRef.current = merged;
            return Array.from(merged.values()).sort((a, b) =>
              esCollator.compare(a.title, b.title)
            );
          });
        }

        if (updatedAnalyses.length > 0) {
          const nextMap = new Map(analysesByIdRef.current);
          for (const a of updatedAnalyses) nextMap.set(a.trackId, a);
          analysesByIdRef.current = nextMap;
          setAnalysesById(nextMap);
        }
      }

      if (!isCancelled?.()) {
        setScanProgress({ scanning: false, processed: 0, total: 0, currentFile: '' });
      }
    },
    [registerCovers]
  );

  const syncBridgeFolder = useCallback(
    async (
      knownTracks?: TrackRecord[],
      isCancelled?: () => boolean,
      knownCoverIds?: Set<string>
    ) => {
      const status = await getLocalBridgeStatus();
      if (isCancelled?.()) return;
      setBridgeAvailable(status.available);
      setBridgeNativePickerAvailable(status.nativePickerAvailable);
      if (!status.available) return;

      const scan = await scanLocalBridgeFolder();
      if (isCancelled?.()) return;

      // Limpiamos referencias previas del puente local para no conservar URLs vencidas.
      for (const [id, src] of fileMapRef.current.entries()) {
        if (isBridgeAudioSource(src)) {
          fileMapRef.current.delete(id);
        }
      }

      if (!scan || !scan.folderPath) {
        setBridgeFolderPath(null);
        setBridgeFolderPaths([]);
        setBridgeFolderName(null);
        setAvailableTrackIds(new Set(fileMapRef.current.keys()));
        return;
      }

      setBridgeFolderPath(scan.folderPath);
      setBridgeFolderPaths(
        scan.folderPaths.length > 0 ? scan.folderPaths : [scan.folderPath]
      );
      setBridgeFolderName(scan.folderName);

      const list = knownTracks ?? Array.from(allTracksByIdRef.current.values());
      const byExactRel = new Map<string, TrackRecord>();
      const byNameAndSize = new Map<string, TrackRecord>();
      for (const t of list) {
        byExactRel.set(t.relativePath.toLowerCase(), t);
        byNameAndSize.set(`${t.fileName.toLowerCase()}::${t.fileSize}`, t);
      }

      const folderPrefix = scan.folderName ? `${scan.folderName.toLowerCase()}/` : '';
      const unmatched: typeof scan.files = [];

      for (const item of scan.files) {
        const relLower = item.relativePath.toLowerCase();
        const match =
          byExactRel.get(relLower) ||
          (folderPrefix ? byExactRel.get(`${folderPrefix}${relLower}`) : undefined) ||
          byNameAndSize.get(`${item.name.toLowerCase()}::${item.size}`);

        if (match) {
          fileMapRef.current.set(match.id, toBridgeAudioSource(item));
        } else {
          unmatched.push(item);
        }
      }

      setAvailableTrackIds(new Set(fileMapRef.current.keys()));

      const workingCoverSet = new Set(knownCoverIds ?? coverUrlsRef.current.keys());
      const scannedInThisPass = new Set<string>();

      if (unmatched.length > 0) {
        const total = unmatched.length;
        const BATCH_SIZE = 4;
        let processedCount = 0;
        let lastProgressAt = 0;

        // Indexación ligera por lotes: huella vía HTTP Range (64 KB) + metadatos/portada en Node,
        // sin descargar archivos FLAC completos en RAM del navegador.
        for (let i = 0; i < total; i += BATCH_SIZE) {
          if (isCancelled?.()) return;
          const chunk = unmatched.slice(i, i + BATCH_SIZE);
          const batchTracksToSave: TrackRecord[] = [];
          const batchNewCovers = new Map<string, Blob>();
          const batchAnalyses: TrackAnalysis[] = [];

          await Promise.all(
            chunk.map(async (item) => {
              try {
                const id = await computeBridgeTrackFingerprint(item.url, item.size);
                if (isCancelled?.()) return;

                const bridgeSrc = toBridgeAudioSource(item);
                fileMapRef.current.set(id, bridgeSrc);
                scannedInThisPass.add(id);

                const cached = allTracksByIdRef.current.get(id);
                if (cached && cached.duration > 0 && cached.hasCover && workingCoverSet.has(id)) {
                  if (cached.relativePath !== item.relativePath || cached.fileName !== item.name) {
                    batchTracksToSave.push({
                      ...cached,
                      relativePath: item.relativePath,
                      fileName: item.name,
                    });
                  }
                  return;
                }

                const meta = await fetchBridgeTrackMetadata(item.relativePath);
                if (isCancelled?.()) return;

                let hasCover = Boolean(cached?.hasCover && workingCoverSet.has(id));
                if (meta?.hasCover && !workingCoverSet.has(id)) {
                  const coverBlob = await fetchBridgeTrackCoverBlob(item.relativePath);
                  if (isCancelled?.()) return;
                  if (coverBlob && coverBlob.size > 0) {
                    batchNewCovers.set(id, coverBlob);
                    workingCoverSet.add(id);
                    hasCover = true;
                  }
                }

                let title = meta?.title || cached?.title || stripAudioExtension(item.name);
                let artist = meta?.artist || cached?.artist || 'Artista desconocido';
                let album = meta?.album || cached?.album || 'Álbum desconocido';

                // Fallback desde estructura carpeta/artista/album/archivo si faltan tags embebidos
                const cleanRel = item.relativePath.replace(/^f:\d+\//, '');
                const pathParts = cleanRel.split('/').filter(Boolean);
                if (pathParts.length >= 2 && album === 'Álbum desconocido') {
                  album = pathParts[pathParts.length - 2];
                }
                if (pathParts.length >= 3 && artist === 'Artista desconocido') {
                  artist = pathParts[pathParts.length - 3];
                }
                if (!title) {
                  title = stripAudioExtension(item.name);
                }

                const duration =
                  meta?.duration && meta.duration > 0 ? meta.duration : (cached?.duration ?? 0);

                const record: TrackRecord = {
                  id,
                  title,
                  artist,
                  album,
                  albumArtist: meta?.albumArtist ?? cached?.albumArtist,
                  genre: meta?.genre ?? cached?.genre,
                  trackNumber: meta?.trackNumber ?? cached?.trackNumber,
                  discNumber: meta?.discNumber ?? cached?.discNumber,
                  duration,
                  format: getAudioExtension(item.name),
                  fileName: item.name,
                  relativePath: item.relativePath,
                  fileSize: item.size,
                  lastModified: item.lastModified,
                  hasCover,
                  addedAt: cached?.addedAt ?? Date.now(),
                };
                batchTracksToSave.push(record);

                if (meta && (meta.bpm !== null || meta.keyRaw !== null)) {
                  const validBpm = validateBpm(meta.bpm);
                  const keyInfo = normalizeMusicalKey(meta.keyRaw);
                  if (validBpm !== null || keyInfo !== null) {
                    const savedAnalysis = await mergeTrackAnalysis({
                      trackId: id,
                      analysisVersion: 0,
                      bpm: validBpm ?? undefined,
                      bpmSource: validBpm !== null ? 'tag' : undefined,
                      keyName: keyInfo?.keyName ?? undefined,
                      camelotCode: keyInfo?.camelotCode ?? undefined,
                      keySource: keyInfo !== null ? 'tag' : undefined,
                      durationSec: duration,
                      analyzedAt: Date.now(),
                    });
                    batchAnalyses.push(savedAnalysis);
                  }
                }
              } catch {
                // Omitir archivo inaccesible sin detener el escaneo del resto
              } finally {
                processedCount += 1;
                const now = performance.now();
                if (
                  !isCancelled?.() &&
                  (processedCount === 1 ||
                    processedCount === total ||
                    now - lastProgressAt >= 80)
                ) {
                  lastProgressAt = now;
                  setScanProgress({
                    scanning: true,
                    processed: processedCount,
                    total,
                    currentFile: translate(languageRef.current, 'scan.indexingLocal', {
                      name: item.name,
                    }),
                  });
                }
              }
            })
          );

          if (isCancelled?.()) return;

          if (batchNewCovers.size > 0) {
            await saveCoverBlobs(batchNewCovers);
            if (isCancelled?.()) return;
            registerCovers(batchNewCovers);
          }

          if (batchTracksToSave.length > 0) {
            await upsertTracks(batchTracksToSave);
            if (isCancelled?.()) return;
            setAllTracks((prev) => {
              const merged = new Map<string, TrackRecord>();
              for (const t of prev) merged.set(t.id, t);
              for (const t of batchTracksToSave) merged.set(t.id, t);
              allTracksByIdRef.current = merged;
              return Array.from(merged.values()).sort((a, b) =>
                esCollator.compare(a.title, b.title)
              );
            });
          }

          if (batchAnalyses.length > 0) {
            const nextMap = new Map(analysesByIdRef.current);
            for (const a of batchAnalyses) nextMap.set(a.trackId, a);
            analysesByIdRef.current = nextMap;
            setAnalysesById(nextMap);
          }

          setAvailableTrackIds(new Set(fileMapRef.current.keys()));
        }

        if (!isCancelled?.()) {
          setScanProgress({ scanning: false, processed: 0, total: 0, currentFile: '' });
        }
      }

      // Reparar automáticamente en servidor Node cualquier track previo con portada faltante o duración 0
      if (!isCancelled?.()) {
        await repairBridgeMetadataAndCovers({
          forceAll: false,
          knownCoverIds: workingCoverSet,
          skipTrackIds: scannedInThisPass,
          isCancelled,
        });
      }
    },
    [registerCovers, repairBridgeMetadataAndCovers]
  );

  // Inicialización de datos cacheados en IndexedDB y suscripción al motor + cola de análisis.
  useEffect(() => {
    let cancelled = false;

    const unsubState = audioEngine.subscribeState(setEngineState);
    const pendingResults = new Map<string, TrackAnalysis>();
    let flushTimer: number | null = null;
    const flushPendingAnalysis = () => {
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (pendingResults.size === 0) return;
      const batch = Array.from(pendingResults.values());
      pendingResults.clear();
      setAnalysesById((prev) => {
        const next = new Map(prev);
        for (const item of batch) {
          next.set(item.trackId, item);
        }
        analysesByIdRef.current = next;
        return next;
      });
    };

    const unsubProgress = () => {};
    void flushPendingAnalysis;
    const unsubResult = () => {};
    let pendingAutoAnalyzeTimer: number | null = null;
    const unsubDecoded = () => {};

    void (async () => {
      try {
        const [
          storedTracks,
          storedCovers,
          storedPlaylists,
          storedPrefs,
          storedHandle,
          storedAnalyses,
          storedTransitions,
          storedStats,
        ] = await Promise.all([
          getAllTracks(),
          getAllCovers(),
          getAllPlaylists(),
          getPlayerPreferences(),
          getPrimaryFolderHandle(),
          getAllAnalyses(),
          Promise.resolve([] as MixTransitionConfig[]),
          getListeningStats(),
        ]);

        if (cancelled) return;

        listeningStatsRef.current = storedStats;
        setListeningStats(storedStats);

        const analysisMap = new Map<string, TrackAnalysis>();
        for (const item of storedAnalyses) {
          analysisMap.set(item.trackId, item);
        }
        analysesByIdRef.current = analysisMap;
        setAnalysesById(analysisMap);

        const transitionsMap = new Map<string, MixTransitionConfig>();
        for (const tr of storedTransitions) {
          transitionsMap.set(tr.transitionId, tr);
        }
        setMixTransitions(transitionsMap);

        if (storedPrefs) {
          audioEngine.setVolume(storedPrefs.volume);
          audioEngine.setMuted(storedPrefs.muted);
          shuffleRef.current = storedPrefs.shuffle;
          setShuffle(storedPrefs.shuffle);
          setRepeatMode(storedPrefs.repeatMode);
          if (Array.isArray(storedPrefs.mixedScopeIds)) {
            setMixedScopeOrder(dedupeStringIds(storedPrefs.mixedScopeIds));
          }
          if (storedPrefs.autoGainEnabled !== undefined) {
            setAutoGainEnabled(storedPrefs.autoGainEnabled);
            autoGainEnabledRef.current = storedPrefs.autoGainEnabled;
            audioEngine.setAutoGainEnabled(storedPrefs.autoGainEnabled);
          } else {
            autoGainEnabledRef.current = true;
            audioEngine.setAutoGainEnabled(true);
          }
          if (
            storedPrefs.autoGainLevel === 'loud' ||
            storedPrefs.autoGainLevel === 'normal' ||
            storedPrefs.autoGainLevel === 'quiet'
          ) {
            setAutoGainLevelState(storedPrefs.autoGainLevel);
            autoGainLevelRef.current = storedPrefs.autoGainLevel;
          }
          if (
            typeof storedPrefs.simpleCrossfadeSec === 'number' &&
            Number.isFinite(storedPrefs.simpleCrossfadeSec)
          ) {
            setSimpleCrossfadeSecState(
              Math.max(0, Math.min(12, Math.round(storedPrefs.simpleCrossfadeSec)))
            );
          }
          if (typeof storedPrefs.monoAudioEnabled === 'boolean') {
            monoAudioEnabledRef.current = storedPrefs.monoAudioEnabled;
            setMonoAudioEnabled(storedPrefs.monoAudioEnabled);
            audioEngine.setMonoAudioEnabled(storedPrefs.monoAudioEnabled);
          }
          if (storedPrefs.masterEq) {
            const cleanEq = sanitizeMasterEqConfig(storedPrefs.masterEq);
            masterEqRef.current = cleanEq;
            setMasterEq(cleanEq);
            audioEngine.setMasterEq(cleanEq);
          }
          if (typeof storedPrefs.autoplayEnabled === 'boolean') {
            setAutoplayEnabled(storedPrefs.autoplayEnabled);
            autoplayEnabledRef.current = storedPrefs.autoplayEnabled;
          }
          if (typeof storedPrefs.autoPlaylistsEnabled === 'boolean') {
            setAutoPlaylistsEnabled(storedPrefs.autoPlaylistsEnabled);
            autoPlaylistsEnabledRef.current = storedPrefs.autoPlaylistsEnabled;
          }
          if (Array.isArray(storedPrefs.autoPlaylistDismissedModes)) {
            const validModes: AutoPlaylistMode[] = [
              'top-played',
              'monthly-top',
              'recent-vibe',
              'recently-played',
            ];
            const cleanDismissed = storedPrefs.autoPlaylistDismissedModes.filter(
              (m): m is AutoPlaylistMode => validModes.includes(m as AutoPlaylistMode)
            );
            setAutoPlaylistDismissedModes(cleanDismissed);
            autoPlaylistDismissedModesRef.current = cleanDismissed;
          }
          if (Array.isArray(storedPrefs.playlistFolders)) {
            setPlaylistFolders(
              storedPrefs.playlistFolders.filter(
                (f): f is PlaylistFolder =>
                  Boolean(f && typeof f.id === 'string' && typeof f.name === 'string')
              )
            );
          }
          setLikedTracksOrdered(dedupeStringIds(storedPrefs.likedTrackIds));
          setPinnedPlaylistOrder(dedupeStringIds(storedPrefs.pinnedPlaylistIds));
          setHiddenTrackOrder(dedupeStringIds(storedPrefs.hiddenTrackIds));
          if (typeof storedPrefs.uiZoomPercent === 'number') {
            setUiZoomPercentState(normalizeUiZoomPercent(storedPrefs.uiZoomPercent));
          }
          const storedLang = normalizeLanguageCode(storedPrefs.language);
          if (storedLang) {
            setLanguageState(storedLang);
          }
          setRecentlyPlayedIds(
            dedupeStringIds(storedPrefs.recentlyPlayedTrackIds, MAX_RECENTLY_PLAYED)
          );
          if (storedPrefs.profile && typeof storedPrefs.profile === 'object') {
            setUserProfile({
              displayName:
                typeof storedPrefs.profile.displayName === 'string' &&
                storedPrefs.profile.displayName.trim()
                  ? storedPrefs.profile.displayName.trim()
                  : DEFAULT_USER_PROFILE.displayName,
              avatarLetter:
                typeof storedPrefs.profile.avatarLetter === 'string' &&
                storedPrefs.profile.avatarLetter.trim()
                  ? storedPrefs.profile.avatarLetter.trim().slice(0, 2).toUpperCase()
                  : DEFAULT_USER_PROFILE.avatarLetter,
              avatarBgColor:
                typeof storedPrefs.profile.avatarBgColor === 'string' &&
                /^#[0-9a-f]{3,8}$/i.test(storedPrefs.profile.avatarBgColor)
                  ? storedPrefs.profile.avatarBgColor
                  : DEFAULT_USER_PROFILE.avatarBgColor,
              avatarTextColor:
                storedPrefs.profile.avatarTextColor === 'light' ? 'light' : 'dark',
              avatarImageDataUrl:
                typeof storedPrefs.profile.avatarImageDataUrl === 'string' &&
                storedPrefs.profile.avatarImageDataUrl.startsWith('data:image/')
                  ? storedPrefs.profile.avatarImageDataUrl
                  : null,
            });
          }
        }
        setPrefsLoaded(true);

        registerCovers(storedCovers);
        const sortedTracks = [...storedTracks].sort((a, b) =>
          esCollator.compare(a.title, b.title)
        );
        const map = new Map<string, TrackRecord>();
        for (const t of sortedTracks) map.set(t.id, t);
        allTracksByIdRef.current = map;
        setAllTracks(sortedTracks);
        setPlaylists(storedPlaylists);

        // Primero intentamos vincular desde el puente local de Vite (sobrevive recargas F5 sin copiar archivos).
        await syncBridgeFolder(storedTracks, () => cancelled, new Set(storedCovers.keys()));
        if (cancelled) return;

        if (storedHandle) {
          setFolderHandle(storedHandle);
          const perm = await queryFolderPermission(storedHandle);
          if (cancelled) return;
          setFolderPermission(perm);

          if (perm === 'granted') {
            const collection = await collectFilesFromDirectoryHandle(
              storedHandle,
              '',
              undefined,
              reportFolderProgress
            );
            if (cancelled) return;
            await ingestCollectionResult(collection);
          }
        }
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof Error
            ? err.message
            : translate(languageRef.current, 'banner.initLibraryError');
        setStatusBanner(msg);
      }
    })();

    return () => {
      cancelled = true;
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (pendingAutoAnalyzeTimer !== null) {
        window.clearTimeout(pendingAutoAnalyzeTimer);
        pendingAutoAnalyzeTimer = null;
      }
      unsubState();
      unsubProgress();
      unsubResult();
      unsubDecoded();
    };
  }, [ingestCollectionResult, registerCovers, reportFolderProgress, syncBridgeFolder]);

  // Persistir preferencias de reproducción con debounce (evita decenas de escrituras/s al arrastrar volumen o EQ).
  const prefsHydratedWriteSkipRef = useRef(true);
  const pendingPrefsRef = useRef<UserPreferences | null>(null);
  const prefsSaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const flushPrefs = () => {
      if (prefsSaveTimerRef.current !== null) {
        window.clearTimeout(prefsSaveTimerRef.current);
        prefsSaveTimerRef.current = null;
      }
      if (pendingPrefsRef.current) {
        const toSave = pendingPrefsRef.current;
        pendingPrefsRef.current = null;
        void savePlayerPreferences(toSave);
      }
    };
    window.addEventListener('pagehide', flushPrefs);
    return () => {
      window.removeEventListener('pagehide', flushPrefs);
      flushPrefs();
    };
  }, []);

  useEffect(() => {
    if (!prefsLoaded) return;
    if (prefsHydratedWriteSkipRef.current) {
      prefsHydratedWriteSkipRef.current = false;
      return;
    }
    const prefs: UserPreferences = {
      volume: engineState.volume,
      muted: engineState.muted,
      shuffle,
      repeatMode,
      mixedScopeIds: mixedScopeOrder,
      autoGainEnabled,
      autoGainLevel,
      simpleCrossfadeSec,
      monoAudioEnabled,
      masterEq,
      autoplayEnabled,
      autoPlaylistsEnabled,
      autoPlaylistDismissedModes,
      playlistFolders,
      likedTrackIds: likedTracksOrdered,
      pinnedPlaylistIds: pinnedPlaylistOrder,
      hiddenTrackIds: hiddenTrackOrder,
      uiZoomPercent,
      language,
      recentlyPlayedTrackIds: recentlyPlayedIds,
      profile: userProfile,
    };
    pendingPrefsRef.current = prefs;
    if (prefsSaveTimerRef.current !== null) {
      window.clearTimeout(prefsSaveTimerRef.current);
    }
    prefsSaveTimerRef.current = window.setTimeout(() => {
      prefsSaveTimerRef.current = null;
      const toSave = pendingPrefsRef.current;
      pendingPrefsRef.current = null;
      if (toSave) {
        void savePlayerPreferences(toSave);
      }
    }, 250);
  }, [
    autoGainEnabled,
    autoGainLevel,
    autoPlaylistDismissedModes,
    autoPlaylistsEnabled,
    autoplayEnabled,
    engineState.muted,
    engineState.volume,
    hiddenTrackOrder,
    language,
    likedTracksOrdered,
    masterEq,
    mixedScopeOrder,
    monoAudioEnabled,
    pinnedPlaylistOrder,
    playlistFolders,
    prefsLoaded,
    recentlyPlayedIds,
    repeatMode,
    shuffle,
    simpleCrossfadeSec,
    uiZoomPercent,
    userProfile,
  ]);

  // Título dinámico de la pestaña/ventana según reproducción activa
  useEffect(() => {
    const activeId = engineState.currentTrackId;
    const track = activeId ? tracksById.get(activeId) : undefined;
    if (engineState.status === 'playing' && track) {
      document.title = `${track.title} - ${track.artist} · OpenDeck`;
    } else {
      document.title = 'OpenDeck';
    }
  }, [engineState.currentTrackId, engineState.status, tracksById]);

  useEffect(() => {
    return () => {
      document.title = 'OpenDeck';
    };
  }, []);

  // Restaurar última canción y segundo pausado al abrir la app (sin decodificar audio hasta presionar Play)
  useEffect(() => {
    if (!prefsLoaded || tracks.length === 0 || restoredPlaybackSessionRef.current) return;
    restoredPlaybackSessionRef.current = true;
    if (audioEngine.getState().currentTrackId) return;

    const saved = readStoredPlaybackSession();
    if (!saved) return;
    const track = tracksById.get(saved.trackId);
    if (!track) return;

    const resolvedDuration = track.duration > 0 ? track.duration : saved.duration;
    audioEngine.restorePausedSession(track.id, saved.currentTime, resolvedDuration);
    contextAnchorTrackIdRef.current = track.id;
    setContextAnchorTrackId(track.id);
    if (saved.playlistId && playlistsRef.current.some((p) => p.id === saved.playlistId)) {
      setQueuePlaylistId(saved.playlistId);
    }
  }, [prefsLoaded, tracks.length, tracksById]);

  // Persistir última canción y posición al pausar, cambiar track, cada 4s sonando y al cerrar ventana
  useEffect(() => {
    const persistSnapshot = () => {
      const state = audioEngine.getState();
      if (!state.currentTrackId || state.mixPreview.active) return;
      const pos = audioEngine.getPosition();
      const track = tracksByIdRef.current.get(state.currentTrackId);
      const duration = pos.duration > 0 ? pos.duration : (track?.duration ?? state.duration ?? 0);
      writeStoredPlaybackSession({
        trackId: state.currentTrackId,
        currentTime: pos.currentTime,
        duration,
        playlistId: queuePlaylistIdRef.current,
      });
    };

    if (engineState.currentTrackId && !engineState.mixPreview.active) {
      persistSnapshot();
    }

    let timerId: number | null = null;
    if (engineState.status === 'playing' && engineState.currentTrackId) {
      timerId = window.setInterval(persistSnapshot, 4000);
    }

    window.addEventListener('pagehide', persistSnapshot);
    window.addEventListener('beforeunload', persistSnapshot);
    return () => {
      if (timerId !== null) window.clearInterval(timerId);
      window.removeEventListener('pagehide', persistSnapshot);
      window.removeEventListener('beforeunload', persistSnapshot);
    };
  }, [engineState.currentTrackId, engineState.mixPreview.active, engineState.status]);

  const transitionsByPair = useMemo(() => {
    const map = new Map<string, MixTransitionConfig>();
    for (const item of mixTransitions.values()) {
      const key = `${item.fromTrackId}->${item.toTrackId}`;
      const existing = map.get(key);
      if (!existing || (!item.playlistId && existing.playlistId)) {
        map.set(key, item);
      }
    }
    return map;
  }, [mixTransitions]);

  const findTransitionForPair = useCallback(
    (
      fromTrackId: string,
      toTrackId: string,
      playlistId?: string
    ): MixTransitionConfig | undefined => {
      if (playlistId) {
        const scoped = mixTransitions.get(makeTransitionId(fromTrackId, toTrackId, playlistId));
        if (scoped) return scoped;
      }
      const globalMatch = mixTransitions.get(makeTransitionId(fromTrackId, toTrackId));
      if (globalMatch) return globalMatch;

      return transitionsByPair.get(`${fromTrackId}->${toTrackId}`);
    },
    [mixTransitions, transitionsByPair]
  );

  const resolveContextNextTrackId = useCallback(
    (anchorTrackId: string | null): string | null => {
      if (playQueueIds.length === 0) return null;
      const idx = anchorTrackId ? playQueueIds.indexOf(anchorTrackId) : -1;
      if (idx === -1) {
        return playQueueIds.find((id) => fileMapRef.current.has(id)) ?? null;
      }

      for (let step = 1; step <= playQueueIds.length; step++) {
        const candidateIdx = idx + step;
        if (candidateIdx >= playQueueIds.length) {
          if (repeatMode !== 'all') return null;
          const wrappedIdx = candidateIdx % playQueueIds.length;
          const wrappedId = playQueueIds[wrappedIdx];
          if (fileMapRef.current.has(wrappedId)) return wrappedId;
        } else {
          const candidateId = playQueueIds[candidateIdx];
          if (fileMapRef.current.has(candidateId)) return candidateId;
        }
      }
      return null;
    },
    [playQueueIds, repeatMode]
  );

  const pickAutoplayCandidateFor = useCallback((fromTrackId: string | null): string | null => {
    if (!autoplayEnabledRef.current || !fromTrackId) return null;
    const seedTrack = tracksByIdRef.current.get(fromTrackId);
    if (!seedTrack) return null;

    const cached = autoplayNextCacheRef.current;
    if (
      cached &&
      cached.forTrackId === fromTrackId &&
      fileMapRef.current.has(cached.pickedId)
    ) {
      return cached.pickedId;
    }

    const exclude = new Set<string>([fromTrackId, ...recentlyPlayedIdsRef.current.slice(0, 12)]);
    const picked = pickAutoplayNextTrack({
      seedTrack,
      allTracks: tracksRef.current,
      analysesById: analysesByIdRef.current,
      availableTrackIds: availableTrackIdsRef.current,
      excludeIds: exclude,
    });
    if (!picked) return null;
    autoplayNextCacheRef.current = { forTrackId: fromTrackId, pickedId: picked.id };
    return picked.id;
  }, []);

  const resolveNextTrackId = useCallback(
    (fromTrackId: string | null, isAutoAdvance: boolean): string | null => {
      if (isAutoAdvance && repeatMode === 'one' && fromTrackId) {
        return fromTrackId;
      }
      const nextManual = manualQueueIds.find((id) => fileMapRef.current.has(id));
      if (nextManual) {
        return nextManual;
      }
      const contextNext = resolveContextNextTrackId(contextAnchorTrackId ?? fromTrackId);
      if (contextNext) {
        return contextNext;
      }
      if (isAutoAdvance && repeatMode === 'off' && autoplayEnabled) {
        return pickAutoplayCandidateFor(fromTrackId);
      }
      return null;
    },
    [
      autoplayEnabled,
      contextAnchorTrackId,
      manualQueueIds,
      pickAutoplayCandidateFor,
      repeatMode,
      resolveContextNextTrackId,
    ]
  );

  // Precarga en background del siguiente track en el deck libre y armado de Auto-Mix o Crossfade simple.
  useEffect(() => {
    const currentId = engineState.currentTrackId;
    if (!currentId || engineState.status === 'idle' || engineState.mixPreview.active) {
      audioEngine.clearAutoMixTransition();
      audioEngine.clearSimpleCrossfade();
      return;
    }
    if (engineState.status === 'loading') {
      return;
    }

    // Si el temporizador está en "al terminar esta canción", no pre-armamos cruce con la siguiente.
    if (sleepTimerMode === 'end-of-track') {
      audioEngine.clearAutoMixTransition();
      audioEngine.clearSimpleCrossfade();
      return;
    }

    const nextId = resolveNextTrackId(currentId, true);
    if (!nextId || (nextId === currentId && repeatMode === 'one')) {
      if (!engineState.autoMixInProgress) {
        audioEngine.clearAutoMixTransition();
        audioEngine.clearSimpleCrossfade();
        void audioEngine.preloadNext(null, null);
      }
      return;
    }

    if (engineState.autoMixInProgress) {
      return;
    }

    const nextFile = fileMapRef.current.get(nextId) ?? null;

    if (autoMixEnabled && nextFile) {
      if (simpleCrossfadeSec > 0) {
        const nextTrimDb = computeEffectiveAutoGainDb(
          analysesById.get(nextId),
          autoGainEnabled,
          autoGainLevel
        );
        audioEngine.armSimpleCrossfade({
          fromTrackId: currentId,
          toTrackId: nextId,
          nextFile,
          crossfadeSec: simpleCrossfadeSec,
          nextTrimDb,
        });
      } else {
        audioEngine.clearAutoMixTransition();
        const nextTrimDb = computeEffectiveAutoGainDb(
          analysesById.get(nextId),
          autoGainEnabled,
          autoGainLevel
        );
        audioEngine.armSimpleCrossfade({
          fromTrackId: currentId,
          toTrackId: nextId,
          nextFile,
          crossfadeSec: simpleCrossfadeSec,
          nextTrimDb,
        });
      }
    } else if (nextFile) {
      // Modo normal (Mixear desactivado): Crossfade simple igual-power (2 s por defecto, 0 s = gapless).
      const analysisB = analysesById.get(nextId);
      const nextTrimDb = computeEffectiveAutoGainDb(
        analysisB,
        autoGainEnabled,
        autoGainLevel
      );
      audioEngine.armSimpleCrossfade({
        fromTrackId: currentId,
        toTrackId: nextId,
        nextFile,
        crossfadeSec: simpleCrossfadeSec,
        nextTrimDb,
      });
    } else {
      audioEngine.clearAutoMixTransition();
      audioEngine.clearSimpleCrossfade();
    }
  }, [
    analysesById,
    autoGainEnabled,
    autoGainLevel,
    autoMixEnabled,
    engineState.autoMixInProgress,
    engineState.currentTrackId,
    engineState.mixPreview.active,
    engineState.status,
    findTransitionForPair,
    queuePlaylistId,
    repeatMode,
    resolveNextTrackId,
    simpleCrossfadeSec,
    sleepTimerMode,
  ]);

  const startPlayback = useCallback(
    async (trackId: string, options?: { autoAdvance?: boolean; startOffsetSec?: number }) => {
      const file = fileMapRef.current.get(trackId);
      if (!file) {
        setStatusBanner(translate(languageRef.current, 'banner.fileNotLinked'));
        return;
      }
      try {
        const trimDb = computeEffectiveAutoGainDb(
          analysesByIdRef.current.get(trackId),
          autoGainEnabledRef.current,
          autoGainLevelRef.current
        );
        const decodedDuration = await audioEngine.loadAndPlay(trackId, file, trimDb, options);
        const stillActive = audioEngine.getState().currentTrackId === trackId;
        if (decodedDuration === 0 && !stillActive) {
          return;
        }
        if (stillActive) {
          setRecentlyPlayedIds((prev) =>
            [trackId, ...prev.filter((id) => id !== trackId)].slice(0, MAX_RECENTLY_PLAYED)
          );
        }
        if (decodedDuration > 0) {
          const existingTrack = allTracksByIdRef.current.get(trackId);
          if (existingTrack && Math.abs(existingTrack.duration - decodedDuration) >= 0.25) {
            void updateTrackDuration(trackId, decodedDuration);
            setAllTracks((prev) => {
              let changed = false;
              const next = prev.map((t) => {
                if (t.id === trackId && Math.abs(t.duration - decodedDuration) >= 0.25) {
                  changed = true;
                  return { ...t, duration: decodedDuration };
                }
                return t;
              });
              return changed ? next : prev;
            });
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        const msg =
          err instanceof Error
            ? err.message
            : translate(languageRef.current, 'banner.playbackFailed');
        setStatusBanner(msg);
      }
    },
    []
  );

  const playNextInternal = useCallback(
    async (isAutoAdvance: boolean) => {
      const currentId = audioEngine.getState().currentTrackId;
      if (isAutoAdvance && repeatMode === 'one' && currentId) {
        await startPlayback(currentId, { autoAdvance: isAutoAdvance });
        return;
      }

      const currentManual = manualQueueIdsRef.current;
      const playableManualIdx = currentManual.findIndex((id) => fileMapRef.current.has(id));
      if (playableManualIdx !== -1) {
        const nextManualId = currentManual[playableManualIdx];
        updateManualQueue((prev) => prev.slice(playableManualIdx + 1));
        await startPlayback(nextManualId, { autoAdvance: isAutoAdvance });
        return;
      }

      const nextId = resolveContextNextTrackId(contextAnchorTrackIdRef.current ?? currentId);
      if (!nextId) {
        if (isAutoAdvance && repeatMode === 'off' && autoplayEnabledRef.current && currentId) {
          const autoNext = pickAutoplayCandidateFor(currentId);
          if (autoNext) {
            autoplayNextCacheRef.current = null;
            setPlayQueueIds((prev) => (prev.includes(autoNext) ? prev : [...prev, autoNext]));
            contextAnchorTrackIdRef.current = autoNext;
            setContextAnchorTrackId(autoNext);
            await startPlayback(autoNext, { autoAdvance: isAutoAdvance });
            return;
          }
        }
        audioEngine.stop();
        return;
      }
      contextAnchorTrackIdRef.current = nextId;
      setContextAnchorTrackId(nextId);
      await startPlayback(nextId, { autoAdvance: isAutoAdvance });
    },
    [
      pickAutoplayCandidateFor,
      repeatMode,
      resolveContextNextTrackId,
      startPlayback,
      updateManualQueue,
    ]
  );

  // Suscripción a fin de canción para avance automático y commits de Auto-Mix / Crossfade simple.
  useEffect(() => {
    const unsubEnded = audioEngine.subscribeEnded(() => {
      if (sleepTimerModeRef.current === 'end-of-track') {
        sleepTimerModeRef.current = 'off';
        setSleepTimerMode('off');
        setSleepTimerEndsAt(null);
        setSleepTimerRemainingSec(null);
        setStatusBanner(translate(languageRef.current, 'banner.timerEndedTrack'));
        return;
      }
      void playNextInternal(true);
    });
    const unsubCommit = audioEngine.subscribeAutoMixCommit((committedTrackId) => {
      autoplayNextCacheRef.current = null;
      setRecentlyPlayedIds((prev) =>
        [committedTrackId, ...prev.filter((id) => id !== committedTrackId)].slice(
          0,
          MAX_RECENTLY_PLAYED
        )
      );
      const currentManual = manualQueueIdsRef.current;
      const playableManualIdx = currentManual.findIndex((id) => fileMapRef.current.has(id));
      if (playableManualIdx !== -1 && currentManual[playableManualIdx] === committedTrackId) {
        updateManualQueue((prev) => prev.slice(playableManualIdx + 1));
      } else {
        setPlayQueueIds((prev) =>
          prev.includes(committedTrackId) ? prev : [...prev, committedTrackId]
        );
        contextAnchorTrackIdRef.current = committedTrackId;
        setContextAnchorTrackId(committedTrackId);
      }
    });
    return () => {
      unsubEnded();
      unsubCommit();
    };
  }, [playNextInternal, updateManualQueue]);

  const playTrackFromList = useCallback(
    async (trackId: string, orderedContextIds: string[], playlistId?: string) => {
      const availableInContext = orderedContextIds.filter((id) => fileMapRef.current.has(id));
      const base = availableInContext.length > 0 ? availableInContext : [trackId];
      setQueuePlaylistId(playlistId);
      setBaseQueueIds(base);
      setPlayQueueIds(shuffle ? fisherYatesShuffle(base, trackId) : base);
      contextAnchorTrackIdRef.current = trackId;
      setContextAnchorTrackId(trackId);
      await startPlayback(trackId);
    },
    [shuffle, startPlayback]
  );

  const togglePlayPause = useCallback(async () => {
    const state = audioEngine.getState();
    const restored = audioEngine.getRestoredPausedSession();
    if (!state.mixPreview.active && restored) {
      const playlistMatch = queuePlaylistIdRef.current
        ? playlistsRef.current.find((p) => p.id === queuePlaylistIdRef.current)
        : undefined;
      const contextIds =
        playlistMatch && playlistMatch.trackIds.includes(restored.trackId)
          ? playlistMatch.trackIds
          : tracks.map((t) => t.id);
      const availableInContext = contextIds.filter((id) => fileMapRef.current.has(id));
      const base = availableInContext.length > 0 ? availableInContext : [restored.trackId];
      if (playQueueIds.length === 0) {
        setBaseQueueIds(base);
        setPlayQueueIds(shuffle ? fisherYatesShuffle(base, restored.trackId) : base);
      }
      contextAnchorTrackIdRef.current = restored.trackId;
      setContextAnchorTrackId(restored.trackId);
      await startPlayback(restored.trackId, { startOffsetSec: restored.currentTime });
      return;
    }

    if (!state.mixPreview.active && state.status === 'idle') {
      const firstPlayable = tracks.find((t) => fileMapRef.current.has(t.id));
      if (firstPlayable) {
        const contextIds = tracks.map((t) => t.id);
        await playTrackFromList(firstPlayable.id, contextIds);
      }
      return;
    }
    await audioEngine.togglePlayPause();
  }, [playQueueIds.length, playTrackFromList, shuffle, startPlayback, tracks]);

  const playNext = useCallback(async () => {
    await playNextInternal(false);
  }, [playNextInternal]);

  const playPrevious = useCallback(async () => {
    const pos = audioEngine.getPosition();
    if (pos.currentTime > 3) {
      audioEngine.seek(0);
      return;
    }

    const currentId = audioEngine.getState().currentTrackId;
    if (playQueueIds.length === 0) return;

    const anchorId = contextAnchorTrackIdRef.current;
    if (anchorId && currentId !== anchorId && fileMapRef.current.has(anchorId)) {
      await startPlayback(anchorId);
      return;
    }

    const refId = anchorId ?? currentId;
    const idx = refId ? playQueueIds.indexOf(refId) : 0;
    for (let step = 1; step <= playQueueIds.length; step++) {
      const prevIdx = idx - step;
      if (prevIdx < 0) {
        if (repeatMode !== 'all') {
          audioEngine.seek(0);
          return;
        }
        const wrappedIdx = ((prevIdx % playQueueIds.length) + playQueueIds.length) % playQueueIds.length;
        const wrappedId = playQueueIds[wrappedIdx];
        if (fileMapRef.current.has(wrappedId)) {
          contextAnchorTrackIdRef.current = wrappedId;
          setContextAnchorTrackId(wrappedId);
          await startPlayback(wrappedId);
          return;
        }
      } else {
        const candidateId = playQueueIds[prevIdx];
        if (fileMapRef.current.has(candidateId)) {
          contextAnchorTrackIdRef.current = candidateId;
          setContextAnchorTrackId(candidateId);
          await startPlayback(candidateId);
          return;
        }
      }
    }
  }, [playQueueIds, repeatMode, startPlayback]);

  const seek = useCallback((seconds: number) => {
    audioEngine.seek(seconds);
  }, []);

  const setVolume = useCallback((volume: number) => {
    audioEngine.setVolume(volume);
  }, []);

  const toggleMute = useCallback(() => {
    audioEngine.toggleMute();
  }, []);

  const toggleShuffle = useCallback(() => {
    const next = !shuffleRef.current;
    shuffleRef.current = next;
    setShuffle(next);
    const currentId = audioEngine.getState().currentTrackId;
    const base = baseQueueIdsRef.current;
    if (base.length > 0) {
      setPlayQueueIds(next ? fisherYatesShuffle(base, currentId) : [...base]);
    }
  }, []);

  const cycleRepeatMode = useCallback(() => {
    setRepeatMode((prev) => {
      if (prev === 'off') return 'all';
      if (prev === 'all') return 'one';
      return 'off';
    });
  }, []);

  const selectFolderWithPicker = useCallback(async (): Promise<boolean> => {
    try {
      const handle = await pickDirectoryHandle();
      if (!handle) return false;

      try {
        await savePrimaryFolderHandle(handle);
      } catch {
        // Si IndexedDB no permite persistir handles en este entorno, continuamos en sesión.
      }

      setFolderHandle(handle);
      setFolderPermission('granted');
      setScanProgress({
        scanning: true,
        processed: 0,
        total: 0,
        currentFile: translate(languageRef.current, 'scan.readingFolder', { name: handle.name }),
      });
      const collection = await collectFilesFromDirectoryHandle(
        handle,
        '',
        undefined,
        reportFolderProgress
      );
      if (collection.entries.length === 0) {
        setScanProgress({ scanning: false, processed: 0, total: 0, currentFile: '' });
      }
      await ingestCollectionResult(collection);
      return true;
    } catch (err) {
      setScanProgress({ scanning: false, processed: 0, total: 0, currentFile: '' });
      if (err instanceof DOMException && err.name === 'AbortError') {
        return true;
      }
      if (
        err instanceof DOMException &&
        (err.name === 'SecurityError' || err.name === 'NotAllowedError')
      ) {
        return false;
      }
      const msg =
        err instanceof Error
          ? err.message
          : translate(languageRef.current, 'banner.openFolderError');
      setStatusBanner(msg);
      return true;
    }
  }, [ingestCollectionResult, reportFolderProgress]);

  const reconnectSavedFolder = useCallback(async () => {
    if (!folderHandle) return;
    try {
      const state = await requestFolderPermission(folderHandle);
      setFolderPermission(state);
      if (state === 'granted') {
        setScanProgress({
          scanning: true,
          processed: 0,
          total: 0,
          currentFile: translate(languageRef.current, 'scan.readingFolder', {
            name: folderHandle.name,
          }),
        });
        const collection = await collectFilesFromDirectoryHandle(
          folderHandle,
          '',
          undefined,
          reportFolderProgress
        );
        if (collection.entries.length === 0) {
          setScanProgress({ scanning: false, processed: 0, total: 0, currentFile: '' });
        }
        await ingestCollectionResult(collection);
      } else {
        setStatusBanner(translate(languageRef.current, 'banner.savedFolderPermissionDenied'));
      }
    } catch (err) {
      setScanProgress({ scanning: false, processed: 0, total: 0, currentFile: '' });
      const msg =
        err instanceof Error
          ? err.message
          : translate(languageRef.current, 'banner.reconnectFolderError');
      setStatusBanner(msg);
    }
  }, [folderHandle, ingestCollectionResult, reportFolderProgress]);

  const importFromFileList = useCallback(
    async (files: FileList | File[]) => {
      try {
        const collection = collectFilesFromFileList(files);
        await ingestCollectionResult(collection);
      } catch (err) {
        setScanProgress({ scanning: false, processed: 0, total: 0, currentFile: '' });
        const msg =
          err instanceof Error
            ? err.message
            : translate(languageRef.current, 'banner.processFilesError');
        setStatusBanner(msg);
      }
    },
    [ingestCollectionResult]
  );

  const importCapturedDrop = useCallback(
    async (captured: CapturedDropData) => {
      try {
        setScanProgress({
          scanning: true,
          processed: 0,
          total: 0,
          currentFile: 'Analizando elementos arrastrados...',
        });
        const collection = await collectFilesFromCapturedDrop(captured, reportFolderProgress);

        if (collection.singleDirectoryHandle) {
          try {
            await savePrimaryFolderHandle(collection.singleDirectoryHandle);
          } catch {
            // Continuamos en sesión si el handle no se puede guardar.
          }
          setFolderHandle(collection.singleDirectoryHandle);
          setFolderPermission('granted');
        }

        if (collection.entries.length === 0) {
          setScanProgress({ scanning: false, processed: 0, total: 0, currentFile: '' });
        }
        await ingestCollectionResult(collection);
      } catch (err) {
        setScanProgress({ scanning: false, processed: 0, total: 0, currentFile: '' });
        const msg =
          err instanceof Error
            ? err.message
            : translate(languageRef.current, 'banner.readDropError');
        setStatusBanner(msg);
      }
    },
    [ingestCollectionResult, reportFolderProgress]
  );

  const clearLibrary = useCallback(async () => {
    const confirmed = window.confirm(translate(languageRef.current, 'confirm.clearLibrary'));
    if (!confirmed) return;

    audioEngine.stop();
    writeStoredPlaybackSession(null);
    // DSP analysis disabled in OpenDeck.
    await clearLibraryStorage();
    await clearPrimaryFolderHandle();
    await clearLocalBridgeFolderPath();

    for (const url of coverUrlsRef.current.values()) {
      URL.revokeObjectURL(url);
    }
    coverUrlsRef.current = new Map();
    fileMapRef.current = new Map();
    allTracksByIdRef.current = new Map();
    tracksByIdRef.current = new Map();
    analysesByIdRef.current = new Map();
    autoplayNextCacheRef.current = null;
    activeMixTargetRef.current = null;

    setCoverUrls(new Map());
    setAnalysesById(new Map());
    setAvailableTrackIds(new Set());
    setHiddenTrackOrder([]);
    setAllTracks([]);
    setQueuePlaylistId(undefined);
    setBaseQueueIds([]);
    setPlayQueueIds([]);
    setActiveMixTarget(null);
    updateManualQueue(() => []);
    contextAnchorTrackIdRef.current = null;
    setContextAnchorTrackId(null);
    setLikedTracksOrdered([]);
    setRecentlyPlayedIds([]);
    setFullscreenOpen(false);
    setFolderHandle(null);
    setFolderPermission('none');
    setBridgeFolderPath(null);
    setBridgeFolderPaths([]);
    setBridgeFolderName(null);
    setActiveView({ kind: 'library' });
  }, [setActiveView, setFullscreenOpen, updateManualQueue]);

  const pickBridgeFolderWithMode = useCallback(
    async (mode: 'add' | 'replace'): Promise<boolean> => {
      if (pickerBusyRef.current) return false;
      pickerBusyRef.current = true;
      setScanProgress({
        scanning: true,
        processed: 0,
        total: 0,
        currentFile: translate(languageRef.current, 'scan.waitingWindowsPicker'),
      });
      try {
        const picked = await pickLocalBridgeFolder(mode);
        if (picked.cancelled || !picked.folderPath) {
          setScanProgress({ scanning: false, processed: 0, total: 0, currentFile: '' });
          return false;
        }
        setBridgeFolderPaths(
          picked.folderPaths.length > 0 ? picked.folderPaths : [picked.folderPath]
        );
        setBridgeFolderPath(picked.folderPaths[0] ?? picked.folderPath);
        setBridgeFolderName(picked.folderName);
        await syncBridgeFolder();
        setScanProgress({ scanning: false, processed: 0, total: 0, currentFile: '' });
        setStatusBanner(
          translate(languageRef.current, 'banner.folderAddedFromDisk', {
            path: picked.folderPath,
          })
        );
        return true;
      } catch (err) {
        setScanProgress({ scanning: false, processed: 0, total: 0, currentFile: '' });
        const msg =
          err instanceof Error
            ? err.message
            : translate(languageRef.current, 'banner.windowsPickerError');
        setStatusBanner(msg);
        return false;
      } finally {
        pickerBusyRef.current = false;
      }
    },
    [syncBridgeFolder]
  );

  const linkFolderWithNativePicker = useCallback(
    () => pickBridgeFolderWithMode('replace'),
    [pickBridgeFolderWithMode]
  );

  const addFolderWithNativePicker = useCallback(
    () => pickBridgeFolderWithMode('add'),
    [pickBridgeFolderWithMode]
  );

  const setBridgeFolderByMode = useCallback(
    async (rawPath: string, mode: 'add' | 'replace') => {
      const saved = await setLocalBridgeFolderPath(rawPath, mode);
      setBridgeFolderPaths(
        saved.folderPaths.length > 0 ? saved.folderPaths : [saved.folderPath]
      );
      setBridgeFolderPath(saved.folderPaths[0] ?? saved.folderPath);
      setBridgeFolderName(saved.folderName);
      await syncBridgeFolder();
      setStatusBanner(
        translate(languageRef.current, 'banner.folderPinned', { path: saved.folderPath })
      );
    },
    [syncBridgeFolder]
  );

  const linkFolderByPath = useCallback(
    (rawPath: string) => setBridgeFolderByMode(rawPath, 'replace'),
    [setBridgeFolderByMode]
  );

  const addFolderByPath = useCallback(
    (rawPath: string) => setBridgeFolderByMode(rawPath, 'add'),
    [setBridgeFolderByMode]
  );

  const removeBridgeFolderPath = useCallback(
    async (folderPath: string) => {
      await clearLocalBridgeFolderPath(folderPath);
      await syncBridgeFolder();
      setStatusBanner(
        translate(languageRef.current, 'banner.folderUnlinked', { path: folderPath })
      );
    },
    [syncBridgeFolder]
  );

  const unlinkBridgeFolder = useCallback(async () => {
    await clearLocalBridgeFolderPath();
    for (const [id, src] of fileMapRef.current.entries()) {
      if (isBridgeAudioSource(src)) {
        fileMapRef.current.delete(id);
      }
    }
    setAvailableTrackIds(new Set(fileMapRef.current.keys()));
    setBridgeFolderPath(null);
    setBridgeFolderPaths([]);
    setBridgeFolderName(null);
  }, []);

  const rescanBridgeFolder = useCallback(async () => {
    await syncBridgeFolder();
  }, [syncBridgeFolder]);

  const repairLibraryMetadataAndCovers = useCallback(
    async (forceAll = true) => {
      await repairBridgeMetadataAndCovers({ forceAll });
      setStatusBanner(translate(languageRef.current, 'banner.metadataRepaired'));
    },
    [repairBridgeMetadataAndCovers]
  );

  const analyzeTracksBatch = useCallback((_trackIds: string[]) => {
    // DSP analysis disabled in OpenDeck.
  }, []);

  const reanalyzeTrackDsp = useCallback((_trackId: string) => {
    // DSP analysis disabled in OpenDeck.
  }, []);

  const cancelAnalysisBatch = useCallback(() => {
    // DSP analysis disabled in OpenDeck.
  }, []);

  const updateTrackAnalysisManual = useCallback(
    async (trackId: string, updates: { bpm?: number | null; keyRaw?: string | null }) => {
      const track = tracksByIdRef.current.get(trackId);
      const payload: {
        bpm?: number | null;
        keyName?: string | null;
        camelotCode?: string | null;
        durationSec?: number;
      } = {
        durationSec: track?.duration ?? 0,
      };

      if (updates.bpm !== undefined) {
        payload.bpm = updates.bpm === null ? null : validateBpm(updates.bpm);
      }

      if (updates.keyRaw !== undefined) {
        if (updates.keyRaw === null || updates.keyRaw.trim() === '') {
          payload.keyName = null;
          payload.camelotCode = null;
        } else {
          const normalized = normalizeMusicalKey(updates.keyRaw);
          if (normalized) {
            payload.keyName = normalized.keyName;
            payload.camelotCode = normalized.camelotCode;
          }
        }
      }

      const saved = await saveManualTrackAnalysis(trackId, payload);
      const nextAnalyses = new Map(analysesByIdRef.current);
      nextAnalyses.set(trackId, saved);
      analysesByIdRef.current = nextAnalyses;
      setAnalysesById(nextAnalyses);
    },
    []
  );

  const createPlaylist = useCallback(async (name: string, initialTrackId?: string) => {
    const now = Date.now();
    const playlist: Playlist = {
      id: crypto.randomUUID ? crypto.randomUUID() : `pl-${now}-${Math.random().toString(36).slice(2, 8)}`,
      name: name.trim(),
      trackIds: initialTrackId ? [initialTrackId] : [],
      createdAt: now,
      updatedAt: now,
    };
    await savePlaylist(playlist);
    setPlaylists((prev) => {
      const next = [...prev, playlist];
      playlistsRef.current = next;
      return next;
    });
    return playlist;
  }, []);

  const createPlaylistFromTracks = useCallback(
    async (name: string, trackIds: string[], description?: string) => {
      const now = Date.now();
      const uniqueIds = Array.from(new Set(trackIds));
      const playlist: Playlist = {
        id: crypto.randomUUID
          ? crypto.randomUUID()
          : `pl-${now}-${Math.random().toString(36).slice(2, 8)}`,
        name: name.trim() || 'Nueva playlist',
        description: description?.trim() || undefined,
        trackIds: uniqueIds,
        createdAt: now,
        updatedAt: now,
      };
      await savePlaylist(playlist);
      setPlaylists((prev) => {
        const next = [...prev, playlist];
        playlistsRef.current = next;
        return next;
      });
      return playlist;
    },
    []
  );

  const renamePlaylist = useCallback(async (playlistId: string, name: string) => {
    const target = playlistsRef.current.find((p) => p.id === playlistId);
    if (!target) return;
    const updated: Playlist = {
      ...target,
      name: name.trim(),
      updatedAt: Date.now(),
    };
    await savePlaylist(updated);
    setPlaylists((prev) => {
      const next = prev.map((p) => (p.id === playlistId ? updated : p));
      playlistsRef.current = next;
      return next;
    });
  }, []);

  const updatePlaylistDetails = useCallback(
    async (
      playlistId: string,
      updates: { name: string; description?: string; coverImageDataUrl?: string | null }
    ) => {
      const target = playlistsRef.current.find((p) => p.id === playlistId);
      if (!target) return;
      const trimmedName = updates.name.trim() || target.name;
      const updated: Playlist = {
        ...target,
        name: trimmedName,
        description:
          updates.description !== undefined
            ? updates.description.trim() || undefined
            : target.description,
        coverImageDataUrl:
          updates.coverImageDataUrl !== undefined
            ? updates.coverImageDataUrl
            : target.coverImageDataUrl,
        updatedAt: Date.now(),
      };
      await savePlaylist(updated);
      setPlaylists((prev) => {
        const next = prev.map((p) => (p.id === playlistId ? updated : p));
        playlistsRef.current = next;
        return next;
      });
    },
    []
  );

  const createPlaylistFolder = useCallback((name: string): PlaylistFolder => {
    const now = Date.now();
    const folder: PlaylistFolder = {
      id: crypto.randomUUID
        ? crypto.randomUUID()
        : `fld-${now}-${Math.random().toString(36).slice(2, 8)}`,
      name: name.trim() || translate(languageRef.current, 'common.newFolder'),
      createdAt: now,
      updatedAt: now,
    };
    setPlaylistFolders((prev) => {
      const next = [...prev, folder];
      playlistFoldersRef.current = next;
      return next;
    });
    return folder;
  }, []);

  const renamePlaylistFolder = useCallback((folderId: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setPlaylistFolders((prev) => {
      const next = prev.map((f) =>
        f.id === folderId ? { ...f, name: trimmed, updatedAt: Date.now() } : f
      );
      playlistFoldersRef.current = next;
      return next;
    });
  }, []);

  const movePlaylistToFolder = useCallback(
    async (playlistId: string, folderId: string | null) => {
      const target = playlistsRef.current.find((p) => p.id === playlistId);
      if (!target) return;
      const updated: Playlist = {
        ...target,
        folderId: folderId ?? null,
        updatedAt: Date.now(),
      };
      await savePlaylist(updated);
      setPlaylists((prev) => {
        const next = prev.map((p) => (p.id === playlistId ? updated : p));
        playlistsRef.current = next;
        return next;
      });
    },
    []
  );

  const deletePlaylistFolder = useCallback(async (folderId: string) => {
    const target = playlistFoldersRef.current.find((f) => f.id === folderId);
    if (!target) return;
    const confirmed = window.confirm(
      translate(languageRef.current, 'confirm.deleteFolder', { name: target.name })
    );
    if (!confirmed) return;

    const now = Date.now();
    const affected = playlistsRef.current
      .filter((p) => p.folderId === folderId)
      .map((pl): Playlist => ({ ...pl, folderId: null, updatedAt: now }));
    if (affected.length > 0) {
      await savePlaylists(affected);
      const affectedById = new Map(affected.map((p) => [p.id, p]));
      setPlaylists((prev) => {
        const next = prev.map((p) => affectedById.get(p.id) ?? p);
        playlistsRef.current = next;
        return next;
      });
    }
    setPlaylistFolders((prev) => {
      const next = prev.filter((f) => f.id !== folderId);
      playlistFoldersRef.current = next;
      return next;
    });
  }, []);

  const toggleAutoplay = useCallback(() => {
    const next = !autoplayEnabledRef.current;
    autoplayEnabledRef.current = next;
    setAutoplayEnabled(next);
  }, []);

  const createAutoPlaylist = useCallback(
    async (options: {
      mode: AutoPlaylistMode;
      name?: string;
      maxTracks?: number;
      minPlays?: number;
      autoSync?: boolean;
    }): Promise<Playlist | null> => {
      const maxTracks = Math.max(5, Math.min(100, Math.round(options.maxTracks ?? 25)));
      const minPlays = Math.max(1, Math.min(20, Math.round(options.minPlays ?? 1)));
      const autoSync = options.autoSync ?? true;
      const trackIds = buildAutoPlaylistTrackIds({
        mode: options.mode,
        tracks: tracksRef.current,
        analysesById: analysesByIdRef.current,
        listeningStats: listeningStatsRef.current,
        recentlyPlayedIds: recentlyPlayedIdsRef.current,
        maxTracks,
        minPlays,
      });

      if (trackIds.length === 0) {
        setStatusBanner(translate(languageRef.current, 'banner.notEnoughPlaysForCriteria'));
        return null;
      }

      const meta = getAutoPlaylistPresetMeta(options.mode);
      const now = Date.now();
      const playlist: Playlist = {
        id: crypto.randomUUID
          ? crypto.randomUUID()
          : `pl-${now}-${Math.random().toString(36).slice(2, 8)}`,
        name: options.name?.trim() || meta.name,
        description: meta.description,
        autoRule: {
          mode: options.mode,
          autoSync,
          maxTracks,
          minPlays,
          lastSyncedAt: now,
        },
        trackIds,
        createdAt: now,
        updatedAt: now,
      };

      await savePlaylist(playlist);
      const nextPlaylists = [...playlistsRef.current, playlist];
      playlistsRef.current = nextPlaylists;
      setPlaylists(nextPlaylists);

      const nextDismissed = autoPlaylistDismissedModesRef.current.filter(
        (m) => m !== options.mode
      );
      if (nextDismissed.length !== autoPlaylistDismissedModesRef.current.length) {
        autoPlaylistDismissedModesRef.current = nextDismissed;
        setAutoPlaylistDismissedModes(nextDismissed);
      }

      setActiveView({ kind: 'playlist', playlistId: playlist.id });
      setStatusBanner(
        translate(languageRef.current, 'banner.playlistCreatedPlays', {
          name: playlist.name,
          count: playlist.trackIds.length,
        })
      );
      return playlist;
    },
    [setActiveView]
  );

  const syncAutoPlaylistsNow = useCallback(
    async (options?: {
      createMissingDefaults?: boolean;
      silent?: boolean;
    }): Promise<{ created: number; updated: number }> => {
      if (autoSyncInFlightRef.current) return { created: 0, updated: 0 };
      if (tracksRef.current.length === 0) return { created: 0, updated: 0 };
      autoSyncInFlightRef.current = true;
      try {
        const createDefaults = Boolean(options?.createMissingDefaults);
        const silent = Boolean(options?.silent);
        const now = Date.now();
        const working = [...playlistsRef.current];
        let updatedCount = 0;
        let createdCount = 0;

        // Paso A: actualizar playlists existentes con autoSync activo
        for (let i = 0; i < working.length; i++) {
          const pl = working[i];
          if (!pl.autoRule?.autoSync) continue;
          const nextIds = buildAutoPlaylistTrackIds({
            mode: pl.autoRule.mode,
            tracks: tracksRef.current,
            analysesById: analysesByIdRef.current,
            listeningStats: listeningStatsRef.current,
            recentlyPlayedIds: recentlyPlayedIdsRef.current,
            maxTracks: pl.autoRule.maxTracks,
            minPlays: pl.autoRule.minPlays,
          });
          if (nextIds.length > 0 && !arraysEqual(pl.trackIds, nextIds)) {
            const updatedPl: Playlist = {
              ...pl,
              trackIds: nextIds,
              autoRule: { ...pl.autoRule, lastSyncedAt: now },
              updatedAt: now,
            };
            await savePlaylist(updatedPl);
            working[i] = updatedPl;
            updatedCount++;
          }
        }

        // Paso B: auto-crear playlists por defecto si está habilitado o se pidió explícitamente
        if (createDefaults || autoPlaylistsEnabledRef.current) {
          const defaultModes: AutoPlaylistMode[] = ['top-played', 'recent-vibe'];
          const minRequired = silent ? 3 : 1;
          for (const mode of defaultModes) {
            const alreadyExists = working.some((pl) => pl.autoRule?.mode === mode);
            if (alreadyExists) continue;
            if (silent && autoPlaylistDismissedModesRef.current.includes(mode)) continue;

            const trackIds = buildAutoPlaylistTrackIds({
              mode,
              tracks: tracksRef.current,
              analysesById: analysesByIdRef.current,
              listeningStats: listeningStatsRef.current,
              recentlyPlayedIds: recentlyPlayedIdsRef.current,
              maxTracks: 25,
              minPlays: 1,
            });
            if (trackIds.length >= minRequired) {
              const meta = getAutoPlaylistPresetMeta(mode);
              const createdPl: Playlist = {
                id: crypto.randomUUID
                  ? crypto.randomUUID()
                  : `pl-${now}-${Math.random().toString(36).slice(2, 8)}`,
                name: meta.name,
                description: meta.description,
                autoRule: {
                  mode,
                  autoSync: true,
                  maxTracks: 25,
                  minPlays: 1,
                  lastSyncedAt: now,
                },
                trackIds,
                createdAt: now + createdCount,
                updatedAt: now + createdCount,
              };
              await savePlaylist(createdPl);
              working.push(createdPl);
              createdCount++;
            }
          }
        }

        if (createdCount > 0 || updatedCount > 0) {
          const updatedById = new Map(working.map((p) => [p.id, p]));
          setPlaylists((prev) => {
            const prevIds = new Set(prev.map((p) => p.id));
            const merged = prev.map((p) => updatedById.get(p.id) ?? p);
            for (const p of working) {
              if (!prevIds.has(p.id)) merged.push(p);
            }
            playlistsRef.current = merged;
            return merged;
          });
        }

        if (!silent) {
          if (createdCount > 0 || updatedCount > 0) {
            const parts: string[] = [];
            if (createdCount > 0) {
              const label =
                createdCount === 1
                  ? translate(languageRef.current, 'common.createdSingle')
                  : translate(languageRef.current, 'common.createdPlural');
              parts.push(`${createdCount} ${label}`);
            }
            if (updatedCount > 0) {
              const label =
                updatedCount === 1
                  ? translate(languageRef.current, 'common.updatedSingle')
                  : translate(languageRef.current, 'common.updatedPlural');
              parts.push(`${updatedCount} ${label}`);
            }
            setStatusBanner(
              translate(languageRef.current, 'banner.autoPlaylistsSynced', {
                summary: parts.join(' · '),
              })
            );
          } else {
            const hasAuto = working.some((pl) => Boolean(pl.autoRule));
            setStatusBanner(
              hasAuto
                ? translate(languageRef.current, 'banner.autoPlaylistsUpToDate')
                : translate(languageRef.current, 'banner.playSongsFirst')
            );
          }
        }

        return { created: createdCount, updated: updatedCount };
      } finally {
        autoSyncInFlightRef.current = false;
      }
    },
    []
  );

  const toggleAutoPlaylists = useCallback(() => {
    const next = !autoPlaylistsEnabledRef.current;
    autoPlaylistsEnabledRef.current = next;
    setAutoPlaylistsEnabled(next);
    if (next) {
      autoPlaylistDismissedModesRef.current = [];
      setAutoPlaylistDismissedModes([]);
      void syncAutoPlaylistsNow({ createMissingDefaults: true, silent: false });
    } else {
      setStatusBanner(translate(languageRef.current, 'banner.autoCreatePaused'));
    }
  }, [syncAutoPlaylistsNow]);

  const refreshAutoPlaylist = useCallback(async (playlistId: string): Promise<number> => {
    const target = playlistsRef.current.find((p) => p.id === playlistId);
    if (!target || !target.autoRule) return 0;
    const nextIds = buildAutoPlaylistTrackIds({
      mode: target.autoRule.mode,
      tracks: tracksRef.current,
      analysesById: analysesByIdRef.current,
      listeningStats: listeningStatsRef.current,
      recentlyPlayedIds: recentlyPlayedIdsRef.current,
      maxTracks: target.autoRule.maxTracks,
      minPlays: target.autoRule.minPlays,
    });
    if (nextIds.length === 0) {
      setStatusBanner(translate(languageRef.current, 'banner.notEnoughPlaysForList'));
      return target.trackIds.length;
    }
    const now = Date.now();
    const updated: Playlist = {
      ...target,
      trackIds: nextIds,
      autoRule: { ...target.autoRule, lastSyncedAt: now },
      updatedAt: now,
    };
    await savePlaylist(updated);
    setPlaylists((prev) => {
      const next = prev.map((p) => (p.id === playlistId ? updated : p));
      playlistsRef.current = next;
      return next;
    });
    setStatusBanner(
      translate(languageRef.current, 'banner.playlistUpdatedCount', {
        name: updated.name,
        count: updated.trackIds.length,
      })
    );
    return updated.trackIds.length;
  }, []);

  const togglePlaylistAutoSync = useCallback(async (playlistId: string) => {
    const target = playlistsRef.current.find((p) => p.id === playlistId);
    if (!target || !target.autoRule) return;
    const nextSync = !target.autoRule.autoSync;
    const updated: Playlist = {
      ...target,
      autoRule: { ...target.autoRule, autoSync: nextSync },
      updatedAt: Date.now(),
    };
    await savePlaylist(updated);
    setPlaylists((prev) => {
      const next = prev.map((p) => (p.id === playlistId ? updated : p));
      playlistsRef.current = next;
      return next;
    });
    setStatusBanner(
      translate(
        languageRef.current,
        nextSync ? 'banner.playlistAutoSyncOn' : 'banner.playlistAutoSyncOff',
        { name: updated.name }
      )
    );
  }, []);

  const startTrackRadio = useCallback(
    async (trackId: string) => {
      const seed = tracksByIdRef.current.get(trackId);
      if (!seed) return;
      const radioQueue = buildTrackRadioQueue({
        seedTrackId: trackId,
        allTracks: tracks,
        analysesById: analysesByIdRef.current,
        availableTrackIds,
        maxTracks: 25,
      });
      setStatusBanner(
        translate(languageRef.current, 'banner.radioStarted', {
          title: seed.title,
          count: radioQueue.length,
        })
      );
      await playTrackFromList(trackId, radioQueue);
    },
    [availableTrackIds, playTrackFromList, tracks]
  );

  const dailyMixes = useMemo(
    () => buildLocalDailyMixes(tracks, analysesById, listeningStatsRef.current, language),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [analysesById, language, listeningStats.totalPlays, prefsLoaded, tracks]
  );

  // Sincronizar estadísticas pendientes al abrir la vista de perfil
  useEffect(() => {
    if (activeView.kind === 'profile') {
      setListeningStats((prev) =>
        prev === listeningStatsRef.current ? prev : listeningStatsRef.current
      );
    }
  }, [activeView.kind]);

  // Registro real de minutos escuchados y reproducciones (Wrapped / Estadísticas locales)
  useEffect(() => {
    const flushStats = () => {
      if (!listeningStatsDirtyRef.current) return;
      listeningStatsDirtyRef.current = false;
      void saveListeningStats(listeningStatsRef.current);
    };

    window.addEventListener('pagehide', flushStats);
    const flushInterval = window.setInterval(flushStats, 15000);
    return () => {
      window.removeEventListener('pagehide', flushStats);
      window.clearInterval(flushInterval);
      flushStats();
    };
  }, []);

  useEffect(() => {
    const currentId = engineState.currentTrackId;
    if (trackListenAccRef.current.trackId !== currentId) {
      trackListenAccRef.current = { trackId: currentId, accSec: 0, counted: false };
    }
    if (!currentId || engineState.status !== 'playing' || engineState.mixPreview.active) {
      return;
    }

    const tickSec = 5;
    const interval = window.setInterval(() => {
      const activeId = audioEngine.getState().currentTrackId;
      if (!activeId || activeId !== currentId || audioEngine.getState().status !== 'playing') {
        return;
      }

      const acc = trackListenAccRef.current;
      acc.accSec += tickSec;
      const monthKey = getCurrentMonthKey();
      const prevStats = listeningStatsRef.current;
      const prevEntry = prevStats.tracks[activeId] ?? {
        playCount: 0,
        listenedSec: 0,
        lastPlayedAt: Date.now(),
        monthlyPlays: {},
      };

      let incrementedPlay = false;
      const trackDur = tracksByIdRef.current.get(activeId)?.duration ?? 30;
      const playThreshold = Math.min(15, Math.max(5, Math.floor(trackDur * 0.45)));
      if (!acc.counted && acc.accSec >= playThreshold) {
        acc.counted = true;
        incrementedPlay = true;
      }

      const nextMonthly = { ...(prevEntry.monthlyPlays ?? {}) };
      if (incrementedPlay) {
        nextMonthly[monthKey] = (nextMonthly[monthKey] ?? 0) + 1;
      }

      const nextStats: ListeningStatsRecord = {
        totalListenedSec: prevStats.totalListenedSec + tickSec,
        totalPlays: prevStats.totalPlays + (incrementedPlay ? 1 : 0),
        tracks: {
          ...prevStats.tracks,
          [activeId]: {
            playCount: prevEntry.playCount + (incrementedPlay ? 1 : 0),
            listenedSec: prevEntry.listenedSec + tickSec,
            lastPlayedAt: Date.now(),
            monthlyPlays: nextMonthly,
          },
        },
      };

      listeningStatsRef.current = nextStats;
      listeningStatsDirtyRef.current = true;

      // Evitar re-renderizar toda la app cada 5 s: publicar al estado React solo cuando
      // suma una reproducción o cruza un minuto entero.
      const minuteCrossed =
        Math.floor(nextStats.totalListenedSec / 60) !==
        Math.floor(prevStats.totalListenedSec / 60);
      if (incrementedPlay || minuteCrossed) {
        setListeningStats(nextStats);
      }
    }, tickSec * 1000);

    return () => window.clearInterval(interval);
  }, [engineState.currentTrackId, engineState.mixPreview.active, engineState.status]);

  useEffect(() => {
    if (!prefsLoaded || tracks.length === 0) return;
    const hasAutoSyncPlaylist = playlistsRef.current.some((pl) => Boolean(pl.autoRule?.autoSync));
    if (!autoPlaylistsEnabled && !hasAutoSyncPlaylist) return;
    const timer = window.setTimeout(() => {
      void syncAutoPlaylistsNow({
        createMissingDefaults: autoPlaylistsEnabled,
        silent: true,
      });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [
    autoPlaylistsEnabled,
    listeningStats.totalPlays,
    prefsLoaded,
    recentlyPlayedIds[0],
    syncAutoPlaylistsNow,
    tracks.length,
  ]);

  const deletePlaylist = useCallback(async (playlistId: string) => {
    const target = playlistsRef.current.find((p) => p.id === playlistId);
    if (!target) return;
    const confirmed = window.confirm(
      translate(languageRef.current, 'confirm.deletePlaylistDisk', { name: target.name })
    );
    if (!confirmed) return;

    if (target.autoRule?.mode) {
      const mode = target.autoRule.mode;
      if (!autoPlaylistDismissedModesRef.current.includes(mode)) {
        const nextDismissed = [...autoPlaylistDismissedModesRef.current, mode];
        autoPlaylistDismissedModesRef.current = nextDismissed;
        setAutoPlaylistDismissedModes(nextDismissed);
      }
    }

    await deletePlaylistById(playlistId);
    setPlaylists((prev) => {
      const next = prev.filter((p) => p.id !== playlistId);
      playlistsRef.current = next;
      return next;
    });
    setPinnedPlaylistOrder((prev) => prev.filter((id) => id !== playlistId));
    setMixedScopeOrder((prev) =>
      prev.includes(playlistId) ? prev.filter((id) => id !== playlistId) : prev
    );
    if (activeMixTargetRef.current?.playlistId === playlistId) {
      audioEngine.stopMixPreview();
      activeMixTargetRef.current = null;
      setActiveMixTarget(null);
    }
    setNavState((prev) => {
      const isDeletedPlaylist = (v: ActiveView) =>
        v.kind === 'playlist' && v.playlistId === playlistId;
      const current = prev.history[prev.index];
      const filtered = prev.history.filter((v) => !isDeletedPlaylist(v));
      if (current && isDeletedPlaylist(current)) {
        const fallback: ActiveView = { kind: 'library' };
        const nextHistory = [...filtered, fallback];
        return { history: nextHistory, index: nextHistory.length - 1 };
      }
      if (filtered.length === 0) {
        return { history: [{ kind: 'home' }], index: 0 };
      }
      const removedBefore = prev.history.slice(0, prev.index).filter(isDeletedPlaylist).length;
      const nextIndex = Math.max(0, Math.min(prev.index - removedBefore, filtered.length - 1));
      return { history: filtered, index: nextIndex };
    });
  }, []);

  const addTrackToPlaylist = useCallback(async (playlistId: string, trackId: string) => {
    const target = playlistsRef.current.find((p) => p.id === playlistId);
    if (!target) return;
    if (target.trackIds.includes(trackId)) {
      setStatusBanner(
        translate(languageRef.current, 'banner.trackAlreadyInPlaylist', { name: target.name })
      );
      return;
    }
    const updated: Playlist = {
      ...target,
      trackIds: [...target.trackIds, trackId],
      updatedAt: Date.now(),
    };
    await savePlaylist(updated);
    setPlaylists((prev) => {
      const next = prev.map((p) => (p.id === playlistId ? updated : p));
      playlistsRef.current = next;
      return next;
    });
  }, []);

  const removeTrackFromPlaylist = useCallback(async (playlistId: string, trackId: string) => {
    const target = playlistsRef.current.find((p) => p.id === playlistId);
    if (!target) return;
    const updated: Playlist = {
      ...target,
      trackIds: target.trackIds.filter((id) => id !== trackId),
      updatedAt: Date.now(),
    };
    await savePlaylist(updated);
    setPlaylists((prev) => {
      const next = prev.map((p) => (p.id === playlistId ? updated : p));
      playlistsRef.current = next;
      return next;
    });
  }, []);

  const reorderPlaylistTracks = useCallback(
    async (playlistId: string, fromIndex: number, toIndex: number) => {
      const target = playlistsRef.current.find((p) => p.id === playlistId);
      if (!target) return;
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= target.trackIds.length ||
        toIndex >= target.trackIds.length
      ) {
        return;
      }
      const nextIds = [...target.trackIds];
      const [moved] = nextIds.splice(fromIndex, 1);
      nextIds.splice(toIndex, 0, moved);

      const updated: Playlist = {
        ...target,
        trackIds: nextIds,
        updatedAt: Date.now(),
      };
      await savePlaylist(updated);
      setPlaylists((prev) => {
        const next = prev.map((p) => (p.id === playlistId ? updated : p));
        playlistsRef.current = next;
        return next;
      });
    },
    []
  );

  const smartReorderPlaylist = useCallback(async (playlistId: string) => {
    const target = playlistsRef.current.find((p) => p.id === playlistId);
    if (!target) return;
    if (target.trackIds.length < 3) {
      setStatusBanner(translate(languageRef.current, 'banner.smartReorderMinTracks'));
      return;
    }

    const confirmed = window.confirm(
      translate(languageRef.current, 'confirm.smartReorder', { name: target.name })
    );
    if (!confirmed) return;

    const reorderedIds = buildSmartPlaylistOrder(target.trackIds, analysesByIdRef.current);
    const updated: Playlist = {
      ...target,
      trackIds: reorderedIds,
      updatedAt: Date.now(),
    };
    await savePlaylist(updated);
    setPlaylists((prev) => {
      const next = prev.map((p) => (p.id === playlistId ? updated : p));
      playlistsRef.current = next;
      return next;
    });
    setStatusBanner(
      translate(languageRef.current, 'banner.smartReorderDone', { name: target.name })
    );
  }, []);

  const getTrackFile = useCallback((trackId: string) => {
    return fileMapRef.current.get(trackId);
  }, []);

  const toggleAutoMix = useCallback(() => {
    if (queuePlaylistId) {
      toggleScopeMixed(queuePlaylistId);
    }
  }, [queuePlaylistId, toggleScopeMixed]);

  const toggleAutoGain = useCallback(() => {
    const next = !autoGainEnabledRef.current;
    autoGainEnabledRef.current = next;
    setAutoGainEnabled(next);
    audioEngine.setAutoGainEnabled(next);
    const currentId = audioEngine.getState().currentTrackId;
    if (currentId) {
      const trimDb = computeEffectiveAutoGainDb(
        analysesByIdRef.current.get(currentId),
        next,
        autoGainLevelRef.current
      );
      audioEngine.setActiveDeckTrimDb(trimDb);
    }
  }, []);

  const setAutoGainLevel = useCallback((level: AutoGainLevel) => {
    autoGainLevelRef.current = level;
    setAutoGainLevelState(level);
    const currentId = audioEngine.getState().currentTrackId;
    if (currentId) {
      const trimDb = computeEffectiveAutoGainDb(
        analysesByIdRef.current.get(currentId),
        autoGainEnabledRef.current,
        level
      );
      audioEngine.setActiveDeckTrimDb(trimDb);
    }
  }, []);

  const setSimpleCrossfadeSec = useCallback((sec: number) => {
    const clamped = Math.max(0, Math.min(12, Math.round(sec)));
    setSimpleCrossfadeSecState(clamped);
  }, []);

  const toggleMonoAudio = useCallback(() => {
    const next = !monoAudioEnabledRef.current;
    monoAudioEnabledRef.current = next;
    setMonoAudioEnabled(next);
    audioEngine.setMonoAudioEnabled(next);
  }, []);

  const setMasterEqEnabled = useCallback((enabled: boolean) => {
    const next: MasterEqConfig = { ...masterEqRef.current, enabled };
    masterEqRef.current = next;
    setMasterEq(next);
    audioEngine.setMasterEq(next);
  }, []);

  const setMasterEqPreset = useCallback((presetId: Exclude<MasterEqPresetId, 'custom'>) => {
    const found = MASTER_EQ_PRESETS.find((p) => p.id === presetId);
    const nextBands = found
      ? ([...found.bands] as MasterEqConfig['bands'])
      : ([0, 0, 0, 0, 0, 0] as MasterEqConfig['bands']);
    const next: MasterEqConfig = {
      enabled: masterEqRef.current.enabled || presetId !== 'flat',
      preset: presetId,
      bands: nextBands,
    };
    masterEqRef.current = next;
    setMasterEq(next);
    audioEngine.setMasterEq(next);
  }, []);

  const setMasterEqBand = useCallback((bandIndex: number, db: number) => {
    if (bandIndex < 0 || bandIndex > 5) return;
    const clamped = Math.round(Math.max(-12, Math.min(12, db)) * 2) / 2;
    const bands = [...masterEqRef.current.bands] as MasterEqConfig['bands'];
    bands[bandIndex] = clamped;
    const next: MasterEqConfig = {
      enabled: true,
      preset: 'custom',
      bands,
    };
    masterEqRef.current = next;
    setMasterEq(next);
    audioEngine.setMasterEq(next);
  }, []);

  const resetMasterEq = useCallback(() => {
    const next: MasterEqConfig = {
      enabled: false,
      preset: 'flat',
      bands: [0, 0, 0, 0, 0, 0],
    };
    masterEqRef.current = next;
    setMasterEq(next);
    audioEngine.setMasterEq(next);
  }, []);

  const setSleepTimerMinutes = useCallback((minutes: number | null) => {
    if (!minutes || minutes <= 0) {
      sleepTimerModeRef.current = 'off';
      setSleepTimerMode('off');
      setSleepTimerEndsAt(null);
      setSleepTimerRemainingSec(null);
      return;
    }
    const endTs = Date.now() + minutes * 60 * 1000;
    sleepTimerModeRef.current = 'minutes';
    setSleepTimerMode('minutes');
    setSleepTimerEndsAt(endTs);
    setSleepTimerRemainingSec(minutes * 60);
  }, []);

  const setSleepTimerEndOfTrack = useCallback(() => {
    sleepTimerModeRef.current = 'end-of-track';
    setSleepTimerMode('end-of-track');
    setSleepTimerEndsAt(null);
    setSleepTimerRemainingSec(null);
  }, []);

  // Cuenta regresiva del Temporizador de apagado (Sleep Timer)
  useEffect(() => {
    if (sleepTimerMode !== 'minutes' || !sleepTimerEndsAt) {
      return;
    }
    const tick = () => {
      const remaining = Math.ceil((sleepTimerEndsAt - Date.now()) / 1000);
      if (remaining <= 0) {
        sleepTimerModeRef.current = 'off';
        setSleepTimerMode('off');
        setSleepTimerEndsAt(null);
        setSleepTimerRemainingSec(null);
        audioEngine.fadeOutAndPause(1.5);
        setStatusBanner(translate(languageRef.current, 'banner.timerPaused'));
        return;
      }
      setSleepTimerRemainingSec(remaining);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [sleepTimerEndsAt, sleepTimerMode]);

  // Integración nativa con Media Session API (controles de Windows 11, teclado y auriculares)
  const currentTrackForMedia = engineState.currentTrackId
    ? tracksById.get(engineState.currentTrackId)
    : undefined;
  const currentCoverForMedia = engineState.currentTrackId
    ? coverUrls.get(engineState.currentTrackId)
    : undefined;

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;

    if (currentTrackForMedia && typeof MediaMetadata !== 'undefined') {
      ms.metadata = new MediaMetadata({
        title: currentTrackForMedia.title,
        artist: currentTrackForMedia.artist || 'Artista desconocido',
        album: currentTrackForMedia.album || 'DeckMix',
        artwork: currentCoverForMedia ? [{ src: currentCoverForMedia, sizes: '512x512' }] : [],
      });
    } else {
      ms.metadata = null;
    }

    ms.playbackState =
      engineState.status === 'playing'
        ? 'playing'
        : engineState.status === 'paused'
          ? 'paused'
          : 'none';
  }, [currentCoverForMedia, currentTrackForMedia, engineState.status]);

  const playNextRef = useRef(playNext);
  playNextRef.current = playNext;
  const playPreviousRef = useRef(playPrevious);
  playPreviousRef.current = playPrevious;

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const registeredActions: MediaSessionAction[] = [
      'play',
      'pause',
      'stop',
      'previoustrack',
      'nexttrack',
      'seekbackward',
      'seekforward',
      'seekto',
    ];

    const safeSetHandler = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null
    ) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Acción no soportada por este navegador
      }
    };

    safeSetHandler('play', () => {
      void audioEngine.play();
    });
    safeSetHandler('pause', () => {
      audioEngine.pause();
    });
    safeSetHandler('stop', () => {
      audioEngine.pause();
    });
    safeSetHandler('previoustrack', () => {
      void playPreviousRef.current();
    });
    safeSetHandler('nexttrack', () => {
      void playNextRef.current();
    });
    safeSetHandler('seekbackward', (details) => {
      const pos = audioEngine.getPosition();
      const offset = details.seekOffset ?? 10;
      audioEngine.seek(Math.max(0, pos.currentTime - offset));
    });
    safeSetHandler('seekforward', (details) => {
      const pos = audioEngine.getPosition();
      const offset = details.seekOffset ?? 10;
      audioEngine.seek(Math.min(pos.duration, pos.currentTime + offset));
    });
    safeSetHandler('seekto', (details) => {
      if (typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
        audioEngine.seek(details.seekTime);
      }
    });

    return () => {
      for (const action of registeredActions) {
        safeSetHandler(action, null);
      }
    };
  }, []);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (typeof ms.setPositionState !== 'function') return;

    const syncPos = () => {
      const pos = audioEngine.getPosition();
      if (pos.duration > 0 && Number.isFinite(pos.duration)) {
        try {
          ms.setPositionState({
            duration: pos.duration,
            playbackRate: engineState.status === 'playing' ? 1 : 0,
            position: Math.max(0, Math.min(pos.duration, pos.currentTime)),
          });
        } catch {
          // ignore
        }
      }
    };

    syncPos();
    if (engineState.status !== 'playing') return;

    const intervalId = window.setInterval(syncPos, 1000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [engineState.currentTrackId, engineState.duration, engineState.status]);

  const updateTrackHotCues = useCallback(async (trackId: string, hotCues: HotCuePoint[]) => {
    const duration = tracksByIdRef.current.get(trackId)?.duration ?? 0;
    const saved = await saveTrackHotCues(trackId, hotCues, duration);
    const nextAnalyses = new Map(analysesByIdRef.current);
    nextAnalyses.set(trackId, saved);
    analysesByIdRef.current = nextAnalyses;
    setAnalysesById(nextAnalyses);
  }, []);

  const saveMixTransitionConfig = useCallback(async (_config: MixTransitionConfig) => {
    // Modo Mix deshabilitado en OpenDeck.
  }, []);

  const deleteMixTransitionConfig = useCallback(async (_transitionId: string): Promise<boolean> => {
    return false;
  }, []);

  const importMixTransitionsFromJson = useCallback(async (_jsonText: string): Promise<number> => {
    return 0;
  }, []);

  const hideDuplicateTracks = useCallback(
    async (
      keepTrackId: string,
      duplicateTrackIds: string[]
    ): Promise<{ hiddenCount: number; updatedPlaylists: number }> => {
      const toHide = Array.from(
        new Set(duplicateTrackIds.filter((id) => Boolean(id) && id !== keepTrackId))
      );
      if (toHide.length === 0) {
        return { hiddenCount: 0, updatedPlaylists: 0 };
      }
      const hideSet = new Set(toHide);

      setHiddenTrackOrder((prev) => dedupeStringIds([...prev, ...toHide]));

      const now = Date.now();
      const changedPlaylists: Playlist[] = [];
      const nextPlaylists = playlistsRef.current.map((playlist) => {
        if (!playlist.trackIds.some((id) => hideSet.has(id))) {
          return playlist;
        }
        const seen = new Set<string>();
        const unifiedIds: string[] = [];
        for (const id of playlist.trackIds) {
          const mappedId = hideSet.has(id) ? keepTrackId : id;
          if (!seen.has(mappedId)) {
            seen.add(mappedId);
            unifiedIds.push(mappedId);
          }
        }
        const updated: Playlist = {
          ...playlist,
          trackIds: unifiedIds,
          updatedAt: now,
        };
        changedPlaylists.push(updated);
        return updated;
      });

      if (changedPlaylists.length > 0) {
        setPlaylists(nextPlaylists);
        await savePlaylists(changedPlaylists);
      }

      setLikedTracksOrdered((prev) => {
        if (!prev.some((id) => hideSet.has(id))) return prev;
        const alreadyLiked = prev.includes(keepTrackId);
        const seen = new Set<string>();
        const next: string[] = [];
        for (const id of prev) {
          const mapped = hideSet.has(id) ? (alreadyLiked ? null : keepTrackId) : id;
          if (mapped && !seen.has(mapped)) {
            seen.add(mapped);
            next.push(mapped);
          }
        }
        return next;
      });

      setRecentlyPlayedIds((prev) => prev.filter((id) => !hideSet.has(id)));
      updateManualQueue((prev) => prev.filter((id) => !hideSet.has(id)));
      setBaseQueueIds((prev) => prev.filter((id) => !hideSet.has(id)));
      setPlayQueueIds((prev) => prev.filter((id) => !hideSet.has(id)));

      const activeId = audioEngine.getState().currentTrackId;
      if (activeId && hideSet.has(activeId)) {
        if (fileMapRef.current.has(keepTrackId)) {
          void startPlayback(keepTrackId);
        } else {
          audioEngine.stop();
        }
      }

      return {
        hiddenCount: toHide.length,
        updatedPlaylists: changedPlaylists.length,
      };
    },
    [startPlayback, updateManualQueue]
  );

  const restoreHiddenTracks = useCallback((): number => {
    const count = hiddenTrackOrder.length;
    if (count > 0) {
      setHiddenTrackOrder([]);
    }
    return count;
  }, [hiddenTrackOrder.length]);

  const exportFullBackupJson = useCallback((): string => {
    const currentSnapshot = audioEngine.getState();
    const prefs: UserPreferences = {
      volume: currentSnapshot.volume,
      muted: currentSnapshot.muted,
      shuffle: shuffleRef.current,
      repeatMode,
      mixedScopeIds: mixedScopeOrder,
      autoGainEnabled: autoGainEnabledRef.current,
      autoGainLevel: autoGainLevelRef.current,
      simpleCrossfadeSec,
      monoAudioEnabled: monoAudioEnabledRef.current,
      masterEq: masterEqRef.current,
      autoplayEnabled: autoplayEnabledRef.current,
      autoPlaylistsEnabled: autoPlaylistsEnabledRef.current,
      autoPlaylistDismissedModes: autoPlaylistDismissedModesRef.current,
      playlistFolders: playlistFoldersRef.current,
      likedTrackIds: likedTracksOrdered,
      pinnedPlaylistIds: pinnedPlaylistOrder,
      hiddenTrackIds: hiddenTrackOrder,
      uiZoomPercent,
      language,
      recentlyPlayedTrackIds: recentlyPlayedIds,
      profile: userProfile,
    };

    const payload = buildDeckMixBackupPayload({
      preferences: prefs,
      listeningStats: listeningStatsRef.current,
      playlists: playlistsRef.current,
      analysesById: analysesByIdRef.current,
    });
    return JSON.stringify(payload, null, 2);
  }, [
    hiddenTrackOrder,
    language,
    likedTracksOrdered,
    mixTransitions,
    mixedScopeOrder,
    pinnedPlaylistOrder,
    recentlyPlayedIds,
    repeatMode,
    simpleCrossfadeSec,
    uiZoomPercent,
    userProfile,
  ]);

  const importFullBackupJson = useCallback(
    async (
      jsonText: string
    ): Promise<{ playlists: number; transitions: number; analyses: number; liked: number }> => {
      const parsed = parseDeckMixBackupJson(jsonText);
      const prefs = parsed.preferences;

      const volume = typeof prefs.volume === 'number' ? prefs.volume : 1;
      const muted = Boolean(prefs.muted);
      const nextAutoGainEnabled = prefs.autoGainEnabled ?? true;
      const nextAutoGainLevel = prefs.autoGainLevel ?? 'normal';
      const nextCrossfadeSec = prefs.simpleCrossfadeSec ?? DEFAULT_SIMPLE_CROSSFADE_SEC;
      const nextMonoEnabled = prefs.monoAudioEnabled ?? false;
      const nextMasterEq = prefs.masterEq ?? {
        ...DEFAULT_MASTER_EQ,
        bands: [...DEFAULT_MASTER_EQ.bands],
      };
      const nextShuffle = prefs.shuffle ?? false;
      const nextRepeatMode = prefs.repeatMode ?? 'off';
      const nextMixedScopeIds = prefs.mixedScopeIds ?? [];
      const nextAutoplay = prefs.autoplayEnabled ?? true;
      const nextAutoPlaylists = prefs.autoPlaylistsEnabled ?? false;
      const nextDismissedModes = prefs.autoPlaylistDismissedModes ?? [];
      const nextPlaylistFolders = prefs.playlistFolders ?? [];
      const nextLikedIds = prefs.likedTrackIds ?? [];
      const nextPinnedIds = prefs.pinnedPlaylistIds ?? [];
      const nextHiddenIds = prefs.hiddenTrackIds ?? [];
      const nextRecentIds = prefs.recentlyPlayedTrackIds ?? [];

      audioEngine.setVolume(volume);
      audioEngine.setMuted(muted);

      autoGainEnabledRef.current = nextAutoGainEnabled;
      setAutoGainEnabled(nextAutoGainEnabled);
      audioEngine.setAutoGainEnabled(nextAutoGainEnabled);

      autoGainLevelRef.current = nextAutoGainLevel;
      setAutoGainLevelState(nextAutoGainLevel);
      setSimpleCrossfadeSecState(nextCrossfadeSec);

      monoAudioEnabledRef.current = nextMonoEnabled;
      setMonoAudioEnabled(nextMonoEnabled);
      audioEngine.setMonoAudioEnabled(nextMonoEnabled);

      masterEqRef.current = nextMasterEq;
      setMasterEq(nextMasterEq);
      audioEngine.setMasterEq(nextMasterEq);

      shuffleRef.current = nextShuffle;
      setShuffle(nextShuffle);
      setRepeatMode(nextRepeatMode);
      setMixedScopeOrder(nextMixedScopeIds);

      autoplayEnabledRef.current = nextAutoplay;
      setAutoplayEnabled(nextAutoplay);

      autoPlaylistsEnabledRef.current = nextAutoPlaylists;
      setAutoPlaylistsEnabled(nextAutoPlaylists);

      autoPlaylistDismissedModesRef.current = nextDismissedModes;
      setAutoPlaylistDismissedModes(nextDismissedModes);

      playlistFoldersRef.current = nextPlaylistFolders;
      setPlaylistFolders(nextPlaylistFolders);

      setLikedTracksOrdered(nextLikedIds);
      setPinnedPlaylistOrder(nextPinnedIds);
      setHiddenTrackOrder(nextHiddenIds);
      if (typeof prefs.uiZoomPercent === 'number') {
        setUiZoomPercentState(normalizeUiZoomPercent(prefs.uiZoomPercent));
      }
      const restoredLang = normalizeLanguageCode(prefs.language);
      if (restoredLang) {
        setLanguageState(restoredLang);
      }
      setRecentlyPlayedIds(nextRecentIds);
      if (prefs.profile) {
        setUserProfile(prefs.profile);
      }

      if (parsed.playlists.length > 0) {
        await savePlaylists(parsed.playlists);
        setPlaylists((prev) => {
          const map = new Map<string, Playlist>();
          for (const p of prev) map.set(p.id, p);
          for (const p of parsed.playlists) map.set(p.id, p);
          return Array.from(map.values());
        });
      }

      const restoredAnalysesCount = await (async () => {
        if (parsed.trackAnalyses.length === 0) return 0;
        const mergedList = await restoreAnalysesBatch(parsed.trackAnalyses);
        const nextAnalyses = new Map(analysesByIdRef.current);
        for (const item of mergedList) {
          nextAnalyses.set(item.trackId, item);
        }
        analysesByIdRef.current = nextAnalyses;
        setAnalysesById(nextAnalyses);
        return mergedList.length;
      })();

      const activeId = audioEngine.getState().currentTrackId;
      if (activeId) {
        const trimDb = computeEffectiveAutoGainDb(
          analysesByIdRef.current.get(activeId),
          nextAutoGainEnabled,
          nextAutoGainLevel
        );
        audioEngine.setActiveDeckTrimDb(trimDb);
      }

      listeningStatsRef.current = parsed.listeningStats;
      listeningStatsDirtyRef.current = false;
      setListeningStats(parsed.listeningStats);
      await saveListeningStats(parsed.listeningStats);

      prefsHydratedWriteSkipRef.current = true;
      await savePlayerPreferences(prefs);

      return {
        playlists: parsed.playlists.length,
        transitions: 0,
        analyses: restoredAnalysesCount,
        liked: nextLikedIds.length,
      };
    },
    []
  );

  const dismissStatusBanner = useCallback(() => {
    setStatusBanner(null);
  }, []);

  const folderName = bridgeFolderName ?? folderHandle?.name ?? null;

  const value = useMemo<PlayerContextValue>(
    () => ({
      tracks,
      tracksById,
      analysesById,
      mixTransitions,
      autoMixEnabled,
      toggleAutoMix,
      autoGainEnabled,
      toggleAutoGain,
      autoGainLevel,
      setAutoGainLevel,
      simpleCrossfadeSec,
      setSimpleCrossfadeSec,
      monoAudioEnabled,
      toggleMonoAudio,
      masterEq,
      setMasterEqEnabled,
      setMasterEqPreset,
      setMasterEqBand,
      resetMasterEq,
      sleepTimerMode,
      sleepTimerRemainingSec,
      setSleepTimerMinutes,
      setSleepTimerEndOfTrack,
      autoplayEnabled,
      toggleAutoplay,
      autoPlaylistsEnabled,
      toggleAutoPlaylists,
      createAutoPlaylist,
      syncAutoPlaylistsNow,
      refreshAutoPlaylist,
      togglePlaylistAutoSync,
      startTrackRadio,
      dailyMixes,
      listeningStats,
      playlistFolders,
      createPlaylistFolder,
      renamePlaylistFolder,
      deletePlaylistFolder,
      movePlaylistToFolder,
      updateTrackHotCues,
      getTrackFile,
      findTransitionForPair,
      saveMixTransitionConfig,
      deleteMixTransitionConfig,
      importMixTransitionsFromJson,
      artistsSummary,
      albumsSummary,
      playlists,
      coverUrls,
      availableTrackIds,
      activeView,
      setActiveView,
      canGoBack,
      canGoForward,
      goBack,
      goForward,
      navigateToArtist,
      navigateToAlbum,
      rightPanelOpen,
      setRightPanelOpen,
      toggleRightPanel,
      rightPanelTab,
      setRightPanelTab,
      openQueuePanel,
      fullscreenOpen,
      setFullscreenOpen,
      lyricsOverlayMode,
      setLyricsOverlayMode,
      stageTab,
      setStageTab,
      stageScrollToArtistTick,
      requestStageScrollToArtist,
      openStageView,
      mixedScopeIds,
      isScopeMixed,
      setScopeMixed,
      toggleScopeMixed,
      activeMixTarget,
      openMixTransitionEditor,
      closeMixTransitionEditor,
      upNextTrackIds,
      manualQueueIds,
      addToQueue,
      playNextInQueue,
      removeFromManualQueue,
      reorderManualQueue,
      clearManualQueue,
      likedTrackIds,
      likedTracksOrdered,
      toggleLikeTrack,
      pinnedPlaylistIds,
      togglePinPlaylist,
      recentlyPlayedIds,
      searchQuery,
      setSearchQuery,
      sortField,
      setSortField,
      sortDirection,
      setSortDirection,
      engineState,
      shuffle,
      repeatMode,
      folderName,
      folderPermission,
      bridgeAvailable,
      bridgeNativePickerAvailable,
      bridgeFolderPath,
      bridgeFolderPaths,
      scanProgress,
      analysisProgress,
      statusBanner,
      dismissStatusBanner,
      linkFolderWithNativePicker,
      addFolderWithNativePicker,
      linkFolderByPath,
      addFolderByPath,
      removeBridgeFolderPath,
      unlinkBridgeFolder,
      rescanBridgeFolder,
      repairLibraryMetadataAndCovers,
      analyzeTracksBatch,
      reanalyzeTrackDsp,
      cancelAnalysisBatch,
      updateTrackAnalysisManual,
      selectFolderWithPicker,
      importFromFileList,
      importCapturedDrop,
      reconnectSavedFolder,
      clearAllMixedScopes,
      userProfile,
      updateUserProfile,
      clearLibrary,
      hiddenTrackIds,
      hideDuplicateTracks,
      restoreHiddenTracks,
      exportFullBackupJson,
      importFullBackupJson,
      uiZoomPercent,
      setUiZoomPercent,
      stepUiZoom,
      resetUiZoom,
      language,
      locale,
      setLanguage,
      t,
      playTrackFromList,
      togglePlayPause,
      playNext,
      playPrevious,
      seek,
      setVolume,
      toggleMute,
      toggleShuffle,
      cycleRepeatMode,
      createPlaylist,
      createPlaylistFromTracks,
      renamePlaylist,
      updatePlaylistDetails,
      deletePlaylist,
      addTrackToPlaylist,
      removeTrackFromPlaylist,
      reorderPlaylistTracks,
      smartReorderPlaylist,
    }),
    [
      activeMixTarget,
      activeView,
      addToQueue,
      addFolderByPath,
      addFolderWithNativePicker,
      addTrackToPlaylist,
      albumsSummary,
      analysesById,
      analysisProgress,
      analyzeTracksBatch,
      artistsSummary,
      autoGainEnabled,
      autoGainLevel,
      autoMixEnabled,
      autoPlaylistsEnabled,
      autoplayEnabled,
      availableTrackIds,
      bridgeAvailable,
      bridgeFolderPath,
      bridgeFolderPaths,
      bridgeNativePickerAvailable,
      canGoBack,
      canGoForward,
      cancelAnalysisBatch,
      clearAllMixedScopes,
      clearLibrary,
      clearManualQueue,
      closeMixTransitionEditor,
      coverUrls,
      createAutoPlaylist,
      createPlaylist,
      createPlaylistFolder,
      createPlaylistFromTracks,
      cycleRepeatMode,
      dailyMixes,
      deleteMixTransitionConfig,
      deletePlaylist,
      deletePlaylistFolder,
      dismissStatusBanner,
      engineState,
      exportFullBackupJson,
      findTransitionForPair,
      folderName,
      folderPermission,
      fullscreenOpen,
      getTrackFile,
      goBack,
      goForward,
      hiddenTrackIds,
      hideDuplicateTracks,
      importCapturedDrop,
      importFromFileList,
      importFullBackupJson,
      importMixTransitionsFromJson,
      isScopeMixed,
      language,
      likedTrackIds,
      likedTracksOrdered,
      linkFolderByPath,
      linkFolderWithNativePicker,
      listeningStats,
      locale,
      lyricsOverlayMode,
      manualQueueIds,
      masterEq,
      mixTransitions,
      mixedScopeIds,
      monoAudioEnabled,
      movePlaylistToFolder,
      navigateToAlbum,
      navigateToArtist,
      openMixTransitionEditor,
      openQueuePanel,
      openStageView,
      pinnedPlaylistIds,
      playNext,
      playNextInQueue,
      playPrevious,
      playTrackFromList,
      playlistFolders,
      playlists,
      reanalyzeTrackDsp,
      recentlyPlayedIds,
      reconnectSavedFolder,
      refreshAutoPlaylist,
      removeFromManualQueue,
      removeTrackFromPlaylist,
      reorderManualQueue,
      reorderPlaylistTracks,
      renamePlaylist,
      renamePlaylistFolder,
      repairLibraryMetadataAndCovers,
      repeatMode,
      requestStageScrollToArtist,
      rescanBridgeFolder,
      resetMasterEq,
      resetUiZoom,
      restoreHiddenTracks,
      rightPanelOpen,
      rightPanelTab,
      saveMixTransitionConfig,
      scanProgress,
      searchQuery,
      seek,
      selectFolderWithPicker,
      setActiveView,
      setAutoGainLevel,
      setFullscreenOpen,
      setLanguage,
      setLyricsOverlayMode,
      setMasterEqBand,
      setMasterEqEnabled,
      setMasterEqPreset,
      setScopeMixed,
      setSimpleCrossfadeSec,
      setSleepTimerEndOfTrack,
      setSleepTimerMinutes,
      setStageTab,
      setUiZoomPercent,
      setVolume,
      shuffle,
      simpleCrossfadeSec,
      sleepTimerMode,
      sleepTimerRemainingSec,
      smartReorderPlaylist,
      sortDirection,
      sortField,
      stageScrollToArtistTick,
      stageTab,
      startTrackRadio,
      statusBanner,
      stepUiZoom,
      syncAutoPlaylistsNow,
      t,
      toggleAutoGain,
      toggleAutoMix,
      toggleAutoPlaylists,
      toggleAutoplay,
      toggleLikeTrack,
      toggleMonoAudio,
      toggleMute,
      togglePinPlaylist,
      togglePlayPause,
      togglePlaylistAutoSync,
      toggleRightPanel,
      toggleScopeMixed,
      toggleShuffle,
      tracks,
      tracksById,
      uiZoomPercent,
      unlinkBridgeFolder,
      upNextTrackIds,
      updatePlaylistDetails,
      updateTrackAnalysisManual,
      updateTrackHotCues,
      updateUserProfile,
      userProfile,
    ]
  );

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
};

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) {
    throw new Error('usePlayer debe usarse dentro de PlayerProvider');
  }
  return ctx;
}
