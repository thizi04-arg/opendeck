import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import {
  Activity,
  AlertCircle,
  AlignJustify,
  ArrowDown,
  ArrowDownAZ,
  ArrowLeft,
  ArrowUp,
  ArrowUpZA,
  Clock3,
  Disc,
  Disc3,
  FolderOpen,
  Heart,
  Library,
  List,
  ListMusic,
  Mic2,
  Music,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shuffle,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { camelotSortValue } from '../analysis/musicalKey';
import {
  formatAlbumDisplay,
  formatArtistDisplay,
  isUnknownArtistLabel,
  type TranslationKey,
  type TranslationParams,
} from '../i18n';
import { buildRecommendedTracksForPlaylist } from '../utils/recommendations';
import { usePlayer } from '../state/usePlayer';
import type { SortDirection, SortField, TrackAnalysis, TrackRecord } from '../types/music';
import { getPlaylistGradient } from '../utils/camelotColors';
import { useCoverAccentColor } from '../utils/coverColor';
import { formatTime, makeAlbumKey } from '../utils/formatTime';
import { AlbumsGrid, ArtistsGrid } from './CatalogGrid';
import { PlaylistCover } from './PlaylistCover';
import { PlaylistModal } from './PlaylistModal';
import { TrackRow } from './TrackRow';

type TranslateFn = (key: TranslationKey, params?: TranslationParams) => string;

const DENSITY_STORAGE_KEY = 'deckmix-list-density';

type ListDensity = 'list' | 'compact';
type DiscographyFilter = 'all' | 'albums';

function readStoredDensity(): ListDensity {
  try {
    return window.localStorage.getItem(DENSITY_STORAGE_KEY) === 'compact' ? 'compact' : 'list';
  } catch {
    return 'list';
  }
}

function compareTracks(
  a: TrackRecord,
  b: TrackRecord,
  field: SortField,
  dir: SortDirection,
  analysesById: Map<string, TrackAnalysis>,
  collator: Intl.Collator
): number {
  let result = 0;
  switch (field) {
    case 'artist': {
      result = collator.compare(a.artist, b.artist);
      if (result === 0) {
        result = collator.compare(a.album, b.album);
      }
      if (result === 0) {
        result =
          (a.discNumber ?? 1) - (b.discNumber ?? 1) ||
          (a.trackNumber ?? 0) - (b.trackNumber ?? 0);
      }
      break;
    }
    case 'album': {
      result = collator.compare(a.album, b.album);
      if (result === 0) {
        result =
          (a.discNumber ?? 1) - (b.discNumber ?? 1) ||
          (a.trackNumber ?? 0) - (b.trackNumber ?? 0);
      }
      if (result === 0) {
        result = collator.compare(a.title, b.title);
      }
      break;
    }
    case 'duration': {
      result = a.duration - b.duration;
      break;
    }
    case 'bpm': {
      const bpmA = analysesById.get(a.id)?.bpm ?? Number.MAX_SAFE_INTEGER;
      const bpmB = analysesById.get(b.id)?.bpm ?? Number.MAX_SAFE_INTEGER;
      result = bpmA - bpmB;
      break;
    }
    case 'key': {
      const keyA = camelotSortValue(analysesById.get(a.id)?.camelotCode);
      const keyB = camelotSortValue(analysesById.get(b.id)?.camelotCode);
      result = keyA - keyB;
      break;
    }
    case 'trackNumber': {
      result =
        collator.compare(a.album, b.album) ||
        (a.discNumber ?? 1) - (b.discNumber ?? 1) ||
        (a.trackNumber ?? Number.MAX_SAFE_INTEGER) -
          (b.trackNumber ?? Number.MAX_SAFE_INTEGER) ||
        collator.compare(a.title, b.title);
      break;
    }
    case 'title':
    default: {
      result = collator.compare(a.title, b.title);
      break;
    }
  }
  return dir === 'asc' ? result : -result;
}

function formatTotalDuration(totalSeconds: number, t: TranslateFn): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return t('library.duration.zero');
  const rounded = Math.floor(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hours > 0) {
    return t('library.duration.hoursMinutes', { hours, mins });
  }
  if (mins > 0) {
    return t('library.duration.minutesSeconds', { mins, secs });
  }
  return t('library.duration.seconds', { secs });
}

interface MixTransitionGapButtonProps {
  fromTrackId: string;
  toTrackId: string;
  isPlaylistMode: boolean;
  isEditing: boolean;
  savedMix?: { bars: number };
  presetTitle: string;
  t: TranslateFn;
  onOpenEditor: (fromTrackId: string, toTrackId: string) => void;
}

const MixTransitionGapButton: React.FC<MixTransitionGapButtonProps> = React.memo(
  ({ fromTrackId, toTrackId, isPlaylistMode, isEditing, savedMix, presetTitle, t, onOpenEditor }) => (
    <div
      className={`relative flex items-center gap-2 py-1 pr-4 ${
        isPlaylistMode ? 'pl-[84px]' : 'pl-[56px]'
      }`}
    >
      <span
        className={`pointer-events-none absolute top-0 h-full w-px bg-white/[0.12] ${
          isPlaylistMode ? 'left-[102px]' : 'left-[74px]'
        }`}
        aria-hidden="true"
      />
      {isEditing ? (
        <button
          type="button"
          onClick={() => onOpenEditor(fromTrackId, toTrackId)}
          title={
            savedMix
              ? t('library.mixGap.editingCustomTitle', { presetTitle, bars: savedMix.bars })
              : t('library.mixGap.editingAutoTitle')
          }
          className="relative z-10 inline-flex items-center gap-1.5 rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-black shadow transition hover:bg-zinc-200"
        >
          <Pencil className="h-3 w-3" />
          <span>{savedMix ? t('library.preset.custom') : t('library.preset.auto')}</span>
        </button>
      ) : savedMix ? (
        <button
          type="button"
          onClick={() => onOpenEditor(fromTrackId, toTrackId)}
          title={t('library.mixGap.editCustomTitle', { presetTitle, bars: savedMix.bars })}
          className="relative z-10 inline-flex items-center gap-1.5 rounded-md bg-[#28282c] px-2.5 py-1 text-xs font-medium text-zinc-100 transition hover:bg-[#35353a]"
        >
          <Sliders className="h-3 w-3 text-zinc-300" />
          <span>{t('library.preset.custom')}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => onOpenEditor(fromTrackId, toTrackId)}
          title={t('library.mixGap.openEditorTitle')}
          className="relative z-10 inline-flex items-center gap-1.5 rounded-md bg-[#242428] px-2.5 py-1 text-xs font-medium text-zinc-100 transition hover:bg-[#323238] hover:text-white"
        >
          <span className="flex h-4 w-4 items-center justify-center rounded-[3px] bg-[#1ed760] text-black">
            <Sparkles className="h-2.5 w-2.5" />
          </span>
          <span>{t('library.preset.auto')}</span>
        </button>
      )}
    </div>
  )
);

MixTransitionGapButton.displayName = 'MixTransitionGapButton';

export const TrackList: React.FC = () => {
  const {
    tracks,
    tracksById,
    analysesById,
    artistsSummary,
    albumsSummary,
    playlists,
    dailyMixes,
    coverUrls,
    availableTrackIds,
    activeView,
    setActiveView,
    navigateToArtist,
    navigateToAlbum,
    isScopeMixed,
    activeMixTarget,
    likedTrackIds,
    likedTracksOrdered,
    toggleLikeTrack,
    recentlyPlayedIds,
    addToQueue,
    playNextInQueue,
    searchQuery,
    setSearchQuery,
    sortField,
    setSortField,
    sortDirection,
    setSortDirection,
    engineState,
    shuffle,
    toggleShuffle,
    scanProgress,
    analysisProgress,
    statusBanner,
    dismissStatusBanner,
    reanalyzeTrackDsp,
    cancelAnalysisBatch,
    bridgeAvailable,
    bridgeNativePickerAvailable,
    linkFolderWithNativePicker,
    importFromFileList,
    playTrackFromList,
    togglePlayPause,
    startTrackRadio,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    reorderPlaylistTracks,
    createPlaylist,
    createPlaylistFromTracks,
    updatePlaylistDetails,
    deletePlaylist,
    refreshAutoPlaylist,
    togglePlaylistAutoSync,
    language,
    locale,
    t,
  } = usePlayer();

  const collator = useMemo(
    () => new Intl.Collator(locale, { sensitivity: 'base' }),
    [locale]
  );

  const [quickPlaylistTrackId, setQuickPlaylistTrackId] = useState<string | null>(null);
  const [renameModalOpen, setRenameModalOpen] = useState(false);
  const [recRotationSeed, setRecRotationSeed] = useState(0);
  const [, setEditingAnalysisTrack] = useState<TrackRecord | null>(null);
  const [showStickyTopbar, setShowStickyTopbar] = useState(false);
  const [coverLightboxOpen, setCoverLightboxOpen] = useState(false);
  const [discographyFilter, setDiscographyFilter] = useState<DiscographyFilter>('all');
  const [listSearchOpen, setListSearchOpen] = useState(false);
  const [density, setDensity] = useState<ListDensity>(readStoredDensity);
  const [likedCustomSort, setLikedCustomSort] = useState(false);
  const playlistWavError: string | null = null;
  const setPlaylistWavError = (_val: string | null) => {};

  const dirInputRef = useRef<HTMLInputElement>(null);
  const filesInputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLDivElement>(null);
  const listSearchInputRef = useRef<HTMLInputElement>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const isEmptyLibraryState = tracks.length === 0 && activeView.kind === 'library';
  useEffect(() => {
    const el = dirInputRef.current;
    if (!el) return;
    el.setAttribute('webkitdirectory', '');
    el.setAttribute('directory', '');
    (el as HTMLInputElement & { webkitdirectory: boolean }).webkitdirectory = true;
  }, [isEmptyLibraryState]);

  useEffect(() => {
    setShowStickyTopbar(false);
    setCoverLightboxOpen(false);
    setDiscographyFilter('all');
    setLikedCustomSort(false);
    setListSearchOpen(false);
    scrollContainerRef.current?.scrollTo({ top: 0 });
  }, [activeView]);

  useEffect(() => {
    if (!coverLightboxOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCoverLightboxOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [coverLightboxOpen]);

  useEffect(() => {
    try {
      window.localStorage.setItem(DENSITY_STORAGE_KEY, density);
    } catch {
      // Ignorar si el almacenamiento local no está disponible
    }
  }, [density]);

  useEffect(() => {
    if (listSearchOpen) {
      listSearchInputRef.current?.focus();
    }
  }, [listSearchOpen]);

  const handleListScroll = useCallback(() => {
    const container = scrollContainerRef.current;
    const hero = heroRef.current;
    if (!container || !hero) return;
    const threshold = Math.max(120, hero.offsetHeight - 36);
    setShowStickyTopbar(container.scrollTop >= threshold);
  }, []);

  const handleEmptyFolderPick = () => {
    if (bridgeAvailable && bridgeNativePickerAvailable) {
      void linkFolderWithNativePicker();
      return;
    }
    dirInputRef.current?.click();
  };

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    })
  );

  const activePlaylist = useMemo(() => {
    if (activeView.kind !== 'playlist') return null;
    return playlists.find((p) => p.id === activeView.playlistId) ?? null;
  }, [activeView, playlists]);

  const activeDailyMix = useMemo(() => {
    if (activeView.kind !== 'dailyMix') return null;
    return dailyMixes.find((m) => m.id === activeView.mixId) ?? null;
  }, [activeView, dailyMixes]);

  const isLikedView = activeView.kind === 'liked';
  const isArtistDetail = activeView.kind === 'artists' && Boolean(activeView.selectedArtist);
  const isAlbumDetail = activeView.kind === 'albums' && Boolean(activeView.selectedAlbumKey);

  const selectedAlbumMeta = useMemo(() => {
    if (activeView.kind !== 'albums' || !activeView.selectedAlbumKey) return null;
    return albumsSummary.find((a) => a.key === activeView.selectedAlbumKey) ?? null;
  }, [activeView, albumsSummary]);

  const selectedArtistMeta = useMemo(() => {
    if (activeView.kind !== 'artists' || !activeView.selectedArtist) return null;
    if (isUnknownArtistLabel(activeView.selectedArtist)) {
      return artistsSummary.find((a) => isUnknownArtistLabel(a.name)) ?? null;
    }
    const target = activeView.selectedArtist.toLowerCase();
    return artistsSummary.find((a) => a.name.toLowerCase() === target) ?? null;
  }, [activeView, artistsSummary]);

  const isArtistsGrid = activeView.kind === 'artists' && !activeView.selectedArtist;
  const isAlbumsGrid = activeView.kind === 'albums' && !activeView.selectedAlbumKey;
  const isGridView = isArtistsGrid || isAlbumsGrid;

  const filteredArtists = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return artistsSummary;
    return artistsSummary.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        formatArtistDisplay(a.name, language).toLowerCase().includes(q)
    );
  }, [artistsSummary, language, searchQuery]);

  const filteredAlbums = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return albumsSummary;
    return albumsSummary.filter(
      (a) =>
        a.album.toLowerCase().includes(q) ||
        a.artist.toLowerCase().includes(q) ||
        formatAlbumDisplay(a.album, language).toLowerCase().includes(q) ||
        formatArtistDisplay(a.artist, language).toLowerCase().includes(q)
    );
  }, [albumsSummary, language, searchQuery]);

  const baseTracks: TrackRecord[] = useMemo(() => {
    if (activePlaylist) {
      return activePlaylist.trackIds
        .map((id) => tracksById.get(id))
        .filter((t): t is TrackRecord => t !== undefined);
    }
    if (activeDailyMix) {
      return activeDailyMix.trackIds
        .map((id) => tracksById.get(id))
        .filter((t): t is TrackRecord => t !== undefined);
    }
    if (isLikedView) {
      return likedTracksOrdered
        .map((id) => tracksById.get(id))
        .filter((t): t is TrackRecord => t !== undefined);
    }
    if (activeView.kind === 'artists' && activeView.selectedArtist) {
      const isUnknown = isUnknownArtistLabel(activeView.selectedArtist);
      const target = activeView.selectedArtist.toLowerCase();
      return tracks.filter((t) =>
        isUnknown ? isUnknownArtistLabel(t.artist) : t.artist.trim().toLowerCase() === target
      );
    }
    if (activeView.kind === 'albums' && activeView.selectedAlbumKey) {
      return tracks.filter((t) => makeAlbumKey(t) === activeView.selectedAlbumKey);
    }
    return tracks;
  }, [activeDailyMix, activePlaylist, activeView, isLikedView, likedTracksOrdered, tracks, tracksById]);

  const filteredTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = !q
      ? baseTracks
      : baseTracks.filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            t.artist.toLowerCase().includes(q) ||
            t.album.toLowerCase().includes(q) ||
            formatArtistDisplay(t.artist, language).toLowerCase().includes(q) ||
            formatAlbumDisplay(t.album, language).toLowerCase().includes(q) ||
            t.format.toLowerCase().includes(q)
        );

    if (activePlaylist) return list;
    if (isLikedView && !likedCustomSort) return list;

    return [...list].sort((a, b) =>
      compareTracks(a, b, sortField, sortDirection, analysesById, collator)
    );
  }, [
    activePlaylist,
    analysesById,
    baseTracks,
    collator,
    isLikedView,
    language,
    likedCustomSort,
    searchQuery,
    sortDirection,
    sortField,
  ]);

  const orderedVisibleIds = useMemo(
    () => filteredTracks.map((t) => t.id),
    [filteredTracks]
  );

  const orderedVisibleIdSet = useMemo(() => new Set(orderedVisibleIds), [orderedVisibleIds]);

  const activeAnalysisTrackIdSet = useMemo(() => {
    const set = new Set<string>();
    if (analysisProgress.activeTrackIds) {
      for (const id of analysisProgress.activeTrackIds) set.add(id);
    } else if (analysisProgress.currentTrackId) {
      set.add(analysisProgress.currentTrackId);
    }
    return set;
  }, [analysisProgress.activeTrackIds, analysisProgress.currentTrackId]);

  const totalDurationSeconds = useMemo(
    () => filteredTracks.reduce((acc, t) => acc + (Number.isFinite(t.duration) ? t.duration : 0), 0),
    [filteredTracks]
  );

  const isPlaylistMode = activePlaylist !== null;
  const mixScope = useMemo<{ scopeId: string; label: string } | null>(() => {
    if (activePlaylist) {
      return { scopeId: activePlaylist.id, label: activePlaylist.name };
    }
    if (activeView.kind === 'library') {
      return { scopeId: '__library__', label: t('common.localLibrary') };
    }
    if (isLikedView) {
      return { scopeId: '__liked__', label: t('common.likedSongs') };
    }
    if (isAlbumDetail && activeView.kind === 'albums' && activeView.selectedAlbumKey) {
      return {
        scopeId: `album:${activeView.selectedAlbumKey}`,
        label: selectedAlbumMeta
          ? formatAlbumDisplay(selectedAlbumMeta.album, language)
          : t('library.common.albumLabel'),
      };
    }
    return null;
  }, [activePlaylist, activeView, isAlbumDetail, isLikedView, language, selectedAlbumMeta, t]);

  const mixViewActive = Boolean(mixScope && isScopeMixed(mixScope.scopeId));
  const canReorder = isPlaylistMode && searchQuery.trim() === '';

  const isCurrentInView = Boolean(
    engineState.currentTrackId && orderedVisibleIdSet.has(engineState.currentTrackId)
  );
  const isViewPlaying = isCurrentInView && engineState.status === 'playing';

  // Secciones especificas de la vista de Artista
  const artistPopularTracks = useMemo(() => {
    if (!isArtistDetail) return [];
    const recentIndex = new Map<string, number>();
    recentlyPlayedIds.forEach((id, idx) => recentIndex.set(id, idx));
    return [...baseTracks]
      .sort((a, b) => {
        const availDiff =
          (availableTrackIds.has(b.id) ? 1 : 0) - (availableTrackIds.has(a.id) ? 1 : 0);
        if (availDiff !== 0) return availDiff;
        const likeDiff = (likedTrackIds.has(b.id) ? 1 : 0) - (likedTrackIds.has(a.id) ? 1 : 0);
        if (likeDiff !== 0) return likeDiff;
        const recA = recentIndex.get(a.id) ?? Number.MAX_SAFE_INTEGER;
        const recB = recentIndex.get(b.id) ?? Number.MAX_SAFE_INTEGER;
        if (recA !== recB) return recA - recB;
        return collator.compare(a.title, b.title);
      })
      .slice(0, 5);
  }, [availableTrackIds, baseTracks, collator, isArtistDetail, likedTrackIds, recentlyPlayedIds]);

  const artistAlbums = useMemo(() => {
    if (!isArtistDetail || activeView.kind !== 'artists' || !activeView.selectedArtist) return [];
    const isUnknown = isUnknownArtistLabel(activeView.selectedArtist);
    const target = activeView.selectedArtist.trim().toLowerCase();
    const artistAlbumKeys = new Set(baseTracks.map((t) => makeAlbumKey(t)));
    return albumsSummary.filter(
      (a) =>
        (isUnknown ? isUnknownArtistLabel(a.artist) : a.artist.trim().toLowerCase() === target) ||
        artistAlbumKeys.has(a.key)
    );
  }, [activeView, albumsSummary, baseTracks, isArtistDetail]);

  const visibleArtistAlbums = useMemo(() => {
    if (discographyFilter === 'albums') {
      return artistAlbums.filter((a) => a.trackCount >= 2);
    }
    return artistAlbums;
  }, [artistAlbums, discographyFilter]);

  const artistPlaylists = useMemo(() => {
    if (!isArtistDetail) return [];
    const artistTrackIds = new Set(baseTracks.map((t) => t.id));
    return playlists.filter((pl) => pl.trackIds.some((id) => artistTrackIds.has(id)));
  }, [baseTracks, isArtistDetail, playlists]);

  // Otros albumes del artista en vista de Album
  const moreAlbumsFromArtist = useMemo(() => {
    if (!isAlbumDetail || !selectedAlbumMeta) return [];
    const isUnknown = isUnknownArtistLabel(selectedAlbumMeta.artist);
    const targetArtist = selectedAlbumMeta.artist.trim().toLowerCase();
    return albumsSummary.filter(
      (a) =>
        a.key !== selectedAlbumMeta.key &&
        (isUnknown
          ? isUnknownArtistLabel(a.artist)
          : a.artist.trim().toLowerCase() === targetArtist)
    );
  }, [albumsSummary, isAlbumDetail, selectedAlbumMeta]);

  const handleHeaderSort = useCallback(
    (field: SortField) => {
      if (isPlaylistMode) return;
      if (isLikedView) {
        setLikedCustomSort(true);
      }
      if (sortField === field) {
        setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
      } else {
        setSortField(field);
        setSortDirection('asc');
      }
    },
    [isLikedView, isPlaylistMode, setSortDirection, setSortField, sortDirection, sortField]
  );

  const handleDragEnd = (event: DragEndEvent) => {
    if (!activePlaylist || !canReorder) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const fromIndex = activePlaylist.trackIds.indexOf(String(active.id));
    const toIndex = activePlaylist.trackIds.indexOf(String(over.id));
    if (fromIndex !== -1 && toIndex !== -1) {
      void reorderPlaylistTracks(activePlaylist.id, fromIndex, toIndex);
    }
  };

  const handlePlayAllOrToggle = () => {
    if (isCurrentInView) {
      void togglePlayPause();
      return;
    }
    const firstAvailable = filteredTracks.find((t) => availableTrackIds.has(t.id));
    if (firstAvailable) {
      void playTrackFromList(firstAvailable.id, orderedVisibleIds, mixScope?.scopeId);
    }
  };

  const handlePlayArtistFromGrid = useCallback(
    (artistName: string) => {
      const isUnknown = isUnknownArtistLabel(artistName);
      const target = artistName.toLowerCase();
      const list = tracks.filter((t) =>
        isUnknown ? isUnknownArtistLabel(t.artist) : t.artist.trim().toLowerCase() === target
      );
      const orderedIds = list.map((t) => t.id);
      const firstAvailable = list.find((t) => availableTrackIds.has(t.id));
      if (firstAvailable) {
        void playTrackFromList(firstAvailable.id, orderedIds);
      }
    },
    [availableTrackIds, playTrackFromList, tracks]
  );

  const handlePlayAlbumFromGrid = useCallback(
    (albumKey: string) => {
      const list = tracks
        .filter((t) => makeAlbumKey(t) === albumKey)
        .sort(
          (a, b) =>
            (a.discNumber ?? 1) - (b.discNumber ?? 1) ||
            (a.trackNumber ?? Number.MAX_SAFE_INTEGER) -
              (b.trackNumber ?? Number.MAX_SAFE_INTEGER) ||
            a.title.localeCompare(b.title, locale, { sensitivity: 'base' })
        );
      const orderedIds = list.map((t) => t.id);
      const firstAvailable = list.find((t) => availableTrackIds.has(t.id));
      if (firstAvailable) {
        void playTrackFromList(firstAvailable.id, orderedIds, `album:${albumKey}`);
      }
    },
    [availableTrackIds, locale, playTrackFromList, tracks]
  );

  const handleSelectAlbumCard = useCallback(
    (albumKey: string) => {
      setSortField('trackNumber');
      setSortDirection('asc');
      setActiveView({ kind: 'albums', selectedAlbumKey: albumKey });
    },
    [setActiveView, setSortDirection, setSortField]
  );

  const handleSelectArtistCard = useCallback(
    (artistName: string) => {
      setSortField('album');
      setSortDirection('asc');
      setActiveView({ kind: 'artists', selectedArtist: artistName });
    },
    [setActiveView, setSortDirection, setSortField]
  );

  const handlePlayRow = useCallback(
    (id: string) => {
      void playTrackFromList(id, orderedVisibleIds, mixScope?.scopeId);
    },
    [mixScope?.scopeId, orderedVisibleIds, playTrackFromList]
  );

  const handleTogglePlayPauseRow = useCallback(() => {
    void togglePlayPause();
  }, [togglePlayPause]);

  const handleToggleLikeRow = useCallback(
    (trackId: string) => {
      toggleLikeTrack(trackId);
    },
    [toggleLikeTrack]
  );

  const handleAddToQueueRow = useCallback(
    (trackId: string) => {
      addToQueue(trackId);
    },
    [addToQueue]
  );

  const handlePlayNextInQueueRow = useCallback(
    (trackId: string) => {
      playNextInQueue(trackId);
    },
    [playNextInQueue]
  );

  const handleStartRadioRow = useCallback(
    (trackId: string) => {
      void startTrackRadio(trackId);
    },
    [startTrackRadio]
  );

  const recommendedForActivePlaylist = useMemo(() => {
    if (!activePlaylist) return [];
    return buildRecommendedTracksForPlaylist({
      playlistTrackIds: activePlaylist.trackIds,
      allTracks: tracks,
      analysesById,
      limit: 6,
      rotationSeed: recRotationSeed,
    });
  }, [activePlaylist, analysesById, language, recRotationSeed, tracks]);

  const handleClickArtistRow = useCallback(
    (artistName: string) => {
      navigateToArtist(artistName);
    },
    [navigateToArtist]
  );

  const handleClickAlbumRow = useCallback(
    (tr: TrackRecord) => {
      navigateToAlbum(tr);
    },
    [navigateToAlbum]
  );

  const handleEditAnalysisRow = useCallback((tr: TrackRecord) => {
    setEditingAnalysisTrack(tr);
  }, []);

  const handleReanalyzeDspRow = useCallback(
    (trackId: string) => {
      reanalyzeTrackDsp(trackId);
    },
    [reanalyzeTrackDsp]
  );

  const handleAddToPlaylistRow = useCallback(
    (plId: string, trId: string) => {
      void addTrackToPlaylist(plId, trId);
    },
    [addTrackToPlaylist]
  );

  const handleCreatePlaylistWithTrackRow = useCallback((trId: string) => {
    setQuickPlaylistTrackId(trId);
  }, []);

  const handleRemoveFromPlaylistRow = useCallback(
    (trId: string) => {
      if (activePlaylist) {
        void removeTrackFromPlaylist(activePlaylist.id, trId);
      }
    },
    [activePlaylist, removeTrackFromPlaylist]
  );

  const handleMoveUpRow = useCallback(
    (idx: number) => {
      if (activePlaylist) {
        void reorderPlaylistTracks(activePlaylist.id, idx, idx - 1);
      }
    },
    [activePlaylist, reorderPlaylistTracks]
  );

  const handleMoveDownRow = useCallback(
    (idx: number) => {
      if (activePlaylist) {
        void reorderPlaylistTracks(activePlaylist.id, idx, idx + 1);
      }
    },
    [activePlaylist, reorderPlaylistTracks]
  );

  const mixRowMetaByIndex = null as Array<{
    nextTrackId: string;
    savedMix: undefined;
    effectiveDurationSec: number | undefined;
    presetTitle: string;
  } | null> | null;

  const handleOpenMixGapEditor = useCallback(
    (_fromTrackId: string, _toTrackId: string) => {},
    []
  );

  // Portada fuente para extraer el color dominante dinámico del header (Playlists, Álbumes, Artistas)
  const dynamicAccentSourceUrl = useMemo(() => {
    if (activePlaylist) {
      if (activePlaylist.coverImageDataUrl) return activePlaylist.coverImageDataUrl;
      const firstCovered = activePlaylist.trackIds.find((id) => coverUrls.has(id));
      return firstCovered ? coverUrls.get(firstCovered) : undefined;
    }
    if (activeView.kind === 'artists' && activeView.selectedArtist) {
      const artistCoverId =
        selectedArtistMeta?.coverTrackId ?? filteredTracks.find((t) => coverUrls.has(t.id))?.id;
      return artistCoverId ? coverUrls.get(artistCoverId) : undefined;
    }
    if (activeView.kind === 'albums' && activeView.selectedAlbumKey) {
      const albumCoverId =
        selectedAlbumMeta?.coverTrackId ?? filteredTracks.find((t) => coverUrls.has(t.id))?.id;
      return albumCoverId ? coverUrls.get(albumCoverId) : undefined;
    }
    return undefined;
  }, [
    activePlaylist,
    activeView,
    coverUrls,
    filteredTracks,
    selectedAlbumMeta,
    selectedArtistMeta,
  ]);

  const dynamicAccentSeed =
    activePlaylist?.name ??
    (activeView.kind === 'artists' ? activeView.selectedArtist : undefined) ??
    selectedAlbumMeta?.album ??
    'deckmix';

  const dynamicHeroColor = useCoverAccentColor(dynamicAccentSourceUrl, dynamicAccentSeed);

  const heroMeta = useMemo(() => {
    const countLabel = `${filteredTracks.length} ${
      filteredTracks.length === 1 ? t('common.song') : t('common.songs')
    }`;
    const durationLabel = formatTotalDuration(totalDurationSeconds, t);
    const dynamicGradient = `linear-gradient(180deg, ${dynamicHeroColor} 0%, ${dynamicHeroColor}72 52%, #121212 100%)`;

    if (activePlaylist) {
      return {
        label: t('library.list.localPlaylistLabel'),
        title: activePlaylist.name,
        description: activePlaylist.description ?? null,
        meta: mixViewActive
          ? t('library.list.mixedPlaylistMeta', { countLabel, durationLabel })
          : `${countLabel}, ${durationLabel}`,
        coverUrl: activePlaylist.coverImageDataUrl ?? undefined,
        gradient: dynamicAccentSourceUrl ? dynamicGradient : getPlaylistGradient(activePlaylist.name),
        backAction: null as (() => void) | null,
      };
    }
    if (activeDailyMix) {
      return {
        label: t('library.list.madeForYouBadge', { badge: activeDailyMix.badge }),
        title: activeDailyMix.title,
        description: activeDailyMix.subtitle,
        meta: `${countLabel}, ${durationLabel}`,
        coverUrl: undefined as string | undefined,
        gradient: `linear-gradient(180deg, ${activeDailyMix.accentColor}aa 0%, ${activeDailyMix.accentColor}38 55%, #121212 100%)`,
        backAction: () => setActiveView({ kind: 'home' }),
      };
    }
    if (isLikedView) {
      return {
        label: t('library.common.playlistLabel'),
        title: t('common.likedSongs'),
        description: null as string | null,
        meta: mixViewActive
          ? t('library.list.mixedPlaylistMeta', { countLabel, durationLabel })
          : `${countLabel}, ${durationLabel}`,
        coverUrl: undefined as string | undefined,
        gradient: 'linear-gradient(180deg, #4f3ab7 0%, #2c1e66 56%, #121212 100%)',
        backAction: null as (() => void) | null,
      };
    }
    if (activeView.kind === 'artists' && activeView.selectedArtist) {
      const artistCoverId =
        selectedArtistMeta?.coverTrackId ?? filteredTracks.find((t) => coverUrls.has(t.id))?.id;
      const displayArtistTitle = formatArtistDisplay(activeView.selectedArtist, language);
      return {
        label: t('library.common.artistLabel'),
        title: displayArtistTitle,
        description: null as string | null,
        meta: `${countLabel}, ${durationLabel}`,
        coverUrl: artistCoverId ? coverUrls.get(artistCoverId) : undefined,
        gradient: artistCoverId ? dynamicGradient : getPlaylistGradient(displayArtistTitle),
        backAction: () => setActiveView({ kind: 'artists' }),
      };
    }
    if (activeView.kind === 'albums' && activeView.selectedAlbumKey) {
      const albumCoverId =
        selectedAlbumMeta?.coverTrackId ?? filteredTracks.find((t) => coverUrls.has(t.id))?.id;
      const albumTitle = selectedAlbumMeta
        ? formatAlbumDisplay(selectedAlbumMeta.album, language)
        : t('library.common.albumLabel');
      return {
        label: t('library.common.albumLabel'),
        title: albumTitle,
        description: null as string | null,
        meta: mixViewActive
          ? t('library.list.mixedAlbumMeta', { countLabel, durationLabel })
          : `${countLabel}, ${durationLabel}`,
        coverUrl: albumCoverId ? coverUrls.get(albumCoverId) : undefined,
        gradient: albumCoverId ? dynamicGradient : getPlaylistGradient(albumTitle),
        backAction: () => setActiveView({ kind: 'albums' }),
      };
    }
    return {
      label: t('common.localLibrary'),
      title: t('common.localLibrary'),
      description: null as string | null,
      meta: mixViewActive
        ? t('library.list.mixedPlaylistMeta', { countLabel, durationLabel })
        : `${countLabel}, ${durationLabel}`,
      coverUrl: undefined as string | undefined,
      gradient: getPlaylistGradient('Biblioteca local'),
      backAction: null as (() => void) | null,
    };
  }, [
    activeDailyMix,
    activePlaylist,
    activeView,
    coverUrls,
    dynamicAccentSourceUrl,
    dynamicHeroColor,
    filteredTracks,
    isLikedView,
    language,
    mixViewActive,
    selectedAlbumMeta,
    selectedArtistMeta,
    setActiveView,
    t,
    totalDurationSeconds,
  ]);

  const sortActiveForHeaders = !isPlaylistMode && (!isLikedView || likedCustomSort);
  const searchExpanded = listSearchOpen || searchQuery.length > 0;

  const renderSortArrow = (field: SortField) => {
    if (!sortActiveForHeaders || sortField !== field) return null;
    return sortDirection === 'asc' ? (
      <ArrowUp className="h-3 w-3 shrink-0 text-[#1ed760]" />
    ) : (
      <ArrowDown className="h-3 w-3 shrink-0 text-[#1ed760]" />
    );
  };

  return (
    <main className="relative flex flex-1 min-w-0 flex-col bg-[#121212] rounded-lg overflow-hidden">
      {/* Barras de progreso y estado */}
      {scanProgress.scanning && (
        <div className="shrink-0 border-b border-zinc-800/80 bg-[#181818] px-6 py-2.5">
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
        <div className="shrink-0 border-b border-zinc-800/80 bg-[#161a1d] px-6 py-2">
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
                    ? Math.min(
                        100,
                        Math.round((analysisProgress.completed / analysisProgress.total) * 100)
                      )
                    : 20
                }%`,
              }}
            />
          </div>
        </div>
      )}

      {(statusBanner || engineState.errorMessage || playlistWavError) && (
        <div className="flex shrink-0 items-center justify-between border-b border-amber-500/20 bg-amber-500/10 px-6 py-2 text-xs text-amber-200">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
            {playlistWavError || statusBanner || engineState.errorMessage}
          </span>
          <button
            type="button"
            onClick={() => {
              setPlaylistWavError(null);
              dismissStatusBanner();
            }}
            className="rounded p-1 text-amber-300 hover:bg-amber-500/20"
            aria-label={t('library.status.dismissBanner')}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {isGridView ? (
        <>
          <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-[#121212] px-6 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#232323] text-[#1ed760]">
                {isArtistsGrid ? <Mic2 className="h-5 w-5" /> : <Disc className="h-5 w-5" />}
              </div>
              <div>
                <h2 className="text-xl font-bold tracking-tight text-white">
                  {isArtistsGrid ? t('library.home.artists') : t('library.home.filterAlbums')}
                </h2>
                <p className="text-xs text-zinc-400">
                  {isArtistsGrid
                    ? t(
                        filteredArtists.length === 1
                          ? 'library.grid.artistsCountOne'
                          : 'library.grid.artistsCountMany',
                        { count: filteredArtists.length }
                      )
                    : t(
                        filteredAlbums.length === 1
                          ? 'library.grid.albumsCountOne'
                          : 'library.grid.albumsCountMany',
                        { count: filteredAlbums.length }
                      )}
                </p>
              </div>
            </div>

            <div className="relative w-60 max-w-full sm:w-68">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isArtistsGrid
                    ? t('library.grid.searchArtistPlaceholder')
                    : t('library.grid.searchAlbumPlaceholder')
                }
                className="w-full rounded-full bg-[#242424] py-2 pr-8 pl-9 text-xs text-white placeholder-zinc-400 outline-none ring-1 ring-transparent transition focus:bg-[#2a2a2a] focus:ring-white/25"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                  aria-label={t('library.topbar.clearSearch')}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </header>

          <div className="flex-1 overflow-y-auto px-2 py-2">
            {isArtistsGrid ? (
              filteredArtists.length === 0 ? (
                <div className="flex h-64 flex-col items-center justify-center text-center">
                  <p className="text-sm font-medium text-zinc-300">
                    {t('library.grid.noArtistsForQuery', { query: searchQuery })}
                  </p>
                </div>
              ) : (
                <ArtistsGrid
                  artists={filteredArtists}
                  coverUrls={coverUrls}
                  language={language}
                  t={t}
                  onSelectArtist={handleSelectArtistCard}
                  onPlayArtist={handlePlayArtistFromGrid}
                />
              )
            ) : filteredAlbums.length === 0 ? (
              <div className="flex h-64 flex-col items-center justify-center text-center">
                <p className="text-sm font-medium text-zinc-300">
                  {t('library.grid.noAlbumsForQuery', { query: searchQuery })}
                </p>
              </div>
            ) : (
              <AlbumsGrid
                albums={filteredAlbums}
                coverUrls={coverUrls}
                language={language}
                t={t}
                onSelectAlbum={handleSelectAlbumCard}
                onPlayAlbum={handlePlayAlbumFromGrid}
              />
            )}
          </div>
        </>
      ) : tracks.length === 0 && !activePlaylist && !isLikedView ? (
        <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
          <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 via-purple-600 to-cyan-400 text-white shadow-xl">
            <Music className="h-8 w-8" />
          </div>
          <h3 className="text-xl font-bold text-white">{t('library.list.emptyTitle')}</h3>
          <p className="mt-2 max-w-md text-xs leading-relaxed text-zinc-400">
            {t('library.list.emptySubtitle')}
          </p>

          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={handleEmptyFolderPick}
              className="flex items-center gap-2 rounded-full bg-[#1ed760] px-5 py-2.5 text-xs font-bold text-black transition hover:scale-[1.02] hover:bg-[#1fdf64]"
            >
              <FolderOpen className="h-4 w-4" />
              {t('library.home.selectFolder')}
            </button>
            <button
              type="button"
              onClick={() => filesInputRef.current?.click()}
              className="flex items-center gap-2 rounded-full bg-[#232323] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#2e2e2e]"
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
        <div className="relative flex flex-1 min-h-0 flex-col">
          {/* Sticky Topbar contextual al scrollear pasado el Hero */}
          <div
            aria-hidden={!showStickyTopbar}
            className={`absolute inset-x-0 top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-white/[0.08] bg-[#181818]/95 px-6 shadow-lg backdrop-blur-md transition-all duration-150 ${
              showStickyTopbar
                ? 'translate-y-0 opacity-100'
                : 'pointer-events-none -translate-y-2 opacity-0'
            }`}
          >
            <div className="flex min-w-0 items-center gap-3">
              {filteredTracks.length > 0 && (
                <button
                  type="button"
                  tabIndex={showStickyTopbar ? 0 : -1}
                  onClick={handlePlayAllOrToggle}
                  title={isViewPlaying ? t('common.pause') : t('common.play')}
                  aria-label={isViewPlaying ? t('common.pause') : t('common.play')}
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full shadow transition hover:scale-105 ${
                    mixViewActive
                      ? 'bg-gradient-to-b from-zinc-700 via-zinc-900 to-black text-white ring-2 ring-[#1ed760]'
                      : 'bg-[#1ed760] text-black hover:bg-[#1fdf64]'
                  }`}
                >
                  {isViewPlaying ? (
                    <Pause className="h-5 w-5 fill-current" />
                  ) : (
                    <Play className="ml-0.5 h-5 w-5 fill-current" />
                  )}
                </button>
              )}
              <h2 className="min-w-0 truncate text-base font-bold text-white">{heroMeta.title}</h2>
            </div>

          </div>

          <div
            ref={scrollContainerRef}
            onScroll={handleListScroll}
            className="flex-1 overflow-y-auto"
          >
            {/* Spotify Hero Banner */}
            <div
              ref={heroRef}
              style={{ background: heroMeta.gradient }}
              className="px-6 pt-6 pb-6"
            >
              {heroMeta.backAction && (
                <button
                  type="button"
                  onClick={heroMeta.backAction}
                  className="mb-4 inline-flex items-center gap-1.5 rounded-full bg-black/40 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-black/65 hover:text-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  {t('library.list.back')}
                </button>
              )}

              <div className="flex flex-col gap-5 sm:flex-row sm:items-end">
                {/* Cover del Hero */}
                {activePlaylist ? (
                  <button
                    type="button"
                    onClick={() => setRenameModalOpen(true)}
                    title={t('library.list.editPlaylistCoverTitle')}
                    className="group/plCover relative shrink-0 overflow-hidden rounded-md shadow-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                  >
                    <PlaylistCover
                      trackIds={activePlaylist.trackIds}
                      coverUrls={coverUrls}
                      customCoverUrl={activePlaylist.coverImageDataUrl}
                      sizeClass="h-36 w-36 sm:h-44 sm:w-44"
                      roundedClass="rounded-md"
                      iconSizeClass="h-14 w-14"
                    />
                    <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/60 text-xs font-semibold text-white opacity-0 transition group-hover/plCover:opacity-100">
                      <Pencil className="h-5 w-5" aria-hidden="true" />
                      <span>{t('library.list.choosePhoto')}</span>
                    </span>
                  </button>
                ) : activeDailyMix ? (
                  <div className="relative shrink-0 overflow-hidden rounded-md shadow-2xl">
                    <PlaylistCover
                      trackIds={activeDailyMix.trackIds}
                      coverUrls={coverUrls}
                      sizeClass="h-36 w-36 sm:h-44 sm:w-44"
                      roundedClass="rounded-md"
                      iconSizeClass="h-14 w-14"
                    />
                    <span
                      style={{ backgroundColor: activeDailyMix.accentColor }}
                      className="absolute top-2.5 left-2.5 rounded px-2 py-0.5 text-[10px] font-black tracking-wider text-black shadow"
                    >
                      {activeDailyMix.badge}
                    </span>
                  </div>
                ) : isLikedView ? (
                  <div className="flex h-36 w-36 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-indigo-600 via-violet-600 to-purple-500 text-white shadow-2xl sm:h-44 sm:w-44">
                    <Heart className="h-16 w-16 fill-white text-white" />
                  </div>
                ) : activeView.kind === 'library' ? (
                  <div className="flex h-36 w-36 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-indigo-600 via-purple-600 to-cyan-400 text-white shadow-2xl sm:h-44 sm:w-44">
                    <Library className="h-16 w-16" />
                  </div>
                ) : isAlbumDetail && heroMeta.coverUrl ? (
                  <button
                    type="button"
                    onClick={() => setCoverLightboxOpen(true)}
                    title={t('library.list.viewLargeCover')}
                    aria-label={t('library.list.viewLargeCover')}
                    className="group/heroCover relative h-36 w-36 shrink-0 overflow-hidden rounded-md bg-[#242424] shadow-2xl transition hover:scale-[1.02] hover:ring-2 hover:ring-white/30 sm:h-44 sm:w-44"
                  >
                    <img
                      src={heroMeta.coverUrl}
                      alt={heroMeta.title}
                      className="h-full w-full object-cover"
                    />
                  </button>
                ) : (
                  <div
                    className={`flex h-36 w-36 shrink-0 items-center justify-center overflow-hidden bg-[#242424] text-zinc-500 shadow-2xl sm:h-44 sm:w-44 ${
                      activeView.kind === 'artists' ? 'rounded-full' : 'rounded-md'
                    }`}
                  >
                    {heroMeta.coverUrl ? (
                      <img
                        src={heroMeta.coverUrl}
                        alt={heroMeta.title}
                        className="h-full w-full object-cover"
                      />
                    ) : activeView.kind === 'artists' ? (
                      <Mic2 className="h-16 w-16" />
                    ) : (
                      <Disc className="h-16 w-16" />
                    )}
                  </div>
                )}

                {/* Título y metadata */}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold tracking-wide text-white/90">
                    {heroMeta.label}
                  </p>
                  <h1 className="mt-1 truncate text-3xl font-black tracking-tight text-white sm:text-5xl">
                    {heroMeta.title}
                  </h1>
                  {heroMeta.description && (
                    <p className="mt-2 line-clamp-2 max-w-2xl text-xs text-zinc-200/85 sm:text-sm">
                      {heroMeta.description}
                    </p>
                  )}
                  <p className="mt-3 flex flex-wrap items-center gap-1.5 text-xs font-medium text-zinc-200/90 sm:text-sm">
                    {isAlbumDetail && selectedAlbumMeta?.artist && (
                      <>
                        <button
                          type="button"
                          onClick={() => navigateToArtist(selectedAlbumMeta.artist)}
                          className="font-bold text-white hover:underline"
                        >
                          {formatArtistDisplay(selectedAlbumMeta.artist, language)}
                        </button>
                        <span>·</span>
                      </>
                    )}
                    <span>{heroMeta.meta}</span>
                  </p>
                </div>
              </div>
            </div>

            {/* Barra de acciones debajo del Hero */}
            <div className="bg-gradient-to-b from-black/25 to-[#121212] px-6 py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* Fila 1 izquierda */}
                <div className="flex flex-wrap items-center gap-3">
                  {filteredTracks.length > 0 && (
                    <button
                      type="button"
                      onClick={handlePlayAllOrToggle}
                      title={isViewPlaying ? t('common.pause') : t('common.play')}
                      aria-label={isViewPlaying ? t('common.pause') : t('common.play')}
                      className={`flex h-13 w-13 items-center justify-center rounded-full shadow-lg transition hover:scale-105 ${
                        mixViewActive
                          ? 'bg-gradient-to-b from-zinc-700 via-zinc-900 to-black text-white ring-2 ring-[#1ed760] hover:brightness-110'
                          : 'bg-[#1ed760] text-black hover:bg-[#1fdf64]'
                      }`}
                    >
                      {isViewPlaying ? (
                        <Pause className="h-6 w-6 fill-current" />
                      ) : (
                        <Play className="ml-0.5 h-6 w-6 fill-current" />
                      )}
                    </button>
                  )}

                  {filteredTracks.length > 0 && (
                    <button
                      type="button"
                      onClick={toggleShuffle}
                      title={
                        shuffle ? t('library.list.shuffleDisable') : t('library.list.shuffleEnable')
                      }
                      aria-label={t('library.list.shuffleAria')}
                      className={`relative flex h-9 w-9 items-center justify-center rounded-full transition hover:bg-white/10 ${
                        shuffle ? 'text-[#1ed760]' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Shuffle className="h-5 w-5" />
                      {shuffle && (
                        <span className="absolute bottom-1 h-1 w-1 rounded-full bg-[#1ed760]" />
                      )}
                    </button>
                  )}

                  {activePlaylist?.autoRule && (
                    <>
                      <button
                        type="button"
                        onClick={() => void refreshAutoPlaylist(activePlaylist.id)}
                        title={t('library.list.refreshAutoTitle')}
                        className="flex items-center gap-1.5 rounded-full bg-[#232323] px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:bg-[#2e2e2e]"
                      >
                        <RefreshCw className="h-3.5 w-3.5 text-[#1ed760]" />
                        {t('library.list.refreshAutoButton')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void togglePlaylistAutoSync(activePlaylist.id)}
                        title={
                          activePlaylist.autoRule.autoSync
                            ? t('library.list.pauseAutoSyncTitle')
                            : t('library.list.enableAutoSyncTitle')
                        }
                        className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition ${
                          activePlaylist.autoRule.autoSync
                            ? 'bg-[#1ed760]/15 text-[#1ed760] ring-1 ring-[#1ed760]/40 hover:bg-[#1ed760]/25'
                            : 'bg-[#232323] text-zinc-300 hover:bg-[#2e2e2e]'
                        }`}
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        {activePlaylist.autoRule.autoSync
                          ? t('library.list.autoOn')
                          : t('library.list.autoOff')}
                      </button>
                    </>
                  )}

                  {activeDailyMix && activeDailyMix.trackIds.length > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        const created = await createPlaylistFromTracks(
                          activeDailyMix.title,
                          activeDailyMix.trackIds,
                          activeDailyMix.subtitle
                        );
                        setActiveView({ kind: 'playlist', playlistId: created.id });
                      }}
                      title={t('library.list.saveDailyMixTitle')}
                      className="flex items-center gap-1.5 rounded-full bg-white px-3.5 py-2 text-xs font-bold text-black transition hover:bg-zinc-200"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t('library.list.saveAsPlaylist')}
                    </button>
                  )}
                </div>

                {/* Fila 1 derecha: buscador colapsable, densidad y orden */}
                <div className="flex flex-wrap items-center gap-2">
                  {searchExpanded ? (
                    <div className="relative w-48 max-w-full sm:w-56">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                      <input
                        ref={listSearchInputRef}
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onBlur={() => {
                          if (!searchQuery.trim()) {
                            setListSearchOpen(false);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape' && !searchQuery) {
                            setListSearchOpen(false);
                          }
                        }}
                        placeholder={t('library.list.searchInListPlaceholder')}
                        className="w-full rounded-full bg-[#242424] py-1.5 pr-8 pl-8 text-xs text-white placeholder-zinc-400 outline-none ring-1 ring-white/15 transition focus:bg-[#2a2a2a] focus:ring-white/30"
                      />
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setSearchQuery('');
                          setListSearchOpen(false);
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                        aria-label={t('library.list.closeOrClearSearch')}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setListSearchOpen(true)}
                      title={t('library.list.searchInListTitle')}
                      aria-label={t('library.list.searchInListTitle')}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-[#242424] text-zinc-300 transition hover:bg-[#2e2e2e] hover:text-white"
                    >
                      <Search className="h-3.5 w-3.5" />
                    </button>
                  )}

                  {/* Selector de densidad Lista | Compacta */}
                  <div
                    role="group"
                    aria-label={t('library.list.densityGroupAria')}
                    className="flex items-center rounded-full bg-[#242424] p-0.5 text-[11px]"
                  >
                    <button
                      type="button"
                      onClick={() => setDensity('list')}
                      title={t('library.list.densityListTitle')}
                      className={`flex items-center gap-1 rounded-full px-2.5 py-1 font-medium transition ${
                        density === 'list'
                          ? 'bg-[#333333] text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <List className="h-3 w-3" />
                      <span>{t('library.list.densityList')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDensity('compact')}
                      title={t('library.list.densityCompactTitle')}
                      className={`flex items-center gap-1 rounded-full px-2.5 py-1 font-medium transition ${
                        density === 'compact'
                          ? 'bg-[#333333] text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <AlignJustify className="h-3 w-3" />
                      <span>{t('library.list.densityCompact')}</span>
                    </button>
                  </div>

                  {!isPlaylistMode && baseTracks.length > 0 && (
                    <div className="flex items-center gap-1 rounded-full bg-[#242424] px-3 py-1">
                      <select
                        id="sort-field"
                        value={sortField}
                        onChange={(e) => {
                          if (isLikedView) setLikedCustomSort(true);
                          setSortField(e.target.value as SortField);
                        }}
                        aria-label={t('library.list.sortByAria')}
                        className="bg-transparent text-xs font-medium text-zinc-200 outline-none"
                      >
                        <option value="title" className="bg-[#242424]">
                          {t('library.list.sortTitle')}
                        </option>
                        <option value="artist" className="bg-[#242424]">
                          {t('library.list.sortArtist')}
                        </option>
                        <option value="album" className="bg-[#242424]">
                          {t('library.list.sortAlbum')}
                        </option>
                        <option value="trackNumber" className="bg-[#242424]">
                          {t('library.list.sortTrackNumber')}
                        </option>
                        <option value="duration" className="bg-[#242424]">
                          {t('library.list.sortDuration')}
                        </option>
                        <option value="bpm" className="bg-[#242424]">
                          {t('library.list.sortBpm')}
                        </option>
                        <option value="key" className="bg-[#242424]">
                          {t('library.list.sortKey')}
                        </option>
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          if (isLikedView) setLikedCustomSort(true);
                          setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
                        }}
                        title={
                          sortDirection === 'asc'
                            ? t('library.list.sortAscTitle')
                            : t('library.list.sortDescTitle')
                        }
                        className="rounded-full p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                        aria-label={t('library.list.toggleSortDirAria')}
                      >
                        {sortDirection === 'asc' ? (
                          <ArrowDownAZ className="h-3.5 w-3.5" />
                        ) : (
                          <ArrowUpZA className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {activePlaylist && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setRenameModalOpen(true)}
                    className="flex items-center gap-1.5 rounded-full bg-[#232323] px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-[#2e2e2e]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    {t('library.list.nameAndDetails')}
                  </button>

                  <button
                    type="button"
                    onClick={() => void deletePlaylist(activePlaylist.id)}
                    className="flex items-center gap-1.5 rounded-full bg-[#232323] px-3.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-rose-500/20 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t('common.delete')}
                  </button>
                </div>
              )}
            </div>

            {/* Secciones estilo Spotify Web para Vista de Artista */}
            {isArtistDetail && !searchQuery.trim() && baseTracks.length > 0 && (
              <div className="space-y-8 px-6 pt-2 pb-6">
                {/* Bloque Populares */}
                <section>
                  <h2 className="mb-3 text-lg font-bold tracking-tight text-white">
                    {t('library.artist.popular')}
                  </h2>
                  <div className="space-y-1">
                    {artistPopularTracks.map((track, idx) => {
                      const isCurrent = engineState.currentTrackId === track.id;
                      const isPlaying = isCurrent && engineState.status === 'playing';
                      const isAvail = availableTrackIds.has(track.id);
                      const isLiked = likedTrackIds.has(track.id);
                      const coverUrl = coverUrls.get(track.id);
                      return (
                        <div
                          key={`pop-${track.id}`}
                          onDoubleClick={() => {
                            if (isAvail) {
                              void playTrackFromList(track.id, orderedVisibleIds);
                            }
                          }}
                          className={`group flex items-center gap-3 rounded-md px-3 py-1.5 transition ${
                            isCurrent ? 'bg-white/[0.06]' : 'hover:bg-white/[0.08]'
                          } ${!isAvail ? 'opacity-50' : ''}`}
                        >
                          <button
                            type="button"
                            disabled={!isAvail}
                            onClick={() => {
                              if (!isAvail) return;
                              if (isCurrent) {
                                void togglePlayPause();
                              } else {
                                void playTrackFromList(track.id, orderedVisibleIds);
                              }
                            }}
                            aria-label={
                              isPlaying
                                ? t('common.pause')
                                : t('library.common.playItem', { name: track.title })
                            }
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                          >
                            <span
                              className={`text-xs tabular-nums group-hover:hidden ${
                                isCurrent ? 'font-semibold text-[#1ed760]' : 'text-zinc-400'
                              }`}
                            >
                              {isPlaying ? (
                                <span className="eq-bars" aria-hidden="true">
                                  <span className="eq-bar eq-bar-1" />
                                  <span className="eq-bar eq-bar-2" />
                                  <span className="eq-bar eq-bar-3" />
                                  <span className="eq-bar eq-bar-4" />
                                </span>
                              ) : (
                                idx + 1
                              )}
                            </span>
                            <span className="hidden group-hover:inline-flex">
                              {isPlaying ? (
                                <Pause className="h-3.5 w-3.5 fill-current text-[#1ed760]" />
                              ) : (
                                <Play className="h-3.5 w-3.5 fill-current text-white" />
                              )}
                            </span>
                          </button>

                          <div className="h-10 w-10 shrink-0 overflow-hidden rounded bg-[#282828]">
                            {coverUrl ? (
                              <img
                                src={coverUrl}
                                alt={track.title}
                                loading="lazy"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-zinc-500">
                                <Disc3 className="h-5 w-5" />
                              </div>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <p
                              className={`truncate text-sm font-medium ${
                                isCurrent ? 'text-[#1ed760]' : 'text-white'
                              }`}
                            >
                              {track.title}
                            </p>
                            <button
                              type="button"
                              onClick={() => navigateToAlbum(track)}
                              className="block max-w-full truncate text-left text-xs text-zinc-400 hover:text-white hover:underline"
                            >
                              {formatAlbumDisplay(track.album, language)}
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => toggleLikeTrack(track.id)}
                            title={
                              isLiked
                                ? t('library.row.removeFromLiked')
                                : t('library.row.addToLiked')
                            }
                            aria-label={
                              isLiked
                                ? t('library.row.removeFromLiked')
                                : t('library.row.addToLiked')
                            }
                            className={`rounded-full p-1.5 transition ${
                              isLiked
                                ? 'text-[#1ed760] opacity-100 hover:scale-110'
                                : 'text-zinc-400 opacity-0 hover:text-white group-hover:opacity-100'
                            }`}
                          >
                            <Heart className={`h-4 w-4 ${isLiked ? 'fill-[#1ed760]' : ''}`} />
                          </button>

                          <span className="w-12 shrink-0 text-right text-xs tabular-nums text-zinc-400">
                            {track.duration > 0 ? formatTime(track.duration) : '--:--'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Bloque Discografía */}
                {artistAlbums.length > 0 && (
                  <section>
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-lg font-bold tracking-tight text-white">
                        {t('library.artist.discography')}
                      </h2>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setDiscographyFilter('all')}
                          className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                            discographyFilter === 'all'
                              ? 'bg-white text-black'
                              : 'bg-[#232323] text-zinc-200 hover:bg-[#2e2e2e]'
                          }`}
                        >
                          {t('library.home.filterAll')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDiscographyFilter('albums')}
                          className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                            discographyFilter === 'albums'
                              ? 'bg-white text-black'
                              : 'bg-[#232323] text-zinc-200 hover:bg-[#2e2e2e]'
                          }`}
                        >
                          {t('library.home.filterAlbums')}
                        </button>
                      </div>
                    </div>

                    {visibleArtistAlbums.length === 0 ? (
                      <p className="text-xs text-zinc-400">
                        {t('library.artist.noMultiTrackAlbums')}
                      </p>
                    ) : (
                      <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3">
                        {visibleArtistAlbums.map((item) => {
                          const coverUrl = item.coverTrackId
                            ? coverUrls.get(item.coverTrackId)
                            : undefined;
                          const displayAlbum = formatAlbumDisplay(item.album, language);
                          return (
                            <div
                              key={item.key}
                              role="button"
                              tabIndex={0}
                              onClick={() => handleSelectAlbumCard(item.key)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleSelectAlbumCard(item.key);
                                }
                              }}
                              className="group relative flex cursor-pointer flex-col rounded-lg bg-[#181818]/70 p-3 text-left transition duration-200 hover:bg-[#282828] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]"
                            >
                              <div className="relative mb-2.5 aspect-square w-full">
                                <div className="h-full w-full overflow-hidden rounded-md bg-[#242424] shadow-lg">
                                  {coverUrl ? (
                                    <img
                                      src={coverUrl}
                                      alt={displayAlbum}
                                      loading="lazy"
                                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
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
                                    handlePlayAlbumFromGrid(item.key);
                                  }}
                                  title={t('library.common.playItem', { name: displayAlbum })}
                                  aria-label={t('library.common.playItem', { name: displayAlbum })}
                                  className="absolute right-2 bottom-2 flex h-10 w-10 translate-y-2 items-center justify-center rounded-full bg-[#1ed760] text-black opacity-0 shadow-xl transition-all duration-200 hover:scale-105 hover:bg-[#1fdf64] group-hover:translate-y-0 group-hover:opacity-100"
                                >
                                  <Play className="ml-0.5 h-4 w-4 fill-current" />
                                </button>
                              </div>
                              <p className="line-clamp-2 text-sm font-bold text-white">
                                {displayAlbum}
                              </p>
                              <p className="mt-0.5 truncate text-[11px] text-zinc-400">
                                {item.trackCount >= 2
                                  ? t('library.common.albumLabel')
                                  : t('library.list.singleLabel')}{' '}
                                · {item.trackCount}{' '}
                                {item.trackCount === 1 ? t('common.song') : t('common.songs')}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                )}

                {/* Bloque Aparece en */}
                {artistPlaylists.length > 0 && (
                  <section>
                    <h2 className="mb-3 text-lg font-bold tracking-tight text-white">
                      {t('library.artist.appearsOn')}
                    </h2>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3">
                      {artistPlaylists.map((pl) => (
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
                          className="group flex cursor-pointer flex-col rounded-lg bg-[#181818]/70 p-3 text-left transition duration-200 hover:bg-[#282828] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]"
                        >
                          <div className="mb-2.5 aspect-square w-full overflow-hidden rounded-md shadow-lg">
                            <PlaylistCover
                              trackIds={pl.trackIds}
                              coverUrls={coverUrls}
                              customCoverUrl={pl.coverImageDataUrl}
                              sizeClass="h-full w-full"
                              roundedClass="rounded-md"
                              iconSizeClass="h-10 w-10"
                            />
                          </div>
                          <p className="truncate text-sm font-bold text-white">{pl.name}</p>
                          <p className="mt-0.5 truncate text-[11px] text-zinc-400">
                            {t('library.common.playlistLabel')} · {pl.trackIds.length}{' '}
                            {pl.trackIds.length === 1 ? t('common.song') : t('common.songs')}
                          </p>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                <div className="pt-1">
                  <h2 className="text-lg font-bold tracking-tight text-white">
                    {t('library.artist.allSongs')}
                  </h2>
                </div>
              </div>
            )}

            {/* Encabezado de columnas (clicable para ordenar cuando no es playlist) */}
            {filteredTracks.length > 0 && (
              <div
                className={`sticky z-10 flex items-center gap-3 border-b border-white/[0.08] bg-[#121212]/95 px-6 py-2 text-[11px] font-medium uppercase tracking-wider text-zinc-400 backdrop-blur-sm transition-[top] duration-150 ${
                  showStickyTopbar ? 'top-14' : 'top-0'
                }`}
              >
                {isPlaylistMode && <div className="w-6 shrink-0" />}
                <div className="w-8 shrink-0 text-center">#</div>

                <div className="min-w-0 flex-[3]">
                  {isPlaylistMode ? (
                    <span>{t('library.list.colTitle')}</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleHeaderSort('title')}
                      className={`inline-flex items-center gap-1 uppercase transition hover:text-white ${
                        sortActiveForHeaders && sortField === 'title' ? 'text-[#1ed760]' : ''
                      }`}
                    >
                      <span>{t('library.list.colTitle')}</span>
                      {renderSortArrow('title')}
                    </button>
                  )}
                </div>

                {mixViewActive ? (
                  <>
                    <div className="hidden w-12 shrink-0 text-center sm:block">
                      {isPlaylistMode ? (
                        <span>{t('library.list.colBpm')}</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleHeaderSort('bpm')}
                          className={`inline-flex items-center gap-0.5 uppercase transition hover:text-white ${
                            sortActiveForHeaders && sortField === 'bpm' ? 'text-[#1ed760]' : ''
                          }`}
                        >
                          <span>{t('library.list.colBpm')}</span>
                          {renderSortArrow('bpm')}
                        </button>
                      )}
                    </div>
                    <div className="hidden w-12 shrink-0 text-center sm:block">
                      {isPlaylistMode ? (
                        <span>{t('library.list.colKey')}</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleHeaderSort('key')}
                          className={`inline-flex items-center gap-0.5 uppercase transition hover:text-white ${
                            sortActiveForHeaders && sortField === 'key' ? 'text-[#1ed760]' : ''
                          }`}
                        >
                          <span>{t('library.list.colKey')}</span>
                          {renderSortArrow('key')}
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  !isAlbumDetail && (
                    <div className="hidden min-w-0 flex-[1.2] md:block">
                      {isPlaylistMode ? (
                        <span>{t('library.list.colAlbum')}</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleHeaderSort('album')}
                          className={`inline-flex items-center gap-1 uppercase transition hover:text-white ${
                            sortActiveForHeaders && sortField === 'album' ? 'text-[#1ed760]' : ''
                          }`}
                        >
                          <span>{t('library.list.colAlbum')}</span>
                          {renderSortArrow('album')}
                        </button>
                      )}
                    </div>
                  )
                )}

                <div
                  className={`shrink-0 ${isPlaylistMode && canReorder ? 'w-24' : 'w-16'}`}
                />

                <div className="flex w-12 shrink-0 justify-end">
                  {isPlaylistMode ? (
                    <Clock3 className="h-3.5 w-3.5" aria-label={t('library.list.colDuration')} />
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleHeaderSort('duration')}
                      title={t('library.list.sortByDurationTitle')}
                      aria-label={t('library.list.sortByDurationTitle')}
                      className={`inline-flex items-center gap-1 transition hover:text-white ${
                        sortActiveForHeaders && sortField === 'duration' ? 'text-[#1ed760]' : ''
                      }`}
                    >
                      {renderSortArrow('duration')}
                      <Clock3 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Lista de canciones */}
            <div className="px-3 pt-2 pb-8">
              {baseTracks.length === 0 ? (
                isLikedView ? (
                  <div className="flex flex-col items-center justify-center p-12 text-center">
                    <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white">
                      <Heart className="h-7 w-7 fill-white" />
                    </div>
                    <h3 className="text-base font-bold text-white">
                      {t('library.list.noLikedTitle')}
                    </h3>
                    <p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-400">
                      {t('library.list.noLikedSubtitle')}
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center p-12 text-center">
                    <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#232323] text-[#1ed760]">
                      <ListMusic className="h-7 w-7" />
                    </div>
                    <h3 className="text-base font-bold text-white">
                      {t('library.list.emptyPlaylistTitle')}
                    </h3>
                    <p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-400">
                      {t('library.list.emptyPlaylistSubtitle')}
                    </p>
                  </div>
                )
              ) : filteredTracks.length === 0 ? (
                <div className="flex h-48 flex-col items-center justify-center text-center">
                  <p className="text-sm font-medium text-zinc-300">
                    {t('library.list.noMatchesForQuery', { query: searchQuery })}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setListSearchOpen(false);
                    }}
                    className="mt-2 text-xs font-medium text-[#1ed760] hover:underline"
                  >
                    {t('library.sidebar.clearFilter')}
                  </button>
                </div>
              ) : (() => {
                const trackRowsContent = (
                  <div className="space-y-0.5">
                    {filteredTracks.map((track, idx) => {
                      const trackAnalysis = analysesById.get(track.id);
                      const rowMixMeta = mixRowMetaByIndex?.[idx] ?? null;
                      const isCurrentRow = engineState.currentTrackId === track.id;
                      const isEditingThisPair = Boolean(
                        rowMixMeta &&
                          activeMixTarget?.fromTrackId === track.id &&
                          activeMixTarget?.toTrackId === rowMixMeta.nextTrackId
                      );

                      return (
                        <React.Fragment key={track.id}>
                          <TrackRow
                            track={track}
                            analysis={trackAnalysis}
                            isAnalyzing={activeAnalysisTrackIdSet.has(track.id)}
                            index={idx}
                            totalCount={filteredTracks.length}
                            coverUrl={coverUrls.get(track.id)}
                            isAvailable={availableTrackIds.has(track.id)}
                            isCurrent={isCurrentRow}
                            isPlaying={isCurrentRow && engineState.status === 'playing'}
                            isLiked={likedTrackIds.has(track.id)}
                            isPlaylistMode={isPlaylistMode}
                            mixViewActive={mixViewActive}
                            effectiveDurationSec={rowMixMeta?.effectiveDurationSec}
                            canReorder={canReorder}
                            hideCover={isAlbumDetail}
                            compact={density === 'compact'}
                            playlists={playlists}
                            activePlaylistId={activePlaylist?.id}
                            language={language}
                            t={t}
                            onPlay={handlePlayRow}
                            onTogglePlayPause={handleTogglePlayPauseRow}
                            onToggleLike={handleToggleLikeRow}
                            onAddToQueue={handleAddToQueueRow}
                            onPlayNextInQueue={handlePlayNextInQueueRow}
                            onStartRadio={handleStartRadioRow}
                            onClickArtist={handleClickArtistRow}
                            onClickAlbum={handleClickAlbumRow}
                            onEditAnalysis={handleEditAnalysisRow}
                            onReanalyzeDsp={handleReanalyzeDspRow}
                            onAddToPlaylist={handleAddToPlaylistRow}
                            onCreatePlaylistWithTrack={handleCreatePlaylistWithTrackRow}
                            onRemoveFromPlaylist={
                              activePlaylist ? handleRemoveFromPlaylistRow : undefined
                            }
                            onMoveUp={activePlaylist && canReorder ? handleMoveUpRow : undefined}
                            onMoveDown={
                              activePlaylist && canReorder ? handleMoveDownRow : undefined
                            }
                          />

                          {/* Botón de transición entre canciones consecutivas en modo Mixear (estilo Spotify) */}
                          {rowMixMeta && (
                            <MixTransitionGapButton
                              fromTrackId={track.id}
                              toTrackId={rowMixMeta.nextTrackId}
                              isPlaylistMode={isPlaylistMode}
                              isEditing={isEditingThisPair}
                              savedMix={rowMixMeta.savedMix}
                              presetTitle={rowMixMeta.presetTitle}
                              t={t}
                              onOpenEditor={handleOpenMixGapEditor}
                            />
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                );

                return isPlaylistMode ? (
                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={handleDragEnd}
                  >
                    <SortableContext items={orderedVisibleIds} strategy={verticalListSortingStrategy}>
                      {trackRowsContent}
                    </SortableContext>
                  </DndContext>
                ) : (
                  trackRowsContent
                );
              })()}
            </div>

            {/* Sección "Recomendadas" al final de cada playlist estilo Spotify */}
            {activePlaylist && recommendedForActivePlaylist.length > 0 && (
              <section className="border-t border-white/[0.06] px-6 pt-6 pb-10">
                <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold tracking-tight text-white">
                      {t('library.list.recommendedTitle')}
                    </h2>
                    <p className="text-xs text-zinc-400">
                      {t('library.list.recommendedSubtitle')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRecRotationSeed((s) => s + 1)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 px-3.5 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-white hover:text-white"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('library.list.refresh')}
                  </button>
                </div>

                <div className="space-y-1">
                  {recommendedForActivePlaylist.map(({ track: recTrack, reason }) => {
                    const recCover = coverUrls.get(recTrack.id);
                    const recAvailable = availableTrackIds.has(recTrack.id);
                    return (
                      <div
                        key={recTrack.id}
                        className="group flex items-center gap-3 rounded-md px-2.5 py-2 transition hover:bg-white/[0.06]"
                      >
                        <button
                          type="button"
                          disabled={!recAvailable}
                          onClick={() =>
                            void playTrackFromList(
                              recTrack.id,
                              recommendedForActivePlaylist.map((r) => r.track.id)
                            )
                          }
                          title={t('library.common.playItem', { name: recTrack.title })}
                          className="relative h-10 w-10 shrink-0 overflow-hidden rounded bg-zinc-800 disabled:opacity-40"
                        >
                          {recCover ? (
                            <img
                              src={recCover}
                              alt={recTrack.title}
                              loading="lazy"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-zinc-500">
                              <Disc3 className="h-4 w-4" aria-hidden="true" />
                            </div>
                          )}
                          <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-white opacity-0 transition group-hover:opacity-100">
                            <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                          </span>
                        </button>

                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-white">
                            {recTrack.title}
                          </p>
                          <p className="truncate text-xs text-zinc-400">
                            {formatArtistDisplay(recTrack.artist, language)} ·{' '}
                            {formatAlbumDisplay(recTrack.album, language)}
                          </p>
                        </div>

                        <span className="hidden shrink-0 rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-zinc-300 md:inline">
                          {reason}
                        </span>

                        <button
                          type="button"
                          onClick={() => void addTrackToPlaylist(activePlaylist.id, recTrack.id)}
                          className="shrink-0 rounded-full border border-zinc-600 px-3.5 py-1 text-xs font-bold text-white transition hover:scale-105 hover:border-white hover:bg-white/10"
                        >
                          {t('library.list.add')}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Sección Más de <Artista> debajo de canciones en vista de Álbum */}
            {isAlbumDetail && selectedAlbumMeta && moreAlbumsFromArtist.length > 0 && (
              <section className="border-t border-white/[0.06] px-6 pt-6 pb-10">
                <div className="mb-4 flex items-center justify-between gap-2">
                  <h2 className="text-lg font-bold tracking-tight text-white">
                    {t('library.album.moreBy', {
                      artist: formatArtistDisplay(selectedAlbumMeta.artist, language),
                    })}
                  </h2>
                  <button
                    type="button"
                    onClick={() => navigateToArtist(selectedAlbumMeta.artist)}
                    className="text-xs font-semibold text-zinc-400 transition hover:text-white hover:underline"
                  >
                    {t('library.album.viewArtist')}
                  </button>
                </div>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3">
                  {moreAlbumsFromArtist.map((item) => {
                    const coverUrl = item.coverTrackId
                      ? coverUrls.get(item.coverTrackId)
                      : undefined;
                    const displayAlbum = formatAlbumDisplay(item.album, language);
                    return (
                      <div
                        key={item.key}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleSelectAlbumCard(item.key)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleSelectAlbumCard(item.key);
                          }
                        }}
                        className="group relative flex cursor-pointer flex-col rounded-lg bg-[#181818]/70 p-3 text-left transition duration-200 hover:bg-[#282828] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]"
                      >
                        <div className="relative mb-2.5 aspect-square w-full">
                          <div className="h-full w-full overflow-hidden rounded-md bg-[#242424] shadow-lg">
                            {coverUrl ? (
                              <img
                                src={coverUrl}
                                alt={displayAlbum}
                                loading="lazy"
                                className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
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
                              handlePlayAlbumFromGrid(item.key);
                            }}
                            title={t('library.common.playItem', { name: displayAlbum })}
                            aria-label={t('library.common.playItem', { name: displayAlbum })}
                            className="absolute right-2 bottom-2 flex h-10 w-10 translate-y-2 items-center justify-center rounded-full bg-[#1ed760] text-black opacity-0 shadow-xl transition-all duration-200 hover:scale-105 hover:bg-[#1fdf64] group-hover:translate-y-0 group-hover:opacity-100"
                          >
                            <Play className="ml-0.5 h-4 w-4 fill-current" />
                          </button>
                        </div>
                        <p className="line-clamp-2 text-sm font-bold text-white">{displayAlbum}</p>
                        <p className="mt-0.5 truncate text-[11px] text-zinc-400">
                          {item.trackCount}{' '}
                          {item.trackCount === 1 ? t('common.song') : t('common.songs')}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        </div>
      )}

      {/* Modal / Lightbox de portada de álbum */}
      {coverLightboxOpen && heroMeta.coverUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('library.album.coverLightboxAria', { title: heroMeta.title })}
          onClick={() => setCoverLightboxOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-w-2xl flex-col items-center gap-4"
          >
            <button
              type="button"
              onClick={() => setCoverLightboxOpen(false)}
              aria-label={t('library.album.closeCoverAria')}
              className="absolute -top-3 -right-3 flex h-9 w-9 items-center justify-center rounded-full bg-[#242424] text-zinc-200 shadow-lg transition hover:bg-[#323232] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={heroMeta.coverUrl}
              alt={heroMeta.title}
              className="max-h-[75vh] max-w-[85vw] rounded-xl object-contain shadow-2xl"
            />
            <div className="text-center">
              <p className="text-base font-bold text-white">{heroMeta.title}</p>
              {selectedAlbumMeta?.artist && (
                <p className="text-xs text-zinc-400">
                  {formatArtistDisplay(selectedAlbumMeta.artist, language)}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      <PlaylistModal
        open={quickPlaylistTrackId !== null}
        mode="create"
        initialName=""
        onClose={() => setQuickPlaylistTrackId(null)}
        onSubmit={async (name) => {
          if (!quickPlaylistTrackId) return;
          await createPlaylist(name, quickPlaylistTrackId);
        }}
      />

      <PlaylistModal
        open={renameModalOpen && activePlaylist !== null}
        mode="rename"
        initialName={activePlaylist?.name ?? ''}
        initialDescription={activePlaylist?.description ?? ''}
        initialCoverDataUrl={activePlaylist?.coverImageDataUrl ?? null}
        onClose={() => setRenameModalOpen(false)}
        onSubmit={async (name, details) => {
          if (!activePlaylist) return;
          await updatePlaylistDetails(activePlaylist.id, {
            name,
            description: details?.description,
            coverImageDataUrl: details?.coverImageDataUrl,
          });
        }}
      />

    </main>
  );
};
