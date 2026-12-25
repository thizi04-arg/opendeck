import React, { useMemo } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Disc3,
  Heart,
  Mic2,
  Play,
  Plus,
  Radio,
  Trash2,
  X,
} from 'lucide-react';
import { formatArtistDisplay, isUnknownArtistLabel } from '../i18n';
import { usePlayer } from '../state/usePlayer';
import { getCamelotBadgeClass } from '../utils/camelotColors';
import { LyricsSideCard } from './LyricsView';

function formatFileSizeMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  const mb = bytes / (1024 * 1024);
  return mb >= 10 ? `${mb.toFixed(1)} MB` : `${mb.toFixed(2)} MB`;
}

function estimateBitrateKbps(bytes: number, durationSec: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0 || !Number.isFinite(durationSec) || durationSec <= 1) {
    return '—';
  }
  const kbps = Math.round((bytes * 8) / (durationSec * 1000));
  return `${kbps} kbps`;
}

interface NowPlayingPanelProps {
  width: number;
}

export const NowPlayingPanel: React.FC<NowPlayingPanelProps> = React.memo(({ width }) => {
  const {
    t,
    language,
    activeView,
    playlists,
    tracks,
    tracksById,
    analysesById,
    listeningStats,
    coverUrls,
    availableTrackIds,
    engineState,
    rightPanelTab,
    setRightPanelTab,
    setRightPanelOpen,
    navigateToArtist,
    navigateToAlbum,
    likedTrackIds,
    toggleLikeTrack,
    upNextTrackIds,
    manualQueueIds,
    removeFromManualQueue,
    reorderManualQueue,
    clearManualQueue,
    recentlyPlayedIds,
    playTrackFromList,
    startTrackRadio,
  } = usePlayer();

  const currentPlaylist =
    activeView.kind === 'playlist'
      ? playlists.find((p) => p.id === activeView.playlistId)
      : undefined;

  const contextTitle = currentPlaylist ? currentPlaylist.name : t('common.localLibrary');

  const currentTrack = engineState.currentTrackId
    ? tracksById.get(engineState.currentTrackId)
    : undefined;
  const currentAnalysis = currentTrack ? analysesById.get(currentTrack.id) : undefined;
  const currentCoverUrl = currentTrack ? coverUrls.get(currentTrack.id) : undefined;
  const isCurrentAvailable = currentTrack ? availableTrackIds.has(currentTrack.id) : false;
  const isCurrentLiked = currentTrack ? likedTrackIds.has(currentTrack.id) : false;
  const isPlaying = engineState.status === 'playing';
  const currentArtistDisplay = currentTrack
    ? formatArtistDisplay(currentTrack.artist, language)
    : '';

  // Resumen local del artista actual para la tarjeta "Acerca del artista"
  const artistCardInfo = useMemo(() => {
    if (rightPanelTab !== 'nowPlaying' || !currentTrack) return null;
    const rawArtistName = currentTrack.artist.trim() || 'Artista desconocido';
    const isUnknown = isUnknownArtistLabel(currentTrack.artist);
    const displayName = formatArtistDisplay(currentTrack.artist, language);
    const target = rawArtistName.toLowerCase();
    const artistTracks = tracks.filter((tr) =>
      isUnknown
        ? isUnknownArtistLabel(tr.artist)
        : !isUnknownArtistLabel(tr.artist) && tr.artist.trim().toLowerCase() === target
    );
    const albumSet = new Set(artistTracks.map((t) => t.album.trim().toLowerCase()));
    let bpmSum = 0;
    let bpmCount = 0;
    let totalPlays = 0;
    const keyFreq = new Map<string, number>();
    let artistCover: string | undefined = coverUrls.get(currentTrack.id);

    for (const tr of artistTracks) {
      if (!artistCover) artistCover = coverUrls.get(tr.id);
      const an = analysesById.get(tr.id);
      if (an?.bpm && an.bpm > 0) {
        bpmSum += an.bpm;
        bpmCount++;
      }
      if (an?.camelotCode) {
        keyFreq.set(an.camelotCode, (keyFreq.get(an.camelotCode) ?? 0) + 1);
      }
      totalPlays += listeningStats.tracks[tr.id]?.playCount ?? 0;
    }

    let topCamelot: string | null = null;
    let topCamelotCount = 0;
    for (const [code, count] of keyFreq.entries()) {
      if (count > topCamelotCount) {
        topCamelotCount = count;
        topCamelot = code;
      }
    }

    return {
      rawName: rawArtistName,
      displayName,
      coverUrl: artistCover,
      trackCount: artistTracks.length,
      albumCount: albumSet.size,
      avgBpm: bpmCount > 0 ? Math.round(bpmSum / bpmCount) : null,
      topCamelot,
      totalPlays,
    };
  }, [analysesById, coverUrls, currentTrack, language, listeningStats.tracks, rightPanelTab, tracks]);

  const compactUpcomingTracks = useMemo(() => {
    if (rightPanelTab !== 'nowPlaying') return [];
    return upNextTrackIds
      .slice(0, 3)
      .map((id) => tracksById.get(id))
      .filter((t): t is NonNullable<typeof t> => Boolean(t));
  }, [rightPanelTab, tracksById, upNextTrackIds]);

  const contextUpcomingIds = useMemo(
    () => upNextTrackIds.slice(manualQueueIds.length),
    [manualQueueIds.length, upNextTrackIds]
  );

  const contextUpcomingTracks = useMemo(() => {
    if (rightPanelTab !== 'queue') return [];
    return contextUpcomingIds
      .map((id) => tracksById.get(id))
      .filter((t): t is NonNullable<typeof t> => Boolean(t));
  }, [contextUpcomingIds, rightPanelTab, tracksById]);

  const recentTrackIds = useMemo(() => {
    if (rightPanelTab !== 'queue') return [];
    return recentlyPlayedIds.filter((id) => id !== currentTrack?.id);
  }, [currentTrack?.id, recentlyPlayedIds, rightPanelTab]);

  const recentTracks = useMemo(() => {
    if (rightPanelTab !== 'queue') return [];
    return recentTrackIds
      .map((id) => tracksById.get(id))
      .filter((t): t is NonNullable<typeof t> => Boolean(t));
  }, [recentTrackIds, rightPanelTab, tracksById]);

  const handlePlayUpcoming = (trackId: string) => {
    const orderedContext = [
      ...(currentTrack ? [currentTrack.id] : []),
      ...contextUpcomingIds,
    ];
    void playTrackFromList(
      trackId,
      orderedContext.includes(trackId) ? orderedContext : [trackId, ...contextUpcomingIds],
      currentPlaylist?.id
    );
  };

  const handlePlayManualItem = (trackId: string, index: number) => {
    removeFromManualQueue(index);
    void playTrackFromList(trackId, [trackId, ...contextUpcomingIds], currentPlaylist?.id);
  };

  const handlePlayRecent = (trackId: string) => {
    void playTrackFromList(trackId, recentTrackIds);
  };

  return (
    <aside
      style={{ width }}
      className="flex shrink-0 flex-col overflow-y-auto rounded-lg bg-[#121212]"
    >
      {/* Cabecera fija con pestañas y cerrar */}
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-white/5 bg-[#121212]/95 px-3 py-2.5 backdrop-blur-sm">
        <div
          role="tablist"
          aria-label={t('playback.panel.tabsAria')}
          className="flex min-w-0 items-center gap-1 rounded-full bg-white/5 p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={rightPanelTab === 'nowPlaying'}
            onClick={() => setRightPanelTab('nowPlaying')}
            className={`truncate rounded-full px-3 py-1 text-xs font-semibold transition ${
              rightPanelTab === 'nowPlaying'
                ? 'bg-white text-black'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            {t('playback.panel.nowPlayingTab')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={rightPanelTab === 'queue'}
            onClick={() => setRightPanelTab('queue')}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition ${
              rightPanelTab === 'queue'
                ? 'bg-white text-black'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            <span>{t('playback.panel.queueTab')}</span>
            {manualQueueIds.length > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums ${
                  rightPanelTab === 'queue'
                    ? 'bg-black/15 text-black'
                    : 'bg-[#1ed760]/20 text-[#1ed760]'
                }`}
              >
                {manualQueueIds.length}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setRightPanelOpen(false)}
          title={t('playback.panel.closeTitle')}
          aria-label={t('playback.panel.closeAria')}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-zinc-400 transition hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {rightPanelTab === 'nowPlaying' ? (
        <div className="flex flex-col gap-4 px-4 pb-4 pt-3">
          {/* Contexto actual */}
          <p className="truncate text-xs font-semibold text-zinc-400" title={contextTitle}>
            {contextTitle}
          </p>

          {/* Portada grande clicable para vista ampliada estilo Spotify */}
          <div
            className="group relative aspect-square w-full overflow-hidden rounded-lg bg-zinc-900 text-left shadow-lg"
          >
            {currentCoverUrl && currentTrack ? (
              <img
                src={currentCoverUrl}
                alt={currentTrack.title}
                className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-[#181818] text-zinc-600">
                <Disc3 className="h-20 w-20" />
              </div>
            )}
          </div>

          {/* Título, artista clicable y Tus me gusta */}
          {currentTrack ? (
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => navigateToAlbum(currentTrack)}
                    className="line-clamp-2 text-left text-lg font-bold leading-snug text-white transition hover:underline"
                    title={currentTrack.title}
                  >
                    {currentTrack.title}
                  </button>
                  {isCurrentAvailable && (
                    <span
                      title={t('playback.playerBar.fileAvailable')}
                      aria-label={t('playback.playerBar.fileAvailable')}
                      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-zinc-700 text-[#1ed760]"
                    >
                      <Check className="h-2.5 w-2.5 stroke-[3]" />
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => navigateToArtist(currentTrack.artist)}
                  className="mt-0.5 block max-w-full truncate text-left text-sm text-zinc-400 transition hover:text-white hover:underline"
                  title={t('playback.playerBar.viewArtist', { artist: currentArtistDisplay })}
                >
                  {currentArtistDisplay}
                </button>
              </div>

              <button
                type="button"
                onClick={() => toggleLikeTrack(currentTrack.id)}
                title={isCurrentLiked ? t('playback.like.remove') : t('playback.like.add')}
                aria-label={isCurrentLiked ? t('playback.like.remove') : t('playback.like.add')}
                className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition ${
                  isCurrentLiked
                    ? 'text-[#1ed760] hover:scale-105'
                    : 'border border-zinc-600 text-zinc-400 hover:border-white hover:text-white'
                }`}
              >
                {isCurrentLiked ? (
                  <Heart className="h-4 w-4 fill-[#1ed760] text-[#1ed760]" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          ) : (
            <div>
              <h2 className="text-lg font-bold leading-tight text-white">
                {t('playback.panel.nothingPlaying')}
              </h2>
              <p className="mt-0.5 text-sm text-zinc-400">
                {t('playback.panel.selectSongHint')}
              </p>
            </div>
          )}

          {/* Tarjeta "Muestra de la letra" -> hover "Mostrar más" -> "Letras" estilo Spotify */}
          {currentTrack && <LyricsSideCard />}

          {/* Tarjeta "Acerca del artista" estilo Spotify */}
          {currentTrack && artistCardInfo && (
            <div className="overflow-hidden rounded-lg bg-[#1f1f1f]">
              <button
                type="button"
                onClick={() => navigateToArtist(artistCardInfo.rawName)}
                className="group relative block h-36 w-full overflow-hidden bg-zinc-900 text-left"
                title={t('playback.panel.goToArtistProfile', { artist: artistCardInfo.displayName })}
              >
                {artistCardInfo.coverUrl ? (
                  <img
                    src={artistCardInfo.coverUrl}
                    alt={artistCardInfo.displayName}
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-zinc-600">
                    <Mic2 className="h-12 w-12" aria-hidden="true" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-black/30" />
                <span className="absolute top-3 left-3 text-xs font-bold text-white drop-shadow">
                  {t('playback.panel.aboutArtist')}
                </span>
              </button>

              <div className="space-y-2.5 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => navigateToArtist(artistCardInfo.rawName)}
                      className="truncate text-left text-sm font-bold text-white hover:underline"
                    >
                      {artistCardInfo.displayName}
                    </button>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      {artistCardInfo.trackCount}{' '}
                      {artistCardInfo.trackCount === 1
                        ? t('playback.artist.trackSingular')
                        : t('playback.artist.trackPlural')}{' '}
                      · {artistCardInfo.albumCount}{' '}
                      {artistCardInfo.albumCount === 1
                        ? t('playback.artist.albumSingular')
                        : t('playback.artist.albumPlural')}{' '}
                      {t('playback.panel.onYourPc')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void startTrackRadio(currentTrack.id)}
                    title={t('playback.panel.startRadioTitle')}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-zinc-600 px-2.5 py-1 text-[11px] font-semibold text-zinc-100 transition hover:border-white hover:bg-white/10"
                  >
                    <Radio className="h-3 w-3 text-[#1ed760]" aria-hidden="true" />
                    {t('playback.panel.radioLabel')}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-300">
                  {artistCardInfo.avgBpm !== null && (
                    <span className="rounded-md bg-black/30 px-2 py-0.5 tabular-nums">
                      {t('playback.panel.avgBpm', { bpm: artistCardInfo.avgBpm })}
                    </span>
                  )}
                  {artistCardInfo.topCamelot && (
                    <span className="rounded-md bg-black/30 px-2 py-0.5">
                      {t('playback.panel.topKey', { key: artistCardInfo.topCamelot })}
                    </span>
                  )}
                  {artistCardInfo.totalPlays > 0 && (
                    <span className="rounded-md bg-black/30 px-2 py-0.5 tabular-nums text-[#1ed760]">
                      {artistCardInfo.totalPlays}{' '}
                      {artistCardInfo.totalPlays === 1
                        ? t('playback.stats.playSingular')
                        : t('playback.stats.playPlural')}
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Tarjeta "Detalles del archivo y mezcla" */}
          <div className="rounded-lg bg-[#1f1f1f] p-3">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-xs font-bold tracking-wide text-zinc-200">
                {t('playback.panel.fileDetails')}
              </span>
              {engineState.autoMixInProgress && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#1ed760]/15 px-2 py-0.5 text-[10px] font-semibold text-[#1ed760]">
                  <Radio className="h-3 w-3 animate-pulse" />
                  {t('playback.playerBar.mixing')}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-md bg-black/25 px-2.5 py-2">
                <p className="text-[11px] text-zinc-400">{t('playback.details.bpm')}</p>
                <p className="mt-0.5 font-semibold tabular-nums text-white">
                  {currentAnalysis?.bpm !== null && currentAnalysis?.bpm !== undefined
                    ? Math.round(currentAnalysis.bpm)
                    : '—'}
                </p>
              </div>

              <div className="rounded-md bg-black/25 px-2.5 py-2">
                <p className="text-[11px] text-zinc-400">{t('playback.details.key')}</p>
                <div className="mt-0.5 flex items-center gap-1.5">
                  {currentAnalysis?.camelotCode ? (
                    <span
                      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-semibold leading-none ${getCamelotBadgeClass(
                        currentAnalysis.camelotCode
                      )}`}
                    >
                      {currentAnalysis.camelotCode}
                    </span>
                  ) : (
                    <span className="font-semibold text-white">—</span>
                  )}
                  {currentAnalysis?.keyName && (
                    <span className="truncate text-[11px] text-zinc-400">
                      {currentAnalysis.keyName}
                    </span>
                  )}
                </div>
              </div>

              <div className="rounded-md bg-black/25 px-2.5 py-2">
                <p className="text-[11px] text-zinc-400">
                  {t('playback.details.formatAndQuality')}
                </p>
                <p className="mt-0.5 truncate font-semibold uppercase text-white">
                  {currentTrack
                    ? `${currentTrack.format} · ${estimateBitrateKbps(
                        currentTrack.fileSize,
                        currentTrack.duration
                      )}`
                    : '—'}
                </p>
              </div>

              <div className="rounded-md bg-black/25 px-2.5 py-2">
                <p className="text-[11px] text-zinc-400">{t('playback.details.sizeAndLufs')}</p>
                <p className="mt-0.5 truncate font-semibold tabular-nums text-white">
                  {currentTrack ? formatFileSizeMb(currentTrack.fileSize) : '—'}
                  {typeof currentAnalysis?.loudnessLufs === 'number'
                    ? ` · ${currentAnalysis.loudnessLufs.toFixed(1)} dB`
                    : ''}
                </p>
              </div>

              <div className="col-span-2 flex items-center justify-between gap-2 rounded-md bg-black/25 px-2.5 py-2">
                <span className="text-[11px] text-zinc-400">
                  {currentTrack
                    ? t('playback.details.deckActive', { deck: engineState.activeDeck })
                    : t('playback.details.deckInactive')}
                </span>
                {currentTrack && (
                  <span className="truncate text-[11px] font-medium text-[#1ed760]">
                    {engineState.preloadedTrackId
                      ? t('playback.details.nextPreloaded')
                      : t('playback.details.noPreload')}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Bloque compacto A continuación */}
          <div className="rounded-lg bg-[#1f1f1f] p-3">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="text-xs font-bold tracking-wide text-zinc-200">
                {t('playback.panel.upNext')}
              </span>
              <button
                type="button"
                onClick={() => setRightPanelTab('queue')}
                className="text-[11px] font-semibold text-zinc-400 transition hover:text-white hover:underline"
              >
                {t('playback.panel.viewFullQueue')}
              </button>
            </div>

            {compactUpcomingTracks.length === 0 ? (
              <p className="text-xs text-zinc-400">{t('playback.panel.noMoreInQueue')}</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {compactUpcomingTracks.map((track, idx) => {
                  const nextCover = coverUrls.get(track.id);
                  const isManualItem = idx < manualQueueIds.length;
                  return (
                    <button
                      key={`${track.id}-${idx}`}
                      type="button"
                      onClick={() =>
                        isManualItem
                          ? handlePlayManualItem(track.id, idx)
                          : handlePlayUpcoming(track.id)
                      }
                      className="group flex w-full items-center gap-2.5 rounded-md p-1.5 text-left transition hover:bg-white/10"
                      title={t('playback.panel.playTrackTitle', { title: track.title })}
                    >
                      <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded bg-zinc-900">
                        {nextCover ? (
                          <img
                            src={nextCover}
                            alt={track.title}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-zinc-600">
                            <Disc3 className="h-5 w-5" />
                          </div>
                        )}
                        <div className="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 transition group-hover:opacity-100">
                          <Play className="h-4 w-4 fill-white text-white" />
                        </div>
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-sm font-medium leading-snug text-white group-hover:text-[#1ed760]">
                          {track.title}
                        </p>
                        <p className="truncate text-xs text-zinc-400">
                          {formatArtistDisplay(track.artist, language)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Pestaña Cola */
        <div className="flex flex-col gap-5 px-4 pb-5 pt-3">
          {/* Sonando ahora */}
          <section>
            <h3 className="mb-2 text-xs font-bold tracking-wide text-zinc-300">
              {t('playback.panel.nowPlayingHeading')}
            </h3>
            {currentTrack ? (
              <div className="flex items-center gap-2.5 rounded-lg bg-[#1f1f1f] p-2">
                <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded bg-zinc-900">
                  {currentCoverUrl ? (
                    <img
                      src={currentCoverUrl}
                      alt={currentTrack.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-600">
                      <Disc3 className="h-5 w-5" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`eq-bars shrink-0 ${isPlaying ? '' : 'eq-bars-paused'}`}
                      aria-hidden="true"
                    >
                      <span className="eq-bar eq-bar-1" />
                      <span className="eq-bar eq-bar-2" />
                      <span className="eq-bar eq-bar-3" />
                      <span className="eq-bar eq-bar-4" />
                    </span>
                    <button
                      type="button"
                      onClick={() => navigateToAlbum(currentTrack)}
                      className="truncate text-left text-sm font-semibold text-[#1ed760] hover:underline"
                      title={currentTrack.title}
                    >
                      {currentTrack.title}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigateToArtist(currentTrack.artist)}
                    className="block max-w-full truncate text-left text-xs text-zinc-400 hover:text-white hover:underline"
                  >
                    {currentArtistDisplay}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => toggleLikeTrack(currentTrack.id)}
                  title={isCurrentLiked ? t('playback.like.remove') : t('playback.like.add')}
                  aria-label={isCurrentLiked ? t('playback.like.remove') : t('playback.like.add')}
                  className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition ${
                    isCurrentLiked
                      ? 'text-[#1ed760]'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {isCurrentLiked ? (
                    <Heart className="h-3.5 w-3.5 fill-[#1ed760] text-[#1ed760]" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            ) : (
              <p className="text-xs text-zinc-500">{t('playback.playerBar.noActivePlayback')}</p>
            )}
          </section>

          {/* En cola (manual) */}
          <section>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold tracking-wide text-zinc-300">
                {t('playback.panel.inQueueHeading')}
                {manualQueueIds.length > 0 ? ` (${manualQueueIds.length})` : ''}
              </h3>
              {manualQueueIds.length > 0 && (
                <button
                  type="button"
                  onClick={clearManualQueue}
                  title={t('playback.panel.clearManualQueueTitle')}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold text-zinc-400 transition hover:bg-white/10 hover:text-white"
                >
                  <Trash2 className="h-3 w-3" />
                  {t('playback.panel.clearQueue')}
                </button>
              )}
            </div>

            {manualQueueIds.length === 0 ? (
              <p className="rounded-lg bg-[#181818] px-3 py-2.5 text-xs text-zinc-400">
                {t('playback.panel.noManualQueue')}
              </p>
            ) : (
              <div className="flex flex-col gap-1">
                {manualQueueIds.map((trackId, index) => {
                  const track = tracksById.get(trackId);
                  if (!track) return null;
                  const cover = coverUrls.get(track.id);
                  return (
                    <div
                      key={`${track.id}-${index}`}
                      className="group flex items-center gap-2 rounded-md p-1.5 transition hover:bg-white/10"
                    >
                      <button
                        type="button"
                        onClick={() => handlePlayManualItem(track.id, index)}
                        title={t('playback.panel.playTrackTitle', { title: track.title })}
                        className="relative h-9 w-9 shrink-0 overflow-hidden rounded bg-zinc-900"
                      >
                        {cover ? (
                          <img
                            src={cover}
                            alt={track.title}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-zinc-600">
                            <Disc3 className="h-4 w-4" />
                          </div>
                        )}
                        <span className="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 transition group-hover:opacity-100">
                          <Play className="h-3.5 w-3.5 fill-white text-white" />
                        </span>
                      </button>

                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => handlePlayManualItem(track.id, index)}
                          className="block max-w-full truncate text-left text-xs font-medium text-white group-hover:text-[#1ed760]"
                          title={track.title}
                        >
                          {track.title}
                        </button>
                        <button
                          type="button"
                          onClick={() => navigateToArtist(track.artist)}
                          className="block max-w-full truncate text-left text-[11px] text-zinc-400 hover:text-white hover:underline"
                        >
                          {formatArtistDisplay(track.artist, language)}
                        </button>
                      </div>

                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => reorderManualQueue(index, index - 1)}
                          disabled={index === 0}
                          title={t('playback.panel.moveUpQueue')}
                          aria-label={t('playback.panel.moveUpQueue')}
                          className="rounded p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white disabled:opacity-25"
                        >
                          <ChevronUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => reorderManualQueue(index, index + 1)}
                          disabled={index === manualQueueIds.length - 1}
                          title={t('playback.panel.moveDownQueue')}
                          aria-label={t('playback.panel.moveDownQueue')}
                          className="rounded p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white disabled:opacity-25"
                        >
                          <ChevronDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFromManualQueue(index)}
                          title={t('playback.panel.removeFromQueue')}
                          aria-label={t('playback.panel.removeFromQueue')}
                          className="rounded p-1 text-zinc-400 transition hover:bg-white/10 hover:text-red-400"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* A continuación (cola de contexto) */}
          <section>
            <h3 className="mb-2 text-xs font-bold tracking-wide text-zinc-300">
              {t('playback.panel.upNext')}
            </h3>
            {contextUpcomingTracks.length === 0 ? (
              <p className="rounded-lg bg-[#181818] px-3 py-2.5 text-xs text-zinc-400">
                {t('playback.panel.noMoreInList')}
              </p>
            ) : (
              <div className="flex flex-col gap-1">
                {contextUpcomingTracks.map((track, idx) => {
                  const cover = coverUrls.get(track.id);
                  return (
                    <div
                      key={`${track.id}-${idx}`}
                      className="group flex items-center gap-2.5 rounded-md p-1.5 transition hover:bg-white/10"
                    >
                      <button
                        type="button"
                        onClick={() => handlePlayUpcoming(track.id)}
                        title={t('playback.panel.playTrackTitle', { title: track.title })}
                        className="relative h-9 w-9 shrink-0 overflow-hidden rounded bg-zinc-900"
                      >
                        {cover ? (
                          <img
                            src={cover}
                            alt={track.title}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-zinc-600">
                            <Disc3 className="h-4 w-4" />
                          </div>
                        )}
                        <span className="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 transition group-hover:opacity-100">
                          <Play className="h-3.5 w-3.5 fill-white text-white" />
                        </span>
                      </button>

                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => handlePlayUpcoming(track.id)}
                          className="block max-w-full truncate text-left text-xs font-medium text-white group-hover:text-[#1ed760]"
                          title={track.title}
                        >
                          {track.title}
                        </button>
                        <button
                          type="button"
                          onClick={() => navigateToArtist(track.artist)}
                          className="block max-w-full truncate text-left text-[11px] text-zinc-400 hover:text-white hover:underline"
                        >
                          {formatArtistDisplay(track.artist, language)}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Escuchado recientemente */}
          <section>
            <h3 className="mb-2 text-xs font-bold tracking-wide text-zinc-300">
              {t('playback.panel.recentlyPlayed')}
            </h3>
            {recentTracks.length === 0 ? (
              <p className="rounded-lg bg-[#181818] px-3 py-2.5 text-xs text-zinc-400">
                {t('playback.panel.noRecentHistory')}
              </p>
            ) : (
              <div className="flex flex-col gap-1">
                {recentTracks.map((track) => {
                  const cover = coverUrls.get(track.id);
                  return (
                    <div
                      key={track.id}
                      className="group flex items-center gap-2.5 rounded-md p-1.5 transition hover:bg-white/10"
                    >
                      <button
                        type="button"
                        onClick={() => handlePlayRecent(track.id)}
                        title={t('playback.panel.replayTrackTitle', { title: track.title })}
                        className="relative h-9 w-9 shrink-0 overflow-hidden rounded bg-zinc-900"
                      >
                        {cover ? (
                          <img
                            src={cover}
                            alt={track.title}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-zinc-600">
                            <Disc3 className="h-4 w-4" />
                          </div>
                        )}
                        <span className="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 transition group-hover:opacity-100">
                          <Play className="h-3.5 w-3.5 fill-white text-white" />
                        </span>
                      </button>

                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => handlePlayRecent(track.id)}
                          className="block max-w-full truncate text-left text-xs font-medium text-white group-hover:text-[#1ed760]"
                          title={track.title}
                        >
                          {track.title}
                        </button>
                        <button
                          type="button"
                          onClick={() => navigateToArtist(track.artist)}
                          className="block max-w-full truncate text-left text-[11px] text-zinc-400 hover:text-white hover:underline"
                        >
                          {formatArtistDisplay(track.artist, language)}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </aside>
  );
});

NowPlayingPanel.displayName = 'NowPlayingPanel';
