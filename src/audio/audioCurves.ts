import type {
  AutomationPoint,
  MixBars,
  MixPresetId,
  ResolvedBeatmatchPlan,
  TempoRampMode,
} from './audioTypes';
import type { TrackAnalysis } from '../types/music';

export const MIN_FILTER_HZ = 20;
export const MAX_FILTER_HZ = 20000;

export function makeTransitionId(
  fromTrackId: string,
  toTrackId: string,
  playlistId?: string
): string {
  return playlistId
    ? `${playlistId}:${fromTrackId}->${toTrackId}`
    : `global:${fromTrackId}->${toTrackId}`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function sortCurvePoints(points: AutomationPoint[]): AutomationPoint[] {
  return [...points]
    .map((p) => ({ ...p, u: clamp(p.u, 0, 1) }))
    .sort((a, b) => a.u - b.u);
}

function isSortedNormalized(points: AutomationPoint[]): boolean {
  for (let i = 0; i < points.length; i++) {
    const u = points[i].u;
    if (u < 0 || u > 1) return false;
    if (i > 0 && u < points[i - 1].u) return false;
  }
  return true;
}

function evaluateSortedCurveAt(
  points: AutomationPoint[],
  uInput: number,
  isFrequency = false
): number {
  const u = clamp(uInput, 0, 1);

  if (u <= points[0].u) return points[0].value;
  if (u >= points[points.length - 1].u) return points[points.length - 1].value;

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    if (u >= p0.u && u <= p1.u) {
      const span = p1.u - p0.u;
      if (span <= 1e-6) return p1.value;
      const local = clamp((u - p0.u) / span, 0, 1);
      const interp = p0.interp ?? (isFrequency ? 'exp' : 'linear');

      if (interp === 'step') {
        return local < 1 ? p0.value : p1.value;
      }

      if (interp === 'exp' || isFrequency) {
        if (isFrequency) {
          const v0 = Math.max(MIN_FILTER_HZ, p0.value);
          const v1 = Math.max(MIN_FILTER_HZ, p1.value);
          return v0 * Math.pow(v1 / v0, local);
        }
        if (p0.value > 0 && p1.value > 0) {
          const v0 = Math.max(1e-4, p0.value);
          const v1 = Math.max(1e-4, p1.value);
          return v0 * Math.pow(v1 / v0, local);
        }
        return p0.value + (p1.value - p0.value) * local;
      }

      if (interp === 'equalPower') {
        // Equal-power fade-out (cos) o fade-in (sin) según dirección
        if (p1.value < p0.value) {
          const factor = Math.cos(local * Math.PI * 0.5);
          return p1.value + (p0.value - p1.value) * factor;
        }
        const factor = Math.sin(local * Math.PI * 0.5);
        return p0.value + (p1.value - p0.value) * factor;
      }

      return p0.value + (p1.value - p0.value) * local;
    }
  }

  return points[points.length - 1].value;
}

/**
 * Evalúa analíticamente una curva normalizada en u ∈ [0, 1].
 * Soporta interpolación lineal, exponencial (logarítmica perceptual para filtros),
 * equal-power (coseno/seno) y step.
 */
export function evaluateCurveAt(
  rawPoints: AutomationPoint[],
  uInput: number,
  isFrequency = false
): number {
  if (!rawPoints || rawPoints.length === 0) {
    return isFrequency ? MAX_FILTER_HZ : 1;
  }

  const points = isSortedNormalized(rawPoints) ? rawPoints : sortCurvePoints(rawPoints);
  return evaluateSortedCurveAt(points, uInput, isFrequency);
}

/**
 * Genera un Float32Array listo para AudioParam.setValueCurveAtTime sobre el sub-rango [startU, endU].
 */
export function sampleCurveForAudioParam(
  points: AutomationPoint[],
  startU: number,
  endU: number,
  steps: number,
  minVal: number,
  maxVal: number,
  isFrequency = false
): Float32Array {
  const count = Math.max(2, steps);
  const out = new Float32Array(count);
  const u0 = clamp(startU, 0, 1);
  const u1 = clamp(endU, u0, 1);

  if (!points || points.length === 0) {
    const fallback = clamp(isFrequency ? MAX_FILTER_HZ : 1, minVal, maxVal);
    out.fill(fallback);
    return out;
  }

  const sorted = isSortedNormalized(points) ? points : sortCurvePoints(points);

  for (let i = 0; i < count; i++) {
    const frac = i / (count - 1);
    const u = u0 + (u1 - u0) * frac;
    const val = evaluateSortedCurveAt(sorted, u, isFrequency);
    out[i] = clamp(val, minVal, maxVal);
  }
  return out;
}

/**
 * Resuelve el plan de beatmatching y duración real del solapamiento en segundos de reloj.
 * Incluye verificación de half-time / double-time (0.5x / 2x) y límite ±maxTempoDeltaPct.
 */
export function resolveBeatmatchPlan(
  bpmAInput: number | null | undefined,
  bpmBInput: number | null | undefined,
  bars: MixBars,
  beatSync: boolean,
  tempoRampMode: TempoRampMode,
  maxTempoDeltaPct = 6,
  keyLock = false
): ResolvedBeatmatchPlan {
  const hasValidA =
    typeof bpmAInput === 'number' && Number.isFinite(bpmAInput) && bpmAInput >= 40 && bpmAInput <= 240;
  const hasValidB =
    typeof bpmBInput === 'number' && Number.isFinite(bpmBInput) && bpmBInput >= 40 && bpmBInput <= 240;
  const bpmA = hasValidA ? bpmAInput : 120;
  const bpmB = hasValidB ? bpmBInput : bpmA;

  // Evaluamos 1x, 2x y 0.5x para detectar relaciones half-time / double-time (ej. 70 vs 140 BPM).
  const candidates = [bpmB, bpmB * 2, bpmB * 0.5];
  let effectiveBpmB = bpmB;
  let bestDiff = Infinity;
  for (const c of candidates) {
    const diff = Math.abs(c - bpmA);
    if (diff < bestDiff) {
      bestDiff = diff;
      effectiveBpmB = c;
    }
  }

  const deltaPct = (Math.abs(effectiveBpmB - bpmA) / bpmA) * 100;
  const hasRealBpms = hasValidA && hasValidB;
  const effectiveMaxDelta = keyLock ? Math.max(maxTempoDeltaPct, 16) : maxTempoDeltaPct;
  const withinLimit = deltaPct <= effectiveMaxDelta;
  const beatmatchActive =
    beatSync && hasRealBpms && tempoRampMode !== 'none' && withinLimit;

  const sourceBeatsSecA = bars * (240 / bpmA);
  const sourceBeatsSecB = bars * (240 / effectiveBpmB);

  if (!beatmatchActive) {
    const reason = !beatSync || tempoRampMode === 'none'
      ? 'Beatmatching desactivado'
      : !hasRealBpms
        ? 'Falta analizar BPM de alguna canción'
        : `Diferencia de tempo (${deltaPct.toFixed(1)}%) supera el límite de ±${effectiveMaxDelta}%`;

    return {
      beatmatchActive: false,
      reason,
      bpmA,
      bpmB,
      effectiveBpmB,
      deltaPct: Math.round(deltaPct * 10) / 10,
      mixWallDurSec: sourceBeatsSecA,
      consumedSecA: sourceBeatsSecA,
      consumedSecB: sourceBeatsSecA,
      rateStartA: 1,
      rateEndA: 1,
      rateStartB: 1,
      rateEndB: 1,
      postMixRampSecB: 0,
    };
  }

  if (tempoRampMode === 'coupled') {
    const rateEndA = effectiveBpmB / bpmA;
    const rateStartB = bpmA / effectiveBpmB;
    const avgRateA = (1 + rateEndA) * 0.5;
    // Exactamente N compases de A y N compases de B en phase-lock continuo.
    const mixWallDurSec = sourceBeatsSecA / avgRateA;

    return {
      beatmatchActive: true,
      reason: `Rampa acoplada (${bpmA.toFixed(1)} -> ${effectiveBpmB.toFixed(1)} BPM, ${deltaPct.toFixed(1)}%)`,
      bpmA,
      bpmB,
      effectiveBpmB,
      deltaPct: Math.round(deltaPct * 10) / 10,
      mixWallDurSec,
      consumedSecA: sourceBeatsSecA,
      consumedSecB: sourceBeatsSecB,
      rateStartA: 1,
      rateEndA,
      rateStartB,
      rateEndB: 1,
      postMixRampSecB: 0,
    };
  }

  // Modo 'post-mix': B entra clavado al BPM de A durante el solapamiento y luego hace rampa de 2 compases a 1.0
  const rateStartB = bpmA / effectiveBpmB;
  const postMixRampSecB = Math.abs(rateStartB - 1) > 0.002 ? 2 * (240 / effectiveBpmB) : 0;

  return {
    beatmatchActive: true,
    reason: `Lock al tempo de A + rampa posterior (${deltaPct.toFixed(1)}%)`,
    bpmA,
    bpmB,
    effectiveBpmB,
    deltaPct: Math.round(deltaPct * 10) / 10,
    mixWallDurSec: sourceBeatsSecA,
    consumedSecA: sourceBeatsSecA,
    consumedSecB: sourceBeatsSecB,
    rateStartA: 1,
    rateEndA: 1,
    rateStartB,
    rateEndB: rateStartB,
    postMixRampSecB,
  };
}

/**
 * Integral analítica del desplazamiento en segundos de audio nativo consumido en el tramo [0, u]
 * bajo una rampa lineal de playbackRate de rateStart a rateEnd durante mixWallDurSec.
 */
export function integrateConsumedAudioSec(
  u: number,
  mixWallDurSec: number,
  rateStart: number,
  rateEnd: number
): number {
  const clampedU = clamp(u, 0, 1);
  const dt = clampedU * mixWallDurSec;
  const rateAtU = rateStart + (rateEnd - rateStart) * clampedU;
  return dt * (rateStart + rateAtU) * 0.5;
}

export function rateAtProgress(u: number, rateStart: number, rateEnd: number): number {
  const clampedU = clamp(u, 0, 1);
  return rateStart + (rateEnd - rateStart) * clampedU;
}

/**
 * Cuantiza un instante en segundos al beatgrid (compás de 4 beats o beat individual).
 */
export function quantizeToBeatGrid(
  timeSec: number,
  bpm: number | null | undefined,
  firstBeatOffsetSec: number | null | undefined,
  snapMode: 'bar' | 'beat' | 'free',
  maxDurationSec: number
): number {
  const clamped = clamp(timeSec, 0, Math.max(0, maxDurationSec));
  if (snapMode === 'free' || !bpm || bpm < 40 || bpm > 240) {
    return Math.round(clamped * 1000) / 1000;
  }

  const beatDur = 60 / bpm;
  const step = snapMode === 'bar' ? beatDur * 4 : beatDur;
  const offset = firstBeatOffsetSec ?? 0;
  const k = Math.round((clamped - offset) / step);
  const snapped = offset + k * step;
  return Math.round(clamp(snapped, 0, Math.max(0, maxDurationSec)) * 1000) / 1000;
}

interface SpectralProfile {
  rgb: Uint8Array;
  rgbBins: number;
  vocal: Uint8Array | null;
  durationSec: number;
  refEnergy: number;
}

const OPTIMAL_MIX_CACHE_LIMIT = 1000;
const optimalMixPointCache = new Map<string, { outPointSecA: number; inPointSecB: number }>();

const OPTIMAL_MIX_SAMPLES = 10;
const OPTIMAL_MIX_U = Float64Array.from(
  { length: OPTIMAL_MIX_SAMPLES },
  (_, s) => (s + 0.5) / OPTIMAL_MIX_SAMPLES
);
const OPTIMAL_OVERLAP_WEIGHTS = Float64Array.from(OPTIMAL_MIX_U, (u) => Math.sin(Math.PI * u));
const OPTIMAL_COS_HALF = Float64Array.from(OPTIMAL_MIX_U, (u) => Math.cos(u * Math.PI * 0.5));
const OPTIMAL_SIN_HALF = Float64Array.from(OPTIMAL_MIX_U, (u) => Math.sin(u * Math.PI * 0.5));
const OPTIMAL_VOCAL_WEIGHT_SUM = OPTIMAL_OVERLAP_WEIGHTS.reduce((acc, w) => acc + w, 0);

function buildSpectralProfile(
  analysis: TrackAnalysis | undefined,
  durationSec: number
): SpectralProfile | null {
  const rgb = analysis?.waveformRgbBands;
  if (!rgb || rgb.length < 30 || durationSec <= 0) return null;
  const rgbBins = Math.floor(rgb.length / 3);
  if (rgbBins < 10) return null;

  // Muestreo rápido (~64 bins) para estimar energía de referencia (percentil 75)
  const samplesCount = Math.min(64, rgbBins);
  const energies: number[] = new Array(samplesCount);
  for (let i = 0; i < samplesCount; i++) {
    const b = Math.floor((i * rgbBins) / samplesCount);
    const l = rgb[b * 3] / 255;
    const m = rgb[b * 3 + 1] / 255;
    const h = rgb[b * 3 + 2] / 255;
    energies[i] = 0.42 * l + 0.36 * m + 0.22 * h;
  }
  energies.sort((a, b) => a - b);
  const p75 = energies[Math.floor(samplesCount * 0.75)] || 0.25;

  return {
    rgb,
    rgbBins,
    vocal: analysis?.vocalProfile && analysis.vocalProfile.length >= 16 ? analysis.vocalProfile : null,
    durationSec,
    refEnergy: Math.max(0.08, p75),
  };
}

function sampleSpectralAt(
  profile: SpectralProfile | null,
  timeSec: number
): { energy: number; vocal: number; pL: number; pM: number; pH: number } {
  if (!profile) {
    return { energy: 0.75, vocal: 0.25, pL: 0.34, pM: 0.36, pH: 0.3 };
  }
  const frac = clamp(timeSec / profile.durationSec, 0, 0.9999);
  const idx = Math.min(profile.rgbBins - 1, Math.floor(frac * profile.rgbBins));
  const l = profile.rgb[idx * 3] / 255;
  const m = profile.rgb[idx * 3 + 1] / 255;
  const h = profile.rgb[idx * 3 + 2] / 255;
  const sum = l + m + h + 1e-5;
  const energy = clamp((0.42 * l + 0.36 * m + 0.22 * h) / profile.refEnergy, 0, 1.6);

  let vocal: number;
  if (profile.vocal) {
    const vIdx = Math.min(profile.vocal.length - 1, Math.floor(frac * profile.vocal.length));
    vocal = profile.vocal[vIdx] / 255;
  } else {
    const midDom = clamp((m / sum) * 2.15, 0, 1.25);
    vocal = clamp(m * midDom, 0, 1);
  }

  return {
    energy,
    vocal,
    pL: l / sum,
    pM: m / sum,
    pH: h / sum,
  };
}

function dedupeSortedTimes(values: number[], minGapSec = 0.45): number[] {
  const sorted = values
    .filter((v) => Number.isFinite(v) && v >= 0)
    .sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) {
    if (out.length === 0 || v - out[out.length - 1] >= minGapSec) {
      out.push(v);
    }
  }
  return out;
}

/**
 * Optimiza (outPointSecA, inPointSecB) usando matriz de costo estilo Spotify Mix / ISMIR:
 *   Λ(i, j) = w_v * Λ_vocal + w_L * Λ_loudness + w_T * Λ_timbre + w_S * Λ_estructura
 * Busca sobre pares alineados a compás/frase y cachea el resultado por par de análisis.
 */
export function findOptimalMixPoints(
  durationA: number,
  analysisA: TrackAnalysis | undefined,
  durationB: number,
  analysisB: TrackAnalysis | undefined,
  bars: MixBars
): { outPointSecA: number; inPointSecB: number } | null {
  if (durationA < 22 || durationB < 14) return null;

  const profileA = buildSpectralProfile(analysisA, durationA);
  const profileB = buildSpectralProfile(analysisB, durationB);
  if (!profileA && !profileB) return null;

  const cacheKey = `${analysisA?.trackId ?? 'na'}:${analysisA?.analyzedAt ?? 0}:${Math.round(durationA * 2)}|${analysisB?.trackId ?? 'nb'}:${analysisB?.analyzedAt ?? 0}:${Math.round(durationB * 2)}|${bars}`;
  const cached = optimalMixPointCache.get(cacheKey);
  if (cached) return cached;

  const bpmA = analysisA?.bpm && analysisA.bpm >= 50 && analysisA.bpm <= 220 ? analysisA.bpm : 120;
  const bpmB = analysisB?.bpm && analysisB.bpm >= 50 && analysisB.bpm <= 220 ? analysisB.bpm : bpmA;
  const barSecA = 240 / bpmA;
  const barSecB = 240 / bpmB;
  const offsetA = analysisA?.firstBeatOffsetSec ?? 0;
  const offsetB = analysisB?.firstBeatOffsetSec ?? 0;

  const mixDur = Math.min(bars * barSecA, durationA * 0.42, durationB * 0.42);
  if (mixDur < 1.5) return null;

  const maxOutA = Math.max(0, durationA - Math.max(mixDur, 2.5));
  const minOutA = clamp(
    Math.max(durationA * 0.56, durationA - Math.max(mixDur + 48, 66)),
    0,
    maxOutA
  );

  // Candidatos A cuantizados a compás (máx ~18) + cueOutroSec
  const rawCandsA: number[] = [];
  const totalBarsA = Math.max(1, Math.floor((maxOutA - minOutA) / barSecA));
  const barStrideA = totalBarsA > 18 ? 2 : 1;
  const firstBarIndexA = Math.max(0, Math.ceil((minOutA - offsetA) / barSecA));
  const lastBarIndexA = Math.max(firstBarIndexA, Math.floor((maxOutA - offsetA) / barSecA));
  for (let k = firstBarIndexA; k <= lastBarIndexA; k += barStrideA) {
    const t = offsetA + k * barSecA;
    if (t >= minOutA && t <= maxOutA) {
      rawCandsA.push(Math.round(t * 1000) / 1000);
    }
  }
  if (
    analysisA?.cueOutroSec !== null &&
    analysisA?.cueOutroSec !== undefined &&
    analysisA.cueOutroSec >= minOutA - 4 &&
    analysisA.cueOutroSec <= maxOutA
  ) {
    rawCandsA.push(
      quantizeToBeatGrid(analysisA.cueOutroSec, analysisA.bpm, analysisA.firstBeatOffsetSec, 'bar', maxOutA)
    );
  }
  if (rawCandsA.length === 0) {
    rawCandsA.push(
      quantizeToBeatGrid(Math.max(0, maxOutA - 6), analysisA?.bpm, analysisA?.firstBeatOffsetSec, 'bar', maxOutA)
    );
  }
  const candsA = dedupeSortedTimes(rawCandsA, 0.5);

  // Candidatos B cuantizados a compás (máx ~14) + cueIntroSec + pre-drop (cueDropSec - mixDur)
  const maxInB = clamp(
    Math.min(durationB * 0.36, Math.max(36, mixDur * 2.1), Math.max(0, durationB - mixDur - 6)),
    0,
    Math.max(0, durationB - 6)
  );
  const rawCandsB: number[] = [Math.round(clamp(offsetB, 0, maxInB) * 1000) / 1000];
  const totalBarsB = Math.max(1, Math.floor(maxInB / barSecB));
  const barStrideB = totalBarsB > 12 ? 2 : 1;
  const lastBarIndexB = Math.max(0, Math.floor((maxInB - offsetB) / barSecB));
  for (let k = 0; k <= lastBarIndexB; k += barStrideB) {
    const t = offsetB + k * barSecB;
    if (t >= 0 && t <= maxInB) {
      rawCandsB.push(Math.round(t * 1000) / 1000);
    }
  }
  if (
    analysisB?.cueIntroSec !== null &&
    analysisB?.cueIntroSec !== undefined &&
    analysisB.cueIntroSec >= 0 &&
    analysisB.cueIntroSec <= maxInB
  ) {
    rawCandsB.push(
      quantizeToBeatGrid(analysisB.cueIntroSec, bpmB, analysisB.firstBeatOffsetSec, 'beat', maxInB)
    );
  }
  if (
    analysisB?.cueDropSec !== null &&
    analysisB?.cueDropSec !== undefined &&
    analysisB.cueDropSec > mixDur + 1 &&
    analysisB.cueDropSec - mixDur <= maxInB
  ) {
    rawCandsB.push(
      quantizeToBeatGrid(analysisB.cueDropSec - mixDur, bpmB, analysisB.firstBeatOffsetSec, 'bar', maxInB)
    );
  }
  const candsB = dedupeSortedTimes(rawCandsB, 0.45);

  const SAMPLES = OPTIMAL_MIX_SAMPLES;
  const idealOutA =
    analysisA?.cueOutroSec !== null &&
    analysisA?.cueOutroSec !== undefined &&
    analysisA.cueOutroSec >= minOutA &&
    analysisA.cueOutroSec <= maxOutA
      ? analysisA.cueOutroSec
      : Math.max(minOutA, durationA - mixDur - 8);
  const idealInB =
    analysisB?.cueIntroSec !== null &&
    analysisB?.cueIntroSec !== undefined &&
    analysisB.cueIntroSec <= maxInB
      ? analysisB.cueIntroSec
      : offsetB;

  // Pre-muestrear una sola vez los candidatos de B para evitar recomputar O(candsA * candsB * SAMPLES).
  const preB = candsB.map((inB) => {
    const barIdxB = Math.round((inB - offsetB) / barSecB);
    const phraseBonusB = barIdxB % 4 === 0 ? -0.04 : 0;
    const distIntroB = Math.min(1, Math.abs(inB - idealInB) / Math.max(20, durationB * 0.2));
    const dropAlignBonus =
      analysisB?.cueDropSec !== null &&
      analysisB?.cueDropSec !== undefined &&
      Math.abs(inB + mixDur - analysisB.cueDropSec) <= barSecB * 0.65
        ? -0.14
        : 0;
    const samplesB = new Array<ReturnType<typeof sampleSpectralAt>>(SAMPLES);
    let endEnergyB = 0;
    for (let s = 0; s < SAMPLES; s++) {
      const sample = sampleSpectralAt(profileB, inB + OPTIMAL_MIX_U[s] * mixDur);
      samplesB[s] = sample;
      if (s >= SAMPLES - 3) endEnergyB += sample.energy;
    }
    const endDeadAirB = endEnergyB / 3 < 0.16 ? 0.35 : 0;
    return {
      inB,
      samplesB,
      endDeadAirB,
      structureB: distIntroB * 0.48 + phraseBonusB + dropAlignBonus,
    };
  });

  let bestCost = Infinity;
  let bestOutA = candsA[0];
  let bestInB = candsB[0];

  const sA = new Array<ReturnType<typeof sampleSpectralAt>>(SAMPLES);
  for (let ai = 0; ai < candsA.length; ai++) {
    const outA = candsA[ai];
    const barIdxA = Math.round((outA - offsetA) / barSecA);
    const phraseBonusA = barIdxA % 4 === 0 ? -0.05 : 0;
    const distOutroA = Math.min(1, Math.abs(outA - idealOutA) / Math.max(18, durationA * 0.22));
    // Penalizar salir demasiado temprano antes del 70% de A
    const earlyPenaltyA = outA < durationA * 0.68 ? ((durationA * 0.68 - outA) / (durationA * 0.2)) * 0.35 : 0;
    const structureA = distOutroA * 0.52 + earlyPenaltyA + phraseBonusA;

    // Pre-muestrear ventana A para este candidato
    let tailEnergyA = 0;
    for (let s = 0; s < SAMPLES; s++) {
      const sample = sampleSpectralAt(profileA, outA + OPTIMAL_MIX_U[s] * mixDur);
      sA[s] = sample;
      if (s < 3) tailEnergyA += sample.energy;
    }
    const startDeadAirA = tailEnergyA / 3 < 0.16 ? 0.38 : 0;

    for (let bi = 0; bi < preB.length; bi++) {
      const candB = preB[bi];
      const samplesB = candB.samplesB;

      let vocalClashAcc = 0;
      let loudnessPenaltyAcc = 0;
      let timbreDistAcc = 0;

      for (let s = 0; s < SAMPLES; s++) {
        const a = sA[s];
        const b = samplesB[s];

        // 1. Λ_v: Penalización por choque vocal ponderada por prominencia central sin(πu)
        vocalClashAcc += a.vocal * b.vocal * OPTIMAL_OVERLAP_WEIGHTS[s];

        // 2. Λ_L: Continuidad de energía equal-power (evitar valles silenciosos y picos bruscos)
        const mixEnergy = OPTIMAL_COS_HALF[s] * a.energy + OPTIMAL_SIN_HALF[s] * b.energy;
        const valley = mixEnergy < 0.56 ? (0.56 - mixEnergy) * 1.45 : 0;
        const spike = mixEnergy > 1.38 ? (mixEnergy - 1.38) * 0.8 : 0;
        loudnessPenaltyAcc += valley + spike;

        // 3. Λ_T: Distancia espectral/tímbrica normalizada entre [low, mid, high]
        const dl = a.pL - b.pL;
        const dm = a.pM - b.pM;
        const dh = a.pH - b.pH;
        timbreDistAcc += Math.sqrt(dl * dl + dm * dm + dh * dh) * 0.7071;
      }

      const lambdaVocal = clamp(vocalClashAcc / OPTIMAL_VOCAL_WEIGHT_SUM, 0, 1);
      const lambdaLoudness = clamp(
        loudnessPenaltyAcc / SAMPLES + startDeadAirA + candB.endDeadAirB,
        0,
        1.5
      );
      const lambdaTimbre = clamp(timbreDistAcc / SAMPLES, 0, 1);
      const lambdaStructure = clamp(structureA + candB.structureB, -0.25, 1.5);

      const totalCost =
        0.34 * lambdaVocal +
        0.26 * lambdaLoudness +
        0.20 * lambdaTimbre +
        0.20 * lambdaStructure;

      if (totalCost < bestCost) {
        bestCost = totalCost;
        bestOutA = outA;
        bestInB = candB.inB;
      }
    }
  }

  const result = {
    outPointSecA: Math.round(clamp(bestOutA, 0, maxOutA) * 1000) / 1000,
    inPointSecB: Math.round(clamp(bestInB, 0, maxInB) * 1000) / 1000,
  };

  if (optimalMixPointCache.size >= OPTIMAL_MIX_CACHE_LIMIT) {
    const firstKey = optimalMixPointCache.keys().next().value;
    if (firstKey !== undefined) optimalMixPointCache.delete(firstKey);
  }
  optimalMixPointCache.set(cacheKey, result);
  return result;
}

/**
 * Calcula puntos iniciales sugeridos para outPointSecA e inPointSecB cuantizados a compás,
 * priorizando la matriz de costo espectral/vocal estilo Spotify Mix cuando hay análisis disponible.
 */
export function computeDefaultMixPoints(
  durationA: number,
  analysisA: TrackAnalysis | undefined,
  durationB: number,
  analysisB: TrackAnalysis | undefined,
  bars: MixBars
): { outPointSecA: number; inPointSecB: number } {
  const optimized = findOptimalMixPoints(durationA, analysisA, durationB, analysisB, bars);
  if (optimized) {
    return optimized;
  }

  const bpmA = analysisA?.bpm ?? 120;
  const bpmB = analysisB?.bpm ?? bpmA;
  const mixDurApprox = bars * (240 / bpmA);
  const maxOutA = Math.max(0, durationA - Math.min(mixDurApprox, durationA * 0.5));

  const fallbackOutA = Math.max(0, durationA - mixDurApprox - 8);
  const candidateOutA =
    analysisA?.cueOutroSec !== null &&
    analysisA?.cueOutroSec !== undefined &&
    analysisA.cueOutroSec > 10 &&
    analysisA.cueOutroSec <= maxOutA + 2
      ? analysisA.cueOutroSec
      : fallbackOutA;

  const outPointSecA = quantizeToBeatGrid(
    candidateOutA,
    analysisA?.bpm,
    analysisA?.firstBeatOffsetSec,
    'bar',
    maxOutA
  );

  const rawInB =
    analysisB?.cueIntroSec !== null &&
    analysisB?.cueIntroSec !== undefined &&
    analysisB.cueIntroSec < Math.max(0, durationB - 10)
      ? analysisB.cueIntroSec
      : (analysisB?.firstBeatOffsetSec ?? 0);

  const inPointSecB = quantizeToBeatGrid(
    rawInB,
    bpmB,
    analysisB?.firstBeatOffsetSec,
    'beat',
    Math.max(0, durationB - 5)
  );

  return { outPointSecA, inPointSecB };
}

export interface SmartAutoConfig {
  preset: Exclude<MixPresetId, 'custom'>;
  bars: MixBars;
  beatSync: boolean;
  tempoRampMode: TempoRampMode;
  maxTempoDeltaPct: number;
  keyLock: boolean;
}

/**
 * Selecciona la estrategia completa de transición en modo Auto estilo Spotify Mix:
 * preset, compases (2/4/8/12), beatSync y Key Lock automático cuando hay ajuste notable de tempo.
 */
export function selectSmartAutoConfig(
  analysisA: TrackAnalysis | undefined,
  analysisB: TrackAnalysis | undefined
): SmartAutoConfig {
  const hasBothBpm = Boolean(
    analysisA?.bpm && analysisA.bpm >= 50 && analysisB?.bpm && analysisB.bpm >= 50
  );
  const widePlan = resolveBeatmatchPlan(analysisA?.bpm, analysisB?.bpm, 8, true, 'coupled', 12);
  const deltaPct = hasBothBpm ? Math.abs(widePlan.deltaPct) : 99;
  const harmonic = checkHarmonicCompatibility(analysisA?.camelotCode, analysisB?.camelotCode);
  const lufsDelta =
    typeof analysisA?.loudnessLufs === 'number' && typeof analysisB?.loudnessLufs === 'number'
      ? analysisB.loudnessLufs - analysisA.loudnessLufs
      : 0;

  // Sin análisis de BPM en alguna de las pistas -> crossfade limpio sin estirar tempo
  if (!hasBothBpm) {
    return {
      preset: harmonic.level === 'clash' ? 'echo-out' : 'fade',
      bars: 4,
      beatSync: false,
      tempoRampMode: 'none',
      maxTempoDeltaPct: 6,
      keyLock: false,
    };
  }

  // Salto grande de tempo (> 14%): Slam (corte limpio de 2 compases) o Filter Fade
  if (deltaPct > 14) {
    if (harmonic.level === 'clash' || deltaPct > 22) {
      return {
        preset: 'slam',
        bars: 2,
        beatSync: false,
        tempoRampMode: 'none',
        maxTempoDeltaPct: 6,
        keyLock: false,
      };
    }
    return {
      preset: 'filter-fade',
      bars: 4,
      beatSync: false,
      tempoRampMode: 'none',
      maxTempoDeltaPct: 6,
      keyLock: false,
    };
  }

  // Diferencia moderada de tempo (6%..14%)
  if (deltaPct > 6) {
    if (harmonic.level === 'clash') {
      return {
        preset: 'echo-out',
        bars: 4,
        beatSync: false,
        tempoRampMode: 'none',
        maxTempoDeltaPct: 6,
        keyLock: false,
      };
    }
    if (deltaPct <= 10 && (harmonic.level === 'perfect' || harmonic.level === 'harmonic')) {
      return {
        preset: 'wave',
        bars: 8,
        beatSync: true,
        tempoRampMode: 'coupled',
        maxTempoDeltaPct: 10,
        keyLock: true,
      };
    }
    return {
      preset: 'filter-fade',
      bars: 4,
      beatSync: false,
      tempoRampMode: 'none',
      maxTempoDeltaPct: 6,
      keyLock: false,
    };
  }

  // BPM compatible (<= 6%): beatmatch acoplado + Key Lock automático solo si delta >= 2.2%
  const autoKeyLock = deltaPct >= 2.2;

  if (harmonic.level === 'perfect') {
    if (deltaPct <= 1.8 && Math.abs(lufsDelta) <= 2.5) {
      return {
        preset: 'bass-swap',
        bars: 8,
        beatSync: true,
        tempoRampMode: 'coupled',
        maxTempoDeltaPct: 6,
        keyLock: autoKeyLock,
      };
    }
    if (lufsDelta >= 2.5) {
      return {
        preset: 'rise',
        bars: 8,
        beatSync: true,
        tempoRampMode: 'coupled',
        maxTempoDeltaPct: 6,
        keyLock: autoKeyLock,
      };
    }
    return {
      preset: 'melt',
      bars: 8,
      beatSync: true,
      tempoRampMode: 'coupled',
      maxTempoDeltaPct: 6,
      keyLock: autoKeyLock,
    };
  }

  if (harmonic.level === 'harmonic') {
    return {
      preset: deltaPct <= 2.5 ? 'blend' : 'wave',
      bars: 8,
      beatSync: true,
      tempoRampMode: 'coupled',
      maxTempoDeltaPct: 6,
      keyLock: autoKeyLock,
    };
  }

  if (harmonic.level === 'energy') {
    return {
      preset: 'rise',
      bars: 8,
      beatSync: true,
      tempoRampMode: 'coupled',
      maxTempoDeltaPct: 6,
      keyLock: autoKeyLock,
    };
  }

  if (harmonic.level === 'clash') {
    return {
      preset: 'echo-out',
      bars: 4,
      beatSync: true,
      tempoRampMode: 'coupled',
      maxTempoDeltaPct: 6,
      keyLock: autoKeyLock,
    };
  }

  return {
    preset: 'blend',
    bars: 8,
    beatSync: true,
    tempoRampMode: 'coupled',
    maxTempoDeltaPct: 6,
    keyLock: autoKeyLock,
  };
}

/**
 * Elige el preset recomendado en modo Auto según la compatibilidad armónica Camelot y delta de BPM.
 */
export function selectSmartAutoPreset(
  analysisA: TrackAnalysis | undefined,
  analysisB: TrackAnalysis | undefined
): Exclude<MixPresetId, 'custom'> {
  return selectSmartAutoConfig(analysisA, analysisB).preset;
}

export interface HarmonicMatchInfo {
  level: 'perfect' | 'harmonic' | 'energy' | 'clash' | 'unknown';
  label: string;
}

export function checkHarmonicCompatibility(
  camelotA: string | null | undefined,
  camelotB: string | null | undefined
): HarmonicMatchInfo {
  if (!camelotA || !camelotB) {
    return { level: 'unknown', label: 'Sin analizar tonalidad' };
  }

  const parse = (code: string) => {
    const m = /^(\d{1,2})([AB])$/i.exec(code.trim());
    if (!m) return null;
    const num = parseInt(m[1], 10);
    if (num < 1 || num > 12) return null;
    return { num, letter: m[2].toUpperCase() };
  };

  const a = parse(camelotA);
  const b = parse(camelotB);
  if (!a || !b) return { level: 'unknown', label: 'Tonalidad no estándar' };

  if (a.num === b.num && a.letter === b.letter) {
    return { level: 'perfect', label: `Armonía exacta (${camelotA})` };
  }

  const dist = Math.min(Math.abs(a.num - b.num), 12 - Math.abs(a.num - b.num));
  if (a.letter === b.letter && dist === 1) {
    return { level: 'harmonic', label: `Compatible Camelot (${camelotA} -> ${camelotB})` };
  }
  if (a.num === b.num && a.letter !== b.letter) {
    return { level: 'harmonic', label: `Relativa mayor/menor (${camelotA} -> ${camelotB})` };
  }
  if (a.letter === b.letter && ((b.num - a.num + 12) % 12 === 2 || (b.num - a.num + 12) % 12 === 7)) {
    return { level: 'energy', label: `Salto de energía (${camelotA} -> ${camelotB})` };
  }

  return { level: 'clash', label: `Tonalidad distinta (${camelotA} -> ${camelotB})` };
}
