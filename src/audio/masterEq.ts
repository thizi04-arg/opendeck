import { getActiveLanguage, tActive, translate, type LanguageCode, type TranslationKey } from '../i18n';
import { clamp } from '../utils/math';
import type { TrackAnalysis } from '../types/music';

export type AutoGainLevel = 'loud' | 'normal' | 'quiet';

export const AUTO_GAIN_TARGET_LUFS: Record<AutoGainLevel, number> = {
  loud: -11,
  normal: -14,
  quiet: -18,
};

export const AUTO_GAIN_LEVEL_LABELS: Record<AutoGainLevel, string> = {
  loud: 'Alto (-11 LUFS)',
  normal: 'Normal (-14 LUFS)',
  quiet: 'Suave (-18 LUFS)',
};

const AUTO_GAIN_LEVEL_LABELS_EN: Record<AutoGainLevel, string> = {
  loud: 'Loud (-11 LUFS)',
  normal: 'Normal (-14 LUFS)',
  quiet: 'Quiet (-18 LUFS)',
};

export function getAutoGainLevelLabel(level: AutoGainLevel, lang?: LanguageCode): string {
  const resolved = lang ?? getActiveLanguage();
  return resolved === 'en' ? AUTO_GAIN_LEVEL_LABELS_EN[level] : AUTO_GAIN_LEVEL_LABELS[level];
}

export function computeEffectiveAutoGainDb(
  analysis: TrackAnalysis | undefined,
  enabled: boolean,
  level: AutoGainLevel
): number {
  if (!enabled) return 0;
  const targetLufs = AUTO_GAIN_TARGET_LUFS[level];
  if (typeof analysis?.loudnessLufs === 'number' && Number.isFinite(analysis.loudnessLufs)) {
    return clamp(targetLufs - analysis.loudnessLufs, -10, 8);
  }
  const baseDb = analysis?.autoGainDb ?? 0;
  const offset = targetLufs - -14;
  return clamp(baseDb + offset, -10, 8);
}

export type MasterEqPresetId =
  | 'flat'
  | 'bass-booster'
  | 'electronic'
  | 'pop'
  | 'rock'
  | 'vocal'
  | 'acoustic'
  | 'custom';

export type MasterEqBands = [number, number, number, number, number, number];

export interface MasterEqConfig {
  enabled: boolean;
  preset: MasterEqPresetId;
  bands: MasterEqBands;
}

export const MASTER_EQ_FREQUENCIES: readonly [number, number, number, number, number, number] = [
  60, 150, 400, 1000, 2400, 15000,
];

export const MASTER_EQ_LABELS: readonly [string, string, string, string, string, string] = [
  '60 Hz',
  '150 Hz',
  '400 Hz',
  '1 kHz',
  '2.4 kHz',
  '15 kHz',
];

export const MASTER_EQ_PRESETS: Array<{
  id: Exclude<MasterEqPresetId, 'custom'>;
  name: string;
  bands: MasterEqBands;
}> = [
  { id: 'flat', name: 'Plano', bands: [0, 0, 0, 0, 0, 0] },
  { id: 'bass-booster', name: 'Bass Booster', bands: [5.5, 4, 1.5, 0, 0, 0.5] },
  { id: 'electronic', name: 'Electrónica', bands: [4.5, 3, -1, 1.5, 3.5, 4.5] },
  { id: 'pop', name: 'Pop', bands: [-1, 2, 3.5, 2.5, 1, -1] },
  { id: 'rock', name: 'Rock', bands: [4, 2, -1.5, 1, 3, 4] },
  { id: 'vocal', name: 'Vocal', bands: [-2.5, -1, 2.5, 4.5, 3, 0] },
  { id: 'acoustic', name: 'Acústico', bands: [2, 1.5, 1, 1.5, 2.5, 2] },
];

const MASTER_EQ_PRESET_KEYS: Record<MasterEqPresetId, TranslationKey> = {
  flat: 'modals.masterEq.preset.flat',
  'bass-booster': 'modals.masterEq.preset.bassBooster',
  electronic: 'modals.masterEq.preset.electronic',
  pop: 'modals.masterEq.preset.pop',
  rock: 'modals.masterEq.preset.rock',
  vocal: 'modals.masterEq.preset.vocal',
  acoustic: 'modals.masterEq.preset.acoustic',
  custom: 'modals.masterEq.preset.custom',
};

export function getMasterEqPresetName(presetId: MasterEqPresetId, lang?: LanguageCode): string {
  const key = MASTER_EQ_PRESET_KEYS[presetId];
  return lang ? translate(lang, key) : tActive(key);
}

export const DEFAULT_MASTER_EQ: MasterEqConfig = {
  enabled: false,
  preset: 'flat',
  bands: [0, 0, 0, 0, 0, 0],
};

export const DEFAULT_SIMPLE_CROSSFADE_SEC = 2;

const VALID_MASTER_EQ_PRESET_IDS = new Set<string>([
  'flat',
  'bass-booster',
  'electronic',
  'pop',
  'rock',
  'vocal',
  'acoustic',
  'custom',
]);

export function sanitizeMasterEqConfig(raw: unknown): MasterEqConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_MASTER_EQ, bands: [...DEFAULT_MASTER_EQ.bands] };
  const rec = raw as Record<string, unknown>;
  const enabled = Boolean(rec.enabled);
  const preset: MasterEqPresetId =
    typeof rec.preset === 'string' && VALID_MASTER_EQ_PRESET_IDS.has(rec.preset)
      ? (rec.preset as MasterEqPresetId)
      : 'flat';

  const rawBands = Array.isArray(rec.bands) ? rec.bands : DEFAULT_MASTER_EQ.bands;
  const bands: MasterEqBands = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 6; i++) {
    const val = Number(rawBands[i]);
    bands[i] = Number.isFinite(val) ? Math.round(clamp(val, -12, 12) * 2) / 2 : 0;
  }

  return { enabled, preset, bands };
}
