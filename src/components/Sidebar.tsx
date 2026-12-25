import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignJustify,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  Disc,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderSync,
  Heart,
  Library,
  List,
  ListMusic,
  Mic2,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { formatAlbumDisplay, formatArtistDisplay } from '../i18n';
import { usePlayer } from '../state/usePlayer';
import type { Playlist, PlaylistFolder } from '../types/music';
import { AutoPlaylistModal } from './AutoPlaylistModal';
import { PlaylistCover } from './PlaylistCover';
import { PlaylistModal } from './PlaylistModal';

type LibFilter = 'all' | 'playlists' | 'albums' | 'artists';
type LibSort = 'recent' | 'alpha';
type LibDensity = 'list' | 'compact';

interface SidebarProps {
  width: number;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

function readStoredDensity(): LibDensity {
  try {
    return localStorage.getItem('deckmix:sidebarDensity') === 'compact' ? 'compact' : 'list';
  } catch {
    return 'list';
  }
}

export const Sidebar: React.FC<SidebarProps> = React.memo(({
  width,
  collapsed = false,
  onToggleCollapse,
}) => {
  const {
    tracks,
    artistsSummary,
    albumsSummary,
    playlists,
    playlistFolders,
    coverUrls,
    activeView,
    setActiveView,
    engineState,
    likedTracksOrdered,
    pinnedPlaylistIds,
    togglePinPlaylist,
    folderName,
    folderPermission,
    reconnectSavedFolder,
    createPlaylist,
    updatePlaylistDetails,
    deletePlaylist,
    createPlaylistFolder,
    renamePlaylistFolder,
    deletePlaylistFolder,
    movePlaylistToFolder,
    language,
    locale,
    t,
  } = usePlayer();

  const collator = useMemo(
    () => new Intl.Collator(locale, { sensitivity: 'base' }),
    [locale]
  );

  const [libFilter, setLibFilter] = useState<LibFilter>('all');
  const [libSearch, setLibSearch] = useState('');
  const [libSort, setLibSort] = useState<LibSort>('recent');
  const [libDensity, setLibDensity] = useState<LibDensity>(readStoredDensity);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [autoModalOpen, setAutoModalOpen] = useState(false);
  const createMenuRef = useRef<HTMLDivElement>(null);
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('deckmix:expandedPlaylistFolders');
      if (!raw) return new Set();
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? new Set(arr.filter((x) => typeof x === 'string')) : new Set();
    } catch {
      return new Set();
    }
  });
  const [modalState, setModalState] = useState<{
    open: boolean;
    mode: 'create' | 'rename' | 'create-folder' | 'rename-folder';
    playlistId?: string;
    folderId?: string;
    initialName?: string;
    initialDescription?: string;
    initialCoverDataUrl?: string | null;
  }>({ open: false, mode: 'create' });
  const [contextMenu, setContextMenu] = useState<{
    playlistId: string;
    x: number;
    y: number;
  } | null>(null);
  const [folderContextMenu, setFolderContextMenu] = useState<{
    folderId: string;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(
        'deckmix:expandedPlaylistFolders',
        JSON.stringify(Array.from(expandedFolderIds))
      );
    } catch {
      // ignore
    }
  }, [expandedFolderIds]);

  useEffect(() => {
    if (!createMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (createMenuRef.current && !createMenuRef.current.contains(e.target as Node)) {
        setCreateMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCreateMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [createMenuOpen]);

  useEffect(() => {
    if (!folderContextMenu) return;
    const close = () => setFolderContextMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', close, true);
    };
  }, [folderContextMenu]);

  const toggleFolderExpanded = (folderId: string) => {
    setExpandedFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  useEffect(() => {
    try {
      localStorage.setItem('deckmix:sidebarDensity', libDensity);
    } catch {
      // Ignorar si el almacenamiento está restringido.
    }
  }, [libDensity]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', close, true);
    };
  }, [contextMenu]);

  const toggleFilter = (next: Exclude<LibFilter, 'all'>) => {
    setLibFilter((prev) => (prev === next ? 'all' : next));
  };

  const normalizedSearch = libSearch.trim().toLowerCase();

  const showPinnedLibrary = useMemo(() => {
    if (libFilter !== 'all' && libFilter !== 'playlists') return false;
    if (!normalizedSearch) return true;
    return (
      t('common.localLibrary').toLowerCase().includes(normalizedSearch) ||
      t('common.songs').toLowerCase().includes(normalizedSearch)
    );
  }, [libFilter, normalizedSearch, t]);

  const showLikedEntry = useMemo(() => {
    if (tracks.length === 0 && likedTracksOrdered.length === 0) return false;
    if (libFilter !== 'all' && libFilter !== 'playlists') return false;
    if (!normalizedSearch) return true;
    return (
      t('common.likedSongs').toLowerCase().includes(normalizedSearch) ||
      t('library.sidebar.likedSearchAliases').toLowerCase().includes(normalizedSearch)
    );
  }, [libFilter, likedTracksOrdered.length, normalizedSearch, t, tracks.length]);

  const filteredPlaylists = useMemo(() => {
    const list = playlists.filter((pl) =>
      normalizedSearch ? pl.name.toLowerCase().includes(normalizedSearch) : true
    );
    return [...list].sort((a, b) => {
      const aPinned = pinnedPlaylistIds.has(a.id) ? 1 : 0;
      const bPinned = pinnedPlaylistIds.has(b.id) ? 1 : 0;
      if (aPinned !== bPinned) return bPinned - aPinned;
      if (libSort === 'alpha') {
        return collator.compare(a.name, b.name);
      }
      return b.updatedAt - a.updatedAt;
    });
  }, [playlists, normalizedSearch, pinnedPlaylistIds, libSort, collator]);

  const filteredAlbums = useMemo(() => {
    if (collapsed || libFilter !== 'albums') return [];
    const list = albumsSummary.filter((item) =>
      normalizedSearch
        ? item.album.toLowerCase().includes(normalizedSearch) ||
          item.artist.toLowerCase().includes(normalizedSearch) ||
          formatAlbumDisplay(item.album, language).toLowerCase().includes(normalizedSearch) ||
          formatArtistDisplay(item.artist, language).toLowerCase().includes(normalizedSearch)
        : true
    );
    if (libSort === 'alpha') {
      return [...list].sort((a, b) =>
        collator.compare(
          formatAlbumDisplay(a.album, language),
          formatAlbumDisplay(b.album, language)
        )
      );
    }
    return list;
  }, [albumsSummary, collapsed, collator, language, libFilter, normalizedSearch, libSort]);

  const filteredArtists = useMemo(() => {
    if (collapsed || libFilter !== 'artists') return [];
    const list = artistsSummary.filter((item) =>
      normalizedSearch
        ? item.name.toLowerCase().includes(normalizedSearch) ||
          formatArtistDisplay(item.name, language).toLowerCase().includes(normalizedSearch)
        : true
    );
    if (libSort === 'alpha') {
      return [...list].sort((a, b) =>
        collator.compare(
          formatArtistDisplay(a.name, language),
          formatArtistDisplay(b.name, language)
        )
      );
    }
    return list;
  }, [artistsSummary, collapsed, collator, language, libFilter, normalizedSearch, libSort]);

  const handlePlaylistContextMenu = (e: React.MouseEvent, playlistId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setFolderContextMenu(null);
    const x = Math.min(e.clientX, Math.max(12, window.innerWidth - 230));
    const y = Math.min(e.clientY, Math.max(12, window.innerHeight - 320));
    setContextMenu({ playlistId, x, y });
  };

  const handleFolderContextMenu = (e: React.MouseEvent, folderId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu(null);
    const x = Math.min(e.clientX, Math.max(12, window.innerWidth - 220));
    const y = Math.min(e.clientY, Math.max(12, window.innerHeight - 160));
    setFolderContextMenu({ folderId, x, y });
  };

  const contextFolder = useMemo(
    () =>
      folderContextMenu
        ? playlistFolders.find((f) => f.id === folderContextMenu.folderId) ?? null
        : null,
    [folderContextMenu, playlistFolders]
  );

  const validFolderIds = useMemo(
    () => new Set(playlistFolders.map((f) => f.id)),
    [playlistFolders]
  );

  const playlistsByFolderId = useMemo(() => {
    const map = new Map<string, Playlist[]>();
    for (const pl of filteredPlaylists) {
      if (!pl.folderId) continue;
      const list = map.get(pl.folderId);
      if (list) list.push(pl);
      else map.set(pl.folderId, [pl]);
    }
    return map;
  }, [filteredPlaylists]);

  const visibleFolders = useMemo(() => {
    if (!normalizedSearch) return playlistFolders;
    return playlistFolders.filter(
      (f) =>
        f.name.toLowerCase().includes(normalizedSearch) ||
        (playlistsByFolderId.get(f.id)?.length ?? 0) > 0
    );
  }, [normalizedSearch, playlistFolders, playlistsByFolderId]);

  const rootPlaylists = useMemo(
    () => filteredPlaylists.filter((pl) => !pl.folderId || !validFolderIds.has(pl.folderId)),
    [filteredPlaylists, validFolderIds]
  );

  const contextPlaylist = useMemo(
    () => (contextMenu ? playlists.find((p) => p.id === contextMenu.playlistId) ?? null : null),
    [contextMenu, playlists]
  );

  const isPlaying = engineState.status === 'playing';
  const isCompact = libDensity === 'compact';

  return (
    <aside
      style={{ width }}
      className="flex h-full shrink-0 flex-col overflow-hidden rounded-lg bg-[#121212] transition-[width] duration-150"
    >
      {/* Encabezado: Tu biblioteca + colapsar + Crear */}
      {collapsed ? (
        <div className="flex flex-col items-center gap-2 px-2 pt-3 pb-2">
          <button
            type="button"
            onClick={onToggleCollapse}
            title={t('library.sidebar.expandTitle')}
            aria-label={t('library.sidebar.expandTitle')}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-zinc-300 transition hover:bg-[#1f1f1f] hover:text-white"
          >
            <PanelLeftOpen className="h-5 w-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setModalState({ open: true, mode: 'create', initialName: '' })}
            title={t('library.sidebar.createPlaylistAria')}
            aria-label={t('library.sidebar.createPlaylistAria')}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#1f1f1f] text-zinc-200 transition hover:bg-[#2a2a2a] hover:text-white"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-between px-4 pt-3.5 pb-2.5">
          <button
            type="button"
            onClick={onToggleCollapse}
            disabled={!onToggleCollapse}
            title={onToggleCollapse ? t('library.sidebar.collapseTitle') : t('library.sidebar.title')}
            className="group flex items-center gap-2 rounded-md py-0.5 text-zinc-200 transition hover:text-white disabled:cursor-default"
          >
            <Library className="h-5 w-5 text-zinc-300 group-hover:text-white" aria-hidden="true" />
            <h2 className="text-sm font-bold tracking-tight">{t('library.sidebar.title')}</h2>
            {onToggleCollapse && (
              <PanelLeftClose
                className="h-3.5 w-3.5 text-zinc-500 opacity-0 transition group-hover:opacity-100"
                aria-hidden="true"
              />
            )}
          </button>

          <div ref={createMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setCreateMenuOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-full bg-[#1f1f1f] px-3 py-1.5 text-xs font-semibold text-zinc-100 transition hover:bg-[#2a2a2a]"
              title={t('library.sidebar.createMenuTitle')}
              aria-haspopup="menu"
              aria-expanded={createMenuOpen}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {t('library.sidebar.create')}
            </button>

            {createMenuOpen && (
              <div
                role="menu"
                className="absolute top-10 right-0 z-40 w-52 rounded-lg border border-white/10 bg-[#242424] p-1 text-xs text-zinc-100 shadow-2xl"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setCreateMenuOpen(false);
                    setModalState({ open: true, mode: 'create', initialName: '' });
                  }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition hover:bg-white/10"
                >
                  <ListMusic className="h-4 w-4 text-[#1ed760]" aria-hidden="true" />
                  <span>{t('library.sidebar.createPlaylist')}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setCreateMenuOpen(false);
                    setModalState({ open: true, mode: 'create-folder', initialName: '' });
                  }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition hover:bg-white/10"
                >
                  <FolderPlus className="h-4 w-4 text-zinc-300" aria-hidden="true" />
                  <span>{t('library.sidebar.createFolder')}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setCreateMenuOpen(false);
                    setAutoModalOpen(true);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition hover:bg-white/10"
                >
                  <Sparkles className="h-4 w-4 text-[#1ed760]" aria-hidden="true" />
                  <span>{t('library.sidebar.autoCreate')}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Píldoras de filtro, búsqueda y densidad (solo expandido) */}
      {!collapsed && (
        <>
          <div className="flex items-center gap-1.5 px-3 pb-2.5">
            {libFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setLibFilter('all')}
                aria-label={t('library.sidebar.removeFilter')}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1f1f1f] text-zinc-300 transition hover:bg-[#2a2a2a] hover:text-white"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            {(
              [
                { id: 'playlists', label: t('library.sidebar.filterPlaylists') },
                { id: 'albums', label: t('library.sidebar.filterAlbums') },
                { id: 'artists', label: t('library.sidebar.filterArtists') },
              ] as const
            ).map((pill) => {
              const active = libFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => toggleFilter(pill.id)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                    active
                      ? 'bg-white text-black'
                      : 'bg-[#1f1f1f] text-zinc-200 hover:bg-[#2a2a2a]'
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          {folderPermission === 'prompt' && folderName && (
            <div className="px-3 pb-2">
              <button
                type="button"
                onClick={() => void reconnectSavedFolder()}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-amber-500/15 px-3 py-2 text-xs font-medium text-amber-300 transition hover:bg-amber-500/25"
              >
                <FolderSync className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {t('library.sidebar.reconnectFolder', { name: folderName })}
                </span>
              </button>
            </div>
          )}

          {/* Búsqueda interna, orden y selector de densidad Lista | Compacta */}
          <div className="flex items-center justify-between gap-1.5 px-3 pb-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md bg-[#1f1f1f]/70 px-2 py-1 focus-within:bg-[#2a2a2a]">
              <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
              <input
                type="text"
                value={libSearch}
                onChange={(e) => setLibSearch(e.target.value)}
                placeholder={t('library.sidebar.filterPlaceholder')}
                aria-label={t('library.sidebar.filterAria')}
                className="min-w-0 flex-1 bg-transparent text-xs text-zinc-100 placeholder-zinc-500 outline-none"
              />
              {libSearch && (
                <button
                  type="button"
                  onClick={() => setLibSearch('')}
                  aria-label={t('library.sidebar.clearFilter')}
                  className="text-zinc-400 hover:text-zinc-100"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setLibSort((prev) => (prev === 'recent' ? 'alpha' : 'recent'))}
              title={t('library.sidebar.changeSortTitle')}
              className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium text-zinc-400 transition hover:text-zinc-100"
            >
              <span>
                {libSort === 'recent' ? t('library.sidebar.sortRecent') : t('library.sidebar.sortAlpha')}
              </span>
              <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
            </button>

            <div
              className="flex shrink-0 items-center rounded-md bg-[#1a1a1a] p-0.5"
              role="group"
              aria-label={t('library.sidebar.densityGroupAria')}
            >
              <button
                type="button"
                onClick={() => setLibDensity('list')}
                title={t('library.sidebar.densityList')}
                aria-label={t('library.sidebar.densityList')}
                aria-pressed={libDensity === 'list'}
                className={`rounded p-1 transition ${
                  libDensity === 'list'
                    ? 'bg-[#2a2a2a] text-white'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                <List className="h-3 w-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setLibDensity('compact')}
                title={t('library.sidebar.densityCompact')}
                aria-label={t('library.sidebar.densityCompact')}
                aria-pressed={libDensity === 'compact'}
                className={`rounded p-1 transition ${
                  libDensity === 'compact'
                    ? 'bg-[#2a2a2a] text-white'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                <AlignJustify className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          </div>
        </>
      )}

      {/* Lista scrolleable */}
      <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-2">
        {(collapsed || libFilter === 'all' || libFilter === 'playlists') && (
          <>
            {showPinnedLibrary && (
              <button
                type="button"
                onClick={() => setActiveView({ kind: 'library' })}
                title={
                  collapsed
                    ? t('library.sidebar.collapsedSummary', {
                        name: t('common.localLibrary'),
                        count: tracks.length,
                        unit: tracks.length === 1 ? t('common.song') : t('common.songs'),
                      })
                    : undefined
                }
                className={`flex w-full items-center rounded-md transition ${
                  collapsed ? 'justify-center p-1.5' : isCompact ? 'gap-2.5 px-2 py-1.5 text-left' : 'gap-3 p-2 text-left'
                } ${activeView.kind === 'library' ? 'bg-[#2a2a2a]' : 'hover:bg-[#1f1f1f]'}`}
              >
                <div
                  className={`flex shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-indigo-600 via-purple-600 to-cyan-400 text-white ${
                    collapsed ? 'h-12 w-12' : isCompact ? 'h-7 w-7' : 'h-12 w-12'
                  }`}
                >
                  <Library className={isCompact && !collapsed ? 'h-3.5 w-3.5' : 'h-5 w-5'} aria-hidden="true" />
                </div>
                {!collapsed && (
                  <div className="min-w-0 flex-1">
                    <p
                      className={`truncate font-medium ${
                        isCompact ? 'text-xs' : 'text-sm'
                      } ${activeView.kind === 'library' ? 'text-[#1ed760]' : 'text-zinc-100'}`}
                    >
                      {t('common.localLibrary')}
                    </p>
                    {!isCompact && (
                      <p className="flex items-center gap-1 truncate text-xs text-zinc-400">
                        <Pin className="h-3 w-3 shrink-0 text-[#1ed760]" aria-hidden="true" />
                        <span className="truncate">
                          {t('library.sidebar.pinnedLibraryMeta', {
                            count: tracks.length,
                            unit: tracks.length === 1 ? t('common.song') : t('common.songs'),
                          })}
                        </span>
                      </p>
                    )}
                  </div>
                )}
              </button>
            )}

            {showLikedEntry && (
              <button
                type="button"
                onClick={() => setActiveView({ kind: 'liked' })}
                title={
                  collapsed
                    ? t('library.sidebar.collapsedSummary', {
                        name: t('common.likedSongs'),
                        count: likedTracksOrdered.length,
                        unit:
                          likedTracksOrdered.length === 1 ? t('common.song') : t('common.songs'),
                      })
                    : undefined
                }
                className={`flex w-full items-center rounded-md transition ${
                  collapsed ? 'justify-center p-1.5' : isCompact ? 'gap-2.5 px-2 py-1.5 text-left' : 'gap-3 p-2 text-left'
                } ${activeView.kind === 'liked' ? 'bg-[#2a2a2a]' : 'hover:bg-[#1f1f1f]'}`}
              >
                <div
                  className={`flex shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-indigo-700 via-purple-600 to-violet-400 text-white ${
                    collapsed ? 'h-12 w-12' : isCompact ? 'h-7 w-7' : 'h-12 w-12'
                  }`}
                >
                  <Heart
                    className={`${isCompact && !collapsed ? 'h-3.5 w-3.5' : 'h-5 w-5'} fill-current`}
                    aria-hidden="true"
                  />
                </div>
                {!collapsed && (
                  <div className="min-w-0 flex-1">
                    <p
                      className={`truncate font-medium ${
                        isCompact ? 'text-xs' : 'text-sm'
                      } ${activeView.kind === 'liked' ? 'text-[#1ed760]' : 'text-zinc-100'}`}
                    >
                      {t('common.likedSongs')}
                    </p>
                    {!isCompact && (
                      <p className="flex items-center gap-1 truncate text-xs text-zinc-400">
                        <Pin className="h-3 w-3 shrink-0 text-[#1ed760]" aria-hidden="true" />
                        <span className="truncate">
                          {likedTracksOrdered.length}{' '}
                          {likedTracksOrdered.length === 1 ? t('common.song') : t('common.songs')}
                        </span>
                      </p>
                    )}
                  </div>
                )}
              </button>
            )}

            {filteredPlaylists.length === 0 &&
            visibleFolders.length === 0 &&
            !showPinnedLibrary &&
            !showLikedEntry ? (
              !collapsed && (
                <p className="px-2 py-4 text-center text-xs text-zinc-500">
                  {t('library.sidebar.noMatchingPlaylists')}
                </p>
              )
            ) : (
              <>
                {/* Carpetas de playlists desplegables (solo expandido) */}
                {!collapsed &&
                  visibleFolders.map((folder: PlaylistFolder) => {
                    const children = playlistsByFolderId.get(folder.id) ?? [];
                    const isOpen = expandedFolderIds.has(folder.id) || Boolean(normalizedSearch);
                    return (
                      <div key={folder.id} className="space-y-0.5">
                        <div
                          onContextMenu={(e) => handleFolderContextMenu(e, folder.id)}
                          className="group flex items-center gap-2 rounded-md p-2 transition hover:bg-[#1f1f1f]"
                        >
                          <button
                            type="button"
                            onClick={() => toggleFolderExpanded(folder.id)}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left"
                          >
                            <div
                              className={`flex shrink-0 items-center justify-center rounded-md bg-[#26262a] text-zinc-300 ${
                                isCompact ? 'h-7 w-7' : 'h-12 w-12'
                              }`}
                            >
                              {isOpen ? (
                                <FolderOpen className={isCompact ? 'h-3.5 w-3.5' : 'h-5 w-5'} aria-hidden="true" />
                              ) : (
                                <Folder className={isCompact ? 'h-3.5 w-3.5' : 'h-5 w-5'} aria-hidden="true" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p
                                className={`truncate font-medium text-zinc-100 ${
                                  isCompact ? 'text-xs' : 'text-sm'
                                }`}
                              >
                                {folder.name}
                              </p>
                              <p className="truncate text-xs text-zinc-400">
                                {t(
                                  children.length === 1
                                    ? 'library.sidebar.folderCountOne'
                                    : 'library.sidebar.folderCountMany',
                                  { count: children.length }
                                )}
                              </p>
                            </div>
                            {isOpen ? (
                              <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
                            ) : (
                              <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
                            )}
                          </button>
                        </div>

                        {isOpen && (
                          <div className="ml-4 space-y-0.5 border-l border-zinc-800/90 pl-2">
                            {children.length === 0 ? (
                              <p className="px-2 py-1.5 text-[11px] text-zinc-500">
                                {t('library.sidebar.emptyFolderHint')}
                              </p>
                            ) : (
                              children.map((pl) => {
                                const isSelected =
                                  activeView.kind === 'playlist' && activeView.playlistId === pl.id;
                                const isPlaylistPlaying =
                                  isPlaying &&
                                  engineState.currentTrackId !== null &&
                                  pl.trackIds.includes(engineState.currentTrackId);
                                const isHighlighted = isSelected || isPlaylistPlaying;
                                const isAutoSync = Boolean(pl.autoRule?.autoSync);
                                return (
                                  <div
                                    key={pl.id}
                                    onContextMenu={(e) => handlePlaylistContextMenu(e, pl.id)}
                                    className={`group flex items-center gap-2 rounded-md transition ${
                                      isCompact ? 'px-2 py-1' : 'p-1.5'
                                    } ${isSelected ? 'bg-[#2a2a2a]' : 'hover:bg-[#1f1f1f]'}`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setActiveView({ kind: 'playlist', playlistId: pl.id })
                                      }
                                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                                    >
                                      {!isCompact && (
                                        <PlaylistCover
                                          trackIds={pl.trackIds}
                                          coverUrls={coverUrls}
                                          customCoverUrl={pl.coverImageDataUrl}
                                          sizeClass="h-9 w-9"
                                          roundedClass="rounded"
                                          iconSizeClass="h-4 w-4"
                                        />
                                      )}
                                      <div className="min-w-0 flex-1">
                                        <p
                                          className={`truncate text-xs font-medium ${
                                            isHighlighted ? 'text-[#1ed760]' : 'text-zinc-100'
                                          }`}
                                        >
                                          {pl.name}
                                        </p>
                                        <p className="truncate text-[11px] text-zinc-400">
                                          {isAutoSync ? t('library.sidebar.autoPrefix') : ''}
                                          {pl.trackIds.length}{' '}
                                          {pl.trackIds.length === 1
                                            ? t('common.song')
                                            : t('common.songs')}
                                        </p>
                                      </div>
                                    </button>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                {/* Playlists en la raíz (o todas si está colapsado) */}
                {(collapsed ? filteredPlaylists : rootPlaylists).map((pl) => {
                  const isSelected =
                    activeView.kind === 'playlist' && activeView.playlistId === pl.id;
                  const isPlaylistPlaying =
                    isPlaying &&
                    engineState.currentTrackId !== null &&
                    pl.trackIds.includes(engineState.currentTrackId);
                  const isHighlighted = isSelected || isPlaylistPlaying;
                  const isAutoSync = Boolean(pl.autoRule?.autoSync);
                  const isPinned = pinnedPlaylistIds.has(pl.id);

                  if (collapsed) {
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => setActiveView({ kind: 'playlist', playlistId: pl.id })}
                        onContextMenu={(e) => handlePlaylistContextMenu(e, pl.id)}
                        title={t('library.sidebar.collapsedSummary', {
                          name: pl.name,
                          count: pl.trackIds.length,
                          unit: pl.trackIds.length === 1 ? t('common.song') : t('common.songs'),
                        })}
                        className={`relative flex w-full items-center justify-center rounded-md p-1.5 transition ${
                          isSelected ? 'bg-[#2a2a2a] ring-1 ring-white/25' : 'hover:bg-[#1f1f1f]'
                        }`}
                      >
                        <PlaylistCover
                          trackIds={pl.trackIds}
                          coverUrls={coverUrls}
                          customCoverUrl={pl.coverImageDataUrl}
                          sizeClass="h-12 w-12"
                          roundedClass="rounded-md"
                        />
                        {isPinned && (
                          <span className="absolute right-1.5 bottom-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/80 text-[#1ed760]">
                            <Pin className="h-2.5 w-2.5" aria-hidden="true" />
                          </span>
                        )}
                      </button>
                    );
                  }

                  return (
                    <div
                      key={pl.id}
                      onContextMenu={(e) => handlePlaylistContextMenu(e, pl.id)}
                      className={`group flex items-center gap-2 rounded-md transition ${
                        isCompact ? 'px-2 py-1.5' : 'p-2'
                      } ${isSelected ? 'bg-[#2a2a2a]' : 'hover:bg-[#1f1f1f]'}`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveView({ kind: 'playlist', playlistId: pl.id })}
                        className={`flex min-w-0 flex-1 items-center text-left ${
                          isCompact ? 'gap-2.5' : 'gap-3'
                        }`}
                      >
                        {!isCompact && (
                          <PlaylistCover
                            trackIds={pl.trackIds}
                            coverUrls={coverUrls}
                            customCoverUrl={pl.coverImageDataUrl}
                            sizeClass="h-12 w-12"
                            roundedClass="rounded-md"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            {isPinned && (
                              <Pin className="h-3 w-3 shrink-0 text-[#1ed760]" aria-hidden="true" />
                            )}
                            <p
                              className={`${
                                isCompact ? 'truncate text-xs' : 'line-clamp-2 text-sm leading-snug'
                              } font-medium ${isHighlighted ? 'text-[#1ed760]' : 'text-zinc-100'}`}
                            >
                              {pl.name}
                            </p>
                          </div>
                          {isCompact ? (
                            <p className="truncate text-[11px] text-zinc-500">
                              {isAutoSync ? t('library.sidebar.autoPrefix') : ''}
                              {pl.trackIds.length}{' '}
                              {pl.trackIds.length === 1 ? t('common.song') : t('common.songs')}
                            </p>
                          ) : (
                            <p className="truncate text-xs text-zinc-400">
                              {isAutoSync ? t('library.sidebar.autoPrefix') : ''}
                              {t('library.sidebar.playlistMeta', {
                                count: pl.trackIds.length,
                                unit:
                                  pl.trackIds.length === 1 ? t('common.song') : t('common.songs'),
                              })}
                            </p>
                          )}
                        </div>
                      </button>

                      <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                        <button
                          type="button"
                          onClick={() =>
                            setModalState({
                              open: true,
                              mode: 'rename',
                              playlistId: pl.id,
                              initialName: pl.name,
                              initialDescription: pl.description ?? '',
                              initialCoverDataUrl: pl.coverImageDataUrl ?? null,
                            })
                          }
                          className="rounded p-1.5 text-zinc-400 transition hover:bg-zinc-700 hover:text-zinc-100"
                          title={t('library.sidebar.editPlaylistDetailsTitle')}
                          aria-label={t('library.sidebar.editItemAria', { name: pl.name })}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void deletePlaylist(pl.id)}
                          className="rounded p-1.5 text-zinc-400 transition hover:bg-zinc-700 hover:text-rose-400"
                          title={t('library.sidebar.deletePlaylistTitle')}
                          aria-label={t('library.sidebar.deleteItemAria', { name: pl.name })}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </>
            )}

            {!collapsed && playlists.length === 0 && (
              <p className="px-3 py-2 text-xs text-zinc-500">
                {t('library.sidebar.emptyPlaylistsHint')}
              </p>
            )}
          </>
        )}

        {!collapsed && libFilter === 'albums' && (
          <>
            {filteredAlbums.length === 0 ? (
              <p className="px-2 py-4 text-center text-xs text-zinc-500">
                {t('library.sidebar.noAlbumsAvailable')}
              </p>
            ) : (
              filteredAlbums.map((item) => {
                const cover = item.coverTrackId ? coverUrls.get(item.coverTrackId) : undefined;
                const isSelected =
                  activeView.kind === 'albums' && activeView.selectedAlbumKey === item.key;
                const displayAlbum = formatAlbumDisplay(item.album, language);
                const displayArtist = formatArtistDisplay(item.artist, language);

                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() =>
                      setActiveView({ kind: 'albums', selectedAlbumKey: item.key })
                    }
                    className={`flex w-full items-center rounded-md text-left transition ${
                      isCompact ? 'gap-2.5 px-2 py-1.5' : 'gap-3 p-2'
                    } ${isSelected ? 'bg-[#2a2a2a]' : 'hover:bg-[#1f1f1f]'}`}
                  >
                    {!isCompact && (
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-zinc-800 text-zinc-400">
                        {cover ? (
                          <img
                            src={cover}
                            alt={displayAlbum}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <Disc className="h-5 w-5" aria-hidden="true" />
                        )}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate font-medium ${isCompact ? 'text-xs' : 'text-sm'} ${
                          isSelected ? 'text-[#1ed760]' : 'text-zinc-100'
                        }`}
                      >
                        {displayAlbum}
                      </p>
                      <p className={`truncate ${isCompact ? 'text-[11px] text-zinc-500' : 'text-xs text-zinc-400'}`}>
                        {t('library.sidebar.albumMeta', { artist: displayArtist })}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </>
        )}

        {!collapsed && libFilter === 'artists' && (
          <>
            {filteredArtists.length === 0 ? (
              <p className="px-2 py-4 text-center text-xs text-zinc-500">
                {t('library.sidebar.noArtistsAvailable')}
              </p>
            ) : (
              filteredArtists.map((item) => {
                const cover = item.coverTrackId ? coverUrls.get(item.coverTrackId) : undefined;
                const isSelected =
                  activeView.kind === 'artists' && activeView.selectedArtist === item.name;
                const displayArtist = formatArtistDisplay(item.name, language);

                return (
                  <button
                    key={item.name}
                    type="button"
                    onClick={() =>
                      setActiveView({ kind: 'artists', selectedArtist: item.name })
                    }
                    className={`flex w-full items-center rounded-md text-left transition ${
                      isCompact ? 'gap-2.5 px-2 py-1.5' : 'gap-3 p-2'
                    } ${isSelected ? 'bg-[#2a2a2a]' : 'hover:bg-[#1f1f1f]'}`}
                  >
                    {!isCompact && (
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-800 text-zinc-400">
                        {cover ? (
                          <img
                            src={cover}
                            alt={displayArtist}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <Mic2 className="h-5 w-5" aria-hidden="true" />
                        )}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate font-medium ${isCompact ? 'text-xs' : 'text-sm'} ${
                          isSelected ? 'text-[#1ed760]' : 'text-zinc-100'
                        }`}
                      >
                        {displayArtist}
                      </p>
                      <p className={`truncate ${isCompact ? 'text-[11px] text-zinc-500' : 'text-xs text-zinc-400'}`}>
                        {t('library.sidebar.artistMeta', {
                          count: item.trackCount,
                          unit: item.trackCount === 1 ? t('common.song') : t('common.songs'),
                        })}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </>
        )}
      </div>

      {/* Menú contextual por clic derecho sobre una playlist */}
      {contextMenu && contextPlaylist && (
        <div
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-52 rounded-lg border border-zinc-800 bg-[#242424] py-1.5 text-xs text-zinc-200 shadow-2xl"
          role="menu"
          aria-label={t('library.sidebar.playlistOptionsAria', { name: contextPlaylist.name })}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              togglePinPlaylist(contextPlaylist.id);
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-white/10"
          >
            {pinnedPlaylistIds.has(contextPlaylist.id) ? (
              <>
                <PinOff className="h-3.5 w-3.5 text-[#1ed760]" aria-hidden="true" />
                {t('library.sidebar.unpin')}
              </>
            ) : (
              <>
                <Pin className="h-3.5 w-3.5 text-[#1ed760]" aria-hidden="true" />
                {t('library.sidebar.pin')}
              </>
            )}
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setModalState({
                open: true,
                mode: 'rename',
                playlistId: contextPlaylist.id,
                initialName: contextPlaylist.name,
                initialDescription: contextPlaylist.description ?? '',
                initialCoverDataUrl: contextPlaylist.coverImageDataUrl ?? null,
              });
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-white/10"
          >
            <Pencil className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
            {t('library.sidebar.editDetails')}
          </button>

          {playlistFolders.length > 0 && (
            <div className="my-1 border-t border-zinc-700/80 pt-1">
              <p className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                {t('library.sidebar.folderSection')}
              </p>
              {playlistFolders.map((folder) => {
                const isInFolder = contextPlaylist.folderId === folder.id;
                return (
                  <button
                    key={folder.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      void movePlaylistToFolder(
                        contextPlaylist.id,
                        isInFolder ? null : folder.id
                      );
                      setExpandedFolderIds((prev) => new Set(prev).add(folder.id));
                      setContextMenu(null);
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-white/10 ${
                      isInFolder ? 'text-[#1ed760]' : 'text-zinc-200'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Folder className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{folder.name}</span>
                    </span>
                    {isInFolder && (
                      <span className="text-[10px]">{t('library.sidebar.removeFromFolder')}</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <div className="my-1 border-t border-zinc-700/80" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const id = contextPlaylist.id;
              setContextMenu(null);
              void deletePlaylist(id);
            }}
            className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-rose-400 hover:bg-rose-500/15"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            {t('common.delete')}
          </button>
        </div>
      )}

      {/* Menú contextual para carpetas de playlists */}
      {folderContextMenu && contextFolder && (
        <div
          style={{ left: folderContextMenu.x, top: folderContextMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-48 rounded-lg border border-zinc-800 bg-[#242424] py-1.5 text-xs text-zinc-200 shadow-2xl"
          role="menu"
          aria-label={t('library.sidebar.folderOptionsAria', { name: contextFolder.name })}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setModalState({
                open: true,
                mode: 'rename-folder',
                folderId: contextFolder.id,
                initialName: contextFolder.name,
              });
              setFolderContextMenu(null);
            }}
            className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-white/10"
          >
            <Pencil className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
            {t('library.sidebar.renameFolder')}
          </button>
          <div className="my-1 border-t border-zinc-700/80" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const id = contextFolder.id;
              setFolderContextMenu(null);
              void deletePlaylistFolder(id);
            }}
            className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-rose-400 hover:bg-rose-500/15"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            {t('library.sidebar.deleteFolder')}
          </button>
        </div>
      )}

      <PlaylistModal
        open={modalState.open}
        mode={modalState.mode}
        initialName={modalState.initialName}
        initialDescription={modalState.initialDescription}
        initialCoverDataUrl={modalState.initialCoverDataUrl}
        onClose={() => setModalState((s) => ({ ...s, open: false }))}
        onSubmit={async (name, details) => {
          if (modalState.mode === 'create') {
            const created = await createPlaylist(name);
            setActiveView({ kind: 'playlist', playlistId: created.id });
          } else if (modalState.mode === 'rename' && modalState.playlistId) {
            await updatePlaylistDetails(modalState.playlistId, {
              name,
              description: details?.description,
              coverImageDataUrl: details?.coverImageDataUrl,
            });
          } else if (modalState.mode === 'create-folder') {
            const created = createPlaylistFolder(name);
            setExpandedFolderIds((prev) => new Set(prev).add(created.id));
          } else if (modalState.mode === 'rename-folder' && modalState.folderId) {
            renamePlaylistFolder(modalState.folderId, name);
          }
        }}
      />

      <AutoPlaylistModal open={autoModalOpen} onClose={() => setAutoModalOpen(false)} />
    </aside>
  );
});

Sidebar.displayName = 'Sidebar';
