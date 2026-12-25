import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Disc,
  FolderOpen,
  FolderSync,
  Heart,
  Library,
  Mic2,
  Music,
  Pin,
  Play,
  Upload,
  X,
} from 'lucide-react';
import { formatAlbumDisplay, formatArtistDisplay, isUnknownArtistLabel } from '../i18n';
import { usePlayer } from '../state/usePlayer';
import type { TrackRecord } from '../types/music';
import { makeAlbumKey } from '../utils/formatTime';
import { LinkFolderModal } from './LinkFolderModal';
import { PlaylistCover } from './PlaylistCover';

type HomeFilter = 'all' | 'music' | 'albums' | 'artists';

interface HomeShelfProps {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  itemCount: number;
  scrollPrevLabel: string;
  scrollNextLabel: string;
  children: React.ReactNode;
}

const HomeShelf: React.FC<HomeShelfProps> = ({
  title,
  actionLabel,
  onAction,
  itemCount,
  scrollPrevLabel,
  scrollNextLabel,
  children,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const updateScrollButtons = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanPrev(el.scrollLeft > 8);
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
  }, []);

  useEffect(() => {
    updateScrollButtons();
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateScrollButtons);
    ro.observe(el);
    return () => ro.disconnect();
  }, [itemCount, updateScrollButtons]);

  const scrollByAmount = (direction: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    const delta = Math.max(320, Math.round(el.clientWidth * 0.78));
    el.scrollBy({ left: direction * delta, behavior: 'smooth' });
  };

  return (
    <section className="group/shelf relative mb-8">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-xl font-bold tracking-tight text-white">{title}</h2>
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="text-xs font-bold text-zinc-400 hover:text-white hover:underline"
          >
            {actionLabel}
          </button>
        )}
      </div>

      <div className="relative">
        {canPrev && (
          <button
            type="button"
            onClick={() => scrollByAmount(-1)}
            aria-label={scrollPrevLabel}
            className="absolute top-1/2 left-1 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-zinc-700/80 bg-black/85 text-white opacity-0 shadow-xl transition hover:scale-105 hover:bg-zinc-800 group-hover/shelf:opacity-100"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
        )}

        <div
          ref={scrollRef}
          onScroll={updateScrollButtons}
          className="flex gap-3 overflow-x-auto scroll-smooth pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {children}
        </div>

        {canNext && (
          <button
            type="button"
            onClick={() => scrollByAmount(1)}
            aria-label={scrollNextLabel}
            className="absolute top-1/2 right-1 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-zinc-700/80 bg-black/85 text-white opacity-0 shadow-xl transition hover:scale-105 hover:bg-zinc-800 group-hover/shelf:opacity-100"
          >
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
};

export const HomeView: React.FC = () => {
  const {
    tracks,
    tracksById,
    playlists,
    dailyMixes,
    albumsSummary,
    artistsSummary,
    coverUrls,
    availableTrackIds,
    likedTracksOrdered,
    pinnedPlaylistIds,
    recentlyPlayedIds,
    folderName,
    folderPermission,
    bridgeAvailable,
    bridgeNativePickerAvailable,
    bridgeFolderPath,
    scanProgress,
    analysisProgress,
    statusBanner,
    engineState,
    dismissStatusBanner,
    cancelAnalysisBatch,
    reconnectSavedFolder,
    linkFolderWithNativePicker,
    importFromFileList,
    setActiveView,
    setSortField,
    setSortDirection,
    playTrackFromList,
    language,
    locale,
    t,
  } = usePlayer();

  const [filter, setFilter] = useState<HomeFilter>('all');
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const dirInputRef = useRef<HTMLInputElement>(null);
  const filesInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = dirInputRef.current;
    if (!el) return;
    el.setAttribute('webkitdirectory', '');
    el.setAttribute('directory', '');
    (el as HTMLInputElement & { webkitdirectory: boolean }).webkitdirectory = true;
  }, [tracks.length]);

  const handleFolderPick = () => {
    if (bridgeAvailable && bridgeNativePickerAvailable) {
      void linkFolderWithNativePicker();
      return;
    }
    dirInputRef.current?.click();
  };

  const playContextIds = (orderedIds: string[], playlistId?: string) => {
    const firstAvailable = orderedIds.find((id) => availableTrackIds.has(id));
    if (firstAvailable) {
      void playTrackFromList(firstAvailable, orderedIds, playlistId);
    }
  };

  const playAlbum = (albumKey: string) => {
    const albumTracks = tracks
      .filter((t) => makeAlbumKey(t) === albumKey)
      .sort(
        (a, b) =>
          (a.discNumber ?? 1) - (b.discNumber ?? 1) ||
          (a.trackNumber ?? Number.MAX_SAFE_INTEGER) - (b.trackNumber ?? Number.MAX_SAFE_INTEGER) ||
          a.title.localeCompare(b.title, locale, { sensitivity: 'base' })
      );
    playContextIds(albumTracks.map((t) => t.id));
  };

  const playArtist = (artistName: string) => {
    const isUnknown = isUnknownArtistLabel(artistName);
    const target = artistName.toLowerCase();
    const artistTracks = tracks.filter((t) =>
      isUnknown ? isUnknownArtistLabel(t.artist) : t.artist.trim().toLowerCase() === target
    );
    playContextIds(artistTracks.map((t) => t.id));
  };

  const hasLikes = likedTracksOrdered.length > 0;

  const sortedPlaylists = useMemo(() => {
    return [...playlists].sort((a, b) => {
      const aPinned = pinnedPlaylistIds.has(a.id) ? 1 : 0;
      const bPinned = pinnedPlaylistIds.has(b.id) ? 1 : 0;
      if (aPinned !== bPinned) return bPinned - aPinned;
      return b.updatedAt - a.updatedAt;
    });
  }, [pinnedPlaylistIds, playlists]);

  const quickAccessItems = useMemo(() => {
    type QuickItem =
      | {
          kind: 'playlist';
          id: string;
          title: string;
          trackIds: string[];
          coverImageDataUrl?: string | null;
        }
      | { kind: 'album'; key: string; title: string; coverTrackId?: string };

    const maxExtra = hasLikes ? 6 : 7;
    const items: QuickItem[] = [];
    for (const pl of sortedPlaylists.slice(0, maxExtra)) {
      items.push({
        kind: 'playlist',
        id: pl.id,
        title: pl.name,
        trackIds: pl.trackIds,
        coverImageDataUrl: pl.coverImageDataUrl,
      });
    }
    if (items.length < maxExtra) {
      for (const album of albumsSummary.slice(0, maxExtra - items.length)) {
        items.push({
          kind: 'album',
          key: album.key,
          title: formatAlbumDisplay(album.album, language),
          coverTrackId: album.coverTrackId,
        });
      }
    }
    return items;
  }, [albumsSummary, hasLikes, language, sortedPlaylists]);

  const recentlyPlayedTracks = useMemo<TrackRecord[]>(() => {
    const resolved = recentlyPlayedIds
      .map((id) => tracksById.get(id))
      .filter((t): t is TrackRecord => t !== undefined);
    return resolved.slice(0, 16);
  }, [recentlyPlayedIds, tracksById]);

  const hasRealRecent = recentlyPlayedTracks.length > 0;
  const recentShelfTracks = useMemo(
    () => (hasRealRecent ? recentlyPlayedTracks : tracks.slice(0, 12)),
    [hasRealRecent, recentlyPlayedTracks, tracks]
  );
  const recentShelfTrackIds = useMemo(
    () => recentShelfTracks.map((t) => t.id),
    [recentShelfTracks]
  );

  const shelfAlbums = useMemo(() => albumsSummary.slice(0, 16), [albumsSummary]);
  const shelfArtists = useMemo(() => artistsSummary.slice(0, 16), [artistsSummary]);

  const renderTrackCard = (track: TrackRecord, orderedContextIds: string[]) => {
    const coverUrl = coverUrls.get(track.id);
    const isAvailable = availableTrackIds.has(track.id);
    const isCurrent = engineState.currentTrackId === track.id;
    const displayArtist = formatArtistDisplay(track.artist, language);

    return (
      <div
        key={track.id}
        role="button"
        tabIndex={0}
        onClick={() => {
          if (isAvailable) {
            void playTrackFromList(track.id, orderedContextIds);
          }
        }}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && isAvailable) {
            e.preventDefault();
            void playTrackFromList(track.id, orderedContextIds);
          }
        }}
        className={`group relative flex w-44 shrink-0 cursor-pointer flex-col rounded-lg bg-[#181818]/75 p-3 text-left transition hover:bg-[#242424] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760] ${
          !isAvailable ? 'opacity-50' : ''
        }`}
      >
        <div className="relative mb-3 aspect-square w-full">
          <div className="h-full w-full overflow-hidden rounded-md bg-[#242424] shadow-md">
            {coverUrl ? (
              <img
                src={coverUrl}
                alt={track.title}
                loading="lazy"
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-zinc-600">
                <Music className="h-10 w-10" />
              </div>
            )}
          </div>

          {isAvailable && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void playTrackFromList(track.id, orderedContextIds);
              }}
              title={t('library.common.playItem', { name: track.title })}
              aria-label={t('library.common.playItem', { name: track.title })}
              className="absolute right-2 bottom-2 flex h-11 w-11 translate-y-2 items-center justify-center rounded-full bg-[#1ed760] text-black opacity-0 shadow-xl transition-all duration-200 hover:scale-105 hover:bg-[#1fdf64] group-hover:translate-y-0 group-hover:opacity-100"
            >
              <Play className="ml-0.5 h-5 w-5 fill-current" />
            </button>
          )}
        </div>

        <p
          className={`line-clamp-2 text-sm font-bold leading-snug ${
            isCurrent ? 'text-[#1ed760]' : 'text-white'
          }`}
        >
          {track.title}
        </p>
        <p className="mt-1 line-clamp-1 text-xs text-zinc-400">{displayArtist}</p>
      </div>
    );
  };

  return (
    <main className="relative flex-1 min-w-0 bg-[#121212] rounded-lg overflow-y-auto">
      {/* Banners de estado, escaneo o análisis */}
      {scanProgress.scanning && (
        <div className="border-b border-zinc-800/80 bg-[#181818] px-6 py-2.5">
          <div className="mb-1 flex items-center justify-between text-xs text-zinc-300">
            <span className="truncate">
              {scanProgress.total > 0
                ? t('library.status.scanningLibrary', { file: scanProgress.currentFile })
                : scanProgress.currentFile || t('library.status.readingFolder')}
            </span>
            {scanProgress.total > 0 && (
              <span className="ml-3 shrink-0 tabular-nums text-zinc-400">
                {scanProgress.processed} / {scanProgress.total}
              </span>
            )}
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className={`h-full bg-[#1ed760] transition-all duration-150 ${
                scanProgress.total === 0 ? 'w-1/3 animate-pulse' : ''
              }`}
              style={
                scanProgress.total > 0
                  ? {
                      width: `${Math.round((scanProgress.processed / scanProgress.total) * 100)}%`,
                    }
                  : undefined
              }
            />
          </div>
        </div>
      )}

      {analysisProgress.analyzing && (
        <div className="border-b border-zinc-800/80 bg-[#161a1d] px-6 py-2">
          <div className="mb-1 flex items-center justify-between gap-3 text-xs text-zinc-300">
            <span className="flex min-w-0 items-center gap-2 truncate">
              <Activity className="h-3.5 w-3.5 shrink-0 text-[#1ed760]" />
              <span className="truncate">
                {t('library.status.analyzingPrefix')}
                {(analysisProgress.activeCount ?? 1) > 1
                  ? t('library.status.analyzingParallel', { count: analysisProgress.activeCount ?? 1 })
                  : ''}
                : {analysisProgress.currentTitle || t('library.status.processing')}
              </span>
            </span>
            <div className="flex shrink-0 items-center gap-3">
              {analysisProgress.total > 0 && (
                <span className="tabular-nums text-zinc-400">
                  {Math.min(analysisProgress.completed + 1, analysisProgress.total)} /{' '}
                  {analysisProgress.total}
                </span>
              )}
              <button
                type="button"
                onClick={cancelAnalysisBatch}
                className="text-[11px] text-zinc-400 transition hover:text-rose-400"
              >
                {t('library.status.stopBatch')}
              </button>
            </div>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full bg-[#1ed760] transition-all duration-200"
              style={{
                width: `${
                  analysisProgress.total > 0
                    ? Math.min(100, Math.round((analysisProgress.completed / analysisProgress.total) * 100))
                    : 20
                }%`,
              }}
            />
          </div>
        </div>
      )}

      {(statusBanner || engineState.errorMessage) && (
        <div className="flex items-center justify-between border-b border-amber-500/20 bg-amber-500/10 px-6 py-2 text-xs text-amber-200">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
            {statusBanner || engineState.errorMessage}
          </span>
          <button
            type="button"
            onClick={dismissStatusBanner}
            className="rounded p-1 text-amber-300 hover:bg-amber-500/20"
            aria-label={t('library.status.dismissBanner')}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {tracks.length === 0 ? (
        <div className="flex min-h-full flex-col items-center justify-center bg-gradient-to-b from-[#1f2937]/45 via-[#121212] to-[#121212] p-8 text-center">
          <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 via-purple-600 to-cyan-400 text-white shadow-2xl">
            <Music className="h-10 w-10" />
          </div>

          <h1 className="text-2xl font-black tracking-tight text-white sm:text-3xl">
            {t('library.home.emptyTitle')}
          </h1>
          <p className="mt-2.5 max-w-lg text-sm leading-relaxed text-zinc-400">
            {t('library.home.emptySubtitle')}
          </p>

          {folderPermission === 'prompt' && folderName && (
            <button
              type="button"
              onClick={() => void reconnectSavedFolder()}
              className="mt-5 flex items-center gap-2 rounded-full bg-amber-500/20 px-5 py-2.5 text-sm font-semibold text-amber-300 transition hover:bg-amber-500/30"
            >
              <FolderSync className="h-4 w-4" />
              {t('library.sidebar.reconnectFolder', { name: folderName })}
            </button>
          )}

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleFolderPick}
              className="flex items-center gap-2 rounded-full bg-[#1ed760] px-6 py-3 text-sm font-bold text-black shadow-lg transition hover:scale-[1.02] hover:bg-[#1fdf64]"
            >
              <FolderOpen className="h-4 w-4" />
              {t('library.home.selectFolder')}
            </button>

            {bridgeAvailable && (
              <button
                type="button"
                onClick={() => setLinkModalOpen(true)}
                className="flex items-center gap-2 rounded-full bg-[#232323] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#2e2e2e]"
                title={t('library.home.pinFolderTitle')}
              >
                <Pin className="h-4 w-4 text-[#1ed760]" />
                {t('library.home.pinFolderButton')}
              </button>
            )}

            <button
              type="button"
              onClick={() => filesInputRef.current?.click()}
              className="flex items-center gap-2 rounded-full bg-[#232323] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#2e2e2e]"
            >
              <Upload className="h-4 w-4" />
              {t('library.home.chooseFiles')}
            </button>
          </div>

          <input
            ref={dirInputRef}
            type="file"
            className="hidden"
            multiple
            onChange={(e) => {
              const files = e.target.files ? Array.from(e.target.files) : [];
              e.target.value = '';
              if (files.length > 0) void importFromFileList(files);
            }}
          />
          <input
            ref={filesInputRef}
            type="file"
            className="hidden"
            accept=".mp3,.wav,.flac,.ogg,.m4a,.mp4,.aac,.opus,.webm,audio/*"
            multiple
            onChange={(e) => {
              const files = e.target.files ? Array.from(e.target.files) : [];
              e.target.value = '';
              if (files.length > 0) void importFromFileList(files);
            }}
          />
        </div>
      ) : (
        <div className="bg-gradient-to-b from-[#1f2937]/50 via-[#121212] to-[#121212] px-6 pt-5 pb-10">
          {/* Píldoras de filtro superior */}
          <div className="mb-5 flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'all', label: t('library.home.filterAll') },
                { id: 'music', label: t('library.home.filterMusic') },
                { id: 'albums', label: t('library.home.filterAlbums') },
                { id: 'artists', label: t('library.home.filterArtists') },
              ] as const
            ).map((pill) => {
              const isActive = filter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setFilter(pill.id)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                    isActive
                      ? 'bg-white text-black'
                      : 'bg-[#232323] text-zinc-200 hover:bg-[#2e2e2e]'
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          {/* Aviso amigable si todavía no fijó ruta persistente y hay canciones sin archivo */}
          {bridgeAvailable && !bridgeFolderPath && availableTrackIds.size === 0 && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
              <span>{t('library.home.pinFolderPrompt')}</span>
              <button
                type="button"
                onClick={() => setLinkModalOpen(true)}
                className="rounded-full bg-[#1ed760] px-3.5 py-1.5 text-xs font-bold text-black transition hover:bg-[#1fdf64]"
              >
                {t('library.home.pinFolderNow')}
              </button>
            </div>
          )}

          {/* Grilla rápida responsiva sin recorte de textos */}
          {(filter === 'all' || filter === 'music') && (
            <section className="mb-8">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                {/* Tarjeta Biblioteca local */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setActiveView({ kind: 'library' })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveView({ kind: 'library' });
                    }
                  }}
                  className="group relative flex h-14 cursor-pointer items-center gap-3 overflow-hidden rounded-md bg-white/[0.07] pr-3 text-left transition hover:bg-white/[0.14] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]"
                >
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center bg-gradient-to-br from-indigo-600 via-purple-600 to-cyan-400 text-white shadow-md">
                    <Library className="h-6 w-6" />
                  </div>
                  <span className="min-w-0 flex-1 line-clamp-2 text-xs font-bold leading-snug text-white sm:text-sm">
                    {t('common.localLibrary')}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      playContextIds(tracks.map((t) => t.id));
                    }}
                    title={t('library.home.playLocalLibrary')}
                    aria-label={t('library.home.playLocalLibrary')}
                    className="pointer-events-none absolute right-2 flex h-9 w-9 items-center justify-center rounded-full bg-[#1ed760] text-black opacity-0 shadow-lg transition hover:scale-105 hover:bg-[#1fdf64] group-hover:pointer-events-auto group-hover:opacity-100"
                  >
                    <Play className="ml-0.5 h-4 w-4 fill-current" />
                  </button>
                </div>

                {/* Tarjeta Tus me gusta si hay likes */}
                {hasLikes && (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setActiveView({ kind: 'liked' })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setActiveView({ kind: 'liked' });
                      }
                    }}
                    className="group relative flex h-14 cursor-pointer items-center gap-3 overflow-hidden rounded-md bg-white/[0.07] pr-3 text-left transition hover:bg-white/[0.14] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]"
                  >
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center bg-gradient-to-br from-indigo-700 via-purple-600 to-violet-400 text-white shadow-md">
                      <Heart className="h-6 w-6 fill-current" />
                    </div>
                    <span className="min-w-0 flex-1 line-clamp-2 text-xs font-bold leading-snug text-white sm:text-sm">
                      {t('common.likedSongs')}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const validIds = likedTracksOrdered.filter((id) => tracksById.has(id));
                        playContextIds(validIds);
                      }}
                      title={t('library.home.playLikedSongs')}
                      aria-label={t('library.home.playLikedSongs')}
                      className="pointer-events-none absolute right-2 flex h-9 w-9 items-center justify-center rounded-full bg-[#1ed760] text-black opacity-0 shadow-lg transition hover:scale-105 hover:bg-[#1fdf64] group-hover:pointer-events-auto group-hover:opacity-100"
                    >
                      <Play className="ml-0.5 h-4 w-4 fill-current" />
                    </button>
                  </div>
                )}

                {/* Playlists o álbumes */}
                {quickAccessItems.map((item) => {
                  if (item.kind === 'playlist') {
                    return (
                      <div
                        key={`pl-${item.id}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => setActiveView({ kind: 'playlist', playlistId: item.id })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setActiveView({ kind: 'playlist', playlistId: item.id });
                          }
                        }}
                        className="group relative flex h-14 cursor-pointer items-center gap-3 overflow-hidden rounded-md bg-white/[0.07] pr-3 text-left transition hover:bg-white/[0.14] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]"
                      >
                        <PlaylistCover
                          trackIds={item.trackIds}
                          coverUrls={coverUrls}
                          customCoverUrl={item.coverImageDataUrl}
                          sizeClass="h-14 w-14"
                          roundedClass="rounded-none"
                          iconSizeClass="h-5 w-5"
                        />
                        <span className="min-w-0 flex-1 line-clamp-2 text-xs font-bold leading-snug text-white sm:text-sm">
                          {item.title}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const validIds = item.trackIds.filter((id) => tracksById.has(id));
                            playContextIds(validIds, item.id);
                          }}
                          title={t('library.common.playItem', { name: item.title })}
                          aria-label={t('library.common.playItem', { name: item.title })}
                          className="pointer-events-none absolute right-2 flex h-9 w-9 items-center justify-center rounded-full bg-[#1ed760] text-black opacity-0 shadow-lg transition hover:scale-105 hover:bg-[#1fdf64] group-hover:pointer-events-auto group-hover:opacity-100"
                        >
                          <Play className="ml-0.5 h-4 w-4 fill-current" />
                        </button>
                      </div>
                    );
                  }

                  const coverUrl = item.coverTrackId ? coverUrls.get(item.coverTrackId) : undefined;
                  return (
                    <div
                      key={`al-${item.key}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        setSortField('trackNumber');
                        setSortDirection('asc');
                        setActiveView({ kind: 'albums', selectedAlbumKey: item.key });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSortField('trackNumber');
                          setSortDirection('asc');
                          setActiveView({ kind: 'albums', selectedAlbumKey: item.key });
                        }
                      }}
                      className="group relative flex h-14 cursor-pointer items-center gap-3 overflow-hidden rounded-md bg-white/[0.07] pr-3 text-left transition hover:bg-white/[0.14] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]"
                    >
                      <div className="flex h-14 w-14 shrink-0 items-center justify-center bg-[#282828] text-zinc-500">
                        {coverUrl ? (
                          <img
                            src={coverUrl}
                            alt={item.title}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <Disc className="h-5 w-5" />
                        )}
                      </div>
                      <span className="min-w-0 flex-1 line-clamp-2 text-xs font-bold leading-snug text-white sm:text-sm">
                        {item.title}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          playAlbum(item.key);
                        }}
                        title={t('library.common.playItem', { name: item.title })}
                        aria-label={t('library.common.playItem', { name: item.title })}
                        className="pointer-events-none absolute right-2 flex h-9 w-9 items-center justify-center rounded-full bg-[#1ed760] text-black opacity-0 shadow-lg transition hover:scale-105 hover:bg-[#1fdf64] group-hover:pointer-events-auto group-hover:opacity-100"
                      >
                        <Play className="ml-0.5 h-4 w-4 fill-current" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Estante: Daily Mixes locales automáticos (Hecho para vos) */}
          {(filter === 'all' || filter === 'music') && dailyMixes.length > 0 && (
            <HomeShelf
              title={t('library.home.madeForYouTitle')}
              itemCount={dailyMixes.length}
              scrollPrevLabel={t('library.shelf.scrollPrev', {
                title: t('library.home.madeForYouTitle'),
              })}
              scrollNextLabel={t('library.shelf.scrollNext', {
                title: t('library.home.madeForYouTitle'),
              })}
            >
              {dailyMixes.map((mix) => (
                <div
                  key={mix.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setActiveView({ kind: 'dailyMix', mixId: mix.id })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveView({ kind: 'dailyMix', mixId: mix.id });
                    }
                  }}
                  className="group relative flex w-44 shrink-0 cursor-pointer flex-col rounded-lg bg-[#181818]/75 p-3 text-left transition hover:bg-[#242424] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]"
                >
                  <div className="relative mb-3 aspect-square w-full overflow-hidden rounded-md shadow-lg">
                    <PlaylistCover
                      trackIds={mix.trackIds}
                      coverUrls={coverUrls}
                      sizeClass="h-full w-full"
                      roundedClass="rounded-md"
                      iconSizeClass="h-10 w-10"
                    />
                    <div
                      style={{
                        background: `linear-gradient(180deg, transparent 42%, ${mix.accentColor}dd 100%)`,
                      }}
                      className="pointer-events-none absolute inset-0"
                    />
                    <span
                      style={{ backgroundColor: mix.accentColor }}
                      className="pointer-events-none absolute top-2 left-2 rounded px-1.5 py-0.5 text-[9px] font-black tracking-wider text-black shadow"
                    >
                      {mix.badge}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        playContextIds(mix.trackIds);
                      }}
                      title={t('library.common.playItem', { name: mix.title })}
                      aria-label={t('library.common.playItem', { name: mix.title })}
                      className="absolute right-2 bottom-2 flex h-10 w-10 translate-y-2 items-center justify-center rounded-full bg-[#1ed760] text-black opacity-0 shadow-xl transition-all duration-200 hover:scale-105 hover:bg-[#1fdf64] group-hover:translate-y-0 group-hover:opacity-100"
                    >
                      <Play className="ml-0.5 h-4 w-4 fill-current" />
                    </button>
                  </div>
                  <p className="truncate text-sm font-bold text-white">{mix.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-xs text-zinc-400">{mix.subtitle}</p>
                </div>
              ))}
            </HomeShelf>
          )}

          {/* Estante: Escuchado recientemente (con fallback a canciones de tu biblioteca) */}
          {(filter === 'all' || filter === 'music') && recentShelfTracks.length > 0 && (() => {
            const recentTitle = hasRealRecent
              ? t('library.home.recentlyPlayed')
              : t('library.home.songsInLibrary');
            return (
              <HomeShelf
                title={recentTitle}
                actionLabel={t('library.home.seeAll')}
                onAction={() => setActiveView({ kind: 'library' })}
                itemCount={recentShelfTracks.length}
                scrollPrevLabel={t('library.shelf.scrollPrev', { title: recentTitle })}
                scrollNextLabel={t('library.shelf.scrollNext', { title: recentTitle })}
              >
                {recentShelfTracks.map((track) => renderTrackCard(track, recentShelfTrackIds))}
              </HomeShelf>
            );
          })()}

          {/* Estante: Tus playlists */}
          {(filter === 'all' || filter === 'music') && sortedPlaylists.length > 0 && (
            <HomeShelf
              title={t('library.home.yourPlaylists')}
              itemCount={sortedPlaylists.length}
              scrollPrevLabel={t('library.shelf.scrollPrev', {
                title: t('library.home.yourPlaylists'),
              })}
              scrollNextLabel={t('library.shelf.scrollNext', {
                title: t('library.home.yourPlaylists'),
              })}
            >
              {sortedPlaylists.map((pl) => {
                return (
                  <div
                    key={pl.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setActiveView({ kind: 'playlist', playlistId: pl.id })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setActiveView({ kind: 'playlist', playlistId: pl.id });
                      }
                    }}
                    className="group relative flex w-44 shrink-0 cursor-pointer flex-col rounded-lg bg-[#181818]/75 p-3 text-left transition hover:bg-[#242424] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]"
                  >
                    <div className="relative mb-3 aspect-square w-full">
                      <PlaylistCover
                        trackIds={pl.trackIds}
                        coverUrls={coverUrls}
                        customCoverUrl={pl.coverImageDataUrl}
                        sizeClass="h-full w-full"
                        roundedClass="rounded-md"
                        iconSizeClass="h-10 w-10"
                      />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const validIds = pl.trackIds.filter((id) => tracksById.has(id));
                          playContextIds(validIds, pl.id);
                        }}
                        title={t('library.common.playItem', { name: pl.name })}
                        aria-label={t('library.common.playItem', { name: pl.name })}
                        className="absolute right-2 bottom-2 flex h-11 w-11 translate-y-2 items-center justify-center rounded-full bg-[#1ed760] text-black opacity-0 shadow-xl transition-all duration-200 hover:scale-105 hover:bg-[#1fdf64] group-hover:translate-y-0 group-hover:opacity-100"
                      >
                        <Play className="ml-0.5 h-5 w-5 fill-current" />
                      </button>
                    </div>
                    <p className="line-clamp-2 text-sm font-bold leading-snug text-white">
                      {pl.name}
                    </p>
                    <p className="mt-1 truncate text-xs text-zinc-400">
                      {pl.trackIds.length}{' '}
                      {pl.trackIds.length === 1 ? t('common.song') : t('common.songs')}
                    </p>
                  </div>
                );
              })}
            </HomeShelf>
          )}

          {/* Sección Álbumes en tu biblioteca */}
          {filter === 'all' && shelfAlbums.length > 0 && (
            <HomeShelf
              title={t('library.home.albumsInLibrary')}
              actionLabel={t('library.home.showAll')}
              onAction={() => setActiveView({ kind: 'albums' })}
              itemCount={shelfAlbums.length}
              scrollPrevLabel={t('library.shelf.scrollPrev', {
                title: t('library.home.albumsInLibrary'),
              })}
              scrollNextLabel={t('library.shelf.scrollNext', {
                title: t('library.home.albumsInLibrary'),
              })}
            >
              {shelfAlbums.map((album) => {
                const coverUrl = album.coverTrackId ? coverUrls.get(album.coverTrackId) : undefined;
                const displayAlbum = formatAlbumDisplay(album.album, language);
                const displayArtist = formatArtistDisplay(album.artist, language);
                return (
                  <div
                    key={album.key}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setSortField('trackNumber');
                      setSortDirection('asc');
                      setActiveView({ kind: 'albums', selectedAlbumKey: album.key });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSortField('trackNumber');
                        setSortDirection('asc');
                        setActiveView({ kind: 'albums', selectedAlbumKey: album.key });
                      }
                    }}
                    className="group relative flex w-44 shrink-0 cursor-pointer flex-col rounded-lg bg-[#181818]/75 p-3 text-left transition hover:bg-[#242424] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]"
                  >
                    <div className="relative mb-3 aspect-square w-full">
                      <div className="h-full w-full overflow-hidden rounded-md bg-[#242424] shadow-md">
                        {coverUrl ? (
                          <img
                            src={coverUrl}
                            alt={displayAlbum}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-zinc-600">
                            <Disc className="h-10 w-10" />
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          playAlbum(album.key);
                        }}
                        title={t('library.common.playItem', { name: displayAlbum })}
                        aria-label={t('library.common.playItem', { name: displayAlbum })}
                        className="absolute right-2 bottom-2 flex h-11 w-11 translate-y-2 items-center justify-center rounded-full bg-[#1ed760] text-black opacity-0 shadow-xl transition-all duration-200 hover:scale-105 hover:bg-[#1fdf64] group-hover:translate-y-0 group-hover:opacity-100"
                      >
                        <Play className="ml-0.5 h-5 w-5 fill-current" />
                      </button>
                    </div>

                    <p className="line-clamp-2 text-sm font-bold leading-snug text-white">
                      {displayAlbum}
                    </p>
                    <p className="mt-1 line-clamp-1 text-xs text-zinc-400">{displayArtist}</p>
                  </div>
                );
              })}
            </HomeShelf>
          )}

          {filter === 'albums' && albumsSummary.length > 0 && (
            <section className="mb-8">
              <h2 className="mb-3 text-xl font-bold tracking-tight text-white">
                {t('library.home.albumsInLibrary')}
              </h2>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-2.5">
                {albumsSummary.map((album) => {
                  const coverUrl = album.coverTrackId ? coverUrls.get(album.coverTrackId) : undefined;
                  const displayAlbum = formatAlbumDisplay(album.album, language);
                  const displayArtist = formatArtistDisplay(album.artist, language);
                  return (
                    <div
                      key={album.key}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        setSortField('trackNumber');
                        setSortDirection('asc');
                        setActiveView({ kind: 'albums', selectedAlbumKey: album.key });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSortField('trackNumber');
                          setSortDirection('asc');
                          setActiveView({ kind: 'albums', selectedAlbumKey: album.key });
                        }
                      }}
                      className="group relative flex cursor-pointer flex-col rounded-lg p-3 text-left transition hover:bg-[#1f1f1f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]"
                    >
                      <div className="relative mb-3 aspect-square w-full">
                        <div className="h-full w-full overflow-hidden rounded-md bg-[#242424] shadow-md">
                          {coverUrl ? (
                            <img
                              src={coverUrl}
                              alt={displayAlbum}
                              loading="lazy"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-zinc-600">
                              <Disc className="h-10 w-10" />
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            playAlbum(album.key);
                          }}
                          title={t('library.common.playItem', { name: displayAlbum })}
                          aria-label={t('library.common.playItem', { name: displayAlbum })}
                          className="absolute right-2 bottom-2 flex h-11 w-11 translate-y-2 items-center justify-center rounded-full bg-[#1ed760] text-black opacity-0 shadow-xl transition-all duration-200 hover:scale-105 hover:bg-[#1fdf64] group-hover:translate-y-0 group-hover:opacity-100"
                        >
                          <Play className="ml-0.5 h-5 w-5 fill-current" />
                        </button>
                      </div>

                      <p className="line-clamp-2 text-sm font-bold leading-snug text-white">
                        {displayAlbum}
                      </p>
                      <p className="mt-1 line-clamp-1 text-xs text-zinc-400">{displayArtist}</p>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Sección Artistas */}
          {filter === 'all' && shelfArtists.length > 0 && (
            <HomeShelf
              title={t('library.home.artists')}
              actionLabel={t('library.home.showAll')}
              onAction={() => setActiveView({ kind: 'artists' })}
              itemCount={shelfArtists.length}
              scrollPrevLabel={t('library.shelf.scrollPrev', {
                title: t('library.home.artists'),
              })}
              scrollNextLabel={t('library.shelf.scrollNext', {
                title: t('library.home.artists'),
              })}
            >
              {shelfArtists.map((artist) => {
                const coverUrl = artist.coverTrackId
                  ? coverUrls.get(artist.coverTrackId)
                  : undefined;
                const displayArtist = formatArtistDisplay(artist.name, language);
                return (
                  <div
                    key={artist.name.toLowerCase()}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setSortField('album');
                      setSortDirection('asc');
                      setActiveView({ kind: 'artists', selectedArtist: artist.name });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSortField('album');
                        setSortDirection('asc');
                        setActiveView({ kind: 'artists', selectedArtist: artist.name });
                      }
                    }}
                    className="group relative flex w-44 shrink-0 cursor-pointer flex-col rounded-lg bg-[#181818]/75 p-3 text-left transition hover:bg-[#242424] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]"
                  >
                    <div className="relative mb-3 aspect-square w-full">
                      <div className="h-full w-full overflow-hidden rounded-full bg-[#242424] shadow-md">
                        {coverUrl ? (
                          <img
                            src={coverUrl}
                            alt={displayArtist}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-zinc-600">
                            <Mic2 className="h-10 w-10" />
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          playArtist(artist.name);
                        }}
                        title={t('library.common.playItem', { name: displayArtist })}
                        aria-label={t('library.common.playItem', { name: displayArtist })}
                        className="absolute right-1.5 bottom-1.5 flex h-11 w-11 translate-y-2 items-center justify-center rounded-full bg-[#1ed760] text-black opacity-0 shadow-xl transition-all duration-200 hover:scale-105 hover:bg-[#1fdf64] group-hover:translate-y-0 group-hover:opacity-100"
                      >
                        <Play className="ml-0.5 h-5 w-5 fill-current" />
                      </button>
                    </div>

                    <p className="line-clamp-2 text-sm font-bold leading-snug text-white">
                      {displayArtist}
                    </p>
                    <p className="mt-1 truncate text-xs text-zinc-400">
                      {t('library.home.artistMeta', {
                        count: artist.trackCount,
                        unit: artist.trackCount === 1 ? t('common.song') : t('common.songs'),
                      })}
                    </p>
                  </div>
                );
              })}
            </HomeShelf>
          )}

          {filter === 'artists' && artistsSummary.length > 0 && (
            <section>
              <h2 className="mb-3 text-xl font-bold tracking-tight text-white">
                {t('library.home.artists')}
              </h2>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-2.5">
                {artistsSummary.map((artist) => {
                  const coverUrl = artist.coverTrackId
                    ? coverUrls.get(artist.coverTrackId)
                    : undefined;
                  const displayArtist = formatArtistDisplay(artist.name, language);
                  return (
                    <div
                      key={artist.name.toLowerCase()}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        setSortField('album');
                        setSortDirection('asc');
                        setActiveView({ kind: 'artists', selectedArtist: artist.name });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSortField('album');
                          setSortDirection('asc');
                          setActiveView({ kind: 'artists', selectedArtist: artist.name });
                        }
                      }}
                      className="group relative flex cursor-pointer flex-col rounded-lg p-3 text-left transition hover:bg-[#1f1f1f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]"
                    >
                      <div className="relative mb-3 aspect-square w-full">
                        <div className="h-full w-full overflow-hidden rounded-full bg-[#242424] shadow-md">
                          {coverUrl ? (
                            <img
                              src={coverUrl}
                              alt={displayArtist}
                              loading="lazy"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-zinc-600">
                              <Mic2 className="h-10 w-10" />
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            playArtist(artist.name);
                          }}
                          title={t('library.common.playItem', { name: displayArtist })}
                          aria-label={t('library.common.playItem', { name: displayArtist })}
                          className="absolute right-1.5 bottom-1.5 flex h-11 w-11 translate-y-2 items-center justify-center rounded-full bg-[#1ed760] text-black opacity-0 shadow-xl transition-all duration-200 hover:scale-105 hover:bg-[#1fdf64] group-hover:translate-y-0 group-hover:opacity-100"
                        >
                          <Play className="ml-0.5 h-5 w-5 fill-current" />
                        </button>
                      </div>

                      <p className="line-clamp-2 text-sm font-bold leading-snug text-white">
                        {displayArtist}
                      </p>
                      <p className="mt-1 truncate text-xs text-zinc-400">
                        {t('library.home.artistMeta', {
                          count: artist.trackCount,
                          unit: artist.trackCount === 1 ? t('common.song') : t('common.songs'),
                        })}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      <LinkFolderModal open={linkModalOpen} onClose={() => setLinkModalOpen(false)} />
    </main>
  );
};
