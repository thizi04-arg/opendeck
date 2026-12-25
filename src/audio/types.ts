export type DeckId = 'A' | 'B';

export type DeckStatus = 'idle' | 'loading' | 'ready' | 'playing' | 'paused' | 'error';

export type FilterMode = 'allpass' | 'lowpass' | 'highpass';

export interface EqSettings {
  lowDb: number;
  midDb: number;
  highDb: number;
}

export interface MixPreviewSnapshot {
  active: boolean;
  playing: boolean;
  relSec: number;
  preRollSec: number;
  mixDurSec: number;
  postRollSec: number;
}

export interface EngineStateSnapshot {
  activeDeck: DeckId;
  status: DeckStatus;
  currentTrackId: string | null;
  preloadedTrackId: string | null;
  duration: number;
  volume: number;
  muted: boolean;
  errorMessage: string | null;
  autoMixInProgress: boolean;
  mixOutPointSec: number | null;
  mixPreview: MixPreviewSnapshot;
}

export interface EngineTimeSnapshot {
  currentTime: number;
  duration: number;
  previewRelSec: number | null;
}

export type EngineStateListener = (snapshot: EngineStateSnapshot) => void;
export type EngineTimeListener = (time: EngineTimeSnapshot) => void;
export type EngineEndedListener = (trackId: string) => void;
export type EngineDecodedListener = (
  trackId: string,
  audioBuffer: AudioBuffer,
  isActiveDeck: boolean
) => void;
export type EngineAutoMixCommitListener = (nextTrackId: string) => void;
