import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Compass,
  Disc,
  Heart,
  ListPlus,
  Mic2,
  Music,
  Pause,
  Play,
  Plus,
  Search,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import { formatAlbumDisplay, formatArtistDisplay, isUnknownArtistLabel } from '../i18n';
import type { LibraryKey } from '../i18n/locales/en/library';
import { usePlayer } from '../state/usePlayer';
import type { AlbumSummary, ArtistSummary, Playlist, TrackRecord } from '../types/music';
import { getCamelotBadgeClass } from '../utils/camelotColors';
import { formatTime, makeAlbumKey } from '../utils/formatTime';
import { PlaylistCover } from './PlaylistCover';
import { PlaylistModal } from './PlaylistModal';

type SearchFilterTab = 'all' | 'tracks' | 'artists' | 'albums' | 'playlists';

type ExploreBucket =
  | {
      id: string;
      kind: 'bpm';
      label: string;
      subtitle: string;
      gradient: string;
      minBpm?: number;
      maxBpm?: number;
    }
  | {
      id: string;
      kind: 'camelot';
      label: string;
      subtitle: string;
      gradient: string;
      minWheel: number;
      maxWheel: number;
    }
  | {
      id: string;
      kind: 'genre';
      label: string;
      subtitle: string;
      gradient: string;
      genreKey: string;
    };

type BpmBucketDef = {
  id: string;
  kind: 'bpm';
  labelKey: LibraryKey;
  subtitleKey: LibraryKey;
  gradient: string;
  minBpm?: number;
  maxBpm?: number;
};

type CamelotBucketDef = {
  id: string;
  kind: 'camelot';
  labelKey: LibraryKey;
  subtitleKey: LibraryKey;
  gradient: string;
  minWheel: number;
  maxWheel: number;
};

const GENRE_GRADIENTS = [
  'from-emerald-700 to-teal-900',
  'from-indigo-700 to-violet-900',
  'from-rose-700 to-pink-900',
  'from-amber-700 to-orange-900',
  'from-cyan-700 to-blue-900',
  'from-fuchsia-700 to-purple-900',
  'from-lime-700 to-emerald-900',
  'from-sky-700 to-indigo-900',
];

const BPM_BUCKET_DEFS: BpmBucketDef[] = [
  {
    id: 'bpm-chill',
    kind: 'bpm',
    labelKey: 'library.search.bpmChillLabel',
    subtitleKey: 'library.search.bpmChillSubtitle',
    gradient: 'from-cyan-600 to-blue-900',
    maxBpm: 94.99,
  },
  {
    id: 'bpm-mid',
    kind: 'bpm',
    labelKey: 'library.search.bpmMidLabel',
    subtitleKey: 'library.search.bpmMidSubtitle',
    gradient: 'from-emerald-600 to-teal-900',
    minBpm: 95,
    maxBpm: 115.99,
  },
  {
    id: 'bpm-house',
    kind: 'bpm',
    labelKey: 'library.search.bpmHouseLabel',
    subtitleKey: 'library.search.bpmHouseSubtitle',
    gradient: 'from-violet-600 to-indigo-900',
    minBpm: 116,
    maxBpm: 128.99,
  },
  {
    id: 'bpm-energetic',
    kind: 'bpm',
    labelKey: 'library.search.bpmEnergeticLabel',
    subtitleKey: 'library.search.bpmEnergeticSubtitle',
    gradient: 'from-rose-600 to-orange-900',
    minBpm: 129,
  },
];

const CAMELOT_BUCKET_DEFS: CamelotBucketDef[] = [
  {
    id: 'cam-1-4',
    kind: 'camelot',
    labelKey: 'library.search.camelot1to4Label',
    subtitleKey: 'library.search.camelot1to4Subtitle',
    gradient: 'from-emerald-700 to-lime-900',
    minWheel: 1,
    maxWheel: 4,
  },
  {
    id: 'cam-5-8',
    kind: 'camelot',
    labelKey: 'library.search.camelot5to8Label',
    subtitleKey: 'library.search.camelot5to8Subtitle',
    gradient: 'from-amber-600 to-red-900',
    minWheel: 5,
    maxWheel: 8,
  },
  {
    id: 'cam-9-12',
    kind: 'camelot',
    labelKey: 'library.search.camelot9to12Label',
    subtitleKey: 'library.search.camelot9to12Subtitle',
    gradient: 'from-indigo-600 to-cyan-900',
    minWheel: 9,
    maxWheel: 12,
  },
];

function parseCamelotWheelNumber(code: string | null | undefined): number | null {
  if (!code) return null;
  const match = code.trim().toUpperCase().match(/^(\d{1,2})[AB]$/);
  if (!match) return null;
  const num = Number(match[1]);
  return num >= 1 && num <= 12 ? num : null;
}

function getBucketTracks(
  bucket: ExploreBucket,
  tracks: TrackRecord[],
  analysesById: Map<string, { bpm: number | null; camelotCode: string | null }>
): TrackRecord[] {
  if (bucket.kind === 'bpm') {
    return tracks.filter((t) => {
      const bpm = analysesById.get(t.id)?.bpm;
      if (typeof bpm !== 'number' || !Number.isFinite(bpm) || bpm <= 0) return false;
      if (bucket.minBpm !== undefined && bpm < bucket.minBpm) return false;
      if (bucket.maxBpm !== undefined && bpm > bucket.maxBpm) return false;
      return true;
    });
  }
  if (bucket.kind === 'camelot') {
    return tracks.filter((t) => {
      const wheel = parseCamelotWheelNumber(analysesById.get(t.id)?.camelotCode);
      if (wheel === null) return false;
      return wheel >= bucket.minWheel && wheel <= bucket.maxWheel;
    });
  }
  return tracks.filter((t) => (t.genre?.trim().toLowerCase() ?? '') === bucket.genreKey);
}

interface SearchCarouselProps {
  title: string;
  scrollLeftAria: string;
  scrollRightAria: string;
  children: React.ReactNode;
  itemCount: number;
}

const SearchCarousel: React.FC<SearchCarouselProps> = ({
  title,
  scrollLeftAria,
  scrollRightAria,
  children,
  itemCount,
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
    const delta = Math.max(300, Math.round(el.clientWidth * 0.78));
    el.scrollBy({ left: direction * delta, behavior: 'smooth' });
  };

  return (
    <section className="group/carousel relative mb-7">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-xl font-bold tracking-tight text-white">{title}</h2>
      </div>

      <div className="relative">
        {canPrev && (
          <button
            type="button"
            onClick={() => scrollByAmount(-1)}
            aria-label={scrollLeftAria}
            className="absolute top-1/2 left-1 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-zinc-700/80 bg-black/85 text-white opacity-0 shadow-xl transition hover:scale-105 hover:bg-zinc-800 group-hover/carousel:opacity-100"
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
            aria-label={scrollRightAria}
            className="absolute top-1/2 right-1 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-zinc-700/80 bg-black/85 text-white opacity-0 shadow-xl transition hover:scale-105 hover:bg-zinc-800 group-hover/carousel:opacity-100"
          >
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
};

type TopResult =
  | { kind: 'artist'; score: number; artist: ArtistSummary }
  | { kind: 'album'; score: number; album: AlbumSummary }
  | { kind: 'playlist'; score: number; playlist: Playlist }
  | { kind: 'track'; score: number; track: TrackRecord };

function scoreTextMatch(text: string, query: string): number {
  const norm = text.trim().toLowerCase();
  if (!norm) return 0;
  if (norm === query) return 100;
  if (norm.startsWith(query)) return 75;
  if (norm.includes(query)) return 45;
  return 0;
}

export const SearchView: React.FC = () => {
  const {
    tracks,
    tracksById,
    analysesById,
    artistsSummary,
    albumsSummary,
    playlists,
    coverUrls,
    availableTrackIds,
    searchQuery,
    setSearchQuery,
    engineState,
    likedTrackIds,
    toggleLikeTrack,
    playTrackFromList,
    togglePlayPause,
    navigateToArtist,
    navigateToAlbum,
    setActiveView,
    setSortField,
    setSortDirection,
    addToQueue,
    playNextInQueue,
    addTrackToPlaylist,
    createPlaylist,
    language,
    locale,
    t,
  } = usePlayer();

  const [filterTab, setFilterTab] = useState<SearchFilterTab>('all');
  const [selectedBucketId, setSelectedBucketId] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<{
    track: TrackRecord;
    x: number;
    y: number;
  } | null>(null);
  const [quickPlaylistTrackId, setQuickPlaylistTrackId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const trimmedQuery = searchQuery.trim();
  const normalizedQuery = trimmedQuery.toLowerCase();

  useEffect(() => {
    if (trimmedQuery.length > 0 && selectedBucketId !== null) {
      setSelectedBucketId(null);
    }
  }, [trimmedQuery, selectedBucketId]);

  useEffect(() => {
    if (!openMenu) return;
    const close = () => setOpenMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    const onScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      close();
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [openMenu]);

  const bpmBuckets = useMemo<ExploreBucket[]>(
    () =>
      BPM_BUCKET_DEFS.map((b) => ({
        id: b.id,
        kind: b.kind,
        label: t(b.labelKey),
        subtitle: t(b.subtitleKey),
        gradient: b.gradient,
        minBpm: b.minBpm,
        maxBpm: b.maxBpm,
      })),
    [t]
  );

  const camelotBuckets = useMemo<ExploreBucket[]>(
    () =>
      CAMELOT_BUCKET_DEFS.map((b) => ({
        id: b.id,
        kind: b.kind,
        label: t(b.labelKey),
        subtitle: t(b.subtitleKey),
        gradient: b.gradient,
        minWheel: b.minWheel,
        maxWheel: b.maxWheel,
      })),
    [t]
  );

  // Géneros descubiertos en los metadatos de la biblioteca
  const genreBuckets = useMemo<ExploreBucket[]>(() => {
    const counts = new Map<string, { label: string; count: number }>();
    for (const track of tracks) {
      const raw = track.genre?.trim();
      if (!raw) continue;
      const key = raw.toLowerCase();
      const prev = counts.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        counts.set(key, { label: raw, count: 1 });
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1].count - a[1].count || a[1].label.localeCompare(b[1].label, locale))
      .slice(0, 12)
      .map(([genreKey, info], idx) => ({
        id: `genre-${genreKey}`,
        kind: 'genre' as const,
        label: info.label,
        subtitle: t('library.search.genreSubtitle', {
          count: info.count,
          unit: info.count === 1 ? t('common.song') : t('common.songs'),
        }),
        gradient: GENRE_GRADIENTS[idx % GENRE_GRADIENTS.length],
        genreKey,
      }));
  }, [locale, t, tracks]);

  const allBuckets = useMemo(
    () => [...bpmBuckets, ...camelotBuckets, ...genreBuckets],
    [bpmBuckets, camelotBuckets, genreBuckets]
  );

  const selectedBucket = useMemo(
    () => allBuckets.find((b) => b.id === selectedBucketId) ?? null,
    [allBuckets, selectedBucketId]
  );

  const bucketTracks = useMemo(() => {
    if (!selectedBucket) return [];
    return getBucketTracks(selectedBucket, tracks, analysesById);
  }, [selectedBucket, tracks, analysesById]);

  const bucketTrackIds = useMemo(() => bucketTracks.map((t) => t.id), [bucketTracks]);

  // Conteo de buckets BPM y Camelot en una sola pasada memoizada
  const exploreBucketCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (trimmedQuery !== '' || selectedBucketId !== null) return counts;
    for (const bucket of bpmBuckets) counts.set(bucket.id, 0);
    for (const bucket of camelotBuckets) counts.set(bucket.id, 0);
    for (const track of tracks) {
      const analysis = analysesById.get(track.id);
      const bpm = analysis?.bpm;
      if (typeof bpm === 'number' && Number.isFinite(bpm) && bpm > 0) {
        for (const b of bpmBuckets) {
          if (b.kind !== 'bpm') continue;
          if (
            (b.minBpm === undefined || bpm >= b.minBpm) &&
            (b.maxBpm === undefined || bpm <= b.maxBpm)
          ) {
            counts.set(b.id, (counts.get(b.id) ?? 0) + 1);
            break;
          }
        }
      }
      const wheel = parseCamelotWheelNumber(analysis?.camelotCode);
      if (wheel !== null) {
        for (const b of camelotBuckets) {
          if (b.kind !== 'camelot') continue;
          if (wheel >= b.minWheel && wheel <= b.maxWheel) {
            counts.set(b.id, (counts.get(b.id) ?? 0) + 1);
            break;
          }
        }
      }
    }
    return counts;
  }, [analysesById, bpmBuckets, camelotBuckets, selectedBucketId, tracks, trimmedQuery]);

  // Coincidencias para búsqueda textual
  const matchingTracks = useMemo(() => {
    if (!normalizedQuery) return [];
    return tracks.filter((t) => {
      const analysis = analysesById.get(t.id);
      return (
        t.title.toLowerCase().includes(normalizedQuery) ||
        t.artist.toLowerCase().includes(normalizedQuery) ||
        t.album.toLowerCase().includes(normalizedQuery) ||
        formatArtistDisplay(t.artist, language).toLowerCase().includes(normalizedQuery) ||
        formatAlbumDisplay(t.album, language).toLowerCase().includes(normalizedQuery) ||
        (t.genre?.toLowerCase().includes(normalizedQuery) ?? false) ||
        t.format.toLowerCase().includes(normalizedQuery) ||
        (analysis?.camelotCode?.toLowerCase().includes(normalizedQuery) ?? false) ||
        (analysis?.keyName?.toLowerCase().includes(normalizedQuery) ?? false)
      );
    });
  }, [analysesById, language, normalizedQuery, tracks]);

  const matchingTrackIds = useMemo(() => matchingTracks.map((t) => t.id), [matchingTracks]);

  const matchingArtists = useMemo(() => {
    if (!normalizedQuery) return [];
    return artistsSummary.filter(
      (a) =>
        a.name.toLowerCase().includes(normalizedQuery) ||
        formatArtistDisplay(a.name, language).toLowerCase().includes(normalizedQuery)
    );
  }, [artistsSummary, language, normalizedQuery]);

  const matchingAlbums = useMemo(() => {
    if (!normalizedQuery) return [];
    return albumsSummary.filter(
      (a) =>
        a.album.toLowerCase().includes(normalizedQuery) ||
        a.artist.toLowerCase().includes(normalizedQuery) ||
        formatAlbumDisplay(a.album, language).toLowerCase().includes(normalizedQuery) ||
        formatArtistDisplay(a.artist, language).toLowerCase().includes(normalizedQuery)
    );
  }, [albumsSummary, language, normalizedQuery]);

  const matchingPlaylists = useMemo(() => {
    if (!normalizedQuery) return [];
    return playlists.filter(
      (pl) =>
        pl.name.toLowerCase().includes(normalizedQuery) ||
        (pl.description?.toLowerCase().includes(normalizedQuery) ?? false)
    );
  }, [normalizedQuery, playlists]);

  const topResult = useMemo<TopResult | null>(() => {
    if (!normalizedQuery) return null;
    const candidates: TopResult[] = [];

    if (matchingArtists.length > 0) {
      const best = [...matchingArtists].sort(
        (a, b) => scoreTextMatch(b.name, normalizedQuery) - scoreTextMatch(a.name, normalizedQuery)
      )[0];
      candidates.push({
        kind: 'artist',
        score: scoreTextMatch(best.name, normalizedQuery) + 6,
        artist: best,
      });
    }
    if (matchingAlbums.length > 0) {
      const best = [...matchingAlbums].sort(
        (a, b) => scoreTextMatch(b.album, normalizedQuery) - scoreTextMatch(a.album, normalizedQuery)
      )[0];
      candidates.push({
        kind: 'album',
        score: scoreTextMatch(best.album, normalizedQuery) + 4,
        album: best,
      });
    }
    if (matchingPlaylists.length > 0) {
      const best = [...matchingPlaylists].sort(
        (a, b) => scoreTextMatch(b.name, normalizedQuery) - scoreTextMatch(a.name, normalizedQuery)
      )[0];
      candidates.push({
        kind: 'playlist',
        score: scoreTextMatch(best.name, normalizedQuery) + 3,
        playlist: best,
      });
    }
    if (matchingTracks.length > 0) {
      const best = [...matchingTracks].sort(
        (a, b) => scoreTextMatch(b.title, normalizedQuery) - scoreTextMatch(a.title, normalizedQuery)
      )[0];
      candidates.push({
        kind: 'track',
        score: scoreTextMatch(best.title, normalizedQuery) + 2,
        track: best,
      });
    }

    candidates.sort((a, b) => b.score - a.score);
    return candidates[0] ?? null;
  }, [matchingAlbums, matchingArtists, matchingPlaylists, matchingTracks, normalizedQuery]);

  const playContextIds = (orderedIds: string[], playlistId?: string) => {
    const firstAvailable = orderedIds.find((id) => availableTrackIds.has(id));
    if (firstAvailable) {
      void playTrackFromList(firstAvailable, orderedIds, playlistId);
    }
  };

  const playArtist = (artistName: string) => {
    const isUnknown = isUnknownArtistLabel(artistName);
    const target = artistName.toLowerCase();
    const artistTracks = tracks.filter((t) =>
      isUnknown ? isUnknownArtistLabel(t.artist) : t.artist.trim().toLowerCase() === target
    );
    playContextIds(artistTracks.map((t) => t.id));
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

  const renderTrackItemRow = (track: TrackRecord, orderedContextIds: string[]) => {
    const coverUrl = coverUrls.get(track.id);
    const isAvailable = availableTrackIds.has(track.id);
    const isCurrent = engineState.currentTrackId === track.id;
    const isPlayingThis = isCurrent && engineState.status === 'playing';
    const isLiked = likedTrackIds.has(track.id);
    const analysis = analysesById.get(track.id);
    const displayArtist = formatArtistDisplay(track.artist, language);

    return (
      <div
        key={track.id}
        onDoubleClick={() => {
          if (!isAvailable) return;
          if (isCurrent) {
            void togglePlayPause();
          } else {
            void playTrackFromList(track.id, orderedContextIds);
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const menuWidth = 224;
          const menuMaxHeight = 320;
          const x = Math.max(12, Math.min(e.clientX, window.innerWidth - menuWidth - 12));
          const y = Math.max(12, Math.min(e.clientY, window.innerHeight - menuMaxHeight - 12));
          setOpenMenu({ track, x, y });
        }}
        className={`group relative flex items-center gap-3 rounded-md px-2.5 py-2 transition ${
          isCurrent ? 'bg-white/[0.08]' : 'hover:bg-white/[0.07]'
        } ${!isAvailable ? 'opacity-50' : ''}`}
      >
        {/* Portada + boton Play en hover / ecualizador */}
        <button
          type="button"
          disabled={!isAvailable}
          onClick={() => {
            if (!isAvailable) return;
            if (isCurrent) {
              void togglePlayPause();
            } else {
              void playTrackFromList(track.id, orderedContextIds);
            }
          }}
          aria-label={
            isPlayingThis
              ? t('library.common.pauseItem', { name: track.title })
              : t('library.common.playItem', { name: track.title })
          }
          className="relative h-10 w-10 shrink-0 overflow-hidden rounded bg-[#242424] text-zinc-400"
        >
          {coverUrl ? (
            <img
              src={coverUrl}
              alt={track.title}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          ) : (
            <span className="flex h-full w-full items-center justify-center">
              <Music className="h-4 w-4" aria-hidden="true" />
            </span>
          )}
          <span
            className={`absolute inset-0 flex items-center justify-center bg-black/60 text-white transition ${
              isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            {isPlayingThis ? (
              <>
                <span className="eq-bars group-hover:hidden" aria-hidden="true">
                  <span className="eq-bar eq-bar-1" />
                  <span className="eq-bar eq-bar-2" />
                  <span className="eq-bar eq-bar-3" />
                  <span className="eq-bar eq-bar-4" />
                </span>
                <Pause className="hidden h-4 w-4 fill-current group-hover:block" />
              </>
            ) : (
              <Play className="ml-0.5 h-4 w-4 fill-current" />
            )}
          </span>
        </button>

        {/* Título + artista clicable */}
        <div className="min-w-0 flex-1">
          <p
            className={`truncate text-sm font-medium ${
              isCurrent ? 'text-[#1ed760]' : 'text-white'
            }`}
          >
            {track.title}
          </p>
          <div className="flex items-center gap-1.5 text-xs text-zinc-400">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                navigateToArtist(track.artist);
              }}
              className="truncate hover:text-white hover:underline"
            >
              {displayArtist}
            </button>
            {analysis?.bpm ? (
              <span className="hidden shrink-0 text-[10px] text-zinc-500 sm:inline">
                · {Math.round(analysis.bpm)} BPM
              </span>
            ) : null}
            {analysis?.camelotCode ? (
              <span
                className={`hidden shrink-0 rounded border px-1 py-0.2 text-[10px] font-semibold sm:inline-block ${getCamelotBadgeClass(
                  analysis.camelotCode
                )}`}
              >
                {analysis.camelotCode}
              </span>
            ) : null}
          </div>
        </div>

        {/* Acciones: Like + menu rapido + duracion */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleLikeTrack(track.id);
            }}
            title={
              isLiked ? t('library.search.likeRemoveTitle') : t('library.search.likeSaveTitle')
            }
            aria-label={
              isLiked
                ? t('library.search.likeRemoveAria', { title: track.title })
                : t('library.search.likeAddAria', { title: track.title })
            }
            className={`rounded-full p-1.5 transition ${
              isLiked
                ? 'text-[#1ed760] opacity-100 hover:scale-105'
                : 'text-zinc-400 opacity-0 hover:text-white group-hover:opacity-100'
            }`}
          >
            <Heart className={`h-4 w-4 ${isLiked ? 'fill-current' : ''}`} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (openMenu?.track.id === track.id) {
                setOpenMenu(null);
                return;
              }
              const rect = e.currentTarget.getBoundingClientRect();
              const menuWidth = 224;
              const menuMaxHeight = 320;
              const x = Math.max(
                12,
                Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 12)
              );
              const openUpward = rect.bottom + menuMaxHeight > window.innerHeight - 12;
              const y = openUpward
                ? Math.max(12, rect.top - Math.min(menuMaxHeight, rect.top - 12))
                : Math.min(rect.bottom + 6, window.innerHeight - menuMaxHeight - 12);
              setOpenMenu({ track, x, y });
            }}
            title={t('library.search.moreActionsTitle')}
            aria-label={t('library.search.optionsForAria', { title: track.title })}
            className="rounded-full p-1.5 text-zinc-400 opacity-0 transition hover:bg-white/10 hover:text-white group-hover:opacity-100 focus:opacity-100"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>

          <span className="w-10 text-right text-xs tabular-nums text-zinc-400">
            {formatTime(track.duration)}
          </span>
        </div>
      </div>
    );
  };

  const renderArtistCard = (artist: ArtistSummary, compactWidth = true) => {
    const coverUrl = artist.coverTrackId ? coverUrls.get(artist.coverTrackId) : undefined;
    const displayArtist = formatArtistDisplay(artist.name, language);
    return (
      <div
        key={artist.name.toLowerCase()}
        role="button"
        tabIndex={0}
        onClick={() => {
          setSortField('album');
          setSortDirection('asc');
          navigateToArtist(artist.name);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setSortField('album');
            setSortDirection('asc');
            navigateToArtist(artist.name);
          }
        }}
        className={`group relative flex cursor-pointer flex-col rounded-lg bg-[#181818]/75 p-3 text-left transition hover:bg-[#282828] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760] ${
          compactWidth ? 'w-44 shrink-0' : ''
        }`}
      >
        <div className="relative mb-3 aspect-square w-full">
          <div className="h-full w-full overflow-hidden rounded-full bg-[#242424] shadow-lg">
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
        <p className="line-clamp-2 text-sm font-bold leading-snug text-white">{displayArtist}</p>
        <p className="mt-1 truncate text-xs text-zinc-400">
          {t('library.home.artistMeta', {
            count: artist.trackCount,
            unit: artist.trackCount === 1 ? t('common.song') : t('common.songs'),
          })}
        </p>
      </div>
    );
  };

  const renderAlbumCard = (album: AlbumSummary, compactWidth = true) => {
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
        className={`group relative flex cursor-pointer flex-col rounded-lg bg-[#181818]/75 p-3 text-left transition hover:bg-[#282828] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760] ${
          compactWidth ? 'w-44 shrink-0' : ''
        }`}
      >
        <div className="relative mb-3 aspect-square w-full">
          <div className="h-full w-full overflow-hidden rounded-md bg-[#242424] shadow-lg">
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
        <p className="line-clamp-2 text-sm font-bold leading-snug text-white">{displayAlbum}</p>
        <p className="mt-1 line-clamp-1 text-xs text-zinc-400">{displayArtist}</p>
      </div>
    );
  };

  const renderPlaylistCard = (pl: Playlist, compactWidth = true) => {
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
        className={`group relative flex cursor-pointer flex-col rounded-lg bg-[#181818]/75 p-3 text-left transition hover:bg-[#282828] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760] ${
          compactWidth ? 'w-44 shrink-0' : ''
        }`}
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
        <p className="line-clamp-2 text-sm font-bold leading-snug text-white">{pl.name}</p>
        <p className="mt-1 truncate text-xs text-zinc-400">
          {t('library.common.playlistLabel')} · {pl.trackIds.length}{' '}
          {pl.trackIds.length === 1 ? t('common.song') : t('common.songs')}
        </p>
      </div>
    );
  };

  const renderTopResultCard = () => {
    if (!topResult) return null;

    if (topResult.kind === 'artist') {
      const { artist } = topResult;
      const coverUrl = artist.coverTrackId ? coverUrls.get(artist.coverTrackId) : undefined;
      const displayArtist = formatArtistDisplay(artist.name, language);
      return (
        <div
          role="button"
          tabIndex={0}
          onClick={() => navigateToArtist(artist.name)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              navigateToArtist(artist.name);
            }
          }}
          className="group relative flex cursor-pointer flex-col justify-between rounded-xl bg-[#181818] p-5 transition hover:bg-[#282828] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]"
        >
          <div className="mb-4 h-24 w-24 overflow-hidden rounded-full bg-[#242424] shadow-xl">
            {coverUrl ? (
              <img src={coverUrl} alt={displayArtist} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-zinc-500">
                <Mic2 className="h-10 w-10" />
              </div>
            )}
          </div>
          <div>
            <p className="line-clamp-2 text-2xl font-black tracking-tight text-white">
              {displayArtist}
            </p>
            <p className="mt-2 inline-flex items-center gap-2 text-xs text-zinc-300">
              <span className="rounded-full bg-black/50 px-2.5 py-0.5 font-semibold text-white">
                {t('library.common.artistLabel')}
              </span>
              <span>
                {artist.trackCount}{' '}
                {artist.trackCount === 1 ? t('common.song') : t('common.songs')}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              playArtist(artist.name);
            }}
            title={t('library.common.playItem', { name: displayArtist })}
            aria-label={t('library.common.playItem', { name: displayArtist })}
            className="absolute right-5 bottom-5 flex h-12 w-12 translate-y-2 items-center justify-center rounded-full bg-[#1ed760] text-black opacity-0 shadow-2xl transition-all duration-200 hover:scale-105 hover:bg-[#1fdf64] group-hover:translate-y-0 group-hover:opacity-100"
          >
            <Play className="ml-0.5 h-5 w-5 fill-current" />
          </button>
        </div>
      );
    }

    if (topResult.kind === 'album') {
      const { album } = topResult;
      const coverUrl = album.coverTrackId ? coverUrls.get(album.coverTrackId) : undefined;
      const displayAlbum = formatAlbumDisplay(album.album, language);
      const displayArtist = formatArtistDisplay(album.artist, language);
      return (
        <div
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
          className="group relative flex cursor-pointer flex-col justify-between rounded-xl bg-[#181818] p-5 transition hover:bg-[#282828] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]"
        >
          <div className="mb-4 h-24 w-24 overflow-hidden rounded-md bg-[#242424] shadow-xl">
            {coverUrl ? (
              <img src={coverUrl} alt={displayAlbum} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-zinc-500">
                <Disc className="h-10 w-10" />
              </div>
            )}
          </div>
          <div>
            <p className="line-clamp-2 text-2xl font-black tracking-tight text-white">
              {displayAlbum}
            </p>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-zinc-300">
              <span className="rounded-full bg-black/50 px-2.5 py-0.5 font-semibold text-white">
                {t('library.common.albumLabel')}
              </span>
              <span className="truncate">{displayArtist}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              playAlbum(album.key);
            }}
            title={t('library.common.playItem', { name: displayAlbum })}
            aria-label={t('library.common.playItem', { name: displayAlbum })}
            className="absolute right-5 bottom-5 flex h-12 w-12 translate-y-2 items-center justify-center rounded-full bg-[#1ed760] text-black opacity-0 shadow-2xl transition-all duration-200 hover:scale-105 hover:bg-[#1fdf64] group-hover:translate-y-0 group-hover:opacity-100"
          >
            <Play className="ml-0.5 h-5 w-5 fill-current" />
          </button>
        </div>
      );
    }

    if (topResult.kind === 'playlist') {
      const { playlist } = topResult;
      return (
        <div
          role="button"
          tabIndex={0}
          onClick={() => setActiveView({ kind: 'playlist', playlistId: playlist.id })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setActiveView({ kind: 'playlist', playlistId: playlist.id });
            }
          }}
          className="group relative flex cursor-pointer flex-col justify-between rounded-xl bg-[#181818] p-5 transition hover:bg-[#282828] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]"
        >
          <div className="mb-4 w-24 shadow-xl">
            <PlaylistCover
              trackIds={playlist.trackIds}
              coverUrls={coverUrls}
              customCoverUrl={playlist.coverImageDataUrl}
              sizeClass="h-24 w-24"
              roundedClass="rounded-md"
              iconSizeClass="h-10 w-10"
            />
          </div>
          <div>
            <p className="line-clamp-2 text-2xl font-black tracking-tight text-white">
              {playlist.name}
            </p>
            <p className="mt-2 inline-flex items-center gap-2 text-xs text-zinc-300">
              <span className="rounded-full bg-black/50 px-2.5 py-0.5 font-semibold text-white">
                {t('library.common.playlistLabel')}
              </span>
              <span>
                {playlist.trackIds.length}{' '}
                {playlist.trackIds.length === 1 ? t('common.song') : t('common.songs')}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const validIds = playlist.trackIds.filter((id) => tracksById.has(id));
              playContextIds(validIds, playlist.id);
            }}
            title={t('library.common.playItem', { name: playlist.name })}
            aria-label={t('library.common.playItem', { name: playlist.name })}
            className="absolute right-5 bottom-5 flex h-12 w-12 translate-y-2 items-center justify-center rounded-full bg-[#1ed760] text-black opacity-0 shadow-2xl transition-all duration-200 hover:scale-105 hover:bg-[#1fdf64] group-hover:translate-y-0 group-hover:opacity-100"
          >
            <Play className="ml-0.5 h-5 w-5 fill-current" />
          </button>
        </div>
      );
    }

    const { track } = topResult;
    const coverUrl = coverUrls.get(track.id);
    const orderedIds = matchingTrackIds;
    const isAvailable = availableTrackIds.has(track.id);
    const displayArtist = formatArtistDisplay(track.artist, language);

    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => {
          if (isAvailable) {
            void playTrackFromList(track.id, orderedIds);
          }
        }}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && isAvailable) {
            e.preventDefault();
            void playTrackFromList(track.id, orderedIds);
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const menuWidth = 224;
          const menuMaxHeight = 320;
          const x = Math.max(12, Math.min(e.clientX, window.innerWidth - menuWidth - 12));
          const y = Math.max(12, Math.min(e.clientY, window.innerHeight - menuMaxHeight - 12));
          setOpenMenu({ track, x, y });
        }}
        className="group relative flex cursor-pointer flex-col justify-between rounded-xl bg-[#181818] p-5 transition hover:bg-[#282828] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]"
      >
        <div className="mb-4 h-24 w-24 overflow-hidden rounded-md bg-[#242424] shadow-xl">
          {coverUrl ? (
            <img
              src={coverUrl}
              alt={track.title}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-zinc-500">
              <Music className="h-10 w-10" />
            </div>
          )}
        </div>
        <div>
          <p className="line-clamp-2 text-2xl font-black tracking-tight text-white">
            {track.title}
          </p>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-zinc-300">
            <span className="rounded-full bg-black/50 px-2.5 py-0.5 font-semibold text-white">
              {t('library.common.songLabel')}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                navigateToArtist(track.artist);
              }}
              className="truncate hover:text-white hover:underline"
            >
              {displayArtist}
            </button>
          </p>
        </div>
        {isAvailable && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void playTrackFromList(track.id, orderedIds);
            }}
            title={t('library.common.playItem', { name: track.title })}
            aria-label={t('library.common.playItem', { name: track.title })}
            className="absolute right-5 bottom-5 flex h-12 w-12 translate-y-2 items-center justify-center rounded-full bg-[#1ed760] text-black opacity-0 shadow-2xl transition-all duration-200 hover:scale-105 hover:bg-[#1fdf64] group-hover:translate-y-0 group-hover:opacity-100"
          >
            <Play className="ml-0.5 h-5 w-5 fill-current" />
          </button>
        )}
      </div>
    );
  };

  const hasAnyResults =
    matchingTracks.length > 0 ||
    matchingArtists.length > 0 ||
    matchingAlbums.length > 0 ||
    matchingPlaylists.length > 0;

  return (
    <main className="relative flex-1 min-w-0 overflow-y-auto rounded-lg bg-[#121212] px-6 pt-5 pb-10">
      {/* Estado 1: Buscador vacío -> Explorar tu biblioteca o filtro de categoría */}
      {trimmedQuery === '' ? (
        selectedBucket ? (
          <div>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedBucketId(null)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#232323] px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:bg-[#2e2e2e] hover:text-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('library.search.exploreBack')}
                </button>
                <div>
                  <h1 className="text-2xl font-black tracking-tight text-white">
                    {selectedBucket.label}
                  </h1>
                  <p className="text-xs text-zinc-400">
                    {selectedBucket.subtitle} · {bucketTracks.length}{' '}
                    {bucketTracks.length === 1 ? t('common.song') : t('common.songs')}
                  </p>
                </div>
              </div>

              {bucketTracks.length > 0 && (
                <button
                  type="button"
                  onClick={() => playContextIds(bucketTrackIds)}
                  className="inline-flex items-center gap-2 rounded-full bg-[#1ed760] px-5 py-2 text-xs font-bold text-black shadow-lg transition hover:scale-[1.02] hover:bg-[#1fdf64]"
                >
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  {t('library.search.playSelection')}
                </button>
              )}
            </div>

            {bucketTracks.length === 0 ? (
              <div className="rounded-xl border border-zinc-800/80 bg-[#181818] p-8 text-center">
                <p className="text-sm font-semibold text-zinc-200">
                  {t('library.search.noBucketTracks', { label: selectedBucket.label })}
                </p>
                <p className="mt-1.5 text-xs text-zinc-400">
                  {t('library.search.noBucketHint')}
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                {bucketTracks.map((track) => renderTrackItemRow(track, bucketTrackIds))}
              </div>
            )}
          </div>
        ) : (
          <div>
            <div className="mb-6">
              <h1 className="flex items-center gap-2 text-2xl font-black tracking-tight text-white">
                <Compass className="h-6 w-6 text-[#1ed760]" aria-hidden="true" />
                {t('library.search.browseTitle')}
              </h1>
              <p className="mt-1 text-xs text-zinc-400">
                {t('library.search.browseSubtitle')}
              </p>
            </div>

            {tracks.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-zinc-800/80 bg-[#181818]/70 p-10 text-center">
                <Search className="mb-3 h-9 w-9 text-zinc-500" aria-hidden="true" />
                <p className="text-sm font-semibold text-white">
                  {t('library.search.emptyLibraryTitle')}
                </p>
                <p className="mt-1 max-w-md text-xs text-zinc-400">
                  {t('library.search.emptyLibrarySubtitle')}
                </p>
                <button
                  type="button"
                  onClick={() => setActiveView({ kind: 'home' })}
                  className="mt-4 rounded-full bg-[#1ed760] px-5 py-2 text-xs font-bold text-black transition hover:bg-[#1fdf64]"
                >
                  {t('library.search.goToHome')}
                </button>
              </div>
            ) : (
              <div className="space-y-8">
                {/* Rangos de BPM */}
                <section>
                  <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-white">
                    <Activity className="h-4 w-4 text-[#1ed760]" aria-hidden="true" />
                    {t('library.search.browseByBpm')}
                  </h2>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {bpmBuckets.map((bucket) => {
                      const count = exploreBucketCounts.get(bucket.id) ?? 0;
                      return (
                        <button
                          key={bucket.id}
                          type="button"
                          onClick={() => setSelectedBucketId(bucket.id)}
                          className={`group relative flex h-28 flex-col justify-between overflow-hidden rounded-xl bg-gradient-to-br ${bucket.gradient} p-4 text-left shadow-lg transition hover:scale-[1.02]`}
                        >
                          <div>
                            <p className="line-clamp-2 text-base font-extrabold leading-tight text-white">
                              {bucket.label}
                            </p>
                            <p className="mt-1 line-clamp-1 text-[11px] text-white/80">
                              {bucket.subtitle}
                            </p>
                          </div>
                          <span className="text-[11px] font-semibold text-white/90">
                            {count} {count === 1 ? t('common.song') : t('common.songs')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Grupos Camelot */}
                <section>
                  <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-white">
                    <Sliders className="h-4 w-4 text-[#1ed760]" aria-hidden="true" />
                    {t('library.search.browseByCamelot')}
                  </h2>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {camelotBuckets.map((bucket) => {
                      const count = exploreBucketCounts.get(bucket.id) ?? 0;
                      return (
                        <button
                          key={bucket.id}
                          type="button"
                          onClick={() => setSelectedBucketId(bucket.id)}
                          className={`group relative flex h-26 flex-col justify-between overflow-hidden rounded-xl bg-gradient-to-br ${bucket.gradient} p-4 text-left shadow-lg transition hover:scale-[1.02]`}
                        >
                          <div>
                            <p className="line-clamp-1 text-base font-extrabold text-white">
                              {bucket.label}
                            </p>
                            <p className="mt-1 line-clamp-1 text-[11px] text-white/80">
                              {bucket.subtitle}
                            </p>
                          </div>
                          <span className="text-[11px] font-semibold text-white/90">
                            {count} {count === 1 ? t('common.song') : t('common.songs')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Géneros encontrados en la biblioteca */}
                {genreBuckets.length > 0 && (
                  <section>
                    <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-white">
                      <Sparkles className="h-4 w-4 text-[#1ed760]" aria-hidden="true" />
                      {t('library.search.genresInLibrary')}
                    </h2>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                      {genreBuckets.map((bucket) => (
                        <button
                          key={bucket.id}
                          type="button"
                          onClick={() => setSelectedBucketId(bucket.id)}
                          className={`flex h-24 flex-col justify-between overflow-hidden rounded-xl bg-gradient-to-br ${bucket.gradient} p-4 text-left shadow-lg transition hover:scale-[1.02]`}
                        >
                          <p className="line-clamp-2 text-sm font-extrabold text-white">
                            {bucket.label}
                          </p>
                          <span className="text-[11px] font-medium text-white/85">
                            {bucket.subtitle}
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>
        )
      ) : (
        /* Estado 2: Resultados de búsqueda */
        <div>
          {/* Píldoras de filtro */}
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: t('library.search.tabAll') },
                  { id: 'tracks', label: t('library.search.tabSongs') },
                  { id: 'artists', label: t('library.search.tabArtists') },
                  { id: 'albums', label: t('library.search.tabAlbums') },
                  { id: 'playlists', label: t('library.search.tabPlaylists') },
                ] as const
              ).map((tab) => {
                const active = filterTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterTab(tab.id)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'bg-white text-black'
                        : 'bg-[#232323] text-zinc-200 hover:bg-[#2e2e2e]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="inline-flex items-center gap-1 rounded-full bg-[#1f1f1f] px-3 py-1 text-xs text-zinc-300 transition hover:bg-[#2a2a2a] hover:text-white"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              {t('library.search.clearQuery', { query: trimmedQuery })}
            </button>
          </div>

          {!hasAnyResults ? (
            <div className="flex flex-col items-center justify-center rounded-xl bg-[#181818]/60 py-16 text-center">
              <Search className="mb-3 h-10 w-10 text-zinc-500" aria-hidden="true" />
              <h2 className="text-base font-bold text-white">
                {t('library.search.noResultsTitle', { query: trimmedQuery })}
              </h2>
              <p className="mt-1.5 max-w-md text-xs text-zinc-400">
                {t('library.search.noResultsSubtitle')}
              </p>
            </div>
          ) : (
            <div className="space-y-8">
              {/* Bloque superior en Todo: Resultado principal + Top 4 Canciones */}
              {filterTab === 'all' && (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                  {topResult && (
                    <section className="lg:col-span-5">
                      <h2 className="mb-3 text-xl font-bold tracking-tight text-white">
                        {t('library.search.topResult')}
                      </h2>
                      {renderTopResultCard()}
                    </section>
                  )}

                  {matchingTracks.length > 0 && (
                    <section className={topResult ? 'lg:col-span-7' : 'lg:col-span-12'}>
                      <div className="mb-3 flex items-center justify-between">
                        <h2 className="text-xl font-bold tracking-tight text-white">
                          {t('library.search.songsHeading')}
                        </h2>
                        {matchingTracks.length > 4 && (
                          <button
                            type="button"
                            onClick={() => setFilterTab('tracks')}
                            className="text-xs font-bold text-zinc-400 hover:text-white hover:underline"
                          >
                            {t('library.search.seeAllCount', { count: matchingTracks.length })}
                          </button>
                        )}
                      </div>
                      <div className="space-y-0.5">
                        {matchingTracks
                          .slice(0, 4)
                          .map((track) => renderTrackItemRow(track, matchingTrackIds))}
                      </div>
                    </section>
                  )}
                </div>
              )}

              {/* Lista completa cuando la píldora activa es Canciones */}
              {filterTab === 'tracks' && (
                <section>
                  <h2 className="mb-3 text-xl font-bold tracking-tight text-white">
                    {t('library.search.songsCountHeading', { count: matchingTracks.length })}
                  </h2>
                  {matchingTracks.length === 0 ? (
                    <p className="text-sm text-zinc-400">{t('library.search.noMatchingSongs')}</p>
                  ) : (
                    <div className="space-y-0.5">
                      {matchingTracks.map((track) => renderTrackItemRow(track, matchingTrackIds))}
                    </div>
                  )}
                </section>
              )}

              {/* Artistas */}
              {(filterTab === 'all' || filterTab === 'artists') &&
                (filterTab === 'artists' || matchingArtists.length > 0) &&
                (filterTab === 'artists' ? (
                  <section>
                    <h2 className="mb-3 text-xl font-bold tracking-tight text-white">
                      {t('library.search.artistsCountHeading', { count: matchingArtists.length })}
                    </h2>
                    {matchingArtists.length === 0 ? (
                      <p className="text-sm text-zinc-400">
                        {t('library.search.noMatchingArtists')}
                      </p>
                    ) : (
                      <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3">
                        {matchingArtists.map((artist) => renderArtistCard(artist, false))}
                      </div>
                    )}
                  </section>
                ) : (
                  <SearchCarousel
                    title={t('library.home.artists')}
                    scrollLeftAria={t('library.search.scrollLeftAria', {
                      title: t('library.home.artists'),
                    })}
                    scrollRightAria={t('library.search.scrollRightAria', {
                      title: t('library.home.artists'),
                    })}
                    itemCount={matchingArtists.length}
                  >
                    {matchingArtists.map((artist) => renderArtistCard(artist, true))}
                  </SearchCarousel>
                ))}

              {/* Álbumes */}
              {(filterTab === 'all' || filterTab === 'albums') &&
                (filterTab === 'albums' || matchingAlbums.length > 0) &&
                (filterTab === 'albums' ? (
                  <section>
                    <h2 className="mb-3 text-xl font-bold tracking-tight text-white">
                      {t('library.search.albumsCountHeading', { count: matchingAlbums.length })}
                    </h2>
                    {matchingAlbums.length === 0 ? (
                      <p className="text-sm text-zinc-400">
                        {t('library.search.noMatchingAlbums')}
                      </p>
                    ) : (
                      <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3">
                        {matchingAlbums.map((album) => renderAlbumCard(album, false))}
                      </div>
                    )}
                  </section>
                ) : (
                  <SearchCarousel
                    title={t('library.home.filterAlbums')}
                    scrollLeftAria={t('library.search.scrollLeftAria', {
                      title: t('library.home.filterAlbums'),
                    })}
                    scrollRightAria={t('library.search.scrollRightAria', {
                      title: t('library.home.filterAlbums'),
                    })}
                    itemCount={matchingAlbums.length}
                  >
                    {matchingAlbums.map((album) => renderAlbumCard(album, true))}
                  </SearchCarousel>
                ))}

              {/* Playlists */}
              {(filterTab === 'all' || filterTab === 'playlists') &&
                (filterTab === 'playlists' || matchingPlaylists.length > 0) &&
                (filterTab === 'playlists' ? (
                  <section>
                    <h2 className="mb-3 text-xl font-bold tracking-tight text-white">
                      {t('library.search.playlistsCountHeading', {
                        count: matchingPlaylists.length,
                      })}
                    </h2>
                    {matchingPlaylists.length === 0 ? (
                      <p className="text-sm text-zinc-400">
                        {t('library.sidebar.noMatchingPlaylists')}
                      </p>
                    ) : (
                      <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3">
                        {matchingPlaylists.map((pl) => renderPlaylistCard(pl, false))}
                      </div>
                    )}
                  </section>
                ) : (
                  <SearchCarousel
                    title={t('library.sidebar.filterPlaylists')}
                    scrollLeftAria={t('library.search.scrollLeftAria', {
                      title: t('library.sidebar.filterPlaylists'),
                    })}
                    scrollRightAria={t('library.search.scrollRightAria', {
                      title: t('library.sidebar.filterPlaylists'),
                    })}
                    itemCount={matchingPlaylists.length}
                  >
                    {matchingPlaylists.map((pl) => renderPlaylistCard(pl, true))}
                  </SearchCarousel>
                ))}
            </div>
          )}
        </div>
      )}

      {openMenu &&
        createPortal(
          <div
            ref={menuRef}
            style={{ left: openMenu.x, top: openMenu.y }}
            onClick={(e) => e.stopPropagation()}
            role="menu"
            aria-label={t('library.search.optionsForAria', { title: openMenu.track.title })}
            className="fixed z-50 w-56 rounded-lg border border-zinc-800 bg-[#242424] py-1.5 text-xs text-zinc-200 shadow-2xl"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                addToQueue(openMenu.track.id);
                setOpenMenu(null);
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-white/10"
            >
              <ListPlus className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
              {t('library.row.addToQueue')}
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                playNextInQueue(openMenu.track.id);
                setOpenMenu(null);
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-white/10"
            >
              <Play className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
              {t('library.row.playNext')}
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                navigateToAlbum(openMenu.track);
                setOpenMenu(null);
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-white/10"
            >
              <Disc className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
              {t('library.row.goToAlbum')}
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                navigateToArtist(openMenu.track.artist);
                setOpenMenu(null);
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-white/10"
            >
              <Mic2 className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
              {t('library.row.goToArtist')}
            </button>
            <div className="my-1 border-t border-zinc-700/80" />
            <p className="px-3 py-1 text-[10px] font-semibold tracking-wide text-zinc-400 uppercase">
              {t('library.row.addToPlaylist')}
            </p>
            <div className="max-h-36 overflow-y-auto">
              {playlists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    void addTrackToPlaylist(pl.id, openMenu.track.id);
                    setOpenMenu(null);
                  }}
                  className="block w-full truncate px-3 py-1.5 text-left hover:bg-white/10"
                >
                  {pl.name}
                </button>
              ))}
            </div>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setQuickPlaylistTrackId(openMenu.track.id);
                setOpenMenu(null);
              }}
              className="flex w-full items-center gap-2 border-t border-zinc-700/80 px-3 py-2 text-left font-semibold text-[#1ed760] hover:bg-white/10"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {t('library.search.newPlaylistEllipsis')}
            </button>
          </div>,
          document.body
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
    </main>
  );
};
