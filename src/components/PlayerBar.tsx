import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Disc3,
  Heart,
  ListMusic,
  Loader2,
  Moon,
  PanelRight,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { formatAlbumDisplay, formatArtistDisplay } from '../i18n';
import { usePlayer } from '../state/usePlayer';
import { formatTime } from '../utils/formatTime';


export const PlayerBar: React.FC = () => {
  const {
    t,
    language,
    tracksById,
    coverUrls,
    availableTrackIds,
    engineState,
    rightPanelOpen,
    rightPanelTab,
    activeMixTarget,
    toggleRightPanel,
    openQueuePanel,
    navigateToArtist,
    navigateToAlbum,
    likedTrackIds,
    toggleLikeTrack,
    shuffle,
    repeatMode,
    togglePlayPause,
    playNext,
    playPrevious,
    seek,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeatMode,
    sleepTimerMode,
    sleepTimerRemainingSec,
    setSleepTimerMinutes,
    setSleepTimerEndOfTrack,
  } = usePlayer();

  const [timeState, setTimeState] = useState(() => audioEngine.getPosition());
  const [draggingSeek, setDraggingSeek] = useState<number | null>(null);
  const draggingSeekRef = useRef<number | null>(null);
  const isPointerDraggingRef = useRef(false);
  const seekPointerCleanupRef = useRef<(() => void) | null>(null);
  const [showRemaining, setShowRemaining] = useState(false);
  const [sleepMenuOpen, setSleepMenuOpen] = useState(false);
  const sleepMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return () => {
      seekPointerCleanupRef.current?.();
      seekPointerCleanupRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!sleepMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (sleepMenuRef.current && !sleepMenuRef.current.contains(e.target as Node)) {
        setSleepMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSleepMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [sleepMenuOpen]);

  useEffect(() => {
    let lastEmit = 0;
    let lastCurrentTime = -1;
    let lastDuration = -1;
    return audioEngine.subscribeTime((next) => {
      const now = performance.now();
      const jumped =
        lastCurrentTime < 0 ||
        Math.abs(next.currentTime - lastCurrentTime) > 0.45 ||
        next.duration !== lastDuration;
      if (!jumped && now - lastEmit < 180) return;
      lastEmit = now;
      lastCurrentTime = next.currentTime;
      lastDuration = next.duration;
      setTimeState((prev) =>
        !jumped &&
        Math.abs(prev.currentTime - next.currentTime) < 0.15 &&
        prev.duration === next.duration
          ? prev
          : next
      );
    });
  }, []);

  useEffect(() => {
    draggingSeekRef.current = null;
    isPointerDraggingRef.current = false;
    seekPointerCleanupRef.current?.();
    seekPointerCleanupRef.current = null;
    setDraggingSeek(null);
  }, [engineState.currentTrackId]);

  const commitSeek = (value: number) => {
    draggingSeekRef.current = null;
    setDraggingSeek(null);
    setTimeState((prev) => ({ ...prev, currentTime: value }));
    seek(value);
  };

  const handleSeekPointerDown = (e: React.PointerEvent<HTMLInputElement>) => {
    seekPointerCleanupRef.current?.();
    isPointerDraggingRef.current = true;
    const ownerWin = e.currentTarget.ownerDocument.defaultView ?? window;
    const finish = () => {
      isPointerDraggingRef.current = false;
      ownerWin.removeEventListener('pointerup', finish);
      ownerWin.removeEventListener('pointercancel', finish);
      ownerWin.removeEventListener('blur', finish);
      seekPointerCleanupRef.current = null;
      const pending = draggingSeekRef.current;
      if (pending !== null) {
        commitSeek(pending);
      }
    };
    ownerWin.addEventListener('pointerup', finish);
    ownerWin.addEventListener('pointercancel', finish);
    ownerWin.addEventListener('blur', finish);
    seekPointerCleanupRef.current = () => {
      ownerWin.removeEventListener('pointerup', finish);
      ownerWin.removeEventListener('pointercancel', finish);
      ownerWin.removeEventListener('blur', finish);
    };
  };

  const handleSeekChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    if (!Number.isFinite(val)) return;
    if (isPointerDraggingRef.current) {
      draggingSeekRef.current = val;
      setDraggingSeek(val);
    } else {
      commitSeek(val);
    }
  };

  const currentTrack = engineState.currentTrackId
    ? tracksById.get(engineState.currentTrackId)
    : undefined;
  const coverUrl = currentTrack ? coverUrls.get(currentTrack.id) : undefined;
  const isAvailable = currentTrack ? availableTrackIds.has(currentTrack.id) : false;
  const isLiked = currentTrack ? likedTrackIds.has(currentTrack.id) : false;

  const rawDuration = timeState.duration > 0 ? timeState.duration : currentTrack?.duration ?? 0;
  const hasMixCut =
    !engineState.mixPreview.active &&
    engineState.mixOutPointSec !== null &&
    engineState.mixOutPointSec > 0 &&
    (rawDuration <= 0 || engineState.mixOutPointSec < rawDuration - 0.5);
  const duration = hasMixCut ? engineState.mixOutPointSec! : rawDuration;
  const rawDisplayed = draggingSeek !== null ? draggingSeek : timeState.currentTime;
  const displayedTime =
    duration > 0 ? Math.min(Math.max(0, rawDisplayed), duration) : Math.max(0, rawDisplayed);
  const progressPercent = duration > 0 ? Math.min(100, (displayedTime / duration) * 100) : 0;
  const remainingSeconds = Math.max(0, duration - displayedTime);
  const volumePercent = (engineState.muted ? 0 : engineState.volume) * 100;

  const isPlaying = engineState.status === 'playing';
  const isLoading = engineState.status === 'loading';
  const hasTrack = Boolean(currentTrack);
  const artistDisplay = currentTrack ? formatArtistDisplay(currentTrack.artist, language) : '';
  const albumDisplay = currentTrack ? formatAlbumDisplay(currentTrack.album, language) : '';
  const isQueuePanelActive = rightPanelOpen && rightPanelTab === 'queue' && !activeMixTarget;
  const isNowPlayingPanelActive = rightPanelOpen && (rightPanelTab !== 'queue' || activeMixTarget !== null);

  return (
    <footer className="flex h-20 shrink-0 items-center justify-between gap-4 bg-black px-4">
      {/* Izquierda: portada, título, artista, me gusta y disponibilidad */}
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="group relative h-14 w-14 shrink-0 overflow-hidden rounded-md bg-zinc-900">
          {coverUrl && currentTrack ? (
            <img
              src={coverUrl}
              alt={currentTrack.title}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-zinc-600">
              <Disc3 className="h-6 w-6" />
            </div>
          )}
        </div>

        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            {currentTrack ? (
              <button
                type="button"
                onClick={() => navigateToAlbum(currentTrack)}
                title={t('playback.playerBar.viewAlbum', { album: albumDisplay })}
                className="truncate text-left text-sm font-medium text-white transition hover:underline"
              >
                {currentTrack.title}
              </button>
            ) : (
              <p className="truncate text-sm font-medium text-white">
                {t('playback.playerBar.noActivePlayback')}
              </p>
            )}
            {isAvailable && (
              <span
                title={t('playback.playerBar.fileAvailable')}
                aria-label={t('playback.playerBar.fileAvailable')}
                className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-zinc-700 text-[#1ed760]"
              >
                <Check className="h-2.5 w-2.5 stroke-[3]" />
              </span>
            )}
          </div>

          {currentTrack ? (
            <button
              type="button"
              onClick={() => navigateToArtist(currentTrack.artist)}
              title={t('playback.playerBar.viewArtist', { artist: artistDisplay })}
              className="block max-w-full truncate text-left text-xs text-zinc-400 transition hover:text-white hover:underline"
            >
              {artistDisplay}
            </button>
          ) : (
            <p className="truncate text-xs text-zinc-400">
              {t('playback.playerBar.chooseSong')}
            </p>
          )}
        </div>

        {currentTrack && (
          <button
            type="button"
            onClick={() => toggleLikeTrack(currentTrack.id)}
            title={isLiked ? t('playback.like.remove') : t('playback.like.add')}
            aria-label={isLiked ? t('playback.like.remove') : t('playback.like.add')}
            className={`ml-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition ${
              isLiked
                ? 'text-[#1ed760] hover:scale-105'
                : 'border border-zinc-600 text-zinc-400 hover:border-white hover:text-white'
            }`}
          >
            {isLiked ? (
              <Heart className="h-4 w-4 fill-[#1ed760] text-[#1ed760]" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
          </button>
        )}
      </div>

      {/* Centro: controles de reproducción y barra de progreso */}
      <div className="flex w-full max-w-xl flex-col items-center gap-1.5">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={toggleShuffle}
            title={t('playback.controls.shuffle')}
            className={`relative rounded-full p-1 transition ${
              shuffle ? 'text-[#1ed760]' : 'text-zinc-400 hover:text-white'
            }`}
            aria-label={t('playback.controls.shuffleAria')}
          >
            <Shuffle className="h-4 w-4" />
            {shuffle && (
              <span className="absolute -bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[#1ed760]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => void playPrevious()}
            disabled={!hasTrack}
            title={t('playback.controls.previousTooltip')}
            className="rounded-full p-1 text-zinc-300 transition hover:text-white disabled:opacity-35"
            aria-label={t('playback.controls.previousAria')}
          >
            <SkipBack className="h-4 w-4 fill-current" />
          </button>

          <button
            type="button"
            onClick={() => void togglePlayPause()}
            title={t('playback.controls.playPauseTooltip')}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-black transition hover:scale-105 disabled:opacity-40"
            aria-label={isPlaying ? t('common.pause') : t('common.play')}
          >
            {isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : isPlaying ? (
              <Pause className="h-4 w-4 fill-current" />
            ) : (
              <Play className="ml-0.5 h-4 w-4 fill-current" />
            )}
          </button>

          <button
            type="button"
            onClick={() => void playNext()}
            disabled={!hasTrack}
            title={t('playback.controls.nextTooltip')}
            className="rounded-full p-1 text-zinc-300 transition hover:text-white disabled:opacity-35"
            aria-label={t('playback.controls.nextAria')}
          >
            <SkipForward className="h-4 w-4 fill-current" />
          </button>

          <button
            type="button"
            onClick={cycleRepeatMode}
            title={
              repeatMode === 'off'
                ? t('playback.controls.repeatOff')
                : repeatMode === 'all'
                  ? t('playback.controls.repeatAll')
                  : t('playback.controls.repeatOne')
            }
            className={`relative rounded-full p-1 transition ${
              repeatMode !== 'off' ? 'text-[#1ed760]' : 'text-zinc-400 hover:text-white'
            }`}
            aria-label={t('playback.controls.repeatAria')}
          >
            {repeatMode === 'one' ? (
              <Repeat1 className="h-4 w-4" />
            ) : (
              <Repeat className="h-4 w-4" />
            )}
            {repeatMode !== 'off' && (
              <span className="absolute -bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[#1ed760]" />
            )}
          </button>
        </div>

        <div className="group flex w-full items-center gap-2">
          <span className="w-10 text-right text-[11px] tabular-nums text-zinc-400">
            {formatTime(displayedTime)}
          </span>
          <div className="relative flex flex-1 items-center">
            <input
              type="range"
              min={0}
              max={duration > 0 ? duration : 1}
              step={0.1}
              value={displayedTime}
              disabled={!hasTrack || duration <= 0}
              onPointerDown={handleSeekPointerDown}
              onChange={handleSeekChange}
              onKeyUp={(e) => {
                if (
                  (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
                  draggingSeekRef.current !== null
                ) {
                  commitSeek(Number((e.target as HTMLInputElement).value));
                }
              }}
              aria-label={t('playback.controls.progressAria')}
              style={
                {
                  '--slider-progress': `${progressPercent}%`,
                } as React.CSSProperties
              }
              className="spotify-slider h-1 w-full"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowRemaining((prev) => !prev)}
            title={
              hasMixCut
                ? t('playback.playerBar.mixCutTooltip', {
                    cut: formatTime(duration),
                    original: formatTime(rawDuration),
                  })
                : t('playback.playerBar.toggleRemainingTooltip')
            }
            aria-label={t('playback.playerBar.toggleRemainingAria')}
            className={`w-11 text-left text-[11px] tabular-nums transition hover:text-white ${
              hasMixCut ? 'text-[#1ed760]' : 'text-zinc-400'
            }`}
          >
            {showRemaining && duration > 0
              ? `-${formatTime(remainingSeconds)}`
              : formatTime(duration)}
          </button>
        </div>
      </div>

      {/* Derecha: estado Mezclando, cola, panel derecho, volumen y pantalla completa */}
      <div className="hidden flex-1 items-center justify-end gap-2 md:flex">
        {engineState.autoMixInProgress && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#1ed760]/15 px-2.5 py-1 text-[11px] font-semibold text-[#1ed760]">
            <span className="h-1.5 w-1.5 animate-ping rounded-full bg-[#1ed760]" />
            {t('playback.playerBar.mixing')}
          </span>
        )}

        {/* Temporizador de apagado (Sleep Timer) */}
        <div ref={sleepMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setSleepMenuOpen((prev) => !prev)}
            title={
              sleepTimerMode === 'end-of-track'
                ? t('playback.sleepTimer.endOfTrackTitle')
                : sleepTimerMode === 'minutes' && sleepTimerRemainingSec !== null
                  ? t('playback.sleepTimer.activeTitle', {
                      time: formatTime(sleepTimerRemainingSec),
                    })
                  : t('playback.sleepTimer.title')
            }
            aria-label={t('playback.sleepTimer.title')}
            aria-expanded={sleepMenuOpen}
            className={`relative flex items-center gap-1 rounded-full px-1.5 py-1.5 transition ${
              sleepTimerMode !== 'off' ? 'text-[#1ed760]' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Moon className="h-4 w-4" aria-hidden="true" />
            {sleepTimerMode === 'minutes' && sleepTimerRemainingSec !== null && (
              <span className="text-[10px] font-semibold tabular-nums">
                {formatTime(sleepTimerRemainingSec)}
              </span>
            )}
            {sleepTimerMode === 'end-of-track' && (
              <span className="text-[10px] font-semibold">
                {t('playback.sleepTimer.endBadge')}
              </span>
            )}
          </button>

          {sleepMenuOpen && (
            <div
              role="menu"
              aria-label={t('playback.sleepTimer.menuAria')}
              className="absolute right-0 bottom-11 z-50 w-52 rounded-lg border border-white/10 bg-[#242424] p-1.5 text-xs text-zinc-100 shadow-2xl"
            >
              <p className="px-2.5 py-1.5 text-[11px] font-bold tracking-wide text-zinc-400">
                {t('playback.sleepTimer.title')}
              </p>
              {[15, 30, 45, 60].map((min) => (
                <button
                  key={min}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setSleepTimerMinutes(min);
                    setSleepMenuOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left transition hover:bg-white/10"
                >
                  <span>{t('playback.sleepTimer.minutesOption', { count: min })}</span>
                </button>
              ))}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setSleepTimerEndOfTrack();
                  setSleepMenuOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left transition hover:bg-white/10 ${
                  sleepTimerMode === 'end-of-track' ? 'font-semibold text-[#1ed760]' : ''
                }`}
              >
                <span>{t('playback.sleepTimer.endOfTrack')}</span>
                {sleepTimerMode === 'end-of-track' && <Check className="h-3.5 w-3.5" />}
              </button>
              {sleepTimerMode !== 'off' && (
                <>
                  <div className="my-1 border-t border-white/10" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setSleepTimerMinutes(null);
                      setSleepMenuOpen(false);
                    }}
                    className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-rose-300 transition hover:bg-rose-500/15"
                  >
                    <span>{t('playback.sleepTimer.turnOff')}</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={openQueuePanel}
          title={t('playback.playerBar.queueTitle')}
          aria-label={t('playback.playerBar.queueAria')}
          className={`relative rounded-full p-1.5 transition ${
            isQueuePanelActive ? 'text-[#1ed760]' : 'text-zinc-400 hover:text-white'
          }`}
        >
          <ListMusic className="h-4 w-4" />
          {isQueuePanelActive && (
            <span className="absolute -bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[#1ed760]" />
          )}
        </button>

        <button
          type="button"
          onClick={toggleRightPanel}
          title={
            rightPanelOpen
              ? t('playback.playerBar.hideNowPlaying')
              : t('playback.playerBar.showNowPlaying')
          }
          aria-label={t('playback.playerBar.toggleRightPanelAria')}
          className={`relative rounded-full p-1.5 transition ${
            isNowPlayingPanelActive ? 'text-[#1ed760]' : 'text-zinc-400 hover:text-white'
          }`}
        >
          <PanelRight className="h-4 w-4" />
          {isNowPlayingPanelActive && (
            <span className="absolute -bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[#1ed760]" />
          )}
        </button>

        <div
          className="group/vol relative flex items-center"
          onWheel={(e) => {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.05 : -0.05;
            const baseVol = engineState.muted ? 0 : engineState.volume;
            const nextVol = Math.max(0, Math.min(1, Math.round((baseVol + delta) * 100) / 100));
            if (engineState.muted && delta > 0) {
              toggleMute();
            }
            setVolume(nextVol);
          }}
        >
          <button
            type="button"
            onClick={toggleMute}
            title={t('playback.playerBar.volumeMuteTooltip', { percent: volumePercent })}
            className="rounded-full p-1.5 text-zinc-400 transition hover:text-white"
            aria-label={
              engineState.muted
                ? t('playback.playerBar.unmute')
                : t('playback.playerBar.mute')
            }
          >
            {engineState.muted || engineState.volume === 0 ? (
              <VolumeX className="h-4 w-4 text-zinc-400" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
          </button>

          <div className="group flex items-center">
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={engineState.muted ? 0 : engineState.volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              title={t('playback.playerBar.volumeTooltip', { percent: volumePercent })}
              aria-label={t('playback.playerBar.volumeTooltip', { percent: volumePercent })}
              style={
                {
                  '--slider-progress': `${volumePercent}%`,
                } as React.CSSProperties
              }
              className="spotify-slider h-1 w-24"
            />
          </div>

          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 rounded bg-[#282828] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white opacity-0 shadow-lg ring-1 ring-white/10 transition-opacity duration-150 group-hover/vol:opacity-100"
          >
            {volumePercent}%
          </span>
        </div>
      </div>
    </footer>
  );
};
