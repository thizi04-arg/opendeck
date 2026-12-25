import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Loader2,
  Music2,
  RefreshCw,
  X,
} from 'lucide-react';
import { STRICT_SYNCED_MAX_DELTA_SEC } from '../lyrics/lrclibClient';
import { useTrackLyrics } from '../lyrics/useTrackLyrics';
import { usePlayer } from '../state/usePlayer';
import type { LyricCandidate, TrackLyricsRecord } from '../types/lyrics';
import { useCoverAccentColor } from '../utils/coverColor';
import { formatTime } from '../utils/formatTime';

interface VersionsPopoverProps {
  actualDurationSec: number;
  record: TrackLyricsRecord | null;
  candidates: LyricCandidate[];
  loadingCandidates: boolean;
  onSelect: (candidate: LyricCandidate) => void;
  onClose: () => void;
}

const VersionsPopover: React.FC<VersionsPopoverProps> = ({
  actualDurationSec,
  record,
  candidates,
  loadingCandidates,
  onSelect,
  onClose,
}) => {
  const { t } = usePlayer();
  return (
    <div className="z-30 max-h-64 w-full overflow-y-auto rounded-lg border border-white/15 bg-[#141418]/95 p-2 shadow-2xl backdrop-blur-md">
      <div className="mb-1.5 flex items-center justify-between gap-2 px-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
        <span>
          {t('playback.lyrics.yourFileDuration', {
            duration: formatTime(actualDurationSec),
            delta: STRICT_SYNCED_MAX_DELTA_SEC,
          })}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-0.5 text-zinc-400 hover:bg-white/10 hover:text-white"
          aria-label={t('playback.lyrics.closeVersionsAria')}
        >
          <X className="h-3 w-3" />
        </button>
      </div>
      {loadingCandidates ? (
        <div className="flex items-center justify-center gap-2 py-4 text-xs text-zinc-300">
          <Loader2 className="h-4 w-4 animate-spin text-[#1ed760]" />
          {t('playback.lyrics.searchingVersions')}
        </div>
      ) : candidates.length === 0 ? (
        <p className="px-2 py-3 text-center text-xs text-zinc-400">
          {t('playback.lyrics.noOtherVersions')}
        </p>
      ) : (
        <div className="space-y-1">
          {candidates.slice(0, 12).map((cand) => {
            const isSelected = record?.lrclibId === cand.id;
            const exactOk = cand.durationMatched && cand.versionMatched;
            return (
              <button
                key={cand.id}
                type="button"
                onClick={() => onSelect(cand)}
                className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition ${
                  isSelected
                    ? 'bg-[#1ed760]/15 text-white ring-1 ring-[#1ed760]/40'
                    : 'bg-white/[0.04] text-zinc-200 hover:bg-white/10'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">
                    {cand.trackName}
                    <span className="text-zinc-400"> · {cand.artistName}</span>
                  </p>
                  <p className="truncate text-[10px] text-zinc-400">
                    {cand.albumName || t('playback.lyrics.noAlbum')} ·{' '}
                    {cand.hasSynced
                      ? t('playback.lyrics.kindSynced')
                      : cand.instrumental
                        ? t('playback.lyrics.kindInstrumental')
                        : cand.hasPlain
                          ? t('playback.lyrics.kindPlain')
                          : t('playback.lyrics.kindEmpty')}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="tabular-nums text-[11px] font-semibold text-zinc-200">
                    {cand.durationSec > 0 ? formatTime(cand.durationSec) : '--:--'}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                      exactOk
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {cand.durationDeltaSec < 900
                      ? `Δ ${cand.durationDeltaSec.toFixed(1)}s`
                      : t('playback.lyrics.notAvailableShort')}
                  </span>
                  {isSelected && <Check className="h-3.5 w-3.5 text-[#1ed760]" />}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

/**
 * Tarjeta "Muestra de la letra" -> al acercar el mouse aparece "Mostrar más" -> se expande
 * a "Letras" debajo de la carátula en el panel derecho, con accesos a Modo Cine y Pantalla completa.
 */
export const LyricsSideCard: React.FC = React.memo(() => {
  const { t, tracksById, coverUrls, engineState, getTrackFile, seek } = usePlayer();

  const currentTrack = engineState.currentTrackId
    ? tracksById.get(engineState.currentTrackId)
    : undefined;
  const coverUrl = currentTrack ? coverUrls.get(currentTrack.id) : undefined;
  const actualDurationSec =
    engineState.duration > 0 ? engineState.duration : currentTrack?.duration ?? 0;
  const trackFile = currentTrack ? getTrackFile(currentTrack.id) : undefined;

  const {
    record,
    candidates,
    loading,
    loadingCandidates,
    activeIndex,
    reload,
    loadCandidatesList,
    selectCandidate,
    adjustOffset,
  } = useTrackLyrics({
    track: currentTrack,
    file: trackFile,
    actualDurationSec,
  });

  const accentColor = useCoverAccentColor(
    coverUrl,
    currentTrack?.album || currentTrack?.title || 'Letras'
  );

  const [expanded, setExpanded] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [userScrolled, setUserScrolled] = useState(false);

  const lineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setVersionsOpen(false);
    setUserScrolled(false);
    lineRefs.current = [];
  }, [currentTrack?.id, record?.syncedLines.length]);

  useEffect(() => {
    if (!expanded || userScrolled || activeIndex < 0) return;
    const container = scrollRef.current;
    const el = lineRefs.current[activeIndex];
    if (!container || !el) return;
    const targetTop = el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2;
    container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
  }, [activeIndex, expanded, userScrolled]);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current !== null) window.clearTimeout(scrollTimerRef.current);
    };
  }, []);

  const hasSynced = Boolean(record?.mode === 'synced' && record.syncedLines.length > 0);
  const hasPlain = Boolean(record?.mode === 'plain' && record.plainLyrics);
  const hasLyrics = hasSynced || hasPlain;

  // Líneas visibles en la tarjeta compacta ("Muestra de la letra")
  const previewLines = useMemo(() => {
    if (hasSynced && record) {
      const start = activeIndex >= 0 ? activeIndex : 0;
      return record.syncedLines
        .slice(start, start + 4)
        .filter((l) => l.text.trim().length > 0)
        .slice(0, 3);
    }
    if (hasPlain && record?.plainLyrics) {
      return record.plainLyrics
        .split('\n')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 3)
        .map((text, idx) => ({ timeSec: -1, text, idx }));
    }
    return [];
  }, [activeIndex, hasPlain, hasSynced, record]);

  if (!currentTrack) return null;

  const handleManualScroll = () => {
    setUserScrolled(true);
    if (scrollTimerRef.current !== null) window.clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = window.setTimeout(() => {
      setUserScrolled(false);
      scrollTimerRef.current = null;
    }, 5000);
  };

  return (
    <div
      style={{ backgroundColor: accentColor }}
      className="group relative overflow-hidden rounded-xl text-white shadow-lg transition-all duration-300"
    >
      {/* Cabecera de la tarjeta */}
      <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="text-xs font-bold tracking-tight text-white">
            {expanded ? t('playback.stage.lyricsTab') : t('playback.lyrics.previewTitle')}
          </h3>
          {record?.mode === 'synced' && record.durationDeltaSec !== null && expanded && (
            <span className="rounded bg-black/25 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-white/80">
              {record.source === 'local-lrc' ? '.lrc' : `Δ ${record.durationDeltaSec.toFixed(1)}s`}
            </span>
          )}
        </div>

        {/* Controles rápidos al acercar el mouse (o siempre visibles al expandir) */}
        <div
          className={`flex items-center gap-1 transition-opacity duration-150 ${
            expanded || versionsOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          {expanded && (
            <button
              type="button"
              onClick={() => {
                setExpanded(false);
                setVersionsOpen(false);
              }}
              className="rounded-full bg-black/30 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-black/50"
            >
              {t('playback.lyrics.hide')}
            </button>
          )}
        </div>
      </div>

      {/* Barra compacta de precisión (offset + versiones) solo cuando está expandida */}
      {expanded && (
        <div className="px-4 pb-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {hasSynced && record && (
              <div className="flex items-center gap-0.5 rounded-full bg-black/25 px-1.5 py-0.5 text-[10px]">
                <button
                  type="button"
                  onClick={() => void adjustOffset(-0.5)}
                  className="rounded px-1 py-0.5 hover:bg-white/15"
                >
                  -0.5s
                </button>
                <button
                  type="button"
                  onClick={() => void adjustOffset('reset')}
                  className="min-w-8 text-center font-semibold tabular-nums"
                  title={t('playback.lyrics.resetOffsetTitle')}
                >
                  {record.offsetSec > 0
                    ? `+${record.offsetSec.toFixed(1)}s`
                    : `${record.offsetSec.toFixed(1)}s`}
                </button>
                <button
                  type="button"
                  onClick={() => void adjustOffset(0.5)}
                  className="rounded px-1 py-0.5 hover:bg-white/15"
                >
                  +0.5s
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                const next = !versionsOpen;
                setVersionsOpen(next);
                if (next) void loadCandidatesList();
              }}
              className="inline-flex items-center gap-1 rounded-full bg-black/25 px-2 py-0.5 text-[10px] font-semibold text-white/90 hover:bg-black/45"
            >
              <span>{t('playback.lyrics.versions')}</span>
              <ChevronDown
                className={`h-3 w-3 transition-transform ${versionsOpen ? 'rotate-180' : ''}`}
              />
            </button>

            <button
              type="button"
              onClick={() => void reload()}
              disabled={loading}
              title={t('playback.lyrics.reloadTitle')}
              className="rounded-full bg-black/25 p-1 text-white/85 hover:bg-black/45 disabled:opacity-45"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {record?.mismatchReason && (
            <p className="mt-1.5 flex items-start gap-1 rounded bg-black/30 px-2 py-1 text-[10px] leading-snug text-amber-200">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              <span>{record.mismatchReason}</span>
            </p>
          )}

          {versionsOpen && (
            <div className="mt-2">
              <VersionsPopover
                actualDurationSec={actualDurationSec}
                record={record}
                candidates={candidates}
                loadingCandidates={loadingCandidates}
                onSelect={(cand) => {
                  void selectCandidate(cand);
                  setVersionsOpen(false);
                }}
                onClose={() => setVersionsOpen(false)}
              />
            </div>
          )}
        </div>
      )}

      {/* Cuerpo de letras */}
      {loading ? (
        <div className="flex items-center gap-2 px-4 pb-5 pt-2 text-xs text-white/80">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>
            {t('playback.lyrics.searchingExact', { duration: formatTime(actualDurationSec) })}
          </span>
        </div>
      ) : record?.mode === 'instrumental' ? (
        <div className="flex items-center gap-2 px-4 pb-4 pt-1 text-xs font-medium text-white/80">
          <Music2 className="h-4 w-4 shrink-0" />
          <span>{t('playback.lyrics.instrumentalTrack')}</span>
        </div>
      ) : !hasLyrics ? (
        <div className="px-4 pb-4 pt-1">
          <p className="text-xs leading-relaxed text-white/75">
            {t('playback.lyrics.noExactSynced', { duration: formatTime(actualDurationSec) })}
          </p>
          <button
            type="button"
            onClick={() => {
              setExpanded(true);
              setVersionsOpen(true);
              void loadCandidatesList();
            }}
            className="mt-2 rounded-full bg-black/30 px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-black/50"
          >
            {t('playback.lyrics.browseVersions')}
          </button>
        </div>
      ) : !expanded ? (
        /* Vista compacta estilo Spotify: "Muestra de la letra" + botón blanco "Mostrar más" al pasar el mouse */
        <div className="relative px-4 pb-5 pt-1">
          <div className="space-y-2.5">
            {previewLines.map((line, i) => (
              <p
                key={`${line.timeSec}-${i}`}
                className={`text-base font-bold leading-snug tracking-tight ${
                  i === 0 ? 'text-white' : i === 1 ? 'text-white/85' : 'text-white/45'
                }`}
              >
                {line.text}
              </p>
            ))}
          </div>

          {/* Degradado inferior para fundir la 3ra línea */}
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-14"
            style={{
              background: `linear-gradient(to top, ${accentColor} 20%, transparent 100%)`,
            }}
          />

          {/* Botón blanco "Mostrar más" al acercar el mouse */}
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="absolute right-3.5 bottom-3 rounded-full bg-white px-4 py-1.5 text-xs font-bold text-black opacity-0 shadow-lg transition-all duration-150 hover:scale-105 hover:bg-zinc-100 group-hover:opacity-100 focus:opacity-100"
          >
            {t('playback.lyrics.showMore')}
          </button>
        </div>
      ) : (
        /* Vista expandida dentro del panel lateral ("Letras") */
        <div className="relative">
          <div
            ref={scrollRef}
            onWheel={handleManualScroll}
            onTouchMove={handleManualScroll}
            className="relative h-[370px] overflow-y-auto px-4 py-4"
          >
            {hasSynced && record ? (
              <div className="flex flex-col gap-3.5 py-6">
                {record.syncedLines.map((line, idx) => {
                  const isActive = idx === activeIndex;
                  const isPast = activeIndex >= 0 && idx < activeIndex;
                  const isEmpty = line.text.trim() === '';
                  return (
                    <button
                      key={`${line.timeSec}-${idx}`}
                      ref={(el) => {
                        lineRefs.current[idx] = el;
                      }}
                      type="button"
                      onClick={() => {
                        seek(Math.max(0, line.timeSec - (record.offsetSec || 0)));
                        setUserScrolled(false);
                      }}
                      className={`w-full text-left text-[17px] font-bold leading-snug tracking-tight transition-colors duration-150 hover:underline ${
                        isActive
                          ? 'text-white'
                          : isPast
                            ? 'text-white/40 hover:text-white/80'
                            : 'text-white/75 hover:text-white'
                      }`}
                    >
                      {isEmpty ? '···' : line.text}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="whitespace-pre-line py-2 text-sm font-semibold leading-relaxed text-white/85">
                {record?.plainLyrics}
              </div>
            )}
          </div>

          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-10"
            style={{
              background: `linear-gradient(to top, ${accentColor} 15%, transparent 100%)`,
            }}
          />
        </div>
      )}
    </div>
  );
});

LyricsSideCard.displayName = 'LyricsSideCard';
