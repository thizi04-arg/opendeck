import { useCallback, useEffect, useRef, useState } from 'react';
import { audioEngine } from '../audio/AudioEngine';
import { getTrackLyrics, saveTrackLyrics } from '../storage/db';
import type { LyricCandidate, TrackLyricsRecord } from '../types/lyrics';
import type { TrackRecord } from '../types/music';
import type { AudioSource } from '../utils/audioSource';
import { findActiveLyricIndex } from './lrcParser';
import {
  buildRecordFromCandidate,
  fetchBestLyricsForTrack,
  searchLrcLibCandidates,
} from './lrclibClient';

export function useTrackLyrics(params: {
  track: TrackRecord | undefined;
  file: AudioSource | undefined;
  actualDurationSec: number;
}) {
  const { track, file, actualDurationSec } = params;
  const [record, setRecord] = useState<TrackLyricsRecord | null>(null);
  const [candidates, setCandidates] = useState<LyricCandidate[]>([]);
  const [candidatesLoadedForId, setCandidatesLoadedForId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);

  const recordRef = useRef<TrackLyricsRecord | null>(null);
  recordRef.current = record;
  const activeTrackIdRef = useRef<string | null>(track?.id ?? null);
  activeTrackIdRef.current = track?.id ?? null;

  const loadAbortRef = useRef<AbortController | null>(null);
  const loadSeqRef = useRef(0);
  const candidatesAbortRef = useRef<AbortController | null>(null);
  const candidatesSeqRef = useRef(0);

  const loadLyrics = useCallback(
    async (forceRefresh = false) => {
      loadAbortRef.current?.abort();
      loadAbortRef.current = null;
      const seq = ++loadSeqRef.current;

      if (!track) {
        recordRef.current = null;
        setRecord(null);
        setCandidates([]);
        setCandidatesLoadedForId(null);
        setActiveIndex(-1);
        setError(null);
        setLoading(false);
        return;
      }

      const trackId = track.id;
      const trackDur = actualDurationSec;
      const controller = new AbortController();
      loadAbortRef.current = controller;

      setError(null);
      if (recordRef.current && recordRef.current.trackId !== trackId) {
        recordRef.current = null;
        setRecord(null);
        setCandidates([]);
        setCandidatesLoadedForId(null);
        setActiveIndex(-1);
      }

      if (!forceRefresh) {
        try {
          const cached = await getTrackLyrics(trackId);
          if (controller.signal.aborted || loadSeqRef.current !== seq) return;
          if (cached) {
            const cachedDurMismatch =
              trackDur > 0 &&
              cached.trackDurationSec > 0 &&
              Math.abs(cached.trackDurationSec - trackDur) > 2.5;
            if (!cachedDurMismatch) {
              recordRef.current = cached;
              setRecord(cached);
              setCandidates([]);
              setCandidatesLoadedForId(null);
              setLoading(false);
              return;
            }
          }
        } catch {
          if (controller.signal.aborted || loadSeqRef.current !== seq) return;
          // Continuar hacia la búsqueda
        }
      }

      setLoading(true);
      try {
        const result = await fetchBestLyricsForTrack({
          track,
          file,
          actualDurationSec: trackDur,
          skipLocalSidecar: forceRefresh && recordRef.current?.source === 'local-lrc',
          signal: controller.signal,
        });
        if (controller.signal.aborted || loadSeqRef.current !== seq) return;
        recordRef.current = result.record;
        setRecord(result.record);
        setCandidates(result.candidates);
        setCandidatesLoadedForId(result.candidates.length > 0 ? trackId : null);
        await saveTrackLyrics(result.record);
      } catch (err) {
        if (
          controller.signal.aborted ||
          loadSeqRef.current !== seq ||
          (err instanceof DOMException && err.name === 'AbortError')
        ) {
          return;
        }
        setError(
          err instanceof Error ? err.message : 'No se pudieron consultar las letras en LRCLIB.'
        );
      } finally {
        if (loadSeqRef.current === seq) {
          if (loadAbortRef.current === controller) {
            loadAbortRef.current = null;
          }
          setLoading(false);
        }
      }
    },
    [actualDurationSec, file, track]
  );

  useEffect(() => {
    candidatesAbortRef.current?.abort();
    candidatesAbortRef.current = null;
    candidatesSeqRef.current += 1;
    setLoadingCandidates(false);

    void loadLyrics(false);

    return () => {
      loadSeqRef.current += 1;
      loadAbortRef.current?.abort();
      loadAbortRef.current = null;
      candidatesSeqRef.current += 1;
      candidatesAbortRef.current?.abort();
      candidatesAbortRef.current = null;
    };
  }, [track?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!record || record.mode !== 'synced' || record.syncedLines.length === 0) {
      setActiveIndex(-1);
      return;
    }

    const lines = record.syncedLines;
    const offset = record.offsetSec || 0;

    let lastTime = Number.NaN;
    const updateFromTime = (t: number) => {
      lastTime = t;
      const nextIdx = findActiveLyricIndex(lines, t + offset);
      setActiveIndex((prev) => (prev === nextIdx ? prev : nextIdx));
    };

    updateFromTime(audioEngine.getPosition().currentTime);
    let lastCheck = 0;
    return audioEngine.subscribeTime((pos) => {
      const now = performance.now();
      const jumped = !Number.isFinite(lastTime) || Math.abs(pos.currentTime - lastTime) > 0.35;
      if (!jumped && now - lastCheck < 90) return;
      lastCheck = now;
      updateFromTime(pos.currentTime);
    });
  }, [record]);

  const loadCandidatesList = useCallback(async () => {
    if (!track) return;
    const trackId = track.id;
    if (candidatesLoadedForId === trackId && candidates.length > 0) return;

    candidatesAbortRef.current?.abort();
    const controller = new AbortController();
    candidatesAbortRef.current = controller;
    const seq = ++candidatesSeqRef.current;

    setLoadingCandidates(true);
    try {
      const list = await searchLrcLibCandidates(track, actualDurationSec, controller.signal);
      if (
        controller.signal.aborted ||
        candidatesSeqRef.current !== seq ||
        activeTrackIdRef.current !== trackId
      ) {
        return;
      }
      setCandidates(list);
      setCandidatesLoadedForId(trackId);
    } catch {
      // Silencioso (incluye AbortError al cambiar de pista)
    } finally {
      if (candidatesSeqRef.current === seq) {
        if (candidatesAbortRef.current === controller) {
          candidatesAbortRef.current = null;
        }
        setLoadingCandidates(false);
      }
    }
  }, [actualDurationSec, candidates.length, candidatesLoadedForId, track]);

  const selectCandidate = useCallback(
    async (candidate: LyricCandidate) => {
      if (!track) return;
      const trackId = track.id;
      const nextRec = buildRecordFromCandidate(trackId, actualDurationSec, candidate, true);
      if (activeTrackIdRef.current !== trackId) return;
      recordRef.current = nextRec;
      setRecord(nextRec);
      await saveTrackLyrics(nextRec);
    },
    [actualDurationSec, track]
  );

  const adjustOffset = useCallback(async (deltaSec: number | 'reset') => {
    const current = recordRef.current;
    if (!current) return;
    const nextOffset =
      deltaSec === 'reset'
        ? 0
        : Math.round(Math.max(-10, Math.min(10, (current.offsetSec || 0) + deltaSec)) * 10) / 10;
    const updated: TrackLyricsRecord = { ...current, offsetSec: nextOffset };
    recordRef.current = updated;
    setRecord(updated);
    await saveTrackLyrics(updated);
  }, []);

  const reload = useCallback(() => loadLyrics(true), [loadLyrics]);

  return {
    record,
    candidates,
    loading,
    loadingCandidates,
    error,
    activeIndex,
    reload,
    loadCandidatesList,
    selectCandidate,
    adjustOffset,
  };
}
