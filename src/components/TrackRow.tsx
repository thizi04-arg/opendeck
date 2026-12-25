import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronRight,
  Disc,
  Disc3,
  FolderPlus,
  GripVertical,
  Heart,
  ListEnd,
  ListStart,
  Loader2,
  Mic2,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Radio,
  Sliders,
  Trash2,
} from 'lucide-react';
import {
  formatAlbumDisplay,
  formatArtistDisplay,
  type LanguageCode,
  type TranslationKey,
  type TranslationParams,
} from '../i18n';
import type { Playlist, TrackAnalysis, TrackRecord } from '../types/music';
import { getSpotifyCamelotChipClass } from '../utils/camelotColors';
import { formatTime } from '../utils/formatTime';

interface TrackRowProps {
  track: TrackRecord;
  analysis?: TrackAnalysis;
  isAnalyzing: boolean;
  index: number;
  totalCount: number;
  coverUrl?: string;
  isAvailable: boolean;
  isCurrent: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  isPlaylistMode: boolean;
  mixViewActive?: boolean;
  effectiveDurationSec?: number;
  canReorder: boolean;
  hideCover?: boolean;
  compact?: boolean;
  playlists: Playlist[];
  activePlaylistId?: string;
  language: LanguageCode;
  t: (key: TranslationKey, params?: TranslationParams) => string;
  onPlay: (trackId: string) => void;
  onTogglePlayPause: () => void;
  onToggleLike: (trackId: string) => void;
  onAddToQueue: (trackId: string) => void;
  onPlayNextInQueue: (trackId: string) => void;
  onStartRadio?: (trackId: string) => void;
  onClickArtist: (artistName: string) => void;
  onClickAlbum: (track: TrackRecord) => void;
  onEditAnalysis: (track: TrackRecord) => void;
  onReanalyzeDsp: (trackId: string) => void;
  onAddToPlaylist: (playlistId: string, trackId: string) => void;
  onCreatePlaylistWithTrack: (trackId: string) => void;
  onRemoveFromPlaylist?: (trackId: string) => void;
  onMoveUp?: (index: number) => void;
  onMoveDown?: (index: number) => void;
}

interface TrackRowSortableBindings {
  setNodeRef?: (node: HTMLElement | null) => void;
  style?: React.CSSProperties;
  attributes?: ReturnType<typeof useSortable>['attributes'];
  listeners?: ReturnType<typeof useSortable>['listeners'];
  isDragging?: boolean;
}

const TrackRowContent: React.FC<TrackRowProps & { sortable?: TrackRowSortableBindings }> = ({
  track,
  analysis,
  isAnalyzing,
  index,
  totalCount,
  coverUrl,
  isAvailable,
  isCurrent,
  isPlaying,
  isLiked,
  isPlaylistMode,
  mixViewActive = false,
  effectiveDurationSec,
  canReorder,
  hideCover = false,
  compact = false,
  playlists,
  activePlaylistId,
  language,
  t,
  onPlay,
  onTogglePlayPause,
  onToggleLike,
  onAddToQueue,
  onPlayNextInQueue,
  onStartRadio,
  onClickArtist,
  onClickAlbum,
  onEditAnalysis,
  onReanalyzeDsp,
  onAddToPlaylist,
  onCreatePlaylistWithTrack,
  onRemoveFromPlaylist,
  onMoveUp,
  onMoveDown,
  sortable,
}) => {
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [playlistSubmenuOpen, setPlaylistSubmenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const isDragging = sortable?.isDragging ?? false;

  const closeMenu = useCallback(() => {
    setMenuPos(null);
    setPlaylistSubmenuOpen(false);
  }, []);

  const openMenuAt = useCallback((x: number, y: number) => {
    window.dispatchEvent(new CustomEvent('deckmix:close-track-menus'));
    setPlaylistSubmenuOpen(false);
    setMenuPos({ x, y });
  }, []);

  useLayoutEffect(() => {
    if (!menuPos || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const pad = 12;
    const maxX = Math.max(pad, window.innerWidth - rect.width - pad);
    const maxY = Math.max(pad, window.innerHeight - rect.height - pad);
    const clampedX = Math.min(Math.max(pad, menuPos.x), maxX);
    const clampedY = Math.min(Math.max(pad, menuPos.y), maxY);
    if (clampedX !== menuPos.x || clampedY !== menuPos.y) {
      setMenuPos({ x: clampedX, y: clampedY });
    }
  }, [menuPos, playlistSubmenuOpen]);

  useEffect(() => {
    if (!menuPos) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeMenu();
      }
    };
    const handleScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      closeMenu();
    };
    const handleExternalClose = () => {
      closeMenu();
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('deckmix:close-track-menus', handleExternalClose);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('deckmix:close-track-menus', handleExternalClose);
    };
  }, [closeMenu, menuPos]);

  const bpmDisplay =
    analysis?.bpm !== null && analysis?.bpm !== undefined ? Math.round(analysis.bpm) : '--';

  const showThumbnail = !hideCover && !compact;
  const displayArtist = formatArtistDisplay(track.artist, language);
  const displayAlbum = formatAlbumDisplay(track.album, language);

  return (
    <div
      ref={sortable?.setNodeRef}
      style={sortable?.style}
      onDoubleClick={() => {
        if (isAvailable) onPlay(track.id);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        openMenuAt(e.clientX, e.clientY);
      }}
      className={`group relative flex items-center gap-3 rounded-md px-3 text-sm transition ${
        compact ? 'py-1' : 'py-1.5'
      } ${isDragging ? 'z-30 bg-[#282828] shadow-xl ring-1 ring-[#1ed760]/50' : ''} ${
        isCurrent ? 'bg-white/[0.06]' : 'hover:bg-white/[0.08]'
      } ${!isAvailable ? 'opacity-50' : ''}`}
    >
      {/* Drag handle en playlists */}
      {isPlaylistMode && (
        <div className="flex w-6 shrink-0 items-center justify-center">
          <button
            type="button"
            {...sortable?.attributes}
            {...sortable?.listeners}
            disabled={!canReorder}
            title={
              canReorder
                ? t('library.row.dragToReorder')
                : t('library.row.clearSearchToReorder')
            }
            className={`rounded p-1 text-zinc-500 ${
              canReorder
                ? 'cursor-grab hover:text-white active:cursor-grabbing'
                : 'cursor-not-allowed opacity-35'
            }`}
            aria-label={t('library.row.dragToReorder')}
          >
            <GripVertical className="h-4 w-4" />
          </button>
        </div>
      )}

        {/* Índice, ecualizador animado o botón play/pause */}
        <div className="flex w-8 shrink-0 items-center justify-center">
          <button
            type="button"
            disabled={!isAvailable}
            onClick={() => {
              if (!isAvailable) return;
              if (isCurrent) {
                onTogglePlayPause();
              } else {
                onPlay(track.id);
              }
            }}
            className="flex h-7 w-7 items-center justify-center rounded-full transition disabled:cursor-not-allowed"
            aria-label={
              isCurrent && isPlaying
                ? t('common.pause')
                : t('library.common.playItem', { name: track.title })
            }
          >
            <span
              className={`text-xs tabular-nums group-hover:hidden ${
                isCurrent ? 'font-semibold text-[#1ed760]' : 'text-zinc-400'
              }`}
            >
              {isCurrent && isPlaying ? (
                <span className="eq-bars" aria-hidden="true">
                  <span className="eq-bar eq-bar-1" />
                  <span className="eq-bar eq-bar-2" />
                  <span className="eq-bar eq-bar-3" />
                  <span className="eq-bar eq-bar-4" />
                </span>
              ) : (
                index + 1
              )}
            </span>
            <span className="hidden group-hover:inline-flex">
              {isCurrent && isPlaying ? (
                <Pause className="h-3.5 w-3.5 fill-current text-[#1ed760]" />
              ) : (
                <Play className="h-3.5 w-3.5 fill-current text-white" />
              )}
            </span>
          </button>
        </div>

        {/* Carátula + Título / Artista */}
        <div className="flex min-w-0 flex-[3] items-center gap-3">
          {showThumbnail && (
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
          )}

          <div className="min-w-0 flex-1">
            <p
              className={`truncate font-medium ${compact ? 'text-[13px]' : 'text-sm'} ${
                isCurrent ? 'text-[#1ed760]' : 'text-white'
              }`}
            >
              {track.title}
            </p>
            <div className="flex items-center gap-1.5">
              {isAvailable ? (
                <CheckCircle2
                  className="h-3 w-3 shrink-0 text-[#1ed760]"
                  aria-label={t('library.row.availableLocally')}
                />
              ) : (
                <span className="shrink-0 rounded bg-amber-500/20 px-1 py-0.2 text-[9px] font-medium text-amber-300">
                  {t('library.row.missingFile')}
                </span>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClickArtist(track.artist);
                }}
                title={t('library.row.goToArtistTitle', { artist: displayArtist })}
                className="truncate text-left text-xs text-zinc-400 transition hover:text-white hover:underline group-hover:text-zinc-300"
              >
                {displayArtist}
              </button>
            </div>
          </div>
        </div>

        {mixViewActive ? (
          <>
            {/* Columna BPM compacta estilo Spotify Mix */}
            <div className="hidden w-12 shrink-0 justify-center sm:flex">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEditAnalysis(track);
                }}
                title={t('library.row.editBpmTitle')}
                className="rounded px-1.5 py-0.5 text-xs font-medium tabular-nums text-zinc-300 transition hover:bg-white/10 hover:text-white"
              >
                {isAnalyzing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1ed760]" />
                ) : (
                  bpmDisplay
                )}
              </button>
            </div>

            {/* Columna Tono compacta (pastilla Camelot estilo Spotify Mix) */}
            <div className="hidden w-12 shrink-0 justify-center sm:flex">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEditAnalysis(track);
                }}
                title={
                  analysis?.keyName
                    ? t('library.row.editKeyTitle', {
                        camelot: analysis.camelotCode ?? '',
                        keyName: analysis.keyName,
                      })
                    : t('library.row.editKeyFallbackTitle')
                }
                className="transition hover:brightness-110"
              >
                {isAnalyzing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1ed760]" />
                ) : (
                  <span
                    className={`inline-flex min-w-7 items-center justify-center rounded-[4px] px-1.5 py-0.5 text-[11px] font-bold leading-none ${getSpotifyCamelotChipClass(
                      analysis?.camelotCode
                    )}`}
                  >
                    {analysis?.camelotCode ?? '--'}
                  </span>
                )}
              </button>
            </div>
          </>
        ) : (
          !hideCover && (
            /* Álbum (oculto en vista de Álbum y cuando Mixear está activo) */
            <div className="hidden min-w-0 flex-[1.2] md:block">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClickAlbum(track);
                }}
                title={t('library.row.goToAlbumTitle', { album: displayAlbum })}
                className="block max-w-full truncate text-left text-xs text-zinc-400 transition hover:text-white hover:underline group-hover:text-zinc-300"
              >
                {displayAlbum}
              </button>
            </div>
          )
        )}

        {/* Acciones + Botón rápido Tus me gusta */}
        <div
          className={`flex shrink-0 items-center justify-end gap-0.5 ${
            isPlaylistMode && canReorder ? 'w-24' : 'w-16'
          }`}
        >
          {isPlaylistMode && canReorder && (
            <div className="hidden items-center gap-0.5 opacity-0 transition group-hover:opacity-100 sm:flex">
              <button
                type="button"
                disabled={index === 0}
                onClick={(e) => {
                  e.stopPropagation();
                  onMoveUp?.(index);
                }}
                title={t('library.row.moveUpTitle')}
                className="rounded p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white disabled:opacity-25"
                aria-label={t('library.row.moveUpAria')}
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={index >= totalCount - 1}
                onClick={(e) => {
                  e.stopPropagation();
                  onMoveDown?.(index);
                }}
                title={t('library.row.moveDownTitle')}
                className="rounded p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white disabled:opacity-25"
                aria-label={t('library.row.moveDownAria')}
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Botón rápido Tus me gusta */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleLike(track.id);
            }}
            title={isLiked ? t('library.row.removeFromLiked') : t('library.row.addToLiked')}
            aria-label={isLiked ? t('library.row.removeFromLiked') : t('library.row.addToLiked')}
            className={`rounded-full p-1.5 transition ${
              isLiked
                ? 'text-[#1ed760] opacity-100 hover:scale-110'
                : 'text-zinc-400 opacity-0 hover:text-white focus:opacity-100 group-hover:opacity-100'
            }`}
          >
            <Heart className={`h-3.5 w-3.5 ${isLiked ? 'fill-[#1ed760]' : ''}`} />
          </button>

          {/* Menú unificado (...) */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (menuPos) {
                closeMenu();
                return;
              }
              const rect = e.currentTarget.getBoundingClientRect();
              openMenuAt(rect.right - 240, rect.bottom + 6);
            }}
            title={t('library.row.moreOptions')}
            aria-label={t('library.row.moreOptions')}
            className={`rounded p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white ${
              menuPos ? 'text-white opacity-100' : 'opacity-0 focus:opacity-100 group-hover:opacity-100'
            }`}
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
        </div>

        {/* Duración (recortada al inicio de transición cuando Mixear está activo) */}
        {(() => {
          const isTrimmed =
            mixViewActive &&
            effectiveDurationSec !== undefined &&
            effectiveDurationSec > 0 &&
            track.duration > 0 &&
            effectiveDurationSec < track.duration - 0.5;
          const displayDur = isTrimmed ? effectiveDurationSec! : track.duration;
          return (
            <div
              title={
                isTrimmed
                  ? t('library.row.trimmedDurationTitle', {
                      trimmed: formatTime(displayDur),
                      original: formatTime(track.duration),
                    })
                  : undefined
              }
              className={`w-12 shrink-0 text-right text-xs tabular-nums ${
                isTrimmed ? 'font-medium text-zinc-200' : 'text-zinc-400'
              }`}
            >
              {displayDur > 0 ? formatTime(displayDur) : '--:--'}
            </div>
          );
        })()}

        {/* Menú contextual unificado en Portal para respetar viewport */}
        {menuPos &&
          createPortal(
            <>
              <div
                className="fixed inset-0 z-50"
                onClick={closeMenu}
                onContextMenu={(e) => {
                  e.preventDefault();
                  closeMenu();
                }}
              />
              <div
                ref={menuRef}
                role="menu"
                style={{ left: menuPos.x, top: menuPos.y }}
                className="fixed z-50 w-60 rounded-lg border border-white/10 bg-[#282828] p-1.5 text-xs text-zinc-200 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={!isAvailable}
                  onClick={() => {
                    closeMenu();
                    if (!isAvailable) return;
                    if (isCurrent) {
                      onTogglePlayPause();
                    } else {
                      onPlay(track.id);
                    }
                  }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {isCurrent && isPlaying ? (
                    <Pause className="h-3.5 w-3.5 text-[#1ed760]" />
                  ) : (
                    <Play className="h-3.5 w-3.5 text-zinc-300" />
                  )}
                  <span>{isCurrent && isPlaying ? t('common.pause') : t('common.play')}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeMenu();
                    onAddToQueue(track.id);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition hover:bg-white/10"
                >
                  <ListEnd className="h-3.5 w-3.5 text-zinc-300" />
                  <span>{t('library.row.addToQueue')}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeMenu();
                    onPlayNextInQueue(track.id);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition hover:bg-white/10"
                >
                  <ListStart className="h-3.5 w-3.5 text-zinc-300" />
                  <span>{t('library.row.playNext')}</span>
                </button>

                {onStartRadio && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!isAvailable}
                    onClick={() => {
                      closeMenu();
                      if (!isAvailable) return;
                      onStartRadio(track.id);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Radio className="h-3.5 w-3.5 text-[#1ed760]" />
                    <span>{t('library.row.goToRadio')}</span>
                  </button>
                )}

                <div className="my-1 border-t border-white/10" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeMenu();
                    onToggleLike(track.id);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition hover:bg-white/10"
                >
                  <Heart
                    className={`h-3.5 w-3.5 ${
                      isLiked ? 'fill-[#1ed760] text-[#1ed760]' : 'text-zinc-300'
                    }`}
                  />
                  <span>
                    {isLiked ? t('library.row.removeFromLiked') : t('library.row.addToLiked')}
                  </span>
                </button>

                <div>
                  <button
                    type="button"
                    role="menuitem"
                    aria-expanded={playlistSubmenuOpen}
                    onClick={() => setPlaylistSubmenuOpen((v) => !v)}
                    className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left transition hover:bg-white/10"
                  >
                    <span className="flex items-center gap-2.5">
                      <FolderPlus className="h-3.5 w-3.5 text-zinc-300" />
                      <span>{t('library.row.addToPlaylist')}</span>
                    </span>
                    <ChevronRight
                      className={`h-3.5 w-3.5 text-zinc-400 transition-transform ${
                        playlistSubmenuOpen ? 'rotate-90' : ''
                      }`}
                    />
                  </button>

                  {playlistSubmenuOpen && (() => {
                    const availableTargetPlaylists = playlists.filter(
                      (pl) => pl.id !== activePlaylistId
                    );
                    return (
                    <div className="mt-0.5 ml-2 max-h-40 overflow-y-auto rounded-md border border-white/10 bg-[#202020] p-1">
                      <button
                        type="button"
                        onClick={() => {
                          closeMenu();
                          onCreatePlaylistWithTrack(track.id);
                        }}
                        className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left font-medium text-[#1ed760] transition hover:bg-white/10"
                      >
                        <Plus className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{t('library.row.newPlaylist')}</span>
                      </button>

                      {availableTargetPlaylists.length > 0 && (
                        <div className="my-1 border-t border-white/10" />
                      )}

                      {availableTargetPlaylists.map((pl) => (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => {
                            closeMenu();
                            onAddToPlaylist(pl.id, track.id);
                          }}
                          className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-zinc-200 transition hover:bg-white/10"
                        >
                          <span className="truncate">{pl.name}</span>
                          <span className="ml-2 shrink-0 text-[10px] text-zinc-400">
                            {pl.trackIds.length}
                          </span>
                        </button>
                      ))}
                    </div>
                    );
                  })()}
                </div>

                <div className="my-1 border-t border-white/10" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeMenu();
                    onClickArtist(track.artist);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition hover:bg-white/10"
                >
                  <Mic2 className="h-3.5 w-3.5 text-zinc-300" />
                  <span>{t('library.row.goToArtist')}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeMenu();
                    onClickAlbum(track);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition hover:bg-white/10"
                >
                  <Disc className="h-3.5 w-3.5 text-zinc-300" />
                  <span>{t('library.row.goToAlbum')}</span>
                </button>

                <div className="my-1 border-t border-white/10" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeMenu();
                    onEditAnalysis(track);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition hover:bg-white/10"
                >
                  <Sliders className="h-3.5 w-3.5 text-zinc-300" />
                  <span>{t('library.row.editBpmKey')}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={!isAvailable || isAnalyzing}
                  onClick={() => {
                    closeMenu();
                    onReanalyzeDsp(track.id);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Activity className="h-3.5 w-3.5 text-[#1ed760]" />
                  <span>
                    {isAnalyzing ? t('library.row.analyzingDsp') : t('library.row.analyzeDsp')}
                  </span>
                </button>

                {isPlaylistMode && onRemoveFromPlaylist && (
                  <>
                    <div className="my-1 border-t border-white/10" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        closeMenu();
                        onRemoveFromPlaylist(track.id);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-rose-400 transition hover:bg-rose-500/15"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{t('library.row.removeFromPlaylist')}</span>
                    </button>
                  </>
                )}
              </div>
            </>,
            document.body
          )}
      </div>
    );
};

const SortableTrackRow: React.FC<TrackRowProps> = (props) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: props.track.id,
    disabled: !props.canReorder,
  });

  const sortable: TrackRowSortableBindings = {
    setNodeRef,
    style: {
      transform: CSS.Transform.toString(transform),
      transition,
    },
    attributes,
    listeners,
    isDragging,
  };

  return <TrackRowContent {...props} sortable={sortable} />;
};

export const TrackRow: React.FC<TrackRowProps> = React.memo((props) => {
  if (props.isPlaylistMode) {
    return <SortableTrackRow {...props} />;
  }
  return <TrackRowContent {...props} />;
});

TrackRow.displayName = 'TrackRow';
