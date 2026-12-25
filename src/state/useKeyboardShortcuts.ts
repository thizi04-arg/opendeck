import { useEffect } from 'react';
import { audioEngine } from '../audio/AudioEngine';
import { usePlayer } from './usePlayer';

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}

export function useKeyboardShortcuts(): void {
  const {
    togglePlayPause,
    toggleMute,
    playNext,
    playPrevious,
    setVolume,
    toggleShuffle,
    cycleRepeatMode,
    toggleLikeTrack,
    rightPanelOpen,
    rightPanelTab,
    openQueuePanel,
    setRightPanelOpen,
    stepUiZoom,
    resetUiZoom,
  } = usePlayer();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey) {
        const lowerKey = event.key.toLowerCase();
        if (lowerKey === 'k') {
          event.preventDefault();
          window.dispatchEvent(new CustomEvent('deckmix:focus-search'));
          return;
        }
        if (event.key === '+' || event.key === '=' || event.code === 'NumpadAdd') {
          event.preventDefault();
          stepUiZoom(1);
          return;
        }
        if (
          event.key === '-' ||
          event.key === '_' ||
          event.code === 'Minus' ||
          event.code === 'NumpadSubtract'
        ) {
          event.preventDefault();
          stepUiZoom(-1);
          return;
        }
        if (event.key === '0' || event.code === 'Digit0' || event.code === 'Numpad0') {
          event.preventDefault();
          resetUiZoom();
          return;
        }
        return;
      }

      if (isEditableElement(event.target)) return;

      if (event.key === '/' && !event.altKey) {
        event.preventDefault();
        window.dispatchEvent(new CustomEvent('deckmix:focus-search'));
        return;
      }

      if (event.altKey) return;

      // Saltos porcentuales 0%-90% con teclas numéricas
      if (!event.shiftKey && /^Digit[0-9]$/.test(event.code)) {
        const digit = Number(event.code.slice(5));
        const pos = audioEngine.getPosition();
        if (pos.duration > 0) {
          event.preventDefault();
          audioEngine.seek((pos.duration * digit) / 10);
        }
        return;
      }

      switch (event.code) {
        case 'Space': {
          event.preventDefault();
          if (event.repeat) return;
          void togglePlayPause();
          break;
        }
        case 'KeyM': {
          event.preventDefault();
          if (event.repeat) return;
          toggleMute();
          break;
        }
        case 'KeyN': {
          event.preventDefault();
          if (event.repeat) return;
          void playNext();
          break;
        }
        case 'KeyP': {
          event.preventDefault();
          if (event.repeat) return;
          void playPrevious();
          break;
        }
        case 'KeyS': {
          event.preventDefault();
          if (event.repeat) return;
          toggleShuffle();
          break;
        }
        case 'KeyR': {
          event.preventDefault();
          if (event.repeat) return;
          cycleRepeatMode();
          break;
        }
        case 'KeyG': {
          event.preventDefault();
          if (event.repeat) return;
          const activeId = audioEngine.getState().currentTrackId;
          if (activeId) {
            toggleLikeTrack(activeId);
          }
          break;
        }
        case 'KeyQ': {
          event.preventDefault();
          if (event.repeat) return;
          if (rightPanelOpen && rightPanelTab === 'queue') {
            setRightPanelOpen(false);
          } else {
            openQueuePanel();
          }
          break;
        }
        case 'KeyJ': {
          event.preventDefault();
          const pos = audioEngine.getPosition();
          audioEngine.seek(Math.max(0, pos.currentTime - 10));
          break;
        }
        case 'KeyK': {
          event.preventDefault();
          const pos = audioEngine.getPosition();
          if (pos.duration > 0) {
            audioEngine.seek(Math.min(pos.duration, pos.currentTime + 10));
          }
          break;
        }
        case 'ArrowRight': {
          event.preventDefault();
          if (event.shiftKey) {
            if (event.repeat) return;
            void playNext();
          } else {
            const pos = audioEngine.getPosition();
            audioEngine.seek(Math.min(pos.duration, pos.currentTime + 5));
          }
          break;
        }
        case 'ArrowLeft': {
          event.preventDefault();
          if (event.shiftKey) {
            if (event.repeat) return;
            void playPrevious();
          } else {
            const pos = audioEngine.getPosition();
            audioEngine.seek(Math.max(0, pos.currentTime - 5));
          }
          break;
        }
        case 'ArrowUp': {
          event.preventDefault();
          const currentVol = audioEngine.getState().volume;
          setVolume(Math.min(1, currentVol + 0.05));
          break;
        }
        case 'ArrowDown': {
          event.preventDefault();
          const currentVol = audioEngine.getState().volume;
          setVolume(Math.max(0, currentVol - 0.05));
          break;
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    cycleRepeatMode,
    openQueuePanel,
    playNext,
    playPrevious,
    resetUiZoom,
    rightPanelOpen,
    rightPanelTab,
    setRightPanelOpen,
    setVolume,
    stepUiZoom,
    toggleLikeTrack,
    toggleMute,
    togglePlayPause,
    toggleShuffle,
  ]);
}
