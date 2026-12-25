import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Disc3,
  Heart,
  Home,
  Pin,
  Search,
  Settings,
  User,
  X,
} from 'lucide-react';
import { usePlayer } from '../state/usePlayer';
import { UserAvatar } from './UserAvatar';

export const TopBar: React.FC = () => {
  const {
    activeView,
    setActiveView,
    canGoBack,
    canGoForward,
    goBack,
    goForward,
    searchQuery,
    setSearchQuery,
    userProfile,
    tracks,
    folderName,
    bridgeFolderPath,
    t,
  } = usePlayer();

  const [menuOpen, setMenuOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onFocusSearch = () => {
      setActiveView({ kind: 'search' });
      const el = searchInputRef.current;
      if (el) {
        el.focus();
        el.select();
      }
    };
    window.addEventListener('deckmix:focus-search', onFocusSearch);
    return () => window.removeEventListener('deckmix:focus-search', onFocusSearch);
  }, [setActiveView]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const handleSearchFocus = () => {
    if (activeView.kind !== 'search') {
      setActiveView({ kind: 'search' });
    }
  };

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    if (activeView.kind !== 'search') {
      setActiveView({ kind: 'search' });
    }
  };

  const isHome = activeView.kind === 'home';

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 bg-black px-3">
      {/* Izquierda: marca DeckMix + navegación atrás / adelante */}
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveView({ kind: 'home' })}
          className="mr-1 flex items-center gap-2 rounded-full px-1.5 py-1 transition hover:bg-[#1f1f1f]"
          title={t('library.topbar.goHomeTitle')}
          aria-label={t('library.topbar.goHomeAria')}
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#1ed760] text-black">
            <Disc3 className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="hidden text-sm font-bold tracking-tight text-white sm:inline">
            OpenDeck
          </span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={goBack}
            disabled={!canGoBack}
            title={t('library.topbar.back')}
            aria-label={t('library.topbar.back')}
            className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
              canGoBack
                ? 'bg-[#1f1f1f] text-zinc-100 hover:bg-[#2a2a2a]'
                : 'cursor-not-allowed bg-[#121212] text-zinc-600'
            }`}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={goForward}
            disabled={!canGoForward}
            title={t('library.topbar.forward')}
            aria-label={t('library.topbar.forward')}
            className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
              canGoForward
                ? 'bg-[#1f1f1f] text-zinc-100 hover:bg-[#2a2a2a]'
                : 'cursor-not-allowed bg-[#121212] text-zinc-600'
            }`}
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Centro: Inicio + barra de búsqueda estilo Spotify */}
      <div className="flex max-w-xl flex-1 items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => setActiveView({ kind: 'home' })}
          title={t('library.topbar.home')}
          aria-label={t('library.topbar.home')}
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition ${
            isHome
              ? 'bg-white text-black'
              : 'bg-[#1f1f1f] text-zinc-300 hover:scale-105 hover:bg-[#2a2a2a] hover:text-white'
          }`}
        >
          <Home className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-full bg-[#1f1f1f] px-3.5 transition hover:bg-[#2a2a2a] focus-within:bg-[#2a2a2a] focus-within:ring-2 focus-within:ring-white/80">
          <Search
            className="h-4 w-4 shrink-0 cursor-pointer text-zinc-400"
            aria-hidden="true"
            onClick={() => searchInputRef.current?.focus()}
          />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onFocus={handleSearchFocus}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder={t('library.topbar.searchPlaceholder')}
            aria-label={t('library.topbar.searchAria')}
            className="min-w-0 flex-1 bg-transparent text-sm text-white placeholder-zinc-400 outline-none"
          />
          {searchQuery.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                searchInputRef.current?.focus();
              }}
              title={t('library.topbar.clearSearch')}
              aria-label={t('library.topbar.clearSearch')}
              className="rounded-full p-1 text-zinc-400 transition hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            <kbd className="hidden shrink-0 rounded border border-zinc-700 bg-zinc-800/90 px-1.5 py-0.5 font-sans text-[10px] font-medium text-zinc-400 sm:inline-block">
              Ctrl+K
            </kbd>
          )}
        </div>
      </div>

      {/* Derecha: Avatar interactivo con menú contextual estilo Spotify */}
      <div ref={profileMenuRef} className="relative flex shrink-0 items-center">
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          title={userProfile.displayName}
          aria-label={t('library.topbar.profileMenuAria', { name: userProfile.displayName })}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          className={`rounded-full p-1 transition hover:scale-105 focus:outline-none ${
            menuOpen || activeView.kind === 'profile' || activeView.kind === 'settings'
              ? 'bg-[#2a2a2a] ring-2 ring-white/25'
              : 'bg-[#1f1f1f] hover:bg-[#2a2a2a]'
          }`}
        >
          <UserAvatar profile={userProfile} sizeClass="h-8 w-8" textClass="text-xs" />
        </button>

        {menuOpen && (
          <div
            role="menu"
            aria-label={t('library.topbar.userMenuAria')}
            className="absolute top-12 right-0 z-50 w-60 rounded-lg border border-white/10 bg-[#242424] p-1.5 text-sm text-zinc-100 shadow-[0_16px_40px_rgba(0,0,0,0.75)]"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setActiveView({ kind: 'profile' });
                setMenuOpen(false);
              }}
              className="flex w-full items-center justify-between rounded-md px-3 py-2.5 text-left text-[13px] font-medium text-zinc-100 transition hover:bg-white/10"
            >
              <span>{t('library.topbar.profile')}</span>
              <User className="h-4 w-4 text-zinc-400" aria-hidden="true" />
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setActiveView({ kind: 'liked' });
                setMenuOpen(false);
              }}
              className="flex w-full items-center justify-between rounded-md px-3 py-2.5 text-left text-[13px] font-medium text-zinc-100 transition hover:bg-white/10"
            >
              <span>{t('common.likedSongs')}</span>
              <Heart className="h-4 w-4 text-zinc-400" aria-hidden="true" />
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setActiveView({ kind: 'home' });
                setMenuOpen(false);
              }}
              className="flex w-full items-center justify-between rounded-md px-3 py-2.5 text-left text-[13px] font-medium text-zinc-100 transition hover:bg-white/10"
            >
              <span>{t('library.topbar.recent')}</span>
              <Clock className="h-4 w-4 text-zinc-400" aria-hidden="true" />
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setActiveView({ kind: 'settings' });
                setMenuOpen(false);
              }}
              className="flex w-full items-center justify-between rounded-md px-3 py-2.5 text-left text-[13px] font-medium text-zinc-100 transition hover:bg-white/10"
            >
              <span>{t('library.topbar.settings')}</span>
              <Settings className="h-4 w-4 text-zinc-400" aria-hidden="true" />
            </button>

            <div className="my-1.5 border-t border-white/10" />

            <button
              type="button"
              onClick={() => {
                setActiveView({ kind: 'settings' });
                setMenuOpen(false);
              }}
              className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left transition hover:bg-white/10"
            >
              <UserAvatar profile={userProfile} sizeClass="h-8 w-8" textClass="text-xs" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-white">{userProfile.displayName}</p>
                <p className="flex items-center gap-1 truncate text-[11px] text-zinc-400">
                  {bridgeFolderPath && (
                    <Pin className="h-2.5 w-2.5 shrink-0 text-[#1ed760]" aria-hidden="true" />
                  )}
                  <span className="truncate">
                    {bridgeFolderPath
                      ? t(
                          tracks.length === 1
                            ? 'library.topbar.pinnedFolderTracksOne'
                            : 'library.topbar.pinnedFolderTracksMany',
                          {
                            folder: folderName ?? t('library.topbar.pinnedFolderFallback'),
                            count: tracks.length,
                          }
                        )
                      : t(
                          tracks.length === 1
                            ? 'library.topbar.localSongsOne'
                            : 'library.topbar.localSongsMany',
                          { count: tracks.length }
                        )}
                  </span>
                </p>
              </div>
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
