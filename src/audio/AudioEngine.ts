import {
  clamp,
  integrateConsumedAudioSec,
  MAX_FILTER_HZ,
  rateAtProgress,
  resolveBeatmatchPlan,
} from './audioCurves';
import type { DeckCurves, MixTransitionConfig, ResolvedBeatmatchPlan } from './audioTypes';
import type { TrackAnalysis } from '../types/music';
import { readAudioSourceBuffer, type AudioSource } from '../utils/audioSource';
import { Deck, type RateSegment } from './Deck';
import {
  DEFAULT_MASTER_EQ,
  MASTER_EQ_FREQUENCIES,
  type MasterEqConfig,
} from './masterEq';
import type {
  DeckId,
  DeckStatus,
  EngineAutoMixCommitListener,
  EngineDecodedListener,
  EngineEndedListener,
  EngineStateListener,
  EngineStateSnapshot,
  EngineTimeListener,
  MixPreviewSnapshot,
} from './types';

interface ArmedAutoMix {
  config: MixTransitionConfig;
  nextFile: AudioSource;
  analysisA?: TrackAnalysis;
  analysisB?: TrackAnalysis;
  plan: ResolvedBeatmatchPlan;
  triggered: boolean;
  preloadFailed?: boolean;
  startCtxTime: number;
  endCtxTime: number;
  incomingDeckId: DeckId | null;
}

interface ArmedSimpleCrossfade {
  fromTrackId: string;
  toTrackId: string;
  nextFile: AudioSource;
  crossfadeSec: number; // 0 = gapless, 1..12 = crossfade equal-power puro
  nextTrimDb: number;
  triggered: boolean;
  preloadFailed?: boolean;
  startCtxTime: number;
  endCtxTime: number;
  incomingDeckId: DeckId | null;
}

const SIMPLE_FLAT_EQ = [
  { u: 0, value: 0, interp: 'linear' as const },
  { u: 1, value: 0, interp: 'linear' as const },
];

const SIMPLE_FLAT_FILTER = [
  { u: 0, value: MAX_FILTER_HZ, interp: 'exp' as const },
  { u: 1, value: MAX_FILTER_HZ, interp: 'exp' as const },
];

const SIMPLE_FADE_OUT_CURVE: DeckCurves = {
  volume: [
    { u: 0, value: 1, interp: 'equalPower' },
    { u: 1, value: 0, interp: 'equalPower' },
  ],
  eqLowDb: SIMPLE_FLAT_EQ,
  eqMidDb: SIMPLE_FLAT_EQ,
  eqHighDb: SIMPLE_FLAT_EQ,
  filterType: 'none',
  filterFreqHz: SIMPLE_FLAT_FILTER,
  filterQ: 0.707,
  effectType: 'none',
};

const SIMPLE_FADE_IN_CURVE: DeckCurves = {
  volume: [
    { u: 0, value: 0, interp: 'equalPower' },
    { u: 1, value: 1, interp: 'equalPower' },
  ],
  eqLowDb: SIMPLE_FLAT_EQ,
  eqMidDb: SIMPLE_FLAT_EQ,
  eqHighDb: SIMPLE_FLAT_EQ,
  filterType: 'none',
  filterFreqHz: SIMPLE_FLAT_FILTER,
  filterQ: 0.707,
  effectType: 'none',
};

interface PreviewSession {
  fileA: AudioSource;
  fileB: AudioSource;
  config: MixTransitionConfig;
  analysisA?: TrackAnalysis;
  analysisB?: TrackAnalysis;
  plan: ResolvedBeatmatchPlan;
  preRollSec: number;
  postRollSec: number;
  playing: boolean;
  anchorCtxTime: number;
  anchorRelSec: number;
  pausedRelSec: number;
}

const LOOKAHEAD_INTERVAL_MS = 30;
const LOOKAHEAD_WINDOW_SEC = 0.16;
const LARGE_AUDIO_FILE_BYTES = 40 * 1024 * 1024;
const MICRO_FADE_PAUSE_SEC = 0.22;
const MICRO_FADE_RESUME_SEC = 0.18;
const MICRO_FADE_SWITCH_OUT_SEC = 0.22;
const MICRO_FADE_SWITCH_IN_SEC = 0.16;
const MICRO_FADE_SWITCH_OVERLAP_DELAY_SEC = 0.04;
const MICRO_FADE_AUTO_ADVANCE_IN_SEC = 0.015;
const MICRO_FADE_SEEK_OUT_SEC = 0.14;
const MICRO_FADE_SEEK_IN_SEC = 0.12;
const MICRO_FADE_PREVIEW_PAUSE_SEC = 0.06;

function resolveAudioMemoryProfile(): {
  lowMemoryDevice: boolean;
  maxBuffers: number;
  maxBytes: number;
} {
  const memGb =
    typeof navigator !== 'undefined' &&
    typeof (navigator as { deviceMemory?: number }).deviceMemory === 'number'
      ? (navigator as { deviceMemory?: number }).deviceMemory!
      : 8;
  if (memGb <= 4) {
    return {
      lowMemoryDevice: true,
      maxBuffers: 2,
      maxBytes: 96 * 1024 * 1024,
    };
  }
  if (memGb <= 8) {
    return {
      lowMemoryDevice: false,
      maxBuffers: 4,
      maxBytes: 180 * 1024 * 1024,
    };
  }
  return {
    lowMemoryDevice: false,
    maxBuffers: 8,
    maxBytes: 280 * 1024 * 1024,
  };
}

/**
 * Motor central de audio desacoplado de la interfaz React.
 * Coordina Deck A y Deck B sobre un único AudioContext con limitador Master,
 * scheduler lookahead sample-accurate para Auto-Mix y preview analítico con seek/pausa.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterInput: GainNode | null = null;
  private monoNode: GainNode | null = null;
  private masterEqNodes: BiquadFilterNode[] | null = null;
  private masterEqConnected = false;
  private masterGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private decks: Record<DeckId, Deck> | null = null;

  private activeDeckId: DeckId = 'A';
  private volume = 0.85;
  private muted = false;
  private autoGainEnabled = true;
  private monoAudioEnabled = false;
  private masterEqConfig: MasterEqConfig = {
    ...DEFAULT_MASTER_EQ,
    bands: [...DEFAULT_MASTER_EQ.bands],
  };
  // meter removed in OpenDeck
  private errorMessage: string | null = null;
  private playRequestToken = 0;
  private preloadRequestToken = 0;
  private previewRequestToken = 0;

  private readonly memoryProfile = resolveAudioMemoryProfile();
  private readonly lowMemoryDevice = this.memoryProfile.lowMemoryDevice;
  private readonly maxCachedAudioBuffers = this.memoryProfile.maxBuffers;
  private readonly maxCachedAudioBytes = this.memoryProfile.maxBytes;

  private readonly audioBufferCache = new Map<string, { buffer: AudioBuffer; bytes: number }>();
  private cachedBufferBytes = 0;
  private readonly inFlightDecodes = new Map<
    string,
    { promise: Promise<AudioBuffer>; signal?: AbortSignal }
  >();
  private activeLoadAbortController: AbortController | null = null;
  private preloadAbortController: AbortController | null = null;
  private previewAbortController: AbortController | null = null;
  private analysisDecodeCtx: OfflineAudioContext | null = null;
  private preloadTrackId: string | null = null;
  private activePriorityLoads = 0;
  private readonly priorityIdleWaiters: Array<() => void> = [];

  private armedAutoMix: ArmedAutoMix | null = null;
  private armedSimpleCrossfade: ArmedSimpleCrossfade | null = null;
  private previewSession: PreviewSession | null = null;
  private restoredPausedSession: { trackId: string; currentTime: number; duration: number } | null =
    null;
  private schedulerIntervalId: number | null = null;
  private sleepFadeTimeoutId: number | null = null;

  private rafId: number | null = null;
  private lastTimeEmitMs = 0;

  private readonly stateListeners = new Set<EngineStateListener>();
  private readonly timeListeners = new Set<EngineTimeListener>();
  private readonly endedListeners = new Set<EngineEndedListener>();
  private readonly decodedListeners = new Set<EngineDecodedListener>();
  private readonly autoMixCommitListeners = new Set<EngineAutoMixCommitListener>();

  private ensureContext(): {
    ctx: AudioContext;
    masterGain: GainNode;
    limiter: DynamicsCompressorNode;
    analyser: AnalyserNode;
    decks: Record<DeckId, Deck>;
  } {
    if (this.ctx && this.masterGain && this.limiter && this.analyser && this.decks) {
      return {
        ctx: this.ctx,
        masterGain: this.masterGain,
        limiter: this.limiter,
        analyser: this.analyser,
        decks: this.decks,
      };
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

    // 'playback' usa un buffer de hardware más amplio (ideal para reproducción/mezcla estable en CPUs modestas).
    const ctx = new AudioCtx({ latencyHint: 'playback' });
    const masterInput = ctx.createGain();
    masterInput.gain.value = 1;

    const monoNode = ctx.createGain();
    monoNode.gain.value = 1;
    monoNode.channelInterpretation = 'speakers';

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0 : this.volume;

    // Red de seguridad en el Master contra clipping al sumar dos decks
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1;
    limiter.knee.value = 6;
    limiter.ratio.value = 16;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.1;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;

    masterInput.connect(monoNode);
    monoNode.connect(masterGain);
    masterGain.connect(limiter);
    limiter.connect(analyser);
    analyser.connect(ctx.destination);

    const callbacks = {
      onStatusChange: (_deckId: DeckId, _status: DeckStatus) => {
        this.syncTicker();
        this.emitState();
      },
      onEnded: (deckId: DeckId, trackId: string) => {
        if (this.previewSession) return;
        if (
          (this.armedAutoMix?.triggered || this.armedSimpleCrossfade?.triggered) &&
          deckId === this.activeDeckId
        ) {
          // El saliente terminó de sonar mientras se completa el traspaso automático.
          return;
        }
        if (deckId !== this.activeDeckId) return;
        this.syncTicker();
        this.emitTime(true);
        this.emitState();
        for (const listener of this.endedListeners) {
          listener(trackId);
        }
      },
      onError: (deckId: DeckId, message: string) => {
        if (deckId !== this.activeDeckId && !this.previewSession) return;
        this.errorMessage = message;
        this.syncTicker();
        this.emitState();
      },
      onDecoded: (deckId: DeckId, trackId: string, audioBuffer: AudioBuffer) => {
        const isActive = deckId === this.activeDeckId;
        for (const listener of this.decodedListeners) {
          listener(trackId, audioBuffer, isActive);
        }
      },
    };

    const decks: Record<DeckId, Deck> = {
      A: new Deck('A', ctx, masterInput, callbacks),
      B: new Deck('B', ctx, masterInput, callbacks),
    };

    this.ctx = ctx;
    this.masterInput = masterInput;
    this.monoNode = monoNode;
    this.masterEqNodes = null;
    this.masterEqConnected = false;
    this.masterGain = masterGain;
    this.limiter = limiter;
    this.analyser = analyser;
    this.decks = decks;
    this.applyMonoNodeMode();
    this.applyMasterEqGraph();
    this.syncScheduler();

    return { ctx, masterGain, limiter, analyser, decks };
  }

  private applyMonoNodeMode(): void {
    if (!this.monoNode) return;
    if (this.monoAudioEnabled) {
      this.monoNode.channelCount = 1;
      this.monoNode.channelCountMode = 'explicit';
      this.monoNode.channelInterpretation = 'speakers';
    } else {
      this.monoNode.channelCount = 2;
      this.monoNode.channelCountMode = 'max';
      this.monoNode.channelInterpretation = 'speakers';
    }
  }

  private applyMasterEqGraph(): void {
    if (!this.ctx || !this.masterInput || !this.monoNode) return;
    const needsEq =
      this.masterEqConfig.enabled &&
      this.masterEqConfig.bands.some((db) => Math.abs(db) > 0.05);

    if (!needsEq) {
      if (this.masterEqConnected) {
        try {
          this.masterInput.disconnect();
        } catch {
          // ignore
        }
        if (this.masterEqNodes && this.masterEqNodes.length > 0) {
          try {
            this.masterEqNodes[this.masterEqNodes.length - 1].disconnect();
          } catch {
            // ignore
          }
        }
        this.masterInput.connect(this.monoNode);
        this.masterEqConnected = false;
      }
      return;
    }

    if (!this.masterEqNodes) {
      const nodes: BiquadFilterNode[] = MASTER_EQ_FREQUENCIES.map((freq, idx) => {
        const node = this.ctx!.createBiquadFilter();
        node.type = idx === 0 ? 'lowshelf' : idx === 5 ? 'highshelf' : 'peaking';
        node.frequency.value = freq;
        node.Q.value = idx === 0 || idx === 5 ? 0.707 : 1.0;
        node.gain.value = 0;
        return node;
      });
      for (let i = 0; i < nodes.length - 1; i++) {
        nodes[i].connect(nodes[i + 1]);
      }
      this.masterEqNodes = nodes;
    }

    const now = this.ctx.currentTime;
    for (let i = 0; i < this.masterEqNodes.length; i++) {
      const targetDb = clamp(this.masterEqConfig.bands[i] ?? 0, -12, 12);
      this.masterEqNodes[i].gain.setTargetAtTime(targetDb, now, 0.02);
    }

    if (!this.masterEqConnected) {
      try {
        this.masterInput.disconnect();
      } catch {
        // ignore
      }
      this.masterInput.connect(this.masterEqNodes[0]);
      this.masterEqNodes[this.masterEqNodes.length - 1].connect(this.monoNode);
      this.masterEqConnected = true;
    }
  }

  public setMasterEq(config: MasterEqConfig): void {
    this.masterEqConfig = {
      enabled: config.enabled,
      preset: config.preset,
      bands: [...config.bands] as MasterEqConfig['bands'],
    };
    this.applyMasterEqGraph();
  }

  public setMonoAudioEnabled(enabled: boolean): void {
    this.monoAudioEnabled = enabled;
    this.applyMonoNodeMode();
  }

  public setActiveDeckTrimDb(trimDb: number): void {
    if (!this.decks) return;
    const active = this.decks[this.activeDeckId];
    active.setInputTrimDb(this.autoGainEnabled ? trimDb : 0);
  }

  public fadeOutAndPause(fadeSec = 1.5): void {
    if (this.sleepFadeTimeoutId !== null) {
      window.clearTimeout(this.sleepFadeTimeoutId);
      this.sleepFadeTimeoutId = null;
    }
    if (!this.ctx || !this.masterGain || !this.decks) {
      this.pause();
      return;
    }
    const activeStatus = this.decks[this.activeDeckId].getStatus();
    if (activeStatus !== 'playing') return;

    const now = this.ctx.currentTime;
    const safeFade = clamp(fadeSec, 0.15, 3);
    const currentGain = this.muted ? 0 : this.volume;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(Math.max(0.0001, currentGain), now);
    this.masterGain.gain.linearRampToValueAtTime(0.0001, now + safeFade);

    this.sleepFadeTimeoutId = window.setTimeout(() => {
      this.sleepFadeTimeoutId = null;
      this.pause(0);
      if (this.ctx && this.masterGain) {
        const restore = this.muted ? 0 : this.volume;
        this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
        this.masterGain.gain.setValueAtTime(restore, this.ctx.currentTime);
      }
    }, Math.round(safeFade * 1000) + 40);
  }

  private cancelPendingSleepFade(): void {
    if (this.sleepFadeTimeoutId !== null) {
      window.clearTimeout(this.sleepFadeTimeoutId);
      this.sleepFadeTimeoutId = null;
      this.applyMasterGain();
    }
  }

  private syncScheduler(): void {
    const activePlaying = Boolean(
      this.decks && this.decks[this.activeDeckId].getStatus() === 'playing'
    );
    const needsScheduler =
      Boolean(this.previewSession?.playing) ||
      Boolean(this.armedAutoMix && (this.armedAutoMix.triggered || activePlaying)) ||
      Boolean(this.armedSimpleCrossfade && (this.armedSimpleCrossfade.triggered || activePlaying));

    if (needsScheduler) {
      if (this.schedulerIntervalId === null) {
        this.schedulerIntervalId = window.setInterval(() => {
          this.tickScheduler();
        }, LOOKAHEAD_INTERVAL_MS);
      }
    } else if (this.schedulerIntervalId !== null) {
      window.clearInterval(this.schedulerIntervalId);
      this.schedulerIntervalId = null;
    }
  }

  private async resumeContextIfNeeded(): Promise<void> {
    const { ctx } = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
  }

  private getInactiveDeckId(deckId: DeckId = this.activeDeckId): DeckId {
    return deckId === 'A' ? 'B' : 'A';
  }

  private estimateBufferBytes(buffer: AudioBuffer): number {
    return buffer.length * buffer.numberOfChannels * 4;
  }

  private getCachedBuffer(trackId: string): AudioBuffer | null {
    const entry = this.audioBufferCache.get(trackId);
    if (!entry) return null;
    // Refrescar LRU
    this.audioBufferCache.delete(trackId);
    this.audioBufferCache.set(trackId, entry);
    return entry.buffer;
  }

  private putCachedBuffer(trackId: string, buffer: AudioBuffer): void {
    const bytes = this.estimateBufferBytes(buffer);
    const prev = this.audioBufferCache.get(trackId);
    if (prev) {
      this.cachedBufferBytes -= prev.bytes;
      this.audioBufferCache.delete(trackId);
    }

    // No retener en caché LRU pistas cuyo AudioBuffer por sí solo supera el presupuesto de RAM.
    if (bytes > this.maxCachedAudioBytes) {
      this.evictCacheBeforeDecode(trackId, this.lowMemoryDevice);
      return;
    }

    this.audioBufferCache.set(trackId, { buffer, bytes });
    this.cachedBufferBytes += bytes;

    const protectedA = this.decks?.A.getTrackId();
    const protectedB = this.decks?.B.getTrackId();
    for (const [key, entry] of this.audioBufferCache) {
      if (
        this.audioBufferCache.size <= this.maxCachedAudioBuffers &&
        this.cachedBufferBytes <= this.maxCachedAudioBytes
      ) {
        break;
      }
      if (key === trackId || key === protectedA || key === protectedB) continue;
      this.audioBufferCache.delete(key);
      this.cachedBufferBytes -= entry.bytes;
    }
  }

  private evictCacheBeforeDecode(incomingTrackId: string, aggressive: boolean): void {
    if (this.audioBufferCache.size === 0) return;
    const activeTrackId = this.decks?.[this.activeDeckId].getTrackId() ?? null;
    const targetBytes = aggressive || this.lowMemoryDevice ? 0 : Math.floor(this.maxCachedAudioBytes * 0.5);

    for (const [key, entry] of this.audioBufferCache) {
      if (!aggressive && !this.lowMemoryDevice && this.cachedBufferBytes <= targetBytes) {
        break;
      }
      if (key === incomingTrackId || key === activeTrackId) continue;
      this.audioBufferCache.delete(key);
      this.cachedBufferBytes -= entry.bytes;
    }
  }

  private abortPreload(exceptTrackId?: string): void {
    if (this.preloadAbortController && (!exceptTrackId || this.preloadTrackId !== exceptTrackId)) {
      this.preloadAbortController.abort();
      this.preloadAbortController = null;
      this.preloadTrackId = null;
    }
  }

  private abortActiveLoad(): void {
    if (this.activeLoadAbortController) {
      this.activeLoadAbortController.abort();
      this.activeLoadAbortController = null;
    }
  }

  private abortPreviewLoad(): void {
    if (this.previewAbortController) {
      this.previewAbortController.abort();
      this.previewAbortController = null;
    }
  }

  private getAnalysisDecodeContext(): BaseAudioContext {
    if (typeof OfflineAudioContext !== 'undefined') {
      if (!this.analysisDecodeCtx) {
        this.analysisDecodeCtx = new OfflineAudioContext(1, 1, 22050);
      }
      return this.analysisDecodeCtx;
    }
    return this.ensureContext().ctx;
  }

  private beginPriorityLoad(): void {
    this.activePriorityLoads += 1;
  }

  private endPriorityLoad(): void {
    this.activePriorityLoads = Math.max(0, this.activePriorityLoads - 1);
    if (this.activePriorityLoads === 0 && this.priorityIdleWaiters.length > 0) {
      const waiters = this.priorityIdleWaiters.splice(0, this.priorityIdleWaiters.length);
      for (const resolve of waiters) resolve();
    }
  }

  public waitForPriorityLoadIdle(): Promise<void> {
    if (this.activePriorityLoads === 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      this.priorityIdleWaiters.push(resolve);
    });
  }

  private decodeTrackAudio(
    trackId: string,
    file: AudioSource,
    priority = false,
    signal?: AbortSignal,
    onBeforeDecode?: (byteLength: number) => void
  ): Promise<AudioBuffer> {
    const cached = this.getCachedBuffer(trackId);
    if (cached) return Promise.resolve(cached);

    const existing = this.inFlightDecodes.get(trackId);
    if (existing && !existing.signal?.aborted) {
      return existing.promise;
    }

    const { ctx } = this.ensureContext();
    if (priority) this.beginPriorityLoad();

    let promise!: Promise<AudioBuffer>;
    promise = (async () => {
      try {
        const arrayBuffer = await readAudioSourceBuffer(file, signal);
        if (signal?.aborted) {
          throw new DOMException('Decodificación cancelada.', 'AbortError');
        }
        onBeforeDecode?.(arrayBuffer.byteLength);
        const decoded = await ctx.decodeAudioData(arrayBuffer);
        if (signal?.aborted) {
          throw new DOMException('Decodificación cancelada.', 'AbortError');
        }
        this.putCachedBuffer(trackId, decoded);
        return decoded;
      } finally {
        const currentEntry = this.inFlightDecodes.get(trackId);
        if (currentEntry?.promise === promise) {
          this.inFlightDecodes.delete(trackId);
        }
        if (priority) this.endPriorityLoad();
      }
    })();

    this.inFlightDecodes.set(trackId, { promise, signal });
    return promise;
  }

  public warmUpMixPair(
    trackIdA: string,
    fileA: AudioSource | undefined,
    trackIdB: string,
    fileB: AudioSource | undefined
  ): void {
    if (this.lowMemoryDevice) return;
    if (fileA && !this.getCachedBuffer(trackIdA)) {
      void this.decodeTrackAudio(trackIdA, fileA, false).catch(() => {});
    }
    if (fileB && !this.getCachedBuffer(trackIdB)) {
      void this.decodeTrackAudio(trackIdB, fileB, false).catch(() => {});
    }
  }

  private getMixPreviewSnapshot(): MixPreviewSnapshot {
    if (!this.previewSession) {
      return {
        active: false,
        playing: false,
        relSec: 0,
        preRollSec: 0,
        mixDurSec: 0,
        postRollSec: 0,
      };
    }
    return {
      active: true,
      playing: this.previewSession.playing,
      relSec: this.getPreviewRelSec(),
      preRollSec: this.previewSession.preRollSec,
      mixDurSec: this.previewSession.plan.mixWallDurSec,
      postRollSec: this.previewSession.postRollSec,
    };
  }

  private getPreviewRelSec(): number {
    const s = this.previewSession;
    if (!s) return 0;
    if (!s.playing || !this.ctx) return s.pausedRelSec;
    const elapsed = Math.max(0, this.ctx.currentTime - s.anchorCtxTime);
    return s.anchorRelSec + elapsed;
  }

  public restorePausedSession(trackId: string, currentTime: number, duration: number): void {
    if (this.decks) {
      const active = this.decks[this.activeDeckId];
      if (active.getTrackId() || active.getStatus() !== 'idle') return;
    }
    const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
    const safeTime =
      safeDuration > 0
        ? clamp(Number.isFinite(currentTime) ? currentTime : 0, 0, Math.max(0, safeDuration - 0.5))
        : Math.max(0, Number.isFinite(currentTime) ? currentTime : 0);
    this.restoredPausedSession = {
      trackId,
      currentTime: safeTime,
      duration: safeDuration,
    };
    this.emitTime(true);
    this.emitState();
  }

  public getRestoredPausedSession(): {
    trackId: string;
    currentTime: number;
    duration: number;
  } | null {
    return this.restoredPausedSession;
  }

  public getState(): EngineStateSnapshot {
    const mixPreview = this.getMixPreviewSnapshot();
    const autoMixInProgress = Boolean(
      this.armedAutoMix?.triggered ||
        (this.armedSimpleCrossfade?.triggered && this.armedSimpleCrossfade.crossfadeSec > 0)
    );

    if (!this.decks) {
      if (this.restoredPausedSession) {
        return {
          activeDeck: this.activeDeckId,
          status: 'paused',
          currentTrackId: this.restoredPausedSession.trackId,
          preloadedTrackId: null,
          duration: this.restoredPausedSession.duration,
          volume: this.volume,
          muted: this.muted,
          errorMessage: this.errorMessage,
          autoMixInProgress,
          mixOutPointSec: null,
          mixPreview,
        };
      }
      return {
        activeDeck: this.activeDeckId,
        status: 'idle',
        currentTrackId: null,
        preloadedTrackId: null,
        duration: 0,
        volume: this.volume,
        muted: this.muted,
        errorMessage: this.errorMessage,
        autoMixInProgress,
        mixOutPointSec: null,
        mixPreview,
      };
    }

    const active = this.decks[this.activeDeckId];
    const inactive = this.decks[this.getInactiveDeckId()];
    const activeTrackId = active.getTrackId();
    const activeDuration = active.getDuration();
    const inactiveTrackId = inactive.getTrackId();
    const rawStatus = active.getStatus();
    if (!activeTrackId && rawStatus === 'idle' && this.restoredPausedSession) {
      return {
        activeDeck: this.activeDeckId,
        status: 'paused',
        currentTrackId: this.restoredPausedSession.trackId,
        preloadedTrackId: null,
        duration: this.restoredPausedSession.duration,
        volume: this.volume,
        muted: this.muted,
        errorMessage: this.errorMessage,
        autoMixInProgress,
        mixOutPointSec: null,
        mixPreview,
      };
    }
    const effectiveStatus: DeckStatus =
      this.previewSession && rawStatus !== 'loading' && rawStatus !== 'error'
        ? this.previewSession.playing
          ? 'playing'
          : 'paused'
        : rawStatus;

    const mixOutPointSec =
      !this.previewSession &&
      this.armedAutoMix &&
      activeTrackId &&
      this.armedAutoMix.config.fromTrackId === activeTrackId
        ? clamp(
            this.armedAutoMix.config.timing.outPointSecA,
            0.5,
            activeDuration > 0 ? activeDuration : this.armedAutoMix.config.timing.outPointSecA
          )
        : null;

    return {
      activeDeck: this.activeDeckId,
      status: effectiveStatus,
      currentTrackId: activeTrackId,
      preloadedTrackId:
        inactiveTrackId && inactive.getStatus() === 'ready' ? inactiveTrackId : null,
      duration: activeDuration,
      volume: this.volume,
      muted: this.muted,
      errorMessage: this.errorMessage,
      autoMixInProgress,
      mixOutPointSec,
      mixPreview,
    };
  }

  public getPosition(): { currentTime: number; duration: number; previewRelSec: number | null } {
    const previewRelSec = this.previewSession ? this.getPreviewRelSec() : null;
    if (!this.decks) {
      if (this.restoredPausedSession) {
        return {
          currentTime: this.restoredPausedSession.currentTime,
          duration: this.restoredPausedSession.duration,
          previewRelSec,
        };
      }
      return { currentTime: 0, duration: 0, previewRelSec };
    }
    const active = this.decks[this.activeDeckId];
    if (!active.getTrackId() && this.restoredPausedSession) {
      return {
        currentTime: this.restoredPausedSession.currentTime,
        duration: this.restoredPausedSession.duration,
        previewRelSec,
      };
    }
    return {
      currentTime: active.getCurrentTime(),
      duration: active.getDuration(),
      previewRelSec,
    };
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  public setAutoGainEnabled(enabled: boolean): void {
    this.autoGainEnabled = enabled;
  }

  public getAutoGainEnabled(): boolean {
    return this.autoGainEnabled;
  }

  public armAutoMixTransition(params: {
    config: MixTransitionConfig;
    nextFile: AudioSource;
    analysisA?: TrackAnalysis;
    analysisB?: TrackAnalysis;
  }): void {
    this.clearSimpleCrossfade();
    const plan = resolveBeatmatchPlan(
      params.analysisA?.bpm,
      params.analysisB?.bpm,
      params.config.bars,
      params.config.timing.beatSync,
      params.config.timing.tempoRampMode,
      params.config.timing.maxTempoDeltaPct,
      Boolean(params.config.timing.keyLock)
    );

    this.armedAutoMix = {
      config: params.config,
      nextFile: params.nextFile,
      analysisA: params.analysisA,
      analysisB: params.analysisB,
      plan,
      triggered: false,
      startCtxTime: 0,
      endCtxTime: 0,
      incomingDeckId: null,
    };

    // Aseguramos precarga inmediata del AudioWorklet si usa Key Lock / Key Shift.
    // El audio del track entrante se carga desde caché si existe o de forma perezosa desde tickScheduler (~25 s antes).
    if (this.decks) {
      if (
        params.config.timing.keyLock ||
        (params.config.timing.keyShiftA ?? 0) !== 0 ||
        (params.config.timing.keyShiftB ?? 0) !== 0
      ) {
        void this.decks.A.ensurePitchShifterReady();
        void this.decks.B.ensurePitchShifterReady();
      }
      const cachedNext = this.getCachedBuffer(params.config.toTrackId);
      const inactive = this.decks[this.getInactiveDeckId()];
      if (cachedNext && !inactive.hasLoadedTrack(params.config.toTrackId)) {
        inactive.loadFromBuffer(params.config.toTrackId, cachedNext);
      }
    }
    this.syncScheduler();
    this.emitState();
  }

  public clearAutoMixTransition(fadeOutSec = 0): void {
    if (!this.armedAutoMix) return;
    const wasTriggered = this.armedAutoMix.triggered;
    if (wasTriggered && this.decks) {
      const inactive = this.decks[this.getInactiveDeckId()];
      if (fadeOutSec > 0) {
        inactive.stop(fadeOutSec);
        inactive.markNeedsProcessingReset();
        this.decks[this.activeDeckId].markNeedsProcessingReset();
      } else {
        inactive.stop();
        inactive.resetProcessing();
        this.decks[this.activeDeckId].resetProcessing();
      }
    }
    this.armedAutoMix = null;
    this.syncScheduler();
    this.emitState();
  }

  public armSimpleCrossfade(params: {
    fromTrackId: string;
    toTrackId: string;
    nextFile: AudioSource;
    crossfadeSec: number;
    nextTrimDb?: number;
  }): void {
    this.clearAutoMixTransition();
    const safeSec = clamp(Math.round(params.crossfadeSec), 0, 12);

    // Si ya está armado el mismo par y todavía no disparó, actualizamos parámetros sin resetear precarga.
    if (
      this.armedSimpleCrossfade &&
      !this.armedSimpleCrossfade.triggered &&
      this.armedSimpleCrossfade.fromTrackId === params.fromTrackId &&
      this.armedSimpleCrossfade.toTrackId === params.toTrackId
    ) {
      this.armedSimpleCrossfade.crossfadeSec = safeSec;
      this.armedSimpleCrossfade.nextTrimDb = params.nextTrimDb ?? 0;
      this.syncScheduler();
      return;
    }

    if (this.armedSimpleCrossfade?.triggered && this.decks) {
      const inactive = this.decks[this.getInactiveDeckId()];
      inactive.stop();
      inactive.resetProcessing();
      this.decks[this.activeDeckId].resetProcessing();
    }

    this.armedSimpleCrossfade = {
      fromTrackId: params.fromTrackId,
      toTrackId: params.toTrackId,
      nextFile: params.nextFile,
      crossfadeSec: safeSec,
      nextTrimDb: params.nextTrimDb ?? 0,
      triggered: false,
      startCtxTime: 0,
      endCtxTime: 0,
      incomingDeckId: null,
    };

    if (this.decks) {
      const cachedNext = this.getCachedBuffer(params.toTrackId);
      const inactive = this.decks[this.getInactiveDeckId()];
      if (cachedNext && !inactive.hasLoadedTrack(params.toTrackId)) {
        inactive.loadFromBuffer(params.toTrackId, cachedNext);
      }
    }
    this.syncScheduler();
  }

  public clearSimpleCrossfade(fadeOutSec = 0): void {
    if (!this.armedSimpleCrossfade) return;
    if (this.armedSimpleCrossfade.triggered && this.decks) {
      const inactive = this.decks[this.getInactiveDeckId()];
      if (fadeOutSec > 0) {
        inactive.stop(fadeOutSec);
        inactive.markNeedsProcessingReset();
        this.decks[this.activeDeckId].markNeedsProcessingReset();
      } else {
        inactive.stop();
        inactive.resetProcessing();
        this.decks[this.activeDeckId].resetProcessing();
      }
    }
    this.armedSimpleCrossfade = null;
    this.syncScheduler();
    this.emitState();
  }

  private tickScheduler(): void {
    if (!this.ctx || !this.decks) return;

    // 1) Vigilar finalización natural del Preview en Modo Mix
    if (this.previewSession && this.previewSession.playing) {
      const rel = this.getPreviewRelSec();
      const maxRel = this.previewSession.plan.mixWallDurSec + this.previewSession.postRollSec;
      if (rel >= maxRel) {
        this.pauseMixPreview();
        if (this.previewSession) {
          this.previewSession.pausedRelSec = -this.previewSession.preRollSec;
        }
        this.emitTime(true);
        this.emitState();
      }
      return;
    }

    // 2) Lookahead scheduler para Auto-Mix en reproducción de playlists
    const armed = this.armedAutoMix;
    if (!armed) {
      // 3) Crossfade simple (0 = Gapless, 1..12 s = equal-power puro sin DSP extra)
      const simple = this.armedSimpleCrossfade;
      if (!simple) return;

      const activeDeck = this.decks[this.activeDeckId];
      const inactiveId = this.getInactiveDeckId();
      const inactiveDeck = this.decks[inactiveId];

      if (simple.triggered) {
        if (this.ctx.currentTime >= simple.endCtxTime) {
          const nextTrackId = simple.toTrackId;
          const incomingId = simple.incomingDeckId ?? inactiveId;
          const incomingDeck = this.decks[incomingId];
          const incomingEndedEarly = incomingDeck.getStatus() === 'ready';
          // Conmutar deck activo ANTES de limpiar el saliente para evitar un frame transitorio 'idle'/null.
          this.activeDeckId = incomingId;
          this.armedSimpleCrossfade = null;
          activeDeck.clear();
          this.syncTicker();
          this.emitTime(true);
          this.emitState();
          for (const listener of this.autoMixCommitListeners) {
            listener(nextTrackId);
          }
          if (incomingEndedEarly) {
            for (const listener of this.endedListeners) {
              listener(nextTrackId);
            }
          }
        }
        return;
      }

      if (
        activeDeck.getStatus() !== 'playing' ||
        activeDeck.getTrackId() !== simple.fromTrackId
      ) {
        return;
      }

      const posA = activeDeck.getCurrentTime();
      const durA = activeDeck.getDuration();
      if (durA <= 1.5) return;
      const remainingA = Math.max(0, durA - posA);

      if (!inactiveDeck.hasLoadedTrack(simple.toTrackId)) {
        const cachedNext = this.getCachedBuffer(simple.toTrackId);
        if (cachedNext) {
          inactiveDeck.loadFromBuffer(simple.toTrackId, cachedNext);
        } else {
          if (
            !simple.preloadFailed &&
            !inactiveDeck.isLoadingTrack(simple.toTrackId) &&
            remainingA <= Math.max(22, simple.crossfadeSec + 10)
          ) {
            void this.preloadNext(simple.toTrackId, simple.nextFile);
          }
          return;
        }
      }

      const durB = inactiveDeck.getDuration();
      const requestedFade = simple.crossfadeSec;

      if (requestedFade <= 0) {
        // Modo Gapless (0 s): dispara el siguiente track exacto al terminar el actual
        if (remainingA <= LOOKAHEAD_WINDOW_SEC && remainingA >= 0.01) {
          const startCtx = this.ctx.currentTime + Math.max(0.015, remainingA);
          const effectiveTrim = this.autoGainEnabled ? simple.nextTrimDb : 0;
          inactiveDeck.resetProcessing();
          inactiveDeck.setInputTrimDb(effectiveTrim, startCtx);
          inactiveDeck.playScheduled({
            startCtxTime: startCtx,
            offsetSec: 0,
            initialRate: 1,
            rateSegments: [],
            tailRate: 1,
          });
          simple.triggered = true;
          simple.startCtxTime = startCtx;
          simple.endCtxTime = startCtx + 0.02;
          simple.incomingDeckId = inactiveId;
        }
        return;
      }

      const targetFadeDur = Math.min(requestedFade, durA * 0.4, Math.max(0.8, durB * 0.4));
      const remainingToFade = remainingA - targetFadeDur;
      const inNormalWindow = remainingToFade <= LOOKAHEAD_WINDOW_SEC && remainingToFade >= -0.2;
      const inLateCatchWindow = remainingToFade < -0.2 && remainingA >= 0.7;

      if (inNormalWindow || inLateCatchWindow) {
        const startCtx =
          this.ctx.currentTime + (inNormalWindow ? Math.max(0.02, remainingToFade) : 0.025);
        const effectiveFade = inNormalWindow
          ? targetFadeDur
          : clamp(remainingA - 0.06, 0.5, targetFadeDur);
        const endCtx = startCtx + effectiveFade;

        activeDeck.scheduleLiveRateRamp(startCtx, endCtx, 1, 1, endCtx + 0.05);
        activeDeck.scheduleTransitionCurves(
          startCtx,
          effectiveFade,
          SIMPLE_FADE_OUT_CURVE,
          0,
          false,
          120
        );

        const effectiveTrim = this.autoGainEnabled ? simple.nextTrimDb : 0;
        inactiveDeck.resetProcessing();
        inactiveDeck.setInputTrimDb(effectiveTrim, startCtx);
        inactiveDeck.scheduleTransitionCurves(
          startCtx,
          effectiveFade,
          SIMPLE_FADE_IN_CURVE,
          0,
          true,
          120
        );
        inactiveDeck.playScheduled({
          startCtxTime: startCtx,
          offsetSec: 0,
          initialRate: 1,
          rateSegments: [],
          tailRate: 1,
        });

        simple.triggered = true;
        simple.startCtxTime = startCtx;
        simple.endCtxTime = endCtx;
        simple.incomingDeckId = inactiveId;
        this.emitState();
      }
      return;
    }

    const activeDeck = this.decks[this.activeDeckId];
    const inactiveId = this.getInactiveDeckId();
    const inactiveDeck = this.decks[inactiveId];

    // Si ya se disparó la transición, esperar a que termine para conmutar el deck activo.
    if (armed.triggered) {
      if (this.ctx.currentTime >= armed.endCtxTime) {
        const nextTrackId = armed.config.toTrackId;
        const incomingId = armed.incomingDeckId ?? inactiveId;
        const incomingDeck = this.decks[incomingId];
        const incomingEndedEarly = incomingDeck.getStatus() === 'ready';
        // Conmutar deck activo ANTES de limpiar el saliente para evitar un frame transitorio 'idle'/null.
        this.activeDeckId = incomingId;
        this.armedAutoMix = null;
        activeDeck.clear();
        this.syncTicker();
        this.emitTime(true);
        this.emitState();
        for (const listener of this.autoMixCommitListeners) {
          listener(nextTrackId);
        }
        if (incomingEndedEarly) {
          for (const listener of this.endedListeners) {
            listener(nextTrackId);
          }
        }
      }
      return;
    }

    if (
      activeDeck.getStatus() !== 'playing' ||
      activeDeck.getTrackId() !== armed.config.fromTrackId
    ) {
      return;
    }

    const posA = activeDeck.getCurrentTime();
    const durA = activeDeck.getDuration();
    const outA = armed.config.timing.outPointSecA;
    const remainingToMix = outA - posA;

    if (!inactiveDeck.hasLoadedTrack(armed.config.toTrackId)) {
      const cachedNext = this.getCachedBuffer(armed.config.toTrackId);
      if (cachedNext) {
        inactiveDeck.loadFromBuffer(armed.config.toTrackId, cachedNext);
      } else {
        if (
          !armed.preloadFailed &&
          !inactiveDeck.isLoadingTrack(armed.config.toTrackId) &&
          remainingToMix <= 25
        ) {
          void this.preloadNext(armed.config.toTrackId, armed.nextFile);
        }
        return;
      }
    }

    const remainingA = Math.max(0, durA - posA);
    const inNormalWindow = remainingToMix <= LOOKAHEAD_WINDOW_SEC && remainingToMix >= -0.2;
    const inLateCatchWindow = remainingToMix < -0.2 && remainingA >= 1.2;

    if (inNormalWindow || inLateCatchWindow) {
      const startCtx = this.ctx.currentTime + (inNormalWindow ? Math.max(0.02, remainingToMix) : 0.03);
      const { plan, config } = armed;
      const effectiveMixDur = inNormalWindow
        ? plan.mixWallDurSec
        : clamp(plan.mixWallDurSec, 1.0, Math.max(1.0, remainingA - 0.12));
      const endCtx = startCtx + effectiveMixDur;

      // Programar Deck A (saliente)
      if (Math.abs(plan.rateEndA - plan.rateStartA) > 0.0005) {
        activeDeck.scheduleLiveRateRamp(
          startCtx,
          endCtx,
          plan.rateStartA,
          plan.rateEndA,
          endCtx + 0.06
        );
      } else {
        activeDeck.scheduleLiveRateRamp(startCtx, endCtx, 1, 1, endCtx + 0.06);
      }
      activeDeck.scheduleTransitionCurves(
        startCtx,
        effectiveMixDur,
        config.curves.deckA,
        0,
        false,
        plan.bpmA
      );
      activeDeck.schedulePitchCompensation({
        startCtxTime: startCtx,
        durationSec: effectiveMixDur,
        keyLock: Boolean(config.timing.keyLock),
        keyShiftSemitones: config.timing.keyShiftA ?? 0,
        rateStart: plan.rateStartA,
        rateEnd: plan.rateEndA,
        postResetRate: 1,
      });

      // Programar Deck B (entrante) sample-accurate
      const segmentsB: RateSegment[] = [];
      if (Math.abs(plan.rateEndB - plan.rateStartB) > 0.0005) {
        segmentsB.push({
          startCtx,
          endCtx,
          rateStart: plan.rateStartB,
          rateEnd: plan.rateEndB,
        });
      }
      if (plan.postMixRampSecB > 0) {
        segmentsB.push({
          startCtx: endCtx,
          endCtx: endCtx + plan.postMixRampSecB,
          rateStart: plan.rateEndB,
          rateEnd: 1,
        });
      }

      inactiveDeck.resetProcessing();
      inactiveDeck.setInputTrimDb(
        this.autoGainEnabled ? (armed.analysisB?.autoGainDb ?? 0) : 0,
        startCtx
      );
      inactiveDeck.scheduleTransitionCurves(
        startCtx,
        effectiveMixDur,
        config.curves.deckB,
        0,
        true,
        plan.effectiveBpmB
      );
      inactiveDeck.schedulePitchCompensation({
        startCtxTime: startCtx,
        durationSec: effectiveMixDur,
        keyLock: Boolean(config.timing.keyLock),
        keyShiftSemitones: config.timing.keyShiftB ?? 0,
        rateStart: plan.rateStartB,
        rateEnd: plan.rateEndB,
        postResetRate: 1,
        postRampSec: plan.postMixRampSecB,
      });
      inactiveDeck.playScheduled({
        startCtxTime: startCtx,
        offsetSec: config.timing.inPointSecB,
        initialRate: plan.rateStartB,
        rateSegments: segmentsB,
        tailRate: 1,
      });

      armed.triggered = true;
      armed.startCtxTime = startCtx;
      armed.endCtxTime = endCtx;
      armed.incomingDeckId = inactiveId;
      this.emitState();
    }
  }

  public async loadAndPlay(
    trackId: string,
    file: AudioSource,
    trimDb = 0,
    options?: { autoAdvance?: boolean; fadeInSec?: number; startOffsetSec?: number }
  ): Promise<number> {
    this.restoredPausedSession = null;
    const requestedStartOffset =
      options?.startOffsetSec && Number.isFinite(options.startOffsetSec) && options.startOffsetSec > 0
        ? options.startOffsetSec
        : 0;
    const resolveOffset = (dur: number): number =>
      requestedStartOffset > 0 && dur > 1
        ? clamp(requestedStartOffset, 0, Math.max(0, dur - 0.5))
        : 0;

    const wasPlaying = Boolean(
      this.decks &&
        (this.decks[this.activeDeckId].getStatus() === 'playing' ||
          this.armedAutoMix?.triggered ||
          this.armedSimpleCrossfade?.triggered)
    );
    const fadeOutSec = wasPlaying ? MICRO_FADE_SWITCH_OUT_SEC : 0;
    const fadeInSec =
      options?.fadeInSec ??
      (options?.autoAdvance ? MICRO_FADE_AUTO_ADVANCE_IN_SEC : MICRO_FADE_SWITCH_IN_SEC);

    this.cancelPendingSleepFade();
    this.stopMixPreview();
    this.clearAutoMixTransition(fadeOutSec);
    this.clearSimpleCrossfade(fadeOutSec);

    const token = ++this.playRequestToken;
    this.preloadRequestToken++;
    this.previewRequestToken++;
    this.abortPreviewLoad();
    this.abortPreload(trackId);
    this.abortActiveLoad();
    this.errorMessage = null;

    await this.resumeContextIfNeeded();
    if (token !== this.playRequestToken) return 0;

    const { ctx, decks } = this.ensureContext();
    const currentDeck = decks[this.activeDeckId];
    const inactiveDeckId = this.getInactiveDeckId();
    const inactiveDeck = decks[inactiveDeckId];
    const effectiveTrim = this.autoGainEnabled ? trimDb : 0;

    if (inactiveDeck.hasLoadedTrack(trackId)) {
      this.activeDeckId = inactiveDeckId;
      currentDeck.clear(fadeOutSec);
      inactiveDeck.resetProcessing();
      inactiveDeck.setInputTrimDb(effectiveTrim);
      const dur = inactiveDeck.getDuration();
      inactiveDeck.play(resolveOffset(dur), {
        fadeInSec,
        startDelaySec: wasPlaying ? MICRO_FADE_SWITCH_OVERLAP_DELAY_SEC : 0,
        duckExistingFades: true,
      });
      this.syncTicker();
      this.emitTime(true);
      this.emitState();
      return dur;
    }

    if (currentDeck.hasLoadedTrack(trackId)) {
      const existingBuf = currentDeck.getAudioBuffer();
      if (wasPlaying && existingBuf) {
        const duration = inactiveDeck.loadFromBuffer(trackId, existingBuf);
        this.activeDeckId = inactiveDeckId;
        currentDeck.clear(fadeOutSec);
        inactiveDeck.resetProcessing();
        inactiveDeck.setInputTrimDb(effectiveTrim);
        inactiveDeck.play(resolveOffset(duration), {
          fadeInSec,
          startDelaySec: MICRO_FADE_SWITCH_OVERLAP_DELAY_SEC,
          duckExistingFades: true,
        });
        this.syncTicker();
        this.emitTime(true);
        this.emitState();
        return duration;
      }
      currentDeck.resetProcessing();
      currentDeck.setInputTrimDb(effectiveTrim);
      const dur = currentDeck.getDuration();
      currentDeck.play(resolveOffset(dur), { fadeInSec, duckExistingFades: true });
      this.syncTicker();
      this.emitTime(true);
      this.emitState();
      return dur;
    }

    const cached = this.getCachedBuffer(trackId);
    if (cached) {
      if (wasPlaying) {
        const duration = inactiveDeck.loadFromBuffer(trackId, cached);
        this.activeDeckId = inactiveDeckId;
        currentDeck.clear(fadeOutSec);
        inactiveDeck.resetProcessing();
        inactiveDeck.setInputTrimDb(effectiveTrim);
        inactiveDeck.play(resolveOffset(duration), {
          fadeInSec,
          startDelaySec: MICRO_FADE_SWITCH_OVERLAP_DELAY_SEC,
          duckExistingFades: true,
        });
        this.syncTicker();
        this.emitTime(true);
        this.emitState();
        return duration;
      }
      currentDeck.stop(0);
      const duration = currentDeck.loadFromBuffer(trackId, cached);
      currentDeck.resetProcessing();
      currentDeck.setInputTrimDb(effectiveTrim);
      currentDeck.play(resolveOffset(duration), { fadeInSec, duckExistingFades: true });
      this.syncTicker();
      this.emitTime(true);
      this.emitState();
      return duration;
    }

    const controller = new AbortController();
    this.activeLoadAbortController = controller;

    if (wasPlaying) {
      const switchStartedCtx = ctx.currentTime;
      inactiveDeck.clear(0);
      this.activeDeckId = inactiveDeckId;
      currentDeck.clear(fadeOutSec);
      this.evictCacheBeforeDecode(trackId, true);
      let duration = 0;
      try {
        duration = await inactiveDeck.load(trackId, file, (src) =>
          this.decodeTrackAudio(trackId, src, true, controller.signal, (byteLength) => {
            if (this.lowMemoryDevice || byteLength >= LARGE_AUDIO_FILE_BYTES) {
              currentDeck.duckFadingSources(0);
            }
          })
        );
      } finally {
        if (this.activeLoadAbortController === controller) {
          this.activeLoadAbortController = null;
        }
      }
      if (token !== this.playRequestToken || !inactiveDeck.hasLoadedTrack(trackId)) {
        return 0;
      }

      const elapsed = ctx.currentTime - switchStartedCtx;
      const remainingDelay = Math.max(0, MICRO_FADE_SWITCH_OVERLAP_DELAY_SEC - elapsed);
      inactiveDeck.resetProcessing();
      inactiveDeck.setInputTrimDb(effectiveTrim);
      inactiveDeck.play(resolveOffset(duration), {
        fadeInSec,
        startDelaySec: remainingDelay,
        duckExistingFades: true,
      });
      this.syncTicker();
      this.emitTime(true);
      this.emitState();
      return duration;
    }

    if (
      inactiveDeck.isLoadingTrack(trackId) ||
      (this.lowMemoryDevice && inactiveDeck.getTrackId() !== trackId)
    ) {
      inactiveDeck.clear(0);
    }
    this.evictCacheBeforeDecode(trackId, true);
    currentDeck.stop(0);
    let duration = 0;
    try {
      duration = await currentDeck.load(trackId, file, (src) =>
        this.decodeTrackAudio(trackId, src, true, controller.signal)
      );
    } finally {
      if (this.activeLoadAbortController === controller) {
        this.activeLoadAbortController = null;
      }
    }
    if (token !== this.playRequestToken || !currentDeck.hasLoadedTrack(trackId)) {
      return 0;
    }

    currentDeck.resetProcessing();
    currentDeck.setInputTrimDb(effectiveTrim);
    currentDeck.play(resolveOffset(duration), { fadeInSec, duckExistingFades: true });
    this.syncTicker();
    this.emitTime(true);
    this.emitState();
    return duration;
  }

  public async preloadNext(trackId: string | null, file: AudioSource | null): Promise<void> {
    if (
      this.previewSession ||
      this.armedAutoMix?.triggered ||
      this.armedSimpleCrossfade?.triggered
    ) {
      return;
    }
    if (!this.decks) return;

    const activeDeck = this.decks[this.activeDeckId];
    const inactiveDeck = this.decks[this.getInactiveDeckId()];

    if (!trackId || !file) {
      this.preloadRequestToken++;
      this.abortPreload();
      if (inactiveDeck.getStatus() !== 'idle') {
        inactiveDeck.clear();
        this.emitState();
      }
      return;
    }

    // Nunca cancelar ni reiniciar una precarga que ya está cargada o en curso para el mismo track.
    if (
      activeDeck.getTrackId() === trackId ||
      inactiveDeck.hasLoadedTrack(trackId) ||
      inactiveDeck.isLoadingTrack(trackId)
    ) {
      return;
    }

    const cached = this.getCachedBuffer(trackId);
    if (cached) {
      inactiveDeck.loadFromBuffer(trackId, cached);
      this.emitState();
      return;
    }

    const token = ++this.preloadRequestToken;
    this.abortPreload(trackId);
    this.evictCacheBeforeDecode(trackId, false);

    const controller = new AbortController();
    this.preloadAbortController = controller;
    this.preloadTrackId = trackId;

    try {
      await inactiveDeck.load(trackId, file, (src) =>
        this.decodeTrackAudio(trackId, src, false, controller.signal)
      );
      if (this.preloadAbortController === controller) {
        this.preloadAbortController = null;
        this.preloadTrackId = null;
      }
      if (token !== this.preloadRequestToken) return;
      this.emitState();
    } catch (err) {
      if (this.preloadAbortController === controller) {
        this.preloadAbortController = null;
        this.preloadTrackId = null;
      }
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      if (!isAbort) {
        if (this.armedSimpleCrossfade?.toTrackId === trackId) {
          this.armedSimpleCrossfade.preloadFailed = true;
        }
        if (this.armedAutoMix?.config.toTrackId === trackId) {
          this.armedAutoMix.preloadFailed = true;
        }
      }
      if (token === this.preloadRequestToken) {
        inactiveDeck.clear();
        this.emitState();
      }
    }
  }

  /**
   * Inicia o reanuda la pre-escucha de una transición en el editor Modo Mix.
   * Soporta arrancar en pre-roll (< 0), en medio de la mezcla (0..mixDur) o en post-roll,
   * evaluando analíticamente las curvas y la integral del playbackRate.
   */
  public async startMixPreview(params: {
    fileA: AudioSource;
    fileB: AudioSource;
    config: MixTransitionConfig;
    analysisA?: TrackAnalysis;
    analysisB?: TrackAnalysis;
    startRelSec?: number;
  }): Promise<void> {
    const token = ++this.previewRequestToken;
    this.playRequestToken++;
    this.preloadRequestToken++;
    this.abortPreviewLoad();
    this.abortActiveLoad();
    this.abortPreload();
    this.armedAutoMix = null;
    this.armedSimpleCrossfade = null;
    this.errorMessage = null;

    await this.resumeContextIfNeeded();
    if (token !== this.previewRequestToken) return;

    const { ctx, decks } = this.ensureContext();
    const deckA = decks.A;
    const deckB = decks.B;

    deckA.stop();
    deckB.stop();

    // Preservar buffers ya decodificados incluso si Deck A y Deck B estaban invertidos.
    const existingBufA =
      (deckA.hasLoadedTrack(params.config.fromTrackId) ? deckA.getAudioBuffer() : null) ??
      (deckB.hasLoadedTrack(params.config.fromTrackId) ? deckB.getAudioBuffer() : null) ??
      this.getCachedBuffer(params.config.fromTrackId);
    const existingBufB =
      (deckB.hasLoadedTrack(params.config.toTrackId) ? deckB.getAudioBuffer() : null) ??
      (deckA.hasLoadedTrack(params.config.toTrackId) ? deckA.getAudioBuffer() : null) ??
      this.getCachedBuffer(params.config.toTrackId);

    const previewController = new AbortController();
    this.previewAbortController = previewController;

    const needDecodeA = !existingBufA;
    const needDecodeB = !existingBufB;

    if (existingBufA && !deckA.hasLoadedTrack(params.config.fromTrackId)) {
      deckA.loadFromBuffer(params.config.fromTrackId, existingBufA);
    }
    if (existingBufB && !deckB.hasLoadedTrack(params.config.toTrackId)) {
      deckB.loadFromBuffer(params.config.toTrackId, existingBufB);
    }

    try {
      if (needDecodeA && needDecodeB && this.lowMemoryDevice) {
        // En equipos de <=4 GB RAM decodificamos A y B en serie para reducir a la mitad el pico de RAM.
        this.evictCacheBeforeDecode(params.config.fromTrackId, true);
        await deckA.load(params.config.fromTrackId, params.fileA, (src) =>
          this.decodeTrackAudio(params.config.fromTrackId, src, true, previewController.signal)
        );
        if (token !== this.previewRequestToken) return;
        this.evictCacheBeforeDecode(params.config.toTrackId, true);
        await deckB.load(params.config.toTrackId, params.fileB, (src) =>
          this.decodeTrackAudio(params.config.toTrackId, src, true, previewController.signal)
        );
      } else if (needDecodeA || needDecodeB) {
        const loadPromises: Promise<number>[] = [];
        if (needDecodeA) {
          this.evictCacheBeforeDecode(params.config.fromTrackId, false);
          loadPromises.push(
            deckA.load(params.config.fromTrackId, params.fileA, (src) =>
              this.decodeTrackAudio(params.config.fromTrackId, src, true, previewController.signal)
            )
          );
        }
        if (needDecodeB) {
          this.evictCacheBeforeDecode(params.config.toTrackId, false);
          loadPromises.push(
            deckB.load(params.config.toTrackId, params.fileB, (src) =>
              this.decodeTrackAudio(params.config.toTrackId, src, true, previewController.signal)
            )
          );
        }
        await Promise.all(loadPromises);
      }
    } finally {
      if (this.previewAbortController === previewController) {
        this.previewAbortController = null;
      }
    }
    if (token !== this.previewRequestToken) return;

    const keyLock = Boolean(params.config.timing.keyLock);
    const keyShiftA = params.config.timing.keyShiftA ?? 0;
    const keyShiftB = params.config.timing.keyShiftB ?? 0;

    if (keyLock || keyShiftA !== 0 || keyShiftB !== 0) {
      await Promise.all([deckA.ensurePitchShifterReady(), deckB.ensurePitchShifterReady()]);
      if (token !== this.previewRequestToken) return;
    }

    const plan = resolveBeatmatchPlan(
      params.analysisA?.bpm,
      params.analysisB?.bpm,
      params.config.bars,
      params.config.timing.beatSync,
      params.config.timing.tempoRampMode,
      params.config.timing.maxTempoDeltaPct,
      keyLock
    );

    const durA = deckA.getDuration();
    const durB = deckB.getDuration();
    const outA = clamp(params.config.timing.outPointSecA, 0, Math.max(0, durA - 0.5));
    const inB = clamp(params.config.timing.inPointSecB, 0, Math.max(0, durB - 0.5));

    const preRollSec = Math.min(6, outA);
    const postRollSec = Math.min(6, Math.max(1, durB - inB - plan.consumedSecB));
    const totalEndRel = plan.mixWallDurSec + postRollSec;
    const relSec = clamp(params.startRelSec ?? -preRollSec, -preRollSec, totalEndRel - 0.05);

    const startCtx = ctx.currentTime + 0.03;
    this.activeDeckId = 'A';

    const trimA = this.autoGainEnabled ? (params.analysisA?.autoGainDb ?? 0) : 0;
    const trimB = this.autoGainEnabled ? (params.analysisB?.autoGainDb ?? 0) : 0;

    if (relSec < 0) {
      // Caso 1: Pre-roll antes del solapamiento
      const offsetA = Math.max(0, outA + relSec);
      const mixStartCtx = startCtx - relSec;
      const mixEndCtx = mixStartCtx + plan.mixWallDurSec;

      deckA.resetProcessing();
      deckA.setInputTrimDb(trimA);
      deckA.scheduleTransitionCurves(
        mixStartCtx,
        plan.mixWallDurSec,
        params.config.curves.deckA,
        0,
        false,
        plan.bpmA
      );
      deckA.schedulePitchCompensation({
        startCtxTime: mixStartCtx,
        durationSec: plan.mixWallDurSec,
        keyLock,
        keyShiftSemitones: keyShiftA,
        rateStart: plan.rateStartA,
        rateEnd: plan.rateEndA,
        postResetRate: 1,
      });

      const segA: RateSegment[] =
        Math.abs(plan.rateEndA - plan.rateStartA) > 0.0005
          ? [{ startCtx: mixStartCtx, endCtx: mixEndCtx, rateStart: plan.rateStartA, rateEnd: plan.rateEndA }]
          : [];

      deckA.playScheduled({
        startCtxTime: startCtx,
        offsetSec: offsetA,
        initialRate: 1,
        rateSegments: segA,
        tailRate: plan.rateEndA,
        stopAtCtxTime: mixEndCtx + 0.05,
      });

      const segB: RateSegment[] = [];
      if (Math.abs(plan.rateEndB - plan.rateStartB) > 0.0005) {
        segB.push({
          startCtx: mixStartCtx,
          endCtx: mixEndCtx,
          rateStart: plan.rateStartB,
          rateEnd: plan.rateEndB,
        });
      }
      if (plan.postMixRampSecB > 0) {
        segB.push({
          startCtx: mixEndCtx,
          endCtx: mixEndCtx + plan.postMixRampSecB,
          rateStart: plan.rateEndB,
          rateEnd: 1,
        });
      }

      deckB.resetProcessing();
      deckB.setInputTrimDb(trimB, mixStartCtx);
      deckB.scheduleTransitionCurves(
        mixStartCtx,
        plan.mixWallDurSec,
        params.config.curves.deckB,
        0,
        true,
        plan.effectiveBpmB
      );
      deckB.schedulePitchCompensation({
        startCtxTime: mixStartCtx,
        durationSec: plan.mixWallDurSec,
        keyLock,
        keyShiftSemitones: keyShiftB,
        rateStart: plan.rateStartB,
        rateEnd: plan.rateEndB,
        postResetRate: keyShiftB === 0 ? 1 : undefined,
        postRampSec: plan.postMixRampSecB,
      });
      deckB.playScheduled({
        startCtxTime: mixStartCtx,
        offsetSec: inB,
        initialRate: plan.rateStartB,
        rateSegments: segB,
        tailRate: 1,
      });
    } else if (relSec < plan.mixWallDurSec) {
      // Caso 2: En medio de la transición (evaluación analítica en u ∈ [0, 1))
      const u = clamp(relSec / Math.max(0.01, plan.mixWallDurSec), 0, 0.999);
      const remainingMixDur = Math.max(0.05, plan.mixWallDurSec - relSec);
      const mixEndCtx = startCtx + remainingMixDur;

      const offsetA = clamp(
        outA + integrateConsumedAudioSec(u, plan.mixWallDurSec, plan.rateStartA, plan.rateEndA),
        0,
        Math.max(0, durA - 0.05)
      );
      const rateNowA = rateAtProgress(u, plan.rateStartA, plan.rateEndA);

      const offsetB = clamp(
        inB + integrateConsumedAudioSec(u, plan.mixWallDurSec, plan.rateStartB, plan.rateEndB),
        0,
        Math.max(0, durB - 0.05)
      );
      const rateNowB = rateAtProgress(u, plan.rateStartB, plan.rateEndB);

      const segA: RateSegment[] =
        Math.abs(plan.rateEndA - rateNowA) > 0.0005
          ? [{ startCtx, endCtx: mixEndCtx, rateStart: rateNowA, rateEnd: plan.rateEndA }]
          : [];

      deckA.applyStaticCurveValues(params.config.curves.deckA, u, plan.bpmA);
      deckA.setInputTrimDb(trimA);
      deckA.scheduleTransitionCurves(
        startCtx,
        remainingMixDur,
        params.config.curves.deckA,
        u,
        false,
        plan.bpmA
      );
      deckA.schedulePitchCompensation({
        startCtxTime: startCtx,
        durationSec: remainingMixDur,
        keyLock,
        keyShiftSemitones: keyShiftA,
        rateStart: rateNowA,
        rateEnd: plan.rateEndA,
        postResetRate: 1,
      });
      deckA.playScheduled({
        startCtxTime: startCtx,
        offsetSec: offsetA,
        initialRate: rateNowA,
        rateSegments: segA,
        tailRate: plan.rateEndA,
        stopAtCtxTime: mixEndCtx + 0.05,
      });

      const segB: RateSegment[] = [];
      if (Math.abs(plan.rateEndB - rateNowB) > 0.0005) {
        segB.push({ startCtx, endCtx: mixEndCtx, rateStart: rateNowB, rateEnd: plan.rateEndB });
      }
      if (plan.postMixRampSecB > 0) {
        segB.push({
          startCtx: mixEndCtx,
          endCtx: mixEndCtx + plan.postMixRampSecB,
          rateStart: plan.rateEndB,
          rateEnd: 1,
        });
      }

      deckB.applyStaticCurveValues(params.config.curves.deckB, u, plan.effectiveBpmB);
      deckB.setInputTrimDb(trimB);
      deckB.scheduleTransitionCurves(
        startCtx,
        remainingMixDur,
        params.config.curves.deckB,
        u,
        true,
        plan.effectiveBpmB
      );
      deckB.schedulePitchCompensation({
        startCtxTime: startCtx,
        durationSec: remainingMixDur,
        keyLock,
        keyShiftSemitones: keyShiftB,
        rateStart: rateNowB,
        rateEnd: plan.rateEndB,
        postResetRate: keyShiftB === 0 ? 1 : undefined,
        postRampSec: plan.postMixRampSecB,
      });
      deckB.playScheduled({
        startCtxTime: startCtx,
        offsetSec: offsetB,
        initialRate: rateNowB,
        rateSegments: segB,
        tailRate: 1,
      });
    } else {
      // Caso 3: Post-roll tras terminar el solapamiento (solo suena Deck B limpio)
      const afterMixSec = relSec - plan.mixWallDurSec;
      const offsetB = clamp(inB + plan.consumedSecB + afterMixSec, 0, Math.max(0, durB - 0.05));
      deckB.resetProcessing();
      deckB.setInputTrimDb(trimB);
      deckB.schedulePitchCompensation({
        startCtxTime: startCtx,
        durationSec: 1,
        keyLock: false,
        keyShiftSemitones: keyShiftB,
        rateStart: 1,
        rateEnd: 1,
      });
      deckB.playScheduled({
        startCtxTime: startCtx,
        offsetSec: offsetB,
        initialRate: 1,
        tailRate: 1,
      });
    }

    this.previewSession = {
      fileA: params.fileA,
      fileB: params.fileB,
      config: params.config,
      analysisA: params.analysisA,
      analysisB: params.analysisB,
      plan,
      preRollSec,
      postRollSec,
      playing: true,
      anchorCtxTime: startCtx,
      anchorRelSec: relSec,
      pausedRelSec: relSec,
    };

    this.syncTicker();
    this.emitTime(true);
    this.emitState();
  }

  public pauseMixPreview(): void {
    if (!this.previewSession || !this.decks) return;
    const rel = this.getPreviewRelSec();
    this.previewSession.pausedRelSec = rel;
    this.previewSession.playing = false;
    this.decks.A.stop(MICRO_FADE_PREVIEW_PAUSE_SEC);
    this.decks.B.stop(MICRO_FADE_PREVIEW_PAUSE_SEC);
    this.syncTicker();
    this.emitTime(true);
    this.emitState();
  }

  public async toggleMixPreview(): Promise<void> {
    if (!this.previewSession) return;
    if (this.previewSession.playing) {
      this.pauseMixPreview();
    } else {
      await this.startMixPreview({
        fileA: this.previewSession.fileA,
        fileB: this.previewSession.fileB,
        config: this.previewSession.config,
        analysisA: this.previewSession.analysisA,
        analysisB: this.previewSession.analysisB,
        startRelSec: this.previewSession.pausedRelSec,
      });
    }
  }

  public async seekMixPreview(relSec: number): Promise<void> {
    if (!this.previewSession) return;
    const session = this.previewSession;
    const clamped = clamp(
      relSec,
      -session.preRollSec,
      session.plan.mixWallDurSec + session.postRollSec - 0.05
    );
    if (session.playing) {
      await this.startMixPreview({
        fileA: session.fileA,
        fileB: session.fileB,
        config: session.config,
        analysisA: session.analysisA,
        analysisB: session.analysisB,
        startRelSec: clamped,
      });
    } else {
      session.pausedRelSec = clamped;
      this.emitTime(true);
      this.emitState();
    }
  }

  public updateMixPreviewConfig(params: {
    config: MixTransitionConfig;
    analysisA?: TrackAnalysis;
    analysisB?: TrackAnalysis;
  }): void {
    const session = this.previewSession;
    if (!session) return;
    if (
      session.config.fromTrackId !== params.config.fromTrackId ||
      session.config.toTrackId !== params.config.toTrackId
    ) {
      return;
    }

    const plan = resolveBeatmatchPlan(
      params.analysisA?.bpm,
      params.analysisB?.bpm,
      params.config.bars,
      params.config.timing.beatSync,
      params.config.timing.tempoRampMode,
      params.config.timing.maxTempoDeltaPct,
      Boolean(params.config.timing.keyLock)
    );

    session.config = params.config;
    session.analysisA = params.analysisA;
    session.analysisB = params.analysisB;
    session.plan = plan;

    if (this.decks) {
      const durA = this.decks.A.getDuration();
      const durB = this.decks.B.getDuration();
      const outA = clamp(params.config.timing.outPointSecA, 0, Math.max(0, durA - 0.5));
      const inB = clamp(params.config.timing.inPointSecB, 0, Math.max(0, durB - 0.5));
      session.preRollSec = Math.min(6, outA);
      session.postRollSec = Math.min(6, Math.max(1, durB - inB - plan.consumedSecB));
      if (!session.playing) {
        session.pausedRelSec = clamp(
          session.pausedRelSec,
          -session.preRollSec,
          plan.mixWallDurSec + session.postRollSec - 0.05
        );
      }
    }
  }

  /**
   * Re-sincroniza suavemente una pre-escucha en reproducción tras terminar de arrastrar
   * un punto o curva en el canvas, sin entrecortar el audio durante el arrastre.
   */
  public async resyncMixPreviewLive(): Promise<void> {
    const session = this.previewSession;
    if (!session || !session.playing) return;
    const currentRel = this.getPreviewRelSec();
    await this.startMixPreview({
      fileA: session.fileA,
      fileB: session.fileB,
      config: session.config,
      analysisA: session.analysisA,
      analysisB: session.analysisB,
      startRelSec: currentRel,
    });
  }

  public stopMixPreview(): void {
    this.abortPreviewLoad();
    if (!this.previewSession) return;
    this.previewRequestToken++;
    this.previewSession = null;
    if (this.decks) {
      this.decks.A.stop();
      this.decks.B.stop();
      this.decks.A.resetProcessing();
      this.decks.B.resetProcessing();
    }
    this.syncTicker();
    this.emitTime(true);
    this.emitState();
  }

  public async play(): Promise<void> {
    this.cancelPendingSleepFade();
    if (this.previewSession) {
      await this.toggleMixPreview();
      return;
    }
    await this.resumeContextIfNeeded();
    if (!this.decks) return;
    const active = this.decks[this.activeDeckId];
    if (active.getStatus() === 'paused' || active.getStatus() === 'ready') {
      active.play(undefined, {
        fadeInSec: MICRO_FADE_RESUME_SEC,
        duckExistingFades: true,
      });
      this.syncTicker();
      this.emitState();
    }
  }

  public pause(fadeSec = MICRO_FADE_PAUSE_SEC): void {
    if (this.previewSession) {
      this.pauseMixPreview();
      return;
    }
    if (!this.decks) return;
    // Si se pausa en medio de un Auto-Mix o Crossfade simple en vivo, cancelamos el cruce para evitar desync.
    if (this.armedAutoMix?.triggered) {
      const inactive = this.decks[this.getInactiveDeckId()];
      inactive.stop(fadeSec);
      inactive.markNeedsProcessingReset();
      this.decks[this.activeDeckId].markNeedsProcessingReset();
      this.armedAutoMix.triggered = false;
    }
    if (this.armedSimpleCrossfade?.triggered) {
      const inactive = this.decks[this.getInactiveDeckId()];
      inactive.stop(fadeSec);
      inactive.markNeedsProcessingReset();
      this.decks[this.activeDeckId].markNeedsProcessingReset();
      this.armedSimpleCrossfade.triggered = false;
    }
    const active = this.decks[this.activeDeckId];
    active.pause(fadeSec);
    this.syncTicker();
    this.emitTime(true);
    this.emitState();
  }

  public async togglePlayPause(): Promise<void> {
    if (this.previewSession) {
      await this.toggleMixPreview();
      return;
    }
    if (!this.decks) return;
    const status = this.decks[this.activeDeckId].getStatus();
    if (status === 'playing') {
      this.pause();
    } else if (status === 'paused' || status === 'ready') {
      await this.play();
    }
  }

  public seek(seconds: number): void {
    if (this.previewSession) return;
    if (this.restoredPausedSession && (!this.decks || !this.decks[this.activeDeckId].getTrackId())) {
      const dur = this.restoredPausedSession.duration;
      this.restoredPausedSession = {
        ...this.restoredPausedSession,
        currentTime: dur > 0 ? clamp(seconds, 0, Math.max(0, dur - 0.5)) : Math.max(0, seconds),
      };
      this.emitTime(true);
      this.emitState();
      return;
    }
    if (!this.decks) return;
    // Si estaba en medio de un Auto-Mix o Crossfade simple, cancelamos el disparo para re-evaluar según el nuevo tiempo.
    if (this.armedAutoMix?.triggered) {
      const inactive = this.decks[this.getInactiveDeckId()];
      inactive.stop(MICRO_FADE_SEEK_OUT_SEC);
      inactive.markNeedsProcessingReset();
      this.decks[this.activeDeckId].markNeedsProcessingReset();
      this.armedAutoMix.triggered = false;
    }
    if (this.armedSimpleCrossfade?.triggered) {
      const inactive = this.decks[this.getInactiveDeckId()];
      inactive.stop(MICRO_FADE_SEEK_OUT_SEC);
      inactive.markNeedsProcessingReset();
      this.decks[this.activeDeckId].markNeedsProcessingReset();
      this.armedSimpleCrossfade.triggered = false;
    }
    const active = this.decks[this.activeDeckId];
    active.seek(seconds, {
      fadeOutSec: MICRO_FADE_SEEK_OUT_SEC,
      fadeInSec: MICRO_FADE_SEEK_IN_SEC,
    });
    this.emitTime(true);
    this.emitState();
  }

  public stop(immediate = false): void {
    this.cancelPendingSleepFade();
    this.restoredPausedSession = null;
    this.playRequestToken++;
    this.preloadRequestToken++;
    this.previewRequestToken++;
    this.abortPreviewLoad();
    this.abortActiveLoad();
    this.abortPreload();
    this.armedAutoMix = null;
    this.armedSimpleCrossfade = null;
    this.previewSession = null;
    if (!this.decks) return;
    const fadeSec = immediate ? 0 : MICRO_FADE_PAUSE_SEC;
    this.decks.A.clear(fadeSec);
    this.decks.B.clear(fadeSec);
    this.errorMessage = null;
    this.syncTicker();
    this.emitTime(true);
    this.emitState();
  }

  public setVolume(nextVolume: number): void {
    const clamped = clamp(nextVolume, 0, 1);
    this.volume = clamped;
    if (clamped > 0 && this.muted) {
      this.muted = false;
    }
    this.applyMasterGain();
    this.emitState();
  }

  public setMuted(nextMuted: boolean): void {
    this.muted = nextMuted;
    this.applyMasterGain();
    this.emitState();
  }

  public toggleMute(): void {
    this.setMuted(!this.muted);
  }

  public subscribeState(listener: EngineStateListener): () => void {
    this.stateListeners.add(listener);
    listener(this.getState());
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  public subscribeTime(listener: EngineTimeListener): () => void {
    this.timeListeners.add(listener);
    listener(this.getPosition());
    return () => {
      this.timeListeners.delete(listener);
    };
  }

  public subscribeEnded(listener: EngineEndedListener): () => void {
    this.endedListeners.add(listener);
    return () => {
      this.endedListeners.delete(listener);
    };
  }

  public subscribeDecoded(listener: EngineDecodedListener): () => void {
    this.decodedListeners.add(listener);
    return () => {
      this.decodedListeners.delete(listener);
    };
  }

  public subscribeAutoMixCommit(listener: EngineAutoMixCommitListener): () => void {
    this.autoMixCommitListeners.add(listener);
    return () => {
      this.autoMixCommitListeners.delete(listener);
    };
  }

  public async decodeFileForAnalysis(file: AudioSource, trackId?: string): Promise<AudioBuffer> {
    if (trackId) {
      const cached = this.getCachedBuffer(trackId);
      if (cached) return cached;
      const inFlight = this.inFlightDecodes.get(trackId);
      if (inFlight && !inFlight.signal?.aborted) {
        try {
          return await inFlight.promise;
        } catch (err) {
          // Si la decodificación de reproducción se canceló por cambio rápido de tema,
          // continuamos con el decodificador dedicado de análisis sin perder la pista.
          if (!(err instanceof DOMException && err.name === 'AbortError')) {
            throw err;
          }
        }
      }
    }
    const ctx = this.getAnalysisDecodeContext();
    const arrayBuffer = await readAudioSourceBuffer(file);
    return ctx.decodeAudioData(arrayBuffer);
  }

  public dispose(): void {
    this.cancelPendingSleepFade();
    this.abortPreviewLoad();
    this.abortActiveLoad();
    this.abortPreload();
    this.analysisDecodeCtx = null;
    this.stopTicker();
    if (this.schedulerIntervalId !== null) {
      window.clearInterval(this.schedulerIntervalId);
      this.schedulerIntervalId = null;
    }
    if (this.decks) {
      this.decks.A.dispose();
      this.decks.B.dispose();
      this.decks = null;
    }
    if (this.masterInput) {
      this.masterInput.disconnect();
      this.masterInput = null;
    }
    if (this.masterEqNodes) {
      for (const node of this.masterEqNodes) {
        try {
          node.disconnect();
        } catch {
          // ignore
        }
      }
      this.masterEqNodes = null;
      this.masterEqConnected = false;
    }
    if (this.monoNode) {
      this.monoNode.disconnect();
      this.monoNode = null;
    }
    if (this.masterGain) {
      this.masterGain.disconnect();
      this.masterGain = null;
    }
    if (this.limiter) {
      this.limiter.disconnect();
      this.limiter = null;
    }
    if (this.analyser) {
      this.analyser.disconnect();
      this.analyser = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.audioBufferCache.clear();
    this.cachedBufferBytes = 0;
    this.inFlightDecodes.clear();
    this.stateListeners.clear();
    this.timeListeners.clear();
    this.endedListeners.clear();
    this.decodedListeners.clear();
    this.autoMixCommitListeners.clear();
  }

  private applyMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const effective = this.muted ? 0 : this.volume;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(effective, now, 0.015);
  }

  private emitState(): void {
    const snapshot = this.getState();
    for (const listener of this.stateListeners) {
      listener(snapshot);
    }
  }

  private emitTime(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastTimeEmitMs < 33) {
      return;
    }
    this.lastTimeEmitMs = now;
    const position = this.getPosition();
    for (const listener of this.timeListeners) {
      listener(position);
    }
  }

  private syncTicker(): void {
    this.syncScheduler();
    const isPlayingActive =
      Boolean(this.previewSession?.playing) ||
      Boolean(this.decks && this.decks[this.activeDeckId].getStatus() === 'playing');

    if (isPlayingActive) {
      if (this.rafId === null) {
        const tick = () => {
          const stillPlaying =
            Boolean(this.previewSession?.playing) ||
            Boolean(this.decks && this.decks[this.activeDeckId].getStatus() === 'playing');
          if (!stillPlaying) {
            this.rafId = null;
            return;
          }
          this.emitTime(false);
          this.rafId = requestAnimationFrame(tick);
        };
        this.rafId = requestAnimationFrame(tick);
      }
    } else {
      this.stopTicker();
    }
  }

  private stopTicker(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}

export const audioEngine = new AudioEngine();
