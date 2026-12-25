export type RepeatMode = 'off' | 'all' | 'one';

export type SortField = 'title' | 'artist' | 'album' | 'duration' | 'trackNumber' | 'bpm' | 'key';
export type SortDirection = 'asc' | 'desc';

export type AnalysisSource = 'tag' | 'dsp' | 'manual';

export const CURRENT_ANALYSIS_VERSION = 2;

export interface HotCuePoint {
  index: number;
  timeSec: number;
  label: string;
}

export interface TrackAnalysis {
  trackId: string;
  analysisVersion: number;
  bpm: number | null;
  bpmConfidence: number | null;
  firstBeatOffsetSec: number | null;
  bpmSource: AnalysisSource | null;
  keyName: string | null;
  camelotCode: string | null;
  keyConfidence: number | null;
  keySource: AnalysisSource | null;
  waveformPeaks: Uint8Array | null;
  waveformRgbBands?: Uint8Array | null;
  vocalProfile?: Uint8Array | null;
  loudnessLufs?: number | null;
  autoGainDb?: number | null;
  cueIntroSec?: number | null;
  cueDropSec?: number | null;
  cueOutroSec?: number | null;
  hotCues?: HotCuePoint[];
  durationSec: number;
  analyzedAt: number;
}

export interface AnalysisProgress {
  analyzing: boolean;
  currentTrackId: string | null;
  currentTitle: string;
  activeTrackIds?: string[];
  activeCount?: number;
  completed: number;
  total: number;
}

export interface UserProfile {
  displayName: string;
  avatarLetter: string;
  avatarBgColor: string;
  avatarTextColor: 'dark' | 'light';
  avatarImageDataUrl: string | null;
}

export const DEFAULT_USER_PROFILE: UserProfile = {
  displayName: 'Usuario',
  avatarLetter: 'U',
  avatarBgColor: '#f472b6',
  avatarTextColor: 'dark',
  avatarImageDataUrl: null,
};

export type ActiveView =
  | { kind: 'home' }
  | { kind: 'library' }
  | { kind: 'search' }
  | { kind: 'liked' }
  | { kind: 'profile' }
  | { kind: 'settings' }
  | { kind: 'dailyMix'; mixId: string }
  | { kind: 'artists'; selectedArtist?: string }
  | { kind: 'albums'; selectedAlbumKey?: string }
  | { kind: 'playlist'; playlistId: string };

export type FolderPermissionState = 'none' | 'granted' | 'prompt' | 'denied';

export interface TrackRecord {
  id: string;
  title: string;
  artist: string;
  album: string;
  albumArtist?: string;
  genre?: string;
  trackNumber?: number;
  discNumber?: number;
  duration: number;
  format: string;
  fileName: string;
  relativePath: string;
  fileSize: number;
  lastModified: number;
  hasCover: boolean;
  addedAt: number;
}

export interface ArtistSummary {
  name: string;
  trackCount: number;
  albumCount: number;
  coverTrackId?: string;
}

export interface AlbumSummary {
  key: string;
  album: string;
  artist: string;
  trackCount: number;
  coverTrackId?: string;
}

export interface PlaylistFolder {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

export type AutoPlaylistMode =
  | 'top-played'
  | 'monthly-top'
  | 'recent-vibe'
  | 'recently-played';

export interface AutoPlaylistRule {
  mode: AutoPlaylistMode;
  autoSync: boolean;
  maxTracks: number;
  minPlays: number;
  lastSyncedAt?: number;
}

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  coverImageDataUrl?: string | null;
  folderId?: string | null;
  autoRule?: AutoPlaylistRule;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface TrackPlayStat {
  playCount: number;
  listenedSec: number;
  lastPlayedAt: number;
  monthlyPlays?: Record<string, number>;
}

export interface ListeningStatsRecord {
  totalListenedSec: number;
  totalPlays: number;
  tracks: Record<string, TrackPlayStat>;
}

export const DEFAULT_LISTENING_STATS: ListeningStatsRecord = {
  totalListenedSec: 0,
  totalPlays: 0,
  tracks: {},
};

export interface DailyMixDefinition {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  accentColor: string;
  trackIds: string[];
}

export interface RecommendedTrackSuggestion {
  track: TrackRecord;
  reason: string;
  score: number;
}

export interface ScanProgress {
  scanning: boolean;
  processed: number;
  total: number;
  currentFile: string;
}
