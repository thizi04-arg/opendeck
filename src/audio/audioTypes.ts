export type MixBars = 2 | 4 | 8 | 12 | 16;

export type MixPresetId =
  | 'fade'
  | 'blend'
  | 'bass-swap'
  | 'rise'
  | 'wave'
  | 'melt'
  | 'slam'
  | 'filter-fade'
  | 'echo-out'
  | 'reverb-wash'
  | 'custom';

export type CurveInterpolation = 'linear' | 'exp' | 'equalPower' | 'step';

export type TempoRampMode = 'coupled' | 'post-mix' | 'none';

export type MixFilterType = 'none' | 'lowpass' | 'highpass';

export type MixEffectType = 'none' | 'echo' | 'reverb';

export type EchoBeatDivision = '1/8' | '1/4' | '3/8' | '1/2';

export type VocalIsolationMode = 'off' | 'instrumental' | 'vocal';

export interface AutomationPoint {
  /** Posición normalizada dentro de la transición (0..1) */
  u: number;
  /** Valor del parámetro (volumen 0..1, EQ -24..+6 dB, filtro 20..20000 Hz) */
  value: number;
  interp?: CurveInterpolation;
}

export interface DeckCurves {
  volume: AutomationPoint[];
  eqLowDb: AutomationPoint[];
  eqMidDb: AutomationPoint[];
  eqHighDb: AutomationPoint[];
  filterType: MixFilterType;
  filterFreqHz: AutomationPoint[];
  filterQ: number;
  effectType?: MixEffectType;
  effectWet?: AutomationPoint[];
  effectFeedback?: number;
  effectDivision?: EchoBeatDivision;
  vocalIsolation?: VocalIsolationMode;
}

export interface MixTimingConfig {
  /** Segundo en Track A donde empieza el solapamiento */
  outPointSecA: number;
  /** Segundo en Track B donde arranca el solapamiento */
  inPointSecB: number;
  beatSync: boolean;
  tempoRampMode: TempoRampMode;
  maxTempoDeltaPct: number;
  keyLock?: boolean;
  keyShiftA?: number;
  keyShiftB?: number;
}

export interface MixTransitionConfig {
  schemaVersion: 1;
  transitionId: string;
  playlistId?: string;
  fromTrackId: string;
  toTrackId: string;
  preset: MixPresetId;
  bars: MixBars;
  timing: MixTimingConfig;
  curves: {
    deckA: DeckCurves;
    deckB: DeckCurves;
  };
  updatedAt: number;
}

export interface MixExportBundle {
  schemaVersion: 1;
  app: 'DeckMix';
  exportedAt: number;
  transitions: MixTransitionConfig[];
}

export interface ResolvedBeatmatchPlan {
  beatmatchActive: boolean;
  reason: string;
  bpmA: number;
  bpmB: number;
  effectiveBpmB: number;
  deltaPct: number;
  mixWallDurSec: number;
  consumedSecA: number;
  consumedSecB: number;
  rateStartA: number;
  rateEndA: number;
  rateStartB: number;
  rateEndB: number;
  postMixRampSecB: number;
}
