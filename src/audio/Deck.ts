import {
  clamp,
  evaluateCurveAt,
  MIN_FILTER_HZ,
  sampleCurveForAudioParam,
} from './audioCurves';
import type {
  AutomationPoint,
  DeckCurves,
  EchoBeatDivision,
  VocalIsolationMode,
} from './audioTypes';
import { readAudioSourceBuffer, type AudioSource } from '../utils/audioSource';
import type { DeckId, DeckStatus, EqSettings, FilterMode } from './types';

const WORKLET_LOAD_CACHE = new WeakMap<AudioContext, Promise<boolean>>();

function ensurePitchWorkletRegistered(ctx: AudioContext): Promise<boolean> {
  const existing = WORKLET_LOAD_CACHE.get(ctx);
  if (existing) return existing;

  if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') {
    const failed = Promise.resolve(false);
    WORKLET_LOAD_CACHE.set(ctx, failed);
    return failed;
  }

  const p = ctx.audioWorklet
    .addModule('/worklets/pitchShifterProcessor.js')
    .then(() => true)
    .catch(() => false);
  WORKLET_LOAD_CACHE.set(ctx, p);
  return p;
}

const REVERB_IMPULSE_CACHE = new WeakMap<AudioContext, AudioBuffer>();

function getOrCreateReverbImpulse(ctx: AudioContext): AudioBuffer {
  const cached = REVERB_IMPULSE_CACHE.get(ctx);
  if (cached) return cached;

  // 1.35s logra una cola cálida de club con ~40% menos costo FFT que 2.2s.
  const durationSec = 1.35;
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const channelData = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const env = Math.pow(1 - t, 2.8);
      const white = Math.random() * 2 - 1;
      lp = lp * 0.55 + white * 0.45;
      channelData[i] = lp * env * 0.48;
    }
  }

  REVERB_IMPULSE_CACHE.set(ctx, impulse);
  return impulse;
}

function resolveEchoBeatMultiplier(division?: EchoBeatDivision): number {
  switch (division) {
    case '1/8':
      return 0.25;
    case '1/4':
      return 0.5;
    case '3/8':
      return 0.75;
    case '1/2':
      return 1.0;
    default:
      return 0.75;
  }
}

function isFlatArray(arr: Float32Array, eps: number): boolean {
  const first = arr[0];
  for (let i = 1; i < arr.length; i++) {
    if (Math.abs(arr[i] - first) > eps) return false;
  }
  return true;
}

/**
 * Programa un parámetro de BiquadFilterNode evitando setValueCurveAtTime innecesarios
 * (en Chromium, setValueCurveAtTime sobre BiquadFilter recalcula coeficientes por muestra
 * incluso cuando la curva es plana).
 */
function scheduleBiquadAutomation(
  param: AudioParam,
  points: AutomationPoint[],
  startU: number,
  safeStart: number,
  safeDur: number,
  minVal: number,
  maxVal: number,
  isFreq: boolean
): void {
  const samples = 20;
  const curve = sampleCurveForAudioParam(points, startU, 1, samples, minVal, maxVal, isFreq);
  const eps = isFreq ? Math.max(1, curve[0] * 0.005) : 0.05;

  if (isFlatArray(curve, eps)) {
    param.setValueAtTime(curve[0], safeStart);
    return;
  }

  param.setValueAtTime(curve[0], safeStart);
  const segCount = curve.length - 1;
  for (let i = 1; i <= segCount; i++) {
    const t = safeStart + (safeDur * i) / segCount;
    const v = curve[i];
    if (isFreq) {
      param.exponentialRampToValueAtTime(Math.max(MIN_FILTER_HZ, v), t);
    } else {
      param.linearRampToValueAtTime(v, t);
    }
  }
}

function cancelParamAutomation(param: AudioParam, atTime: number, wipeAll = false): void {
  if (wipeAll) {
    param.cancelScheduledValues(0);
    return;
  }
  if (typeof param.cancelAndHoldAtTime === 'function') {
    try {
      param.cancelAndHoldAtTime(atTime);
      return;
    } catch {
      // Fallback estándar si el parámetro no soporta cancelAndHoldAtTime en este estado.
    }
  }
  param.cancelScheduledValues(atTime);
}

function scheduleGainAutomation(
  param: AudioParam,
  points: AutomationPoint[],
  startU: number,
  safeStart: number,
  safeDur: number
): void {
  const curve = sampleCurveForAudioParam(points, startU, 1, 32, 0, 1, false);
  if (isFlatArray(curve, 0.002)) {
    param.setValueAtTime(curve[0], safeStart);
    return;
  }
  param.setValueCurveAtTime(curve, safeStart, safeDur);
}

const MICRO_FADE_CURVE_STEPS = 8;

function scheduleSmoothFadeIn(param: AudioParam, startCtx: number, durationSec: number): void {
  cancelParamAutomation(param, startCtx, false);
  if (durationSec <= 0.002) {
    param.setValueAtTime(1, startCtx);
    return;
  }
  param.setValueAtTime(0, startCtx);
  for (let i = 1; i <= MICRO_FADE_CURVE_STEPS; i++) {
    const u = i / MICRO_FADE_CURVE_STEPS;
    const t = startCtx + durationSec * u;
    const v = i === MICRO_FADE_CURVE_STEPS ? 1 : Math.sin(u * Math.PI * 0.5);
    param.linearRampToValueAtTime(v, t);
  }
}

function scheduleSmoothFadeOut(
  param: AudioParam,
  startCtx: number,
  durationSec: number,
  fromValue: number
): void {
  const startVal = clamp(fromValue, 0, 1);
  cancelParamAutomation(param, startCtx, false);
  param.setValueAtTime(startVal, startCtx);
  if (durationSec <= 0.002 || startVal <= 0.0001) {
    param.setValueAtTime(0, startCtx);
    return;
  }
  for (let i = 1; i <= MICRO_FADE_CURVE_STEPS; i++) {
    const u = i / MICRO_FADE_CURVE_STEPS;
    const t = startCtx + durationSec * u;
    const v = i === MICRO_FADE_CURVE_STEPS ? 0 : startVal * Math.pow(1 - u, 1.8);
    param.linearRampToValueAtTime(v, t);
  }
}

interface DeckCallbacks {
  onStatusChange: (deckId: DeckId, status: DeckStatus) => void;
  onEnded: (deckId: DeckId, trackId: string) => void;
  onError: (deckId: DeckId, message: string) => void;
  onDecoded?: (deckId: DeckId, trackId: string, audioBuffer: AudioBuffer) => void;
}

export interface RateSegment {
  startCtx: number;
  endCtx: number;
  rateStart: number;
  rateEnd: number;
}

export interface ScheduledPlayOptions {
  startCtxTime: number;
  offsetSec: number;
  initialRate?: number;
  rateSegments?: RateSegment[];
  tailRate?: number;
  stopAtCtxTime?: number;
  fadeInSec?: number;
}

export interface DeckPlayOptions {
  fadeInSec?: number;
  startDelaySec?: number;
  duckExistingFades?: boolean;
}

interface FadingSourceEntry {
  source: AudioBufferSourceNode;
  gain: GainNode;
  fadeStartCtx: number;
  fadeDurSec: number;
  fadeFrom: number;
  cleanupTimerId: number | null;
  cleaned: boolean;
}

interface MidSideSubgraph {
  dryGain: GainNode;
  wetGain: GainNode;
  splitter: ChannelSplitterNode;
  merger: ChannelMergerNode;
  midSumL: GainNode;
  midSumR: GainNode;
  sideSumL: GainNode;
  sideSumR: GainNode;
  midHp: BiquadFilterNode;
  midNotchLow: BiquadFilterNode;
  midNotchHigh: BiquadFilterNode;
  midOutGain: GainNode;
  sideOutGain: GainNode;
  sideInvGain: GainNode;
}

interface EchoSubgraph {
  send: GainNode;
  delay: DelayNode;
  hp: BiquadFilterNode;
  feedback: GainNode;
  out: GainNode;
}

interface ReverbSubgraph {
  send: GainNode;
  convolver: ConvolverNode;
  out: GainNode;
}

/**
 * Representa un deck independiente dentro del grafo Web Audio API.
 * Cadena liviana por defecto (6 nodos C++ SIMD):
 * AudioBufferSourceNode -> inputGain -> eqLow -> eqMid -> eqHigh -> filter -> deckGain -> destination
 *
 * Las etapas pesadas (AudioWorklet de Key Lock, matriz Mid/Side de 14 nodos,
 * loop de feedback Echo y ConvolverNode FFT de Reverb) se crean y conectan
 * únicamente bajo demanda cuando la transición las usa, manteniendo ~0% CPU ocioso.
 */
export class Deck {
  public readonly id: DeckId;
  private readonly ctx: AudioContext;
  private readonly destination: AudioNode;
  private readonly callbacks: DeckCallbacks;

  private readonly inputGain: GainNode;
  private pitchShifterNode: AudioWorkletNode | null = null;
  private pitchShifterConnected = false;
  private pitchShifterPromise: Promise<boolean> | null = null;

  private readonly eqLow: BiquadFilterNode;
  private readonly eqMid: BiquadFilterNode;
  private readonly eqHigh: BiquadFilterNode;

  private midSide: MidSideSubgraph | null = null;
  private midSideConnected = false;

  private readonly filter: BiquadFilterNode;
  private readonly deckGain: GainNode;

  private echoFx: EchoSubgraph | null = null;
  private echoConnected = false;
  private reverbFx: ReverbSubgraph | null = null;
  private reverbConnected = false;

  private sourceNode: AudioBufferSourceNode | null = null;
  private sourceGain: GainNode | null = null;
  private sourceFadeInStartCtx = 0;
  private sourceFadeInDurSec = 0;
  private readonly fadingSources = new Set<FadingSourceEntry>();
  private inputTrimDb = 0;
  private pendingResetAfterFade = false;
  private needsProcessingResetOnPlay = false;
  private decodedNotifyTimerId: number | null = null;
  private postTransitionCleanupTimerId: number | null = null;
  private pitchCleanupTimerId: number | null = null;

  private audioBuffer: AudioBuffer | null = null;
  private trackId: string | null = null;
  private status: DeckStatus = 'idle';

  private playStartCtxTime = 0;
  private playStartOffsetSec = 0;
  private pauseOffset = 0;
  private rateSegments: RateSegment[] = [];
  private baseRate = 1;
  private tailRate = 1;
  private loadToken = 0;

  constructor(id: DeckId, ctx: AudioContext, destination: AudioNode, callbacks: DeckCallbacks) {
    this.id = id;
    this.ctx = ctx;
    this.destination = destination;
    this.callbacks = callbacks;

    this.inputGain = ctx.createGain();
    this.inputGain.gain.value = 1;

    this.eqLow = ctx.createBiquadFilter();
    this.eqLow.type = 'lowshelf';
    this.eqLow.frequency.value = 250;
    this.eqLow.gain.value = 0;

    this.eqMid = ctx.createBiquadFilter();
    this.eqMid.type = 'peaking';
    this.eqMid.frequency.value = 1000;
    this.eqMid.Q.value = 0.85;
    this.eqMid.gain.value = 0;

    this.eqHigh = ctx.createBiquadFilter();
    this.eqHigh.type = 'highshelf';
    this.eqHigh.frequency.value = 3800;
    this.eqHigh.gain.value = 0;

    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = this.getSafeMaxFilterHz();
    this.filter.Q.value = 0.707;

    this.deckGain = ctx.createGain();
    this.deckGain.gain.value = 1;

    // Conexión directa ultraliviana sin FX, sin Mid/Side ni AudioWorklet conectados en reposo.
    this.inputGain.connect(this.eqLow);
    this.eqLow.connect(this.eqMid);
    this.eqMid.connect(this.eqHigh);
    this.eqHigh.connect(this.filter);
    this.filter.connect(this.deckGain);
    this.deckGain.connect(destination);
  }

  public ensurePitchShifterReady(): Promise<boolean> {
    if (this.pitchShifterNode) return Promise.resolve(true);
    if (this.pitchShifterPromise) return this.pitchShifterPromise;

    this.pitchShifterPromise = ensurePitchWorkletRegistered(this.ctx).then((ok) => {
      if (!ok) {
        this.pitchShifterPromise = null;
        return false;
      }
      if (this.pitchShifterNode) return true;
      try {
        this.pitchShifterNode = new AudioWorkletNode(this.ctx, 'deckmix-pitch-shifter', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
        return true;
      } catch {
        this.pitchShifterPromise = null;
        return false;
      }
    });

    return this.pitchShifterPromise;
  }

  private clearDecodedNotifyTimer(): void {
    if (this.decodedNotifyTimerId !== null) {
      window.clearTimeout(this.decodedNotifyTimerId);
      this.decodedNotifyTimerId = null;
    }
  }

  private clearPostTransitionCleanupTimer(): void {
    if (this.postTransitionCleanupTimerId !== null) {
      window.clearTimeout(this.postTransitionCleanupTimerId);
      this.postTransitionCleanupTimerId = null;
    }
  }

  private clearPitchCleanupTimer(): void {
    if (this.pitchCleanupTimerId !== null) {
      window.clearTimeout(this.pitchCleanupTimerId);
      this.pitchCleanupTimerId = null;
    }
  }

  private setPitchShifterEngaged(engage: boolean): void {
    if (engage) {
      if (!this.pitchShifterNode || this.pitchShifterConnected) return;
      try {
        this.inputGain.disconnect();
      } catch {
        // Sin conexiones previas.
      }
      this.inputGain.connect(this.pitchShifterNode);
      this.pitchShifterNode.connect(this.eqLow);
      this.pitchShifterConnected = true;
    } else {
      if (!this.pitchShifterConnected) return;
      try {
        this.inputGain.disconnect();
      } catch {
        // Ignorar.
      }
      try {
        this.pitchShifterNode?.disconnect();
      } catch {
        // Ignorar.
      }
      this.inputGain.connect(this.eqLow);
      this.pitchShifterConnected = false;
    }
  }

  private ensureMidSideCreated(): MidSideSubgraph {
    if (this.midSide) return this.midSide;
    const ctx = this.ctx;

    const dryGain = ctx.createGain();
    dryGain.gain.value = 1;
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0;

    const splitter = ctx.createChannelSplitter(2);
    const merger = ctx.createChannelMerger(2);

    const midSumL = ctx.createGain();
    midSumL.gain.value = 0.5;
    const midSumR = ctx.createGain();
    midSumR.gain.value = 0.5;

    const sideSumL = ctx.createGain();
    sideSumL.gain.value = 0.5;
    const sideSumR = ctx.createGain();
    sideSumR.gain.value = -0.5;

    const midHp = ctx.createBiquadFilter();
    midHp.type = 'highpass';
    midHp.frequency.value = 20;
    midHp.Q.value = 0.707;

    const midNotchLow = ctx.createBiquadFilter();
    midNotchLow.type = 'peaking';
    midNotchLow.frequency.value = 950;
    midNotchLow.Q.value = 0.9;
    midNotchLow.gain.value = 0;

    const midNotchHigh = ctx.createBiquadFilter();
    midNotchHigh.type = 'peaking';
    midNotchHigh.frequency.value = 2400;
    midNotchHigh.Q.value = 1.0;
    midNotchHigh.gain.value = 0;

    const midOutGain = ctx.createGain();
    midOutGain.gain.value = 1;
    const sideOutGain = ctx.createGain();
    sideOutGain.gain.value = 1;
    const sideInvGain = ctx.createGain();
    sideInvGain.gain.value = -1;

    splitter.connect(midSumL, 0);
    splitter.connect(midSumR, 1);
    midSumL.connect(midHp);
    midSumR.connect(midHp);
    midHp.connect(midNotchLow);
    midNotchLow.connect(midNotchHigh);
    midNotchHigh.connect(midOutGain);
    midOutGain.connect(merger, 0, 0);
    midOutGain.connect(merger, 0, 1);

    splitter.connect(sideSumL, 0);
    splitter.connect(sideSumR, 1);
    sideSumL.connect(sideOutGain);
    sideSumR.connect(sideOutGain);
    sideOutGain.connect(merger, 0, 0);
    sideOutGain.connect(sideInvGain);
    sideInvGain.connect(merger, 0, 1);

    merger.connect(wetGain);

    this.midSide = {
      dryGain,
      wetGain,
      splitter,
      merger,
      midSumL,
      midSumR,
      sideSumL,
      sideSumR,
      midHp,
      midNotchLow,
      midNotchHigh,
      midOutGain,
      sideOutGain,
      sideInvGain,
    };
    return this.midSide;
  }

  private setMidSideEngaged(engage: boolean): void {
    if (engage) {
      const ms = this.ensureMidSideCreated();
      if (this.midSideConnected) return;
      try {
        this.eqHigh.disconnect();
      } catch {
        // Ignorar.
      }
      this.eqHigh.connect(ms.dryGain);
      ms.dryGain.connect(this.filter);
      this.eqHigh.connect(ms.splitter);
      ms.wetGain.connect(this.filter);
      this.midSideConnected = true;
    } else {
      if (!this.midSideConnected) return;
      try {
        this.eqHigh.disconnect();
      } catch {
        // Ignorar.
      }
      try {
        this.midSide?.dryGain.disconnect();
        this.midSide?.wetGain.disconnect();
      } catch {
        // Ignorar.
      }
      this.eqHigh.connect(this.filter);
      this.midSideConnected = false;
    }
  }

  private ensureEchoCreated(): EchoSubgraph {
    if (this.echoFx) return this.echoFx;
    const ctx = this.ctx;
    const send = ctx.createGain();
    send.gain.value = 0;
    const delay = ctx.createDelay(2.0);
    delay.delayTime.value = 0.375;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 190;
    hp.Q.value = 0.707;
    const feedback = ctx.createGain();
    feedback.gain.value = 0;
    const out = ctx.createGain();
    out.gain.value = 0;

    send.connect(delay);
    delay.connect(hp);
    hp.connect(feedback);
    feedback.connect(delay);
    hp.connect(out);

    this.echoFx = { send, delay, hp, feedback, out };
    return this.echoFx;
  }

  private setEchoEngaged(engage: boolean): void {
    if (engage) {
      const fx = this.ensureEchoCreated();
      if (this.echoConnected) return;
      this.filter.connect(fx.send);
      fx.out.connect(this.destination);
      this.echoConnected = true;
    } else {
      if (!this.echoConnected || !this.echoFx) return;
      try {
        this.filter.disconnect(this.echoFx.send);
      } catch {
        // Ignorar.
      }
      try {
        this.echoFx.out.disconnect();
      } catch {
        // Ignorar.
      }
      this.echoConnected = false;
    }
  }

  private ensureReverbCreated(): ReverbSubgraph {
    if (this.reverbFx) return this.reverbFx;
    const ctx = this.ctx;
    const send = ctx.createGain();
    send.gain.value = 0;
    const convolver = ctx.createConvolver();
    convolver.buffer = getOrCreateReverbImpulse(ctx);
    const out = ctx.createGain();
    out.gain.value = 0;

    send.connect(convolver);
    convolver.connect(out);

    this.reverbFx = { send, convolver, out };
    return this.reverbFx;
  }

  private setReverbEngaged(engage: boolean): void {
    if (engage) {
      const fx = this.ensureReverbCreated();
      if (this.reverbConnected) return;
      this.filter.connect(fx.send);
      fx.out.connect(this.destination);
      this.reverbConnected = true;
    } else {
      if (!this.reverbConnected || !this.reverbFx) return;
      try {
        this.filter.disconnect(this.reverbFx.send);
      } catch {
        // Ignorar.
      }
      try {
        this.reverbFx.out.disconnect();
      } catch {
        // Ignorar.
      }
      this.reverbConnected = false;
    }
  }

  /**
   * Programa la compensación de afinación (Key Lock + Key Shift en semitonos)
   * conectando el AudioWorklet únicamente si realmente se requiere cambio de tono.
   */
  public schedulePitchCompensation(params: {
    startCtxTime: number;
    durationSec: number;
    keyLock: boolean;
    keyShiftSemitones: number;
    rateStart: number;
    rateEnd: number;
    postResetRate?: number;
    postRampSec?: number;
  }): void {
    this.clearPitchCleanupTimer();

    const needsPitch =
      Math.abs(params.keyShiftSemitones) > 0.01 ||
      (params.keyLock &&
        (Math.abs(params.rateStart - 1) > 0.002 || Math.abs(params.rateEnd - 1) > 0.002));

    if (!needsPitch) {
      this.setPitchShifterEngaged(false);
      return;
    }

    if (!this.pitchShifterNode) return;
    const param = this.pitchShifterNode.parameters.get('pitchRatio');
    if (!param) return;

    this.setPitchShifterEngaged(true);

    const now = this.ctx.currentTime;
    const safeStart = Math.max(now, params.startCtxTime);
    const safeDur = Math.max(0.02, params.durationSec);
    const shiftMult = Math.pow(2, clamp(params.keyShiftSemitones, -6, 6) / 12);
    const wipeAll = safeStart <= now + 0.005;

    cancelParamAutomation(param, Math.max(now, safeStart - 0.002), wipeAll);

    const startRatio = clamp(
      (params.keyLock ? 1 / clamp(params.rateStart, 0.5, 2) : 1) * shiftMult,
      0.5,
      2
    );
    const endRatio = clamp(
      (params.keyLock ? 1 / clamp(params.rateEnd, 0.5, 2) : 1) * shiftMult,
      0.5,
      2
    );

    if (safeStart > now + 0.005) {
      param.setValueAtTime(1, now);
    }

    if (Math.abs(startRatio - endRatio) < 0.002) {
      param.setValueAtTime(startRatio, safeStart);
    } else {
      param.setValueAtTime(startRatio, safeStart);
      param.linearRampToValueAtTime(endRatio, safeStart + safeDur);
    }

    const mixEndCtx = safeStart + safeDur;
    let finalRatio = endRatio;
    let settleCtx = mixEndCtx + 0.02;

    if (params.postRampSec && params.postRampSec > 0.01) {
      const targetAfterRamp = clamp(params.postResetRate ?? shiftMult, 0.5, 2);
      param.setValueAtTime(endRatio, mixEndCtx);
      param.linearRampToValueAtTime(targetAfterRamp, mixEndCtx + params.postRampSec);
      finalRatio = targetAfterRamp;
      settleCtx = mixEndCtx + params.postRampSec + 0.04;
    } else if (params.postResetRate !== undefined) {
      const resetVal = clamp(params.postResetRate, 0.5, 2);
      param.setValueAtTime(resetVal, mixEndCtx + 0.02);
      finalRatio = resetVal;
      settleCtx = mixEndCtx + 0.06;
    }

    if (Math.abs(finalRatio - 1) <= 0.002 && (params.postResetRate !== undefined || (params.postRampSec ?? 0) > 0.01)) {
      const delayMs = Math.max(40, Math.round((settleCtx - now) * 1000) + 40);
      this.pitchCleanupTimerId = window.setTimeout(() => {
        this.pitchCleanupTimerId = null;
        this.setPitchShifterEngaged(false);
      }, delayMs);
    }
  }

  private applyMidSideModeAt(mode: VocalIsolationMode | undefined, atCtxTime: number): void {
    const m = mode ?? 'off';
    const now = this.ctx.currentTime;

    if (m === 'off') {
      if (!this.midSideConnected || !this.midSide) return;
      if (atCtxTime > now + 0.05) {
        // Desactivar suavemente al final de una transición ya conectada.
        this.midSide.dryGain.gain.setValueAtTime(1, atCtxTime);
        this.midSide.wetGain.gain.setValueAtTime(0, atCtxTime);
      } else {
        this.setMidSideEngaged(false);
      }
      return;
    }

    this.setMidSideEngaged(true);
    const ms = this.midSide;
    if (!ms) return;

    ms.dryGain.gain.setValueAtTime(0, atCtxTime);
    ms.wetGain.gain.setValueAtTime(1, atCtxTime);

    if (m === 'instrumental') {
      ms.midHp.frequency.setValueAtTime(20, atCtxTime);
      ms.midNotchLow.gain.setValueAtTime(-15, atCtxTime);
      ms.midNotchHigh.gain.setValueAtTime(-15, atCtxTime);
      ms.midOutGain.gain.setValueAtTime(1, atCtxTime);
      ms.sideOutGain.gain.setValueAtTime(1.2, atCtxTime);
    } else {
      ms.midHp.frequency.setValueAtTime(230, atCtxTime);
      ms.midNotchLow.gain.setValueAtTime(3.5, atCtxTime);
      ms.midNotchHigh.gain.setValueAtTime(3.5, atCtxTime);
      ms.midOutGain.gain.setValueAtTime(1.15, atCtxTime);
      ms.sideOutGain.gain.setValueAtTime(0.18, atCtxTime);
    }
  }

  public getSafeMaxFilterHz(): number {
    return Math.min(20000, this.ctx.sampleRate * 0.45);
  }

  public getTrackId(): string | null {
    return this.trackId;
  }

  public getStatus(): DeckStatus {
    return this.status;
  }

  public getDuration(): number {
    return this.audioBuffer ? this.audioBuffer.duration : 0;
  }

  /**
   * Integrador exacto de posición acumulada en el AudioBuffer considerando
   * cualquier segmento constante o rampa lineal de playbackRate.
   */
  public getCurrentTime(atCtxTime?: number): number {
    if (!this.audioBuffer) return 0;
    if (this.status === 'paused') {
      return clamp(this.pauseOffset, 0, this.audioBuffer.duration);
    }
    if (this.status !== 'playing') {
      return 0;
    }

    const now = atCtxTime ?? this.ctx.currentTime;
    if (now <= this.playStartCtxTime) {
      return clamp(this.playStartOffsetSec, 0, this.audioBuffer.duration);
    }

    let consumed = 0;
    let cursor = this.playStartCtxTime;
    let currentRate = this.baseRate;

    for (const seg of this.rateSegments) {
      if (now <= cursor) break;

      if (seg.startCtx > cursor) {
        const preEnd = Math.min(now, seg.startCtx);
        consumed += (preEnd - cursor) * currentRate;
        cursor = preEnd;
      }

      if (now <= cursor) break;

      if (seg.endCtx > cursor) {
        const segSpan = Math.max(1e-6, seg.endCtx - seg.startCtx);
        const t0 = Math.max(cursor, seg.startCtx);
        const t1 = Math.min(now, seg.endCtx);
        if (t1 > t0) {
          const r0 = seg.rateStart + ((seg.rateEnd - seg.rateStart) * (t0 - seg.startCtx)) / segSpan;
          const r1 = seg.rateStart + ((seg.rateEnd - seg.rateStart) * (t1 - seg.startCtx)) / segSpan;
          consumed += (t1 - t0) * (r0 + r1) * 0.5;
          cursor = t1;
        }
      }
      if (now >= seg.endCtx) {
        currentRate = seg.rateEnd;
      }
    }

    if (now > cursor) {
      const activeTail = this.rateSegments.length > 0 ? this.tailRate : currentRate;
      consumed += (now - cursor) * activeTail;
    }

    return clamp(this.playStartOffsetSec + consumed, 0, this.audioBuffer.duration);
  }

  public hasLoadedTrack(trackId: string): boolean {
    return this.trackId === trackId && this.audioBuffer !== null && this.status !== 'error';
  }

  public isLoadingTrack(trackId: string): boolean {
    return this.trackId === trackId && this.status === 'loading';
  }

  public getAudioBuffer(): AudioBuffer | null {
    return this.audioBuffer;
  }

  public loadFromBuffer(trackId: string, decoded: AudioBuffer): number {
    this.loadToken++;
    this.clearDecodedNotifyTimer();
    this.stopSourceOnly(0);
    this.audioBuffer = decoded;
    this.trackId = trackId;
    this.pauseOffset = 0;
    this.playStartCtxTime = 0;
    this.playStartOffsetSec = 0;
    this.rateSegments = [];
    this.baseRate = 1;
    this.tailRate = 1;
    this.setStatus('ready');
    return decoded.duration;
  }

  public async load(
    trackId: string,
    file: AudioSource,
    decodeFn?: (source: AudioSource) => Promise<AudioBuffer>
  ): Promise<number> {
    const token = ++this.loadToken;
    this.clearDecodedNotifyTimer();
    this.stopSourceOnly(0);
    this.audioBuffer = null;
    this.trackId = trackId;
    this.pauseOffset = 0;
    this.playStartCtxTime = 0;
    this.playStartOffsetSec = 0;
    this.rateSegments = [];
    this.baseRate = 1;
    this.tailRate = 1;
    this.setStatus('loading');

    try {
      let decoded: AudioBuffer;
      if (decodeFn) {
        decoded = await decodeFn(file);
      } else {
        const arrayBuffer = await readAudioSourceBuffer(file);
        if (token !== this.loadToken) {
          return 0;
        }
        decoded = await this.ctx.decodeAudioData(arrayBuffer);
      }
      if (token !== this.loadToken) {
        return 0;
      }
      this.audioBuffer = decoded;
      this.setStatus('ready');
      const onDecodedCb = this.callbacks.onDecoded;
      if (onDecodedCb) {
        this.clearDecodedNotifyTimer();
        this.decodedNotifyTimerId = window.setTimeout(() => {
          this.decodedNotifyTimerId = null;
          if (token !== this.loadToken || this.audioBuffer !== decoded) return;
          onDecodedCb(this.id, trackId, decoded);
        }, 120);
      }
      return decoded.duration;
    } catch (err) {
      if (token !== this.loadToken) {
        return 0;
      }
      this.audioBuffer = null;
      if (err instanceof DOMException && err.name === 'AbortError') {
        this.setStatus('idle');
        return 0;
      }
      this.setStatus('error');
      const detail = err instanceof Error ? err.message : 'Formato de audio no soportado o archivo dañado.';
      this.callbacks.onError(this.id, detail);
      throw err;
    }
  }

  public play(offsetSec?: number, options?: DeckPlayOptions): void {
    if (!this.audioBuffer || !this.trackId) return;
    if (options?.duckExistingFades) {
      this.duckFadingSources(0.025);
    }
    const startDelaySec = Math.max(0, options?.startDelaySec ?? 0);
    const targetOffset =
      offsetSec !== undefined
        ? clamp(offsetSec, 0, Math.max(0, this.audioBuffer.duration - 0.01))
        : this.pauseOffset;

    this.playScheduled({
      startCtxTime: this.ctx.currentTime + startDelaySec,
      offsetSec: targetOffset,
      initialRate: 1,
      tailRate: 1,
      fadeInSec: options?.fadeInSec ?? 0,
    });
  }

  public playScheduled(options: ScheduledPlayOptions): void {
    if (!this.audioBuffer || !this.trackId) return;

    if (this.needsProcessingResetOnPlay) {
      this.resetProcessing(true);
      this.needsProcessingResetOnPlay = false;
    }

    const now = this.ctx.currentTime;
    const safeStartCtx = Math.max(now, options.startCtxTime);
    const safeOffset = clamp(options.offsetSec, 0, Math.max(0, this.audioBuffer.duration - 0.01));
    const initialRate = clamp(options.initialRate ?? 1, 0.5, 2);

    this.stopSourceOnly(0);

    const source = this.ctx.createBufferSource();
    source.buffer = this.audioBuffer;
    source.playbackRate.setValueAtTime(initialRate, safeStartCtx);

    const segments = (options.rateSegments ?? []).filter((s) => s.endCtx > s.startCtx);
    for (const seg of segments) {
      source.playbackRate.setValueAtTime(clamp(seg.rateStart, 0.5, 2), seg.startCtx);
      source.playbackRate.linearRampToValueAtTime(clamp(seg.rateEnd, 0.5, 2), seg.endCtx);
    }

    const sourceGain = this.ctx.createGain();
    const fadeInSec = Math.max(0, options.fadeInSec ?? 0);
    if (fadeInSec > 0.002) {
      sourceGain.gain.setValueAtTime(0, now);
      scheduleSmoothFadeIn(sourceGain.gain, safeStartCtx, fadeInSec);
    } else {
      sourceGain.gain.setValueAtTime(1, now);
    }

    source.connect(sourceGain);
    sourceGain.connect(this.inputGain);

    const activeTrackId = this.trackId;
    source.onended = () => {
      if (this.sourceNode !== source) return;
      this.sourceNode = null;
      if (this.sourceGain === sourceGain) {
        this.sourceGain = null;
      }
      try {
        sourceGain.disconnect();
      } catch {
        // Sin conexiones activas.
      }
      this.pauseOffset = 0;
      this.rateSegments = [];
      this.baseRate = 1;
      this.tailRate = 1;
      this.setStatus('ready');
      this.callbacks.onEnded(this.id, activeTrackId);
    };

    this.sourceNode = source;
    this.sourceGain = sourceGain;
    this.sourceFadeInStartCtx = safeStartCtx;
    this.sourceFadeInDurSec = fadeInSec;
    this.playStartCtxTime = safeStartCtx;
    this.playStartOffsetSec = safeOffset;
    this.pauseOffset = safeOffset;
    this.baseRate = initialRate;
    this.rateSegments = segments;
    this.tailRate =
      options.tailRate ?? (segments.length > 0 ? segments[segments.length - 1].rateEnd : initialRate);

    source.start(safeStartCtx, safeOffset);
    if (options.stopAtCtxTime !== undefined && options.stopAtCtxTime > safeStartCtx) {
      source.stop(options.stopAtCtxTime);
    }
    this.setStatus('playing');
  }

  public scheduleLiveRateRamp(
    startCtx: number,
    endCtx: number,
    rateStart: number,
    rateEnd: number,
    stopAtCtxTime?: number
  ): void {
    if (!this.sourceNode || this.status !== 'playing') return;
    const safeStart = Math.max(this.ctx.currentTime, startCtx);
    const safeEnd = Math.max(safeStart + 0.01, endCtx);

    this.sourceNode.playbackRate.cancelScheduledValues(safeStart);
    this.sourceNode.playbackRate.setValueAtTime(clamp(rateStart, 0.5, 2), safeStart);
    this.sourceNode.playbackRate.linearRampToValueAtTime(clamp(rateEnd, 0.5, 2), safeEnd);

    this.rateSegments = [
      ...this.rateSegments.filter((s) => s.endCtx <= safeStart),
      { startCtx: safeStart, endCtx: safeEnd, rateStart, rateEnd },
    ];
    this.tailRate = rateEnd;

    if (stopAtCtxTime !== undefined && stopAtCtxTime > safeStart) {
      try {
        this.sourceNode.stop(stopAtCtxTime);
      } catch {
        // Ignorado si ya tenía stop programado.
      }
    }
  }

  /**
   * Programa todas las curvas de automatización (Volumen, EQ 3 bandas, Filtro LPF/HPF y FX)
   * evitando recalcular Biquads por muestra cuando las bandas están planas y activando
   * Echo / Reverb / Mid-Side únicamente si la transición los usa.
   */
  public scheduleTransitionCurves(
    startCtxTime: number,
    durationSec: number,
    curves: DeckCurves,
    startU = 0,
    resetToNeutralAtEnd = false,
    effectiveBpm = 120
  ): void {
    const now = this.ctx.currentTime;
    this.clearPostTransitionCleanupTimer();
    this.pendingResetAfterFade = false;
    this.needsProcessingResetOnPlay = false;
    const safeStart = Math.max(now, startCtxTime);
    const safeDur = Math.max(0.02, durationSec);
    const safeMaxHz = this.getSafeMaxFilterHz();
    const cancelFrom = Math.max(now, safeStart - 0.002);
    const wipeAll = safeStart <= now + 0.005;

    cancelParamAutomation(this.deckGain.gain, cancelFrom, wipeAll);
    cancelParamAutomation(this.eqLow.gain, cancelFrom, wipeAll);
    cancelParamAutomation(this.eqMid.gain, cancelFrom, wipeAll);
    cancelParamAutomation(this.eqHigh.gain, cancelFrom, wipeAll);
    cancelParamAutomation(this.filter.frequency, cancelFrom, wipeAll);
    cancelParamAutomation(this.filter.Q, cancelFrom, wipeAll);

    if (this.midSide) {
      cancelParamAutomation(this.midSide.dryGain.gain, cancelFrom, wipeAll);
      cancelParamAutomation(this.midSide.wetGain.gain, cancelFrom, wipeAll);
      cancelParamAutomation(this.midSide.midHp.frequency, cancelFrom, wipeAll);
      cancelParamAutomation(this.midSide.midNotchLow.gain, cancelFrom, wipeAll);
      cancelParamAutomation(this.midSide.midNotchHigh.gain, cancelFrom, wipeAll);
      cancelParamAutomation(this.midSide.midOutGain.gain, cancelFrom, wipeAll);
      cancelParamAutomation(this.midSide.sideOutGain.gain, cancelFrom, wipeAll);
    }

    this.applyMidSideModeAt(curves.vocalIsolation, safeStart);

    scheduleGainAutomation(this.deckGain.gain, curves.volume, startU, safeStart, safeDur);
    scheduleBiquadAutomation(this.eqLow.gain, curves.eqLowDb, startU, safeStart, safeDur, -24, 6, false);
    scheduleBiquadAutomation(this.eqMid.gain, curves.eqMidDb, startU, safeStart, safeDur, -24, 6, false);
    scheduleBiquadAutomation(this.eqHigh.gain, curves.eqHighDb, startU, safeStart, safeDur, -24, 6, false);

    if (curves.filterType === 'none') {
      this.filter.type = 'lowpass';
      this.filter.Q.setValueAtTime(0.707, safeStart);
      this.filter.frequency.setValueAtTime(safeMaxHz, safeStart);
    } else {
      const targetType: BiquadFilterType = curves.filterType === 'highpass' ? 'highpass' : 'lowpass';
      const bypassHz = targetType === 'highpass' ? MIN_FILTER_HZ : safeMaxHz;

      if (this.filter.type !== targetType) {
        this.filter.type = targetType;
      }

      if (safeStart > now + 0.005) {
        this.filter.frequency.setValueAtTime(bypassHz, now);
        this.filter.Q.setValueAtTime(0.707, now);
      }

      this.filter.Q.setValueAtTime(clamp(curves.filterQ, 0.5, 4), safeStart);
      scheduleBiquadAutomation(
        this.filter.frequency,
        curves.filterFreqHz,
        startU,
        safeStart,
        safeDur,
        MIN_FILTER_HZ,
        safeMaxHz,
        true
      );
    }

    // FX bajo demanda: 0% CPU cuando effectType === 'none'
    const fxType = curves.effectType ?? 'none';
    if (fxType === 'none') {
      this.setEchoEngaged(false);
      this.setReverbEngaged(false);
    } else if (fxType === 'echo') {
      this.setReverbEngaged(false);
      this.setEchoEngaged(true);
      const fx = this.echoFx!;
      cancelParamAutomation(fx.send.gain, cancelFrom, wipeAll);
      cancelParamAutomation(fx.delay.delayTime, cancelFrom, wipeAll);
      cancelParamAutomation(fx.feedback.gain, cancelFrom, wipeAll);
      cancelParamAutomation(fx.out.gain, cancelFrom, wipeAll);

      if (safeStart > now + 0.005) {
        fx.send.gain.setValueAtTime(0, now);
      }
      scheduleGainAutomation(
        fx.send.gain,
        curves.effectWet ?? [
          { u: 0, value: 0, interp: 'linear' },
          { u: 1, value: 0, interp: 'linear' },
        ],
        startU,
        safeStart,
        safeDur
      );

      const beatSec = 60 / clamp(effectiveBpm || 120, 40, 240);
      const delayTime = clamp(
        resolveEchoBeatMultiplier(curves.effectDivision) * beatSec,
        0.05,
        1.5
      );
      fx.delay.delayTime.setValueAtTime(delayTime, safeStart);
      fx.feedback.gain.setValueAtTime(clamp(curves.effectFeedback ?? 0.52, 0, 0.85), safeStart);
      fx.out.gain.setValueAtTime(0.9, safeStart);
    } else {
      this.setEchoEngaged(false);
      this.setReverbEngaged(true);
      const fx = this.reverbFx!;
      cancelParamAutomation(fx.send.gain, cancelFrom, wipeAll);
      cancelParamAutomation(fx.out.gain, cancelFrom, wipeAll);

      if (safeStart > now + 0.005) {
        fx.send.gain.setValueAtTime(0, now);
      }
      scheduleGainAutomation(
        fx.send.gain,
        curves.effectWet ?? [
          { u: 0, value: 0, interp: 'linear' },
          { u: 1, value: 0, interp: 'linear' },
        ],
        startU,
        safeStart,
        safeDur
      );
      fx.out.gain.setValueAtTime(0.85, safeStart);
    }

    if (resetToNeutralAtEnd) {
      const endCtx = safeStart + safeDur + 0.02;
      this.deckGain.gain.setValueAtTime(1, endCtx);
      this.eqLow.gain.setValueAtTime(0, endCtx);
      this.eqMid.gain.setValueAtTime(0, endCtx);
      this.eqHigh.gain.setValueAtTime(0, endCtx);
      const bypassEndHz = this.filter.type === 'highpass' ? MIN_FILTER_HZ : safeMaxHz;
      this.filter.frequency.setValueAtTime(bypassEndHz, endCtx);
      this.filter.Q.setValueAtTime(0.707, endCtx);
      let maxTailSec = 0.06;
      if (this.echoConnected && this.echoFx) {
        this.echoFx.send.gain.setValueAtTime(0, endCtx);
        this.echoFx.feedback.gain.setValueAtTime(0, endCtx + 0.8);
        this.echoFx.out.gain.setValueAtTime(0, endCtx + 0.8);
        maxTailSec = Math.max(maxTailSec, 0.86);
      }
      if (this.reverbConnected && this.reverbFx) {
        this.reverbFx.send.gain.setValueAtTime(0, endCtx);
        this.reverbFx.out.gain.setValueAtTime(0, endCtx + 1.0);
        maxTailSec = Math.max(maxTailSec, 1.06);
      }
      this.applyMidSideModeAt('off', endCtx);

      // Desconectar etapas pesadas (Echo, Reverb, Mid/Side) tras finalizar la cola de transición
      // para devolver el deck activo a la cadena liviana de ~0% CPU extra.
      if (this.echoConnected || this.reverbConnected || this.midSideConnected) {
        const delayMs = Math.max(50, Math.round((endCtx + maxTailSec - now) * 1000) + 40);
        this.postTransitionCleanupTimerId = window.setTimeout(() => {
          this.postTransitionCleanupTimerId = null;
          this.setEchoEngaged(false);
          this.setReverbEngaged(false);
          this.setMidSideEngaged(false);
        }, delayMs);
      }
    }
  }

  public applyStaticCurveValues(curves: DeckCurves, u: number, effectiveBpm = 120): void {
    const now = this.ctx.currentTime;
    this.clearPostTransitionCleanupTimer();
    this.pendingResetAfterFade = false;
    this.needsProcessingResetOnPlay = false;
    const safeMaxHz = this.getSafeMaxFilterHz();
    this.cancelScheduledAutomation(now, true);

    this.deckGain.gain.setValueAtTime(clamp(evaluateCurveAt(curves.volume, u), 0, 1), now);
    this.eqLow.gain.setValueAtTime(clamp(evaluateCurveAt(curves.eqLowDb, u), -24, 6), now);
    this.eqMid.gain.setValueAtTime(clamp(evaluateCurveAt(curves.eqMidDb, u), -24, 6), now);
    this.eqHigh.gain.setValueAtTime(clamp(evaluateCurveAt(curves.eqHighDb, u), -24, 6), now);

    if (curves.filterType === 'none') {
      this.filter.type = 'lowpass';
      this.filter.frequency.setValueAtTime(safeMaxHz, now);
      this.filter.Q.setValueAtTime(0.707, now);
    } else {
      this.filter.type = curves.filterType;
      const hz = clamp(evaluateCurveAt(curves.filterFreqHz, u, true), MIN_FILTER_HZ, safeMaxHz);
      this.filter.frequency.setValueAtTime(hz, now);
      this.filter.Q.setValueAtTime(clamp(curves.filterQ, 0.5, 4), now);
    }

    const fxType = curves.effectType ?? 'none';
    if (fxType === 'none') {
      this.setEchoEngaged(false);
      this.setReverbEngaged(false);
    } else if (fxType === 'echo') {
      this.setReverbEngaged(false);
      this.setEchoEngaged(true);
      const fx = this.echoFx!;
      const wet = clamp(evaluateCurveAt(curves.effectWet ?? [], u), 0, 1);
      const beatSec = 60 / clamp(effectiveBpm || 120, 40, 240);
      const delayTime = clamp(
        resolveEchoBeatMultiplier(curves.effectDivision) * beatSec,
        0.05,
        1.5
      );
      fx.send.gain.setValueAtTime(wet, now);
      fx.delay.delayTime.setValueAtTime(delayTime, now);
      fx.feedback.gain.setValueAtTime(clamp(curves.effectFeedback ?? 0.52, 0, 0.85), now);
      fx.out.gain.setValueAtTime(0.9, now);
    } else {
      this.setEchoEngaged(false);
      this.setReverbEngaged(true);
      const fx = this.reverbFx!;
      const wet = clamp(evaluateCurveAt(curves.effectWet ?? [], u), 0, 1);
      fx.send.gain.setValueAtTime(wet, now);
      fx.out.gain.setValueAtTime(0.85, now);
    }

    this.applyMidSideModeAt(curves.vocalIsolation, now);
  }

  public pause(fadeSec = 0): void {
    if (this.status !== 'playing') return;
    this.pauseOffset = this.getCurrentTime();
    this.releaseActiveSource(fadeSec);
    this.rateSegments = [];
    this.baseRate = 1;
    this.tailRate = 1;
    this.setStatus('paused');
  }

  public seek(seconds: number, options?: { fadeOutSec?: number; fadeInSec?: number }): void {
    if (!this.audioBuffer) return;
    const clamped = clamp(seconds, 0, this.audioBuffer.duration);
    if (this.status === 'playing') {
      const fadeOutSec = options?.fadeOutSec ?? 0;
      const fadeInSec = options?.fadeInSec ?? 0;
      this.releaseActiveSource(fadeOutSec);
      this.resetProcessing(true);
      this.play(clamped, {
        fadeInSec,
        startDelaySec: fadeOutSec > 0 ? 0.02 : 0,
      });
    } else {
      this.pauseOffset = clamped;
      if (this.status === 'ready' && clamped > 0) {
        this.setStatus('paused');
      }
    }
  }

  public stop(fadeSec = 0): void {
    this.loadToken++;
    this.releaseActiveSource(fadeSec);
    if (fadeSec <= 0.002) {
      this.duckFadingSources(0);
    }
    this.pauseOffset = 0;
    this.playStartCtxTime = 0;
    this.playStartOffsetSec = 0;
    this.rateSegments = [];
    this.baseRate = 1;
    this.tailRate = 1;
    if (this.audioBuffer) {
      this.setStatus('ready');
    } else {
      this.setStatus('idle');
    }
  }

  public clear(fadeSec = 0): void {
    this.loadToken++;
    this.clearDecodedNotifyTimer();
    this.clearPostTransitionCleanupTimer();
    this.clearPitchCleanupTimer();
    this.releaseActiveSource(fadeSec);
    if (fadeSec <= 0.002) {
      this.duckFadingSources(0);
    }
    this.audioBuffer = null;
    this.trackId = null;
    this.pauseOffset = 0;
    this.playStartCtxTime = 0;
    this.playStartOffsetSec = 0;
    this.rateSegments = [];
    this.baseRate = 1;
    this.tailRate = 1;
    this.inputTrimDb = 0;
    this.needsProcessingResetOnPlay = false;
    if (fadeSec > 0.002 && this.fadingSources.size > 0) {
      this.pendingResetAfterFade = true;
    } else {
      this.pendingResetAfterFade = false;
      this.resetProcessing(false);
    }
    this.setStatus('idle');
  }

  public setInputTrimDb(db: number, atCtxTime?: number): void {
    const safeDb = clamp(db, -10, 10);
    this.inputTrimDb = safeDb;
    const linear = Math.pow(10, safeDb / 20);
    const now = this.ctx.currentTime;
    const t = atCtxTime !== undefined ? Math.max(now, atCtxTime) : now;
    cancelParamAutomation(this.inputGain.gain, t, t <= now + 0.005);
    this.inputGain.gain.setValueAtTime(linear, t);
  }

  public markNeedsProcessingReset(): void {
    const now = this.ctx.currentTime;
    this.clearPostTransitionCleanupTimer();
    this.clearPitchCleanupTimer();
    const frozenDeckGain = clamp(this.deckGain.gain.value, 0, 1);
    this.cancelScheduledAutomation(now, false);
    // cancelAndHoldAtTime ya truncó curvas activas; fijar deckGain para evitar saltos durante el micro-fade.
    cancelParamAutomation(this.deckGain.gain, now, true);
    this.deckGain.gain.setValueAtTime(frozenDeckGain, now);
    this.needsProcessingResetOnPlay = true;
  }

  public setDeckGain(value: number, rampSec = 0.015): void {
    const clamped = clamp(value, 0, 1);
    this.deckGain.gain.setTargetAtTime(clamped, this.ctx.currentTime, rampSec);
  }

  public setEq(eq: Partial<EqSettings>): void {
    const now = this.ctx.currentTime;
    if (eq.lowDb !== undefined) this.eqLow.gain.setTargetAtTime(eq.lowDb, now, 0.015);
    if (eq.midDb !== undefined) this.eqMid.gain.setTargetAtTime(eq.midDb, now, 0.015);
    if (eq.highDb !== undefined) this.eqHigh.gain.setTargetAtTime(eq.highDb, now, 0.015);
  }

  public setFilter(mode: FilterMode, frequencyHz = 20000, q = 0.707): void {
    const safeMaxHz = this.getSafeMaxFilterHz();
    this.filter.type = mode === 'allpass' ? 'lowpass' : mode;
    const hz = mode === 'allpass' ? safeMaxHz : clamp(frequencyHz, MIN_FILTER_HZ, safeMaxHz);
    this.filter.frequency.setTargetAtTime(hz, this.ctx.currentTime, 0.015);
    this.filter.Q.setTargetAtTime(clamp(q, 0.5, 4), this.ctx.currentTime, 0.015);
  }

  public cancelScheduledAutomation(atCtxTime?: number, wipeAll = false): void {
    const t = atCtxTime ?? this.ctx.currentTime;
    cancelParamAutomation(this.inputGain.gain, t, wipeAll);
    cancelParamAutomation(this.deckGain.gain, t, wipeAll);
    cancelParamAutomation(this.eqLow.gain, t, wipeAll);
    cancelParamAutomation(this.eqMid.gain, t, wipeAll);
    cancelParamAutomation(this.eqHigh.gain, t, wipeAll);
    cancelParamAutomation(this.filter.frequency, t, wipeAll);
    cancelParamAutomation(this.filter.Q, t, wipeAll);
    if (this.echoFx) {
      cancelParamAutomation(this.echoFx.send.gain, t, wipeAll);
      cancelParamAutomation(this.echoFx.delay.delayTime, t, wipeAll);
      cancelParamAutomation(this.echoFx.feedback.gain, t, wipeAll);
      cancelParamAutomation(this.echoFx.out.gain, t, wipeAll);
    }
    if (this.reverbFx) {
      cancelParamAutomation(this.reverbFx.send.gain, t, wipeAll);
      cancelParamAutomation(this.reverbFx.out.gain, t, wipeAll);
    }
    if (this.midSide) {
      cancelParamAutomation(this.midSide.dryGain.gain, t, wipeAll);
      cancelParamAutomation(this.midSide.wetGain.gain, t, wipeAll);
      cancelParamAutomation(this.midSide.midHp.frequency, t, wipeAll);
      cancelParamAutomation(this.midSide.midNotchLow.gain, t, wipeAll);
      cancelParamAutomation(this.midSide.midNotchHigh.gain, t, wipeAll);
      cancelParamAutomation(this.midSide.midOutGain.gain, t, wipeAll);
      cancelParamAutomation(this.midSide.sideOutGain.gain, t, wipeAll);
    }
    const pitchParam = this.pitchShifterNode?.parameters.get('pitchRatio');
    if (pitchParam) {
      cancelParamAutomation(pitchParam, t, wipeAll);
    }
  }

  public resetProcessing(preserveTrim = false): void {
    const now = this.ctx.currentTime;
    const safeMaxHz = this.getSafeMaxFilterHz();
    this.clearPostTransitionCleanupTimer();
    this.clearPitchCleanupTimer();
    if (this.fadingSources.size > 0) {
      const currentDeckGain = clamp(this.deckGain.gain.value, 0, 1);
      if (currentDeckGain < 0.99) {
        for (const entry of [...this.fadingSources]) {
          const cur = this.getFadingEntryGain(entry, now);
          const remainingSec = Math.max(0, entry.fadeStartCtx + entry.fadeDurSec - now);
          if (cur <= 0.0005 || remainingSec <= 0.002) {
            this.cleanupFadingEntry(entry);
            continue;
          }
          const scaledFrom = cur * currentDeckGain;
          scheduleSmoothFadeOut(entry.gain.gain, now, remainingSec, scaledFrom);
          entry.fadeStartCtx = now;
          entry.fadeDurSec = remainingSec;
          entry.fadeFrom = scaledFrom;
        }
      }
    }
    this.pendingResetAfterFade = false;
    this.needsProcessingResetOnPlay = false;
    this.cancelScheduledAutomation(now, true);
    if (preserveTrim) {
      const linear = Math.pow(10, clamp(this.inputTrimDb, -10, 10) / 20);
      this.inputGain.gain.setValueAtTime(linear, now);
    } else {
      this.inputTrimDb = 0;
      this.inputGain.gain.setValueAtTime(1, now);
    }
    this.deckGain.gain.setValueAtTime(1, now);
    this.eqLow.gain.setValueAtTime(0, now);
    this.eqMid.gain.setValueAtTime(0, now);
    this.eqHigh.gain.setValueAtTime(0, now);
    this.filter.type = 'lowpass';
    this.filter.frequency.setValueAtTime(safeMaxHz, now);
    this.filter.Q.setValueAtTime(0.707, now);
    this.setEchoEngaged(false);
    this.setReverbEngaged(false);
    this.setMidSideEngaged(false);
    this.setPitchShifterEngaged(false);
  }

  public dispose(): void {
    this.clearDecodedNotifyTimer();
    this.clearPostTransitionCleanupTimer();
    this.clearPitchCleanupTimer();
    for (const entry of [...this.fadingSources]) {
      this.cleanupFadingEntry(entry);
    }
    this.clear(0);
    this.inputGain.disconnect();
    if (this.pitchShifterNode) {
      try {
        this.pitchShifterNode.port.postMessage({ type: 'dispose' });
      } catch {
        // Ignorar si el puerto ya se cerró.
      }
      this.pitchShifterNode.disconnect();
      this.pitchShifterNode = null;
    }
    this.eqLow.disconnect();
    this.eqMid.disconnect();
    this.eqHigh.disconnect();
    if (this.midSide) {
      this.midSide.dryGain.disconnect();
      this.midSide.wetGain.disconnect();
      this.midSide.splitter.disconnect();
      this.midSide.merger.disconnect();
      this.midSide.midSumL.disconnect();
      this.midSide.midSumR.disconnect();
      this.midSide.sideSumL.disconnect();
      this.midSide.sideSumR.disconnect();
      this.midSide.midHp.disconnect();
      this.midSide.midNotchLow.disconnect();
      this.midSide.midNotchHigh.disconnect();
      this.midSide.midOutGain.disconnect();
      this.midSide.sideOutGain.disconnect();
      this.midSide.sideInvGain.disconnect();
    }
    this.filter.disconnect();
    this.deckGain.disconnect();
    if (this.echoFx) {
      this.echoFx.send.disconnect();
      this.echoFx.delay.disconnect();
      this.echoFx.hp.disconnect();
      this.echoFx.feedback.disconnect();
      this.echoFx.out.disconnect();
    }
    if (this.reverbFx) {
      this.reverbFx.send.disconnect();
      this.reverbFx.convolver.disconnect();
      this.reverbFx.out.disconnect();
    }
  }

  private getCurrentActiveSourceGain(now: number): number {
    if (now <= this.sourceFadeInStartCtx) {
      return this.sourceFadeInDurSec > 0.002 ? 0 : 1;
    }
    if (this.sourceFadeInDurSec > 0.002 && now < this.sourceFadeInStartCtx + this.sourceFadeInDurSec) {
      const u = clamp((now - this.sourceFadeInStartCtx) / this.sourceFadeInDurSec, 0, 1);
      return Math.sin(u * Math.PI * 0.5);
    }
    return 1;
  }

  private getFadingEntryGain(entry: FadingSourceEntry, now: number): number {
    if (entry.fadeDurSec <= 0.002) return 0;
    const u = clamp((now - entry.fadeStartCtx) / entry.fadeDurSec, 0, 1);
    return u >= 1 ? 0 : entry.fadeFrom * Math.pow(1 - u, 1.8);
  }

  private cleanupFadingEntry(entry: FadingSourceEntry): void {
    if (entry.cleaned) return;
    entry.cleaned = true;
    if (entry.cleanupTimerId !== null) {
      window.clearTimeout(entry.cleanupTimerId);
      entry.cleanupTimerId = null;
    }
    this.fadingSources.delete(entry);
    entry.source.onended = null;
    try {
      entry.source.stop();
    } catch {
      // El nodo ya pudo haber terminado naturalmente.
    }
    try {
      entry.source.disconnect();
    } catch {
      // Sin conexiones activas.
    }
    try {
      entry.gain.disconnect();
    } catch {
      // Sin conexiones activas.
    }
    if (this.pendingResetAfterFade && this.fadingSources.size === 0 && !this.sourceNode) {
      this.pendingResetAfterFade = false;
      this.resetProcessing(false);
    }
  }

  private releaseActiveSource(fadeSec = 0): void {
    const source = this.sourceNode;
    const gain = this.sourceGain;
    if (!source) return;

    this.sourceNode = null;
    this.sourceGain = null;
    source.onended = null;

    const now = this.ctx.currentTime;
    if (fadeSec <= 0.002 || !gain || now < this.playStartCtxTime) {
      try {
        source.stop();
      } catch {
        // El nodo ya pudo haber terminado naturalmente.
      }
      try {
        source.disconnect();
      } catch {
        // Sin conexiones activas.
      }
      if (gain) {
        try {
          gain.disconnect();
        } catch {
          // Sin conexiones activas.
        }
      }
      return;
    }

    const liveGain = this.getCurrentActiveSourceGain(now);
    if (liveGain <= 0.0005) {
      try {
        source.stop();
      } catch {
        // El nodo ya pudo haber terminado naturalmente.
      }
      try {
        source.disconnect();
      } catch {
        // Sin conexiones activas.
      }
      try {
        gain.disconnect();
      } catch {
        // Sin conexiones activas.
      }
      return;
    }

    if (this.fadingSources.size >= 2) {
      this.duckFadingSources(0.02);
    }

    scheduleSmoothFadeOut(gain.gain, now, fadeSec, liveGain);
    const entry: FadingSourceEntry = {
      source,
      gain,
      fadeStartCtx: now,
      fadeDurSec: fadeSec,
      fadeFrom: liveGain,
      cleanupTimerId: null,
      cleaned: false,
    };
    this.fadingSources.add(entry);
    source.onended = () => {
      this.cleanupFadingEntry(entry);
    };
    try {
      source.stop(now + fadeSec + 0.02);
    } catch {
      this.cleanupFadingEntry(entry);
      return;
    }
    entry.cleanupTimerId = window.setTimeout(() => {
      this.cleanupFadingEntry(entry);
    }, Math.round((fadeSec + 0.12) * 1000));
  }

  public duckFadingSources(fadeSec = 0.025): void {
    for (const entry of [...this.fadingSources]) {
      if (fadeSec <= 0.002) {
        this.cleanupFadingEntry(entry);
        continue;
      }
      const now = this.ctx.currentTime;
      const cur = this.getFadingEntryGain(entry, now);
      if (cur <= 0.0005) {
        this.cleanupFadingEntry(entry);
        continue;
      }
      const remainingSec = Math.max(0, entry.fadeStartCtx + entry.fadeDurSec - now);
      if (remainingSec <= fadeSec + 0.005) {
        continue;
      }
      scheduleSmoothFadeOut(entry.gain.gain, now, fadeSec, cur);
      entry.fadeStartCtx = now;
      entry.fadeDurSec = fadeSec;
      entry.fadeFrom = cur;
      if (entry.cleanupTimerId !== null) {
        window.clearTimeout(entry.cleanupTimerId);
      }
      entry.cleanupTimerId = window.setTimeout(() => {
        this.cleanupFadingEntry(entry);
      }, Math.round((fadeSec + 0.04) * 1000));
    }
  }

  private stopSourceOnly(fadeSec = 0): void {
    this.releaseActiveSource(fadeSec);
  }

  private setStatus(next: DeckStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.callbacks.onStatusChange(this.id, next);
  }
}
