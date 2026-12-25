import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { HomeView } from './components/HomeView';
import { NowPlayingPanel } from './components/NowPlayingPanel';
import { PlayerBar } from './components/PlayerBar';
import { ProfileView } from './components/ProfileView';
import { SearchView } from './components/SearchView';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { TrackList } from './components/TrackList';
import { clamp } from './utils/math';
import { captureDropData } from './storage/libraryScanner';
import { PlayerProvider, usePlayer } from './state/usePlayer';
import { useKeyboardShortcuts } from './state/useKeyboardShortcuts';

function hasFilesPayload(dataTransfer: DataTransfer): boolean {
  return Array.from(dataTransfer.types || []).includes('Files');
}

function readStoredWidth(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? clamp(parsed, min, max) : fallback;
  } catch {
    return fallback;
  }
}

function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return raw === 'true';
  } catch {
    return fallback;
  }
}

const PlayerShell: React.FC = () => {
  useKeyboardShortcuts();
  const {
    t,
    activeView,
    rightPanelOpen,
    importCapturedDrop,
  } = usePlayer();
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const dragCounterRef = useRef(0);

  const [sidebarWidth, setSidebarWidth] = useState<number>(() =>
    readStoredWidth('deckmix:sidebarWidth', 288, 220, 460)
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() =>
    readStoredBool('deckmix:sidebarCollapsed', false)
  );
  const [rightPanelWidth, setRightPanelWidth] = useState<number>(() =>
    readStoredWidth('deckmix:rightPanelWidth', 330, 280, 560)
  );
  const [resizingSide, setResizingSide] = useState<'left' | 'right' | null>(null);
  const resizeStartRef = useRef<{ startX: number; initialWidth: number }>({
    startX: 0,
    initialWidth: 0,
  });

  // Canal pasivo con el servidor local para auto-apagado limpio al cerrar la ventana --app
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    let closed = false;
    let source: EventSource | null = null;
    try {
      source = new EventSource('/api/app-session/stream');
      source.onerror = () => {
        // Si el servidor devolvió 204 (modo dev manual), cerramos sin reintentar en bucle.
        if (!closed && source) {
          source.close();
          source = null;
        }
      };
    } catch {
      // Ignorar si el navegador bloquea EventSource
    }
    const closeStream = () => {
      closed = true;
      if (source) {
        source.close();
        source = null;
      }
    };
    window.addEventListener('pagehide', closeStream);
    return () => {
      window.removeEventListener('pagehide', closeStream);
      closeStream();
    };
  }, []);

  useEffect(() => {
    if (resizingSide === 'left') return;
    try {
      localStorage.setItem('deckmix:sidebarWidth', String(sidebarWidth));
    } catch {
      // Ignorar si el almacenamiento está restringido.
    }
  }, [resizingSide, sidebarWidth]);

  useEffect(() => {
    try {
      localStorage.setItem('deckmix:sidebarCollapsed', String(sidebarCollapsed));
    } catch {
      // Ignorar si el almacenamiento está restringido.
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (resizingSide === 'right') return;
    try {
      localStorage.setItem('deckmix:rightPanelWidth', String(rightPanelWidth));
    } catch {
      // Ignorar si el almacenamiento está restringido.
    }
  }, [resizingSide, rightPanelWidth]);

  useEffect(() => {
    if (!resizingSide) return;

    const handlePointerMove = (e: PointerEvent) => {
      const dx = e.clientX - resizeStartRef.current.startX;
      if (resizingSide === 'left') {
        setSidebarWidth(clamp(resizeStartRef.current.initialWidth + dx, 220, 460));
      } else {
        setRightPanelWidth(clamp(resizeStartRef.current.initialWidth - dx, 280, 560));
      }
    };

    const handlePointerUp = () => {
      setResizingSide(null);
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    window.addEventListener('blur', handlePointerUp);

    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
      window.removeEventListener('blur', handlePointerUp);
    };
  }, [resizingSide]);

  const handleToggleSidebarCollapse = useCallback(() => {
    setSidebarCollapsed((prev) => !prev);
  }, []);

  const startResize = (side: 'left' | 'right', clientX: number) => {
    resizeStartRef.current = {
      startX: clientX,
      initialWidth: side === 'left' ? sidebarWidth : rightPanelWidth,
    };
    setResizingSide(side);
  };

  const handleDragEnter = (e: React.DragEvent) => {
    if (!hasFilesPayload(e.dataTransfer)) return;
    e.preventDefault();
    dragCounterRef.current += 1;
    setIsDraggingFiles(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!hasFilesPayload(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!hasFilesPayload(e.dataTransfer)) return;
    e.preventDefault();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) {
      setIsDraggingFiles(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!hasFilesPayload(e.dataTransfer)) return;
    e.preventDefault();
    dragCounterRef.current = 0;
    setIsDraggingFiles(false);
    const captured = captureDropData(e.dataTransfer);
    void importCapturedDrop(captured);
  };

  return (
    <div
      className="relative flex h-screen w-screen flex-col overflow-hidden bg-black text-zinc-100"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {isDraggingFiles && (
        <div className="pointer-events-none fixed inset-3 z-50 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#1ed760] bg-black/90 backdrop-blur-sm">
          <Upload className="mb-3 h-10 w-10 text-[#1ed760]" />
          <p className="text-base font-semibold text-white">
            {t('playback.app.dropTitle')}
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            {t('playback.app.dropSupportedFormats')}
          </p>
        </div>
      )}

      <TopBar />

      <div className="flex min-h-0 flex-1 overflow-hidden px-2">
        <>
            <Sidebar
              width={sidebarCollapsed ? 76 : sidebarWidth}
              collapsed={sidebarCollapsed}
              onToggleCollapse={handleToggleSidebarCollapse}
            />

            {/* Separador redimensionable izquierdo */}
            {sidebarCollapsed ? (
              <div className="w-2 shrink-0" aria-hidden="true" />
            ) : (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label={t('playback.app.resizeSidebarAria')}
                onPointerDown={(e) => startResize('left', e.clientX)}
                className="group flex w-2 shrink-0 cursor-col-resize items-center justify-center"
              >
                <div
                  className={`h-16 w-0.5 rounded-full transition ${
                    resizingSide === 'left'
                      ? 'h-full bg-[#1ed760]'
                      : 'bg-transparent group-hover:h-full group-hover:bg-zinc-600'
                  }`}
                />
              </div>
            )}

            {activeView.kind === 'home' ? (
              <HomeView />
            ) : activeView.kind === 'search' ? (
              <SearchView />
            ) : activeView.kind === 'profile' ? (
              <ProfileView />
            ) : activeView.kind === 'settings' ? (
              <SettingsView />
            ) : (
              <TrackList />
            )}

            {rightPanelOpen && (
              <>
                {/* Separador redimensionable derecho */}
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={t('playback.app.resizeRightPanelAria')}
                  onPointerDown={(e) => startResize('right', e.clientX)}
                  className="group flex w-2 shrink-0 cursor-col-resize items-center justify-center"
                >
                  <div
                    className={`h-16 w-0.5 rounded-full transition ${
                      resizingSide === 'right'
                        ? 'h-full bg-[#1ed760]'
                        : 'bg-transparent group-hover:h-full group-hover:bg-zinc-600'
                    }`}
                  />
                </div>

                <NowPlayingPanel width={rightPanelWidth} />
              </>
            )}
          </>
      </div>

      <PlayerBar />
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <PlayerProvider>
      <PlayerShell />
    </PlayerProvider>
  );
};

export default App;
