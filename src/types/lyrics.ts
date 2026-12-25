export interface LyricLine {
  timeSec: number;
  text: string;
}

export type LyricsSource = 'local-lrc' | 'lrclib' | 'none';

export type LyricsMode = 'synced' | 'plain' | 'instrumental' | 'not_found';

export interface LyricCandidate {
  id: number;
  trackName: string;
  artistName: string;
  albumName: string;
  durationSec: number;
  durationDeltaSec: number;
  durationMatched: boolean;
  versionMatched: boolean;
  instrumental: boolean;
  hasSynced: boolean;
  hasPlain: boolean;
  syncedLyrics: string | null;
  plainLyrics: string | null;
  score: number;
}

export interface TrackLyricsRecord {
  trackId: string;
  mode: LyricsMode;
  source: LyricsSource;
  syncedLines: LyricLine[];
  plainLyrics: string | null;
  matchedTitle: string | null;
  matchedArtist: string | null;
  matchedAlbum: string | null;
  matchedDurationSec: number | null;
  trackDurationSec: number;
  durationDeltaSec: number | null;
  offsetSec: number;
  mismatchReason?: string | null;
  lrclibId?: number | null;
  fetchedAt: number;
}
