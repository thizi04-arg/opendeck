import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CopyCheck,
  Download,
  Eye,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderSync,
  Globe,
  HardDriveDownload,
  Keyboard,
  Moon,
  Pin,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Unlink,
  Upload,
  User,
  X,
} from 'lucide-react';
import { type AutoGainLevel } from '../audio/masterEq';
import { translate, type TranslationKey } from '../i18n';
import { UI_ZOOM_LEVELS, usePlayer } from '../state/usePlayer';
import { downloadDeckMixBackupJson } from '../storage/backup';
import { findDuplicateTrackGroups } from '../utils/duplicates';
import { formatTime } from '../utils/formatTime';
import { LinkFolderModal } from './LinkFolderModal';
import { UserAvatar } from './UserAvatar';

interface ToggleSwitchProps {
  checked: boolean;
  onChange: () => void;
  ariaLabel: string;
}

const ToggleSwitch: React.FC<ToggleSwitchProps> = ({ checked, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={onChange}
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
      checked ? 'bg-[#1ed760]' : 'bg-zinc-600'
    }`}
  >
    <span
      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
        checked ? 'translate-x-6' : 'translate-x-1'
      }`}
    />
  </button>
);

const AUTO_GAIN_LABEL_KEYS: Record<AutoGainLevel, TranslationKey> = {
  loud: 'settings.audio.autoGainLoud',
  normal: 'settings.audio.autoGainNormal',
  quiet: 'settings.audio.autoGainQuiet',
};

const KEYBOARD_SHORTCUT_KEYS: Array<{ keysKey: TranslationKey; actionKey: TranslationKey }> = [
  { keysKey: 'settings.shortcuts.space.keys', actionKey: 'settings.shortcuts.space.action' },
  { keysKey: 'settings.shortcuts.search.keys', actionKey: 'settings.shortcuts.search.action' },
  { keysKey: 'settings.shortcuts.next.keys', actionKey: 'settings.shortcuts.next.action' },
  { keysKey: 'settings.shortcuts.prev.keys', actionKey: 'settings.shortcuts.prev.action' },
  { keysKey: 'settings.shortcuts.seek5.keys', actionKey: 'settings.shortcuts.seek5.action' },
  { keysKey: 'settings.shortcuts.seek10.keys', actionKey: 'settings.shortcuts.seek10.action' },
  { keysKey: 'settings.shortcuts.percent.keys', actionKey: 'settings.shortcuts.percent.action' },
  { keysKey: 'settings.shortcuts.volume.keys', actionKey: 'settings.shortcuts.volume.action' },
  { keysKey: 'settings.shortcuts.mute.keys', actionKey: 'settings.shortcuts.mute.action' },
  { keysKey: 'settings.shortcuts.shuffle.keys', actionKey: 'settings.shortcuts.shuffle.action' },
  { keysKey: 'settings.shortcuts.repeat.keys', actionKey: 'settings.shortcuts.repeat.action' },
  { keysKey: 'settings.shortcuts.like.keys', actionKey: 'settings.shortcuts.like.action' },
  { keysKey: 'settings.shortcuts.queue.keys', actionKey: 'settings.shortcuts.queue.action' },
  { keysKey: 'settings.shortcuts.zoom.keys', actionKey: 'settings.shortcuts.zoom.action' },
  {
    keysKey: 'settings.shortcuts.zoomReset.keys',
    actionKey: 'settings.shortcuts.zoomReset.action',
  },
];

export const SettingsView: React.FC = () => {
  const {
    userProfile,
    language,
    setLanguage,
    t,
    uiZoomPercent,
    setUiZoomPercent,
    resetUiZoom,
    tracks,
    analysesById,
    availableTrackIds,
    listeningStats,
    autoGainEnabled,
    toggleAutoGain,
    autoGainLevel,
    setAutoGainLevel,
    simpleCrossfadeSec,
    setSimpleCrossfadeSec,
    monoAudioEnabled,
    toggleMonoAudio,
    sleepTimerMode,
    sleepTimerRemainingSec,
    setSleepTimerMinutes,
    setSleepTimerEndOfTrack,
    autoplayEnabled,
    toggleAutoplay,
    autoPlaylistsEnabled,
    toggleAutoPlaylists,
    syncAutoPlaylistsNow,
    playlists,
    rightPanelOpen,
    setRightPanelOpen,
    folderName,
    folderPermission,
    bridgeAvailable,
    bridgeNativePickerAvailable,
    bridgeFolderPaths,
    addFolderWithNativePicker,
    removeBridgeFolderPath,
    unlinkBridgeFolder,
    rescanBridgeFolder,
    repairLibraryMetadataAndCovers,
    reconnectSavedFolder,
    importFromFileList,
    clearLibrary,
    hiddenTrackIds,
    hideDuplicateTracks,
    restoreHiddenTracks,
    exportFullBackupJson,
    importFullBackupJson,
    setActiveView,
  } = usePlayer();

  const [filterQuery, setFilterQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [duplicatesOpen, setDuplicatesOpen] = useState(false);

  const dirInputRef = useRef<HTMLInputElement>(null);
  const filesInputRef = useRef<HTMLInputElement>(null);
  const fullBackupInputRef = useRef<HTMLInputElement>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const el = dirInputRef.current;
    if (!el) return;
    el.setAttribute('webkitdirectory', '');
    el.setAttribute('directory', '');
    (el as HTMLInputElement & { webkitdirectory: boolean }).webkitdirectory = true;
  }, []);

  useEffect(() => {
    if (searchOpen) {
      filterInputRef.current?.focus();
    }
  }, [searchOpen]);

  const showFeedback = (msg: string) => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    setFeedback(msg);
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback((curr) => (curr === msg ? null : curr));
      feedbackTimerRef.current = null;
    }, 3200);
  };

  const q = filterQuery.trim().toLowerCase();
  const matchesSection = (...keywords: string[]) => {
    if (!q) return true;
    return keywords.some((kw) => kw.toLowerCase().includes(q));
  };

  const handleOpenFolderSession = () => {
    dirInputRef.current?.click();
  };


  const duplicateGroups = useMemo(() => {
    if (!duplicatesOpen) return [];
    return findDuplicateTrackGroups({
      tracks,
      availableTrackIds,
      analysesById,
      listeningStats,
    });
  }, [analysesById, availableTrackIds, duplicatesOpen, listeningStats, tracks]);

  const handleExportFullBackup = () => {
    const json = exportFullBackupJson();
    downloadDeckMixBackupJson(json);
    showFeedback(t('settings.backup.exportedFeedback'));
  };

  const handleImportFullBackup = async (file: File) => {
    const confirmed = window.confirm(t('settings.backup.confirmRestore'));
    if (!confirmed) return;
    try {
      const text = await file.text();
      const summary = await importFullBackupJson(text);
      showFeedback(
        t('settings.backup.restoredFeedback', {
          playlists: summary.playlists,
          transitions: summary.transitions,
          analyses: summary.analyses,
          liked: summary.liked,
        })
      );
    } catch (err) {
      showFeedback(err instanceof Error ? err.message : t('settings.backup.restoreError'));
    }
  };

  const handleKeepOneDuplicate = async (keepId: string, allIds: string[], title: string) => {
    const duplicateIds = allIds.filter((id) => id !== keepId);
    if (duplicateIds.length === 0) return;
    const confirmed = window.confirm(
      duplicateIds.length === 1
        ? t('settings.duplicates.confirmKeepSingle', { title })
        : t('settings.duplicates.confirmKeepPlural', { title, count: duplicateIds.length })
    );
    if (!confirmed) return;
    const res = await hideDuplicateTracks(keepId, duplicateIds);
    showFeedback(
      res.updatedPlaylists > 0
        ? t('settings.duplicates.keptWithPlaylists', {
            hidden: res.hiddenCount,
            playlists: res.updatedPlaylists,
          })
        : t('settings.duplicates.keptOnly', { hidden: res.hiddenCount })
    );
  };

  const handleRestoreHiddenTracks = () => {
    if (hiddenTrackIds.size === 0) return;
    const confirmed = window.confirm(
      t('settings.duplicates.confirmRestore', { count: hiddenTrackIds.size })
    );
    if (!confirmed) return;
    const restored = restoreHiddenTracks();
    showFeedback(t('settings.duplicates.restoredFeedback', { count: restored }));
  };

  const autoPlaylistCount = useMemo(
    () => playlists.filter((p) => Boolean(p.autoRule)).length,
    [playlists]
  );

  const handleClearLibrary = () => {
    // clearLibrary en usePlayer solicita confirmación explícita con window.confirm.
    void clearLibrary();
  };

  const handleRemoveBridgeFolder = (folderPath: string) => {
    const confirmed = window.confirm(
      t('settings.library.confirmRemoveFolder', { path: folderPath })
    );
    if (!confirmed) return;
    void removeBridgeFolderPath(folderPath);
  };

  const showProfile = matchesSection(
    'profile',
    'perfil',
    'avatar',
    'photo',
    'foto',
    'picture',
    'letter',
    'letra',
    'initial',
    'color',
    'account',
    'cuenta',
    'name',
    'nombre'
  );
  const showLibrary = matchesSection(
    'library',
    'biblioteca',
    'folder',
    'folders',
    'carpeta',
    'carpetas',
    'pinned',
    'carpeta fija',
    'f5',
    'reload',
    'path',
    'ruta',
    'files',
    'archivos',
    'import',
    'importar',
    'clear',
    'limpiar',
    'scan',
    'rescan',
    'escanear',
    'covers',
    'portadas',
    'caratulas',
    'carátulas',
    'metadata',
    'metadatos',
    'disk',
    'disco'
  );
  const showAudio = matchesSection(
    'audio',
    'playback',
    'reproduccion',
    'reproducción',
    'autoplay',
    'radio',
    'crossfade',
    'gapless',
    'mono',
    'timer',
    'temporizador',
    'sleep',
    'apagado',
    'auto-gain',
    'lufs',
    'volume',
    'volumen',
    'normalize',
    'normalizacion',
    'normalización',
    'panel',
    'now playing',
    'mix',
    'mixear',
    'playlist',
    'playlists',
    'auto-create',
    'auto-crear',
    'plays',
    'reproducciones',
    'automatic',
    'automaticas',
    'automáticas',
    'history',
    'historial'
  );
  const showEq = matchesSection(
    'equalizer',
    'ecualizador',
    'eq',
    'bass',
    'bajos',
    'graves',
    'treble',
    'agudos',
    'audio',
    'bands',
    'bandas',
    'graphic',
    'grafico',
    'gráfico',
    'master'
  );
  const showLanguage = matchesSection(
    'idioma',
    'language',
    'ingles',
    'inglés',
    'english',
    'espanol',
    'español',
    'spanish',
    'translate',
    'translation',
    'traduccion',
    'traducción'
  );
  const showZoom = matchesSection(
    'zoom',
    'scale',
    'escala',
    'size',
    'tamano',
    'tamaño',
    'compact',
    'compacto',
    'default',
    'predeterminado',
    'spacious',
    'espaciado',
    'view',
    'display',
    'visualizacion',
    'visualización',
    'screen',
    'pantalla',
    'interface',
    'interfaz'
  );
  const showDsp = matchesSection(
    'analysis',
    'analyze',
    'analisis',
    'análisis',
    'dsp',
    'bpm',
    'key',
    'tono',
    'camelot',
    'vocal',
    'vocals',
    'voz'
  );
  const showDuplicates = matchesSection(
    'duplicates',
    'duplicate',
    'duplicados',
    'duplicadas',
    'cleanup',
    'limpieza',
    'copies',
    'copias',
    'hidden',
    'ocultas',
    'library',
    'biblioteca'
  );
  const showTransitions = matchesSection(
    'transitions',
    'transiciones',
    'mix',
    'json',
    'export',
    'exportar',
    'import',
    'importar',
    'backup',
    'respaldo'
  );
  const showBackup = matchesSection(
    'backup',
    'respaldo',
    'migration',
    'migracion',
    'migración',
    'profile',
    'perfil',
    'json',
    'export',
    'exportar',
    'import',
    'importar',
    'restore',
    'restaurar'
  );
  const showShortcuts = matchesSection(
    'shortcuts',
    'atajos',
    'keyboard',
    'teclado',
    'about',
    'acerca',
    'hotkeys'
  );

  const noResults =
    !showProfile &&
    !showLanguage &&
    !showZoom &&
    !showLibrary &&
    !showAudio &&
    !showEq &&
    !showDsp &&
    !showDuplicates &&
    !showTransitions &&
    !showBackup &&
    !showShortcuts;

  return (
    <main className="flex min-w-0 flex-1 flex-col overflow-y-auto rounded-lg bg-[#121212] px-6 py-8 sm:px-10">
      <div className="mx-auto w-full max-w-3xl space-y-8 pb-10">
        {/* Cabecera estilo Spotify Configuración + Buscador */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-3xl font-black tracking-tight text-white">{t('settings.title')}</h1>

          <div className="flex items-center gap-2">
            {searchOpen ? (
              <div className="flex items-center gap-2 rounded-full bg-[#242424] px-3 py-1.5 ring-1 ring-white/15">
                <Search className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                <input
                  ref={filterInputRef}
                  type="text"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  placeholder={t('settings.search.placeholder')}
                  className="w-44 bg-transparent text-xs text-white placeholder-zinc-400 outline-none sm:w-56"
                />
                <button
                  type="button"
                  onClick={() => {
                    setFilterQuery('');
                    setSearchOpen(false);
                  }}
                  aria-label={t('settings.search.closeAria')}
                  className="text-zinc-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                title={t('settings.search.openAria')}
                aria-label={t('settings.search.openAria')}
                className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-300 transition hover:bg-white/10 hover:text-white"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {feedback && (
          <div className="flex items-center gap-2 rounded-lg border border-[#1ed760]/30 bg-[#1ed760]/10 px-4 py-2.5 text-xs font-medium text-[#1ed760]">
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{feedback}</span>
          </div>
        )}

        {noResults && (
          <div className="rounded-lg bg-[#181818] px-5 py-8 text-center text-sm text-zinc-400">
            {t('settings.search.noResults', { query: filterQuery })}
          </div>
        )}

        {/* 1. Perfil */}
        {showProfile && (
          <section className="space-y-4">
            <h2 className="text-base font-bold text-white">{t('settings.profile.title')}</h2>

            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07] pb-5">
              <div className="flex min-w-0 items-center gap-3">
                <UserAvatar profile={userProfile} sizeClass="h-11 w-11" textClass="text-sm" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">
                    {userProfile.displayName}
                  </p>
                  <p className="text-xs text-zinc-400">{t('settings.profile.subtitle')}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setActiveView({ kind: 'profile' })}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-zinc-600 px-4 py-1.5 text-xs font-bold text-white transition hover:scale-[1.02] hover:border-white"
              >
                <User className="h-3.5 w-3.5" aria-hidden="true" />
                {t('settings.profile.edit')}
              </button>
            </div>
          </section>
        )}

        {/* 1.2. Idioma / Language */}
        {showLanguage && (
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-[#1ed760]" aria-hidden="true" />
              <h2 className="text-base font-bold text-white">{t('settings.language.title')}</h2>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[#181818] p-4">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-white">
                  {t('settings.language.title')}
                </p>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {t('settings.language.subtitle')}
                </p>
              </div>

              <div
                role="radiogroup"
                aria-label={t('settings.language.title')}
                className="inline-flex rounded-full bg-[#121212] p-1 ring-1 ring-white/10"
              >
                {(
                  [
                    { code: 'en', label: t('common.languageEnglish') },
                    { code: 'es', label: t('common.languageSpanish') },
                  ] as const
                ).map((option) => {
                  const active = language === option.code;
                  return (
                    <button
                      key={option.code}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => {
                        if (language === option.code) return;
                        setLanguage(option.code);
                        showFeedback(
                          translate(option.code, 'settings.language.changed', {
                            label: option.label,
                          })
                        );
                      }}
                      className={`rounded-full px-4 py-1.5 text-xs font-bold transition ${
                        active
                          ? 'bg-[#1ed760] text-black shadow'
                          : 'text-zinc-300 hover:text-white'
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* 1.5. Nivel de zoom (estilo Spotify) */}
        {showZoom && (
          <section className="space-y-4">
            <div className="space-y-2">
              <h2 className="text-base font-bold text-white">{t('settings.zoom.title')}</h2>
              <p className="text-xs leading-relaxed text-zinc-300">
                {t('settings.zoom.description')}
              </p>
              <p className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-300">
                <span>{t('settings.zoom.shortcutPrefix')}</span>
                <kbd className="rounded border border-zinc-500/80 bg-[#121212] px-1.5 py-0.5 font-sans text-[11px] font-semibold text-white">
                  Ctrl
                </kbd>
                <kbd className="rounded border border-zinc-500/80 bg-[#121212] px-2 py-0.5 font-sans text-[11px] font-semibold text-white">
                  -
                </kbd>
                <span>{t('settings.zoom.shortcutOr')}</span>
                <kbd className="rounded border border-zinc-500/80 bg-[#121212] px-1.5 py-0.5 font-sans text-[11px] font-semibold text-white">
                  Ctrl
                </kbd>
                <kbd className="rounded border border-zinc-500/80 bg-[#121212] px-2 py-0.5 font-sans text-[11px] font-semibold text-white">
                  +
                </kbd>
                <span>.</span>
              </p>
            </div>

            <div className="space-y-6 rounded-xl bg-[#181818] px-5 py-6 sm:px-7">
              {/* Tres previsualizaciones de densidad */}
              <div className="grid grid-cols-3 gap-3 text-center">
                {/* Compacto */}
                <button
                  type="button"
                  onClick={() => setUiZoomPercent(80)}
                  className="group flex flex-col items-center gap-2.5 focus:outline-none"
                >
                  <div
                    className={`flex h-16 w-24 flex-col gap-1 rounded border bg-[#121212] p-1.5 transition ${
                      uiZoomPercent <= 90
                        ? 'border-zinc-300 ring-1 ring-[#1ed760]/40'
                        : 'border-zinc-600/80 group-hover:border-zinc-400'
                    }`}
                    aria-hidden="true"
                  >
                    <div className="grid grid-cols-4 gap-0.5">
                      {Array.from({ length: 8 }).map((_, idx) => (
                        <span key={idx} className="h-1 rounded-[1px] bg-zinc-500/60" />
                      ))}
                    </div>
                    <div className="grid flex-1 grid-cols-5 gap-0.5">
                      {Array.from({ length: 15 }).map((_, idx) => (
                        <span key={idx} className="rounded-[1px] bg-zinc-500/45" />
                      ))}
                    </div>
                  </div>
                  <span
                    className={`text-xs font-bold transition ${
                      uiZoomPercent <= 90 ? 'text-white' : 'text-zinc-300 group-hover:text-white'
                    }`}
                  >
                    {t('settings.zoom.compact')}
                  </span>
                </button>

                {/* Predeterminado */}
                <button
                  type="button"
                  onClick={() => setUiZoomPercent(100)}
                  className="group flex flex-col items-center gap-2.5 focus:outline-none"
                >
                  <div
                    className={`flex h-16 w-24 flex-col gap-1.5 rounded border bg-[#121212] p-1.5 transition ${
                      uiZoomPercent === 100
                        ? 'border-zinc-300 ring-1 ring-[#1ed760]/40'
                        : 'border-zinc-600/80 group-hover:border-zinc-400'
                    }`}
                    aria-hidden="true"
                  >
                    <div className="grid grid-cols-3 gap-1">
                      {Array.from({ length: 6 }).map((_, idx) => (
                        <span key={idx} className="h-1.5 rounded-[1px] bg-zinc-500/60" />
                      ))}
                    </div>
                    <div className="grid flex-1 grid-cols-4 gap-1">
                      {Array.from({ length: 8 }).map((_, idx) => (
                        <span key={idx} className="rounded-[1px] bg-zinc-500/45" />
                      ))}
                    </div>
                  </div>
                  <span
                    className={`text-xs font-bold transition ${
                      uiZoomPercent === 100 ? 'text-white' : 'text-zinc-300 group-hover:text-white'
                    }`}
                  >
                    {t('settings.zoom.default')}
                  </span>
                </button>

                {/* Espaciado */}
                <button
                  type="button"
                  onClick={() => setUiZoomPercent(120)}
                  className="group flex flex-col items-center gap-2.5 focus:outline-none"
                >
                  <div
                    className={`flex h-16 w-24 flex-col gap-1.5 rounded border bg-[#121212] p-1.5 transition ${
                      uiZoomPercent >= 110
                        ? 'border-zinc-300 ring-1 ring-[#1ed760]/40'
                        : 'border-zinc-600/80 group-hover:border-zinc-400'
                    }`}
                    aria-hidden="true"
                  >
                    <div className="grid grid-cols-2 gap-1">
                      {Array.from({ length: 8 }).map((_, idx) => (
                        <span key={idx} className="h-1 rounded-[1px] bg-zinc-500/60" />
                      ))}
                    </div>
                    <div className="grid flex-1 grid-cols-3 gap-1">
                      {Array.from({ length: 3 }).map((_, idx) => (
                        <span key={idx} className="rounded-[1px] bg-zinc-500/45" />
                      ))}
                    </div>
                  </div>
                  <span
                    className={`text-xs font-bold transition ${
                      uiZoomPercent >= 110 ? 'text-white' : 'text-zinc-300 group-hover:text-white'
                    }`}
                  >
                    {t('settings.zoom.spacious')}
                  </span>
                </button>
              </div>

              {/* Barra escalonada de 70 % a 130 % */}
              <div
                role="radiogroup"
                aria-label={t('settings.zoom.groupAria')}
                className="relative flex items-start justify-between px-1 sm:px-4"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-[7px] right-6 left-6 h-px bg-zinc-700/80"
                />
                {UI_ZOOM_LEVELS.map((level) => {
                  const active = uiZoomPercent === level;
                  return (
                    <button
                      key={level}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setUiZoomPercent(level)}
                      className="group relative z-10 flex flex-col items-center gap-2 focus:outline-none"
                    >
                      <span
                        className={`block h-4 w-4 rounded-full transition ${
                          active
                            ? 'border-[4px] border-[#1ed760] bg-[#181818]'
                            : 'border border-zinc-400 bg-[#181818] group-hover:border-white'
                        }`}
                      />
                      <span
                        className={`text-[11px] tabular-nums transition sm:text-xs ${
                          active
                            ? 'font-semibold text-white'
                            : 'text-zinc-400 group-hover:text-zinc-200'
                        }`}
                      >
                        {level} %
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={uiZoomPercent === 100}
                  onClick={resetUiZoom}
                  className="rounded-full border border-zinc-500 px-5 py-1.5 text-xs font-bold text-white transition hover:border-white disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {t('common.reset')}
                </button>
              </div>
            </div>
          </section>
        )}

        {/* 2. Biblioteca local y carpetas (Carpeta fija + Carpeta + Archivos + Limpiar) */}
        {showLibrary && (
          <section className="space-y-5">
            <h2 className="text-base font-bold text-white">{t('settings.library.title')}</h2>

            {bridgeAvailable && (
              <div className="flex flex-col gap-3.5 rounded-lg bg-[#181818] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Pin
                        className={`h-4 w-4 shrink-0 ${
                          bridgeFolderPaths.length > 0 ? 'text-[#1ed760]' : 'text-zinc-400'
                        }`}
                        aria-hidden="true"
                      />
                      <p className="text-sm font-semibold text-white">
                        {t('settings.library.pinnedTitle')}
                      </p>
                    </div>
                    <p className="mt-1 text-xs text-zinc-400">
                      {bridgeFolderPaths.length > 0
                        ? bridgeFolderPaths.length === 1
                          ? t('settings.library.pinnedCountSingle', {
                              count: bridgeFolderPaths.length,
                            })
                          : t('settings.library.pinnedCountPlural', {
                              count: bridgeFolderPaths.length,
                            })
                        : t('settings.library.pinnedEmpty')}
                    </p>
                  </div>
                </div>

                {bridgeFolderPaths.length > 0 && (
                  <div className="space-y-1.5">
                    {bridgeFolderPaths.map((folderPath) => (
                      <div
                        key={folderPath}
                        className="flex items-center justify-between gap-3 rounded-md bg-[#121212] px-3 py-2"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <Folder className="h-3.5 w-3.5 shrink-0 text-[#1ed760]" aria-hidden="true" />
                          <span
                            className="min-w-0 flex-1 truncate text-xs font-medium text-zinc-200"
                            title={folderPath}
                          >
                            {folderPath}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveBridgeFolder(folderPath)}
                          title={t('settings.library.removeFolderTitle', { path: folderPath })}
                          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-zinc-700 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-rose-500/60 hover:text-rose-300"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          {t('settings.library.remove')}
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {bridgeNativePickerAvailable ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void addFolderWithNativePicker()}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#1ed760] px-4 py-1.5 text-xs font-bold text-black transition hover:bg-[#1fdf64]"
                      >
                        <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        {t('settings.library.addFolder')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setLinkModalOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-zinc-600 px-3.5 py-1.5 text-xs font-semibold text-zinc-100 transition hover:border-white"
                      >
                        {t('settings.library.pastePath')}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setLinkModalOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#1ed760] px-4 py-1.5 text-xs font-bold text-black transition hover:bg-[#1fdf64]"
                    >
                      <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      {t('settings.library.addFolderPath')}
                    </button>
                  )}
                  {bridgeFolderPaths.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => void rescanBridgeFolder()}
                        title={t('settings.library.rescanTitle')}
                        className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-zinc-500 hover:text-white"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        {t('settings.library.rescan')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void repairLibraryMetadataAndCovers(true)}
                        title={t('settings.library.repairCoversTitle')}
                        className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-zinc-500 hover:text-white"
                      >
                        {t('settings.library.repairCovers')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(t('settings.library.confirmUnlinkAll'))) {
                            void unlinkBridgeFolder();
                          }
                        }}
                        title={t('settings.library.unlinkAllTitle')}
                        className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 px-3 py-1.5 text-xs font-semibold text-zinc-300 transition hover:border-rose-500/60 hover:text-rose-300"
                      >
                        <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
                        {t('settings.library.removeAll')}
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Abrir carpeta temporal */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-zinc-100">
                  {t('settings.library.sessionFolderTitle')}
                </p>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {folderName
                    ? tracks.length === 1
                      ? t('settings.library.sessionFolderLoadedSingle', {
                          name: folderName,
                          count: tracks.length,
                        })
                      : t('settings.library.sessionFolderLoadedPlural', {
                          name: folderName,
                          count: tracks.length,
                        })
                    : t('settings.library.sessionFolderEmpty')}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {folderPermission === 'prompt' && folderName && (
                  <button
                    type="button"
                    onClick={() => void reconnectSavedFolder()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-3.5 py-1.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/30"
                  >
                    <FolderSync className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('settings.library.reconnect')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleOpenFolderSession}
                  className="inline-flex items-center gap-1.5 rounded-full border border-zinc-600 px-4 py-1.5 text-xs font-bold text-white transition hover:border-white"
                >
                  <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('settings.library.openFolder')}
                </button>
              </div>
            </div>

            {/* Importar archivos sueltos */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-zinc-100">
                  {t('settings.library.importFilesTitle')}
                </p>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {t('settings.library.importFilesSubtitle')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => filesInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-full border border-zinc-600 px-4 py-1.5 text-xs font-bold text-white transition hover:border-white"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                {t('settings.library.chooseFiles')}
              </button>
            </div>

            {/* Limpiar biblioteca */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07] pb-5">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-zinc-100">
                  {t('settings.library.clearTitle')}
                </p>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {t('settings.library.clearSubtitle')}
                </p>
              </div>
              <button
                type="button"
                disabled={tracks.length === 0}
                onClick={handleClearLibrary}
                className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/50 px-4 py-1.5 text-xs font-bold text-rose-300 transition hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                {t('settings.library.clearButton')}
              </button>
            </div>
          </section>
        )}

        {/* 3. Audio, Reproducción y Vista */}
        {showAudio && (
          <section className="space-y-5">
            <h2 className="text-base font-bold text-white">{t('settings.audio.title')}</h2>

            {/* Crossfade simple (activado por defecto en 4s cuando Mixear está apagado) */}
            <div className="space-y-2.5 rounded-lg bg-[#181818] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-white">
                    {t('settings.audio.crossfadeTitle')}
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    {t('settings.audio.crossfadeSubtitle')}
                  </p>
                </div>
                <span className="rounded-full bg-[#121212] px-3 py-1 text-xs font-bold tabular-nums text-[#1ed760]">
                  {simpleCrossfadeSec === 0
                    ? t('settings.audio.crossfadeGapless')
                    : t('settings.audio.crossfadeSec', { sec: simpleCrossfadeSec })}
                </span>
              </div>

              <div className="flex items-center gap-3 pt-1">
                <span className="w-7 text-[11px] tabular-nums text-zinc-400">0 s</span>
                <input
                  type="range"
                  min={0}
                  max={12}
                  step={1}
                  value={simpleCrossfadeSec}
                  onChange={(e) => setSimpleCrossfadeSec(Number(e.target.value))}
                  aria-label={t('settings.audio.crossfadeRangeAria')}
                  style={
                    {
                      '--slider-progress': `${(simpleCrossfadeSec / 12) * 100}%`,
                    } as React.CSSProperties
                  }
                  className="spotify-slider h-1.5 flex-1"
                />
                <span className="w-8 text-right text-[11px] tabular-nums text-zinc-400">12 s</span>
              </div>
            </div>

            {/* Auto-Gain LUFS + 3 niveles */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-zinc-100">
                    {t('settings.audio.autoGainTitle')}
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    {t('settings.audio.autoGainSubtitle')}
                  </p>
                </div>
                <ToggleSwitch
                  checked={autoGainEnabled}
                  onChange={toggleAutoGain}
                  ariaLabel={t('settings.audio.autoGainAria')}
                />
              </div>

              {autoGainEnabled && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#181818] px-4 py-3">
                  <span className="text-xs font-medium text-zinc-300">
                    {t('settings.audio.autoGainLevelLabel')}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['loud', 'normal', 'quiet'] as AutoGainLevel[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setAutoGainLevel(lvl)}
                        className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                          autoGainLevel === lvl
                            ? 'bg-white text-black'
                            : 'bg-[#121212] text-zinc-300 hover:bg-zinc-800 hover:text-white'
                        }`}
                      >
                        {t(AUTO_GAIN_LABEL_KEYS[lvl])}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Autoplay / Radio automática */}
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-zinc-100">
                  {t('settings.audio.autoplayTitle')}
                </p>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {t('settings.audio.autoplaySubtitle')}
                </p>
              </div>
              <ToggleSwitch
                checked={autoplayEnabled}
                onChange={toggleAutoplay}
                ariaLabel={t('settings.audio.autoplayAria')}
              />
            </div>

            {/* Auto-crear playlists según reproducciones */}
            <div className="space-y-3 rounded-lg bg-[#181818] p-4">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 shrink-0 text-[#1ed760]" aria-hidden="true" />
                    <p className="text-sm font-semibold text-white">
                      {t('settings.audio.autoPlaylistsTitle')}
                    </p>
                  </div>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    {t('settings.audio.autoPlaylistsSubtitle')}
                  </p>
                </div>
                <ToggleSwitch
                  checked={autoPlaylistsEnabled}
                  onChange={toggleAutoPlaylists}
                  ariaLabel={t('settings.audio.autoPlaylistsAria')}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <span className="text-[11px] text-zinc-400">
                  {autoPlaylistCount === 1
                    ? t('settings.audio.autoPlaylistsCountSingle', { count: autoPlaylistCount })
                    : t('settings.audio.autoPlaylistsCountPlural', { count: autoPlaylistCount })}
                </span>
                <button
                  type="button"
                  disabled={tracks.length === 0}
                  onClick={async () => {
                    const res = await syncAutoPlaylistsNow({
                      createMissingDefaults: true,
                      silent: false,
                    });
                    if (res.created > 0 || res.updated > 0) {
                      showFeedback(
                        t('settings.audio.autoPlaylistsSyncFeedback', {
                          created: res.created,
                          updated: res.updated,
                        })
                      );
                    } else {
                      showFeedback(t('settings.audio.autoPlaylistsNoChanges'));
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-zinc-600 px-3.5 py-1.5 text-xs font-semibold text-zinc-100 transition hover:border-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('settings.audio.autoPlaylistsSyncButton')}
                </button>
              </div>
            </div>

            {/* Audio Mono */}
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-zinc-100">
                  {t('settings.audio.monoTitle')}
                </p>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {t('settings.audio.monoSubtitle')}
                </p>
              </div>
              <ToggleSwitch
                checked={monoAudioEnabled}
                onChange={toggleMonoAudio}
                ariaLabel={t('settings.audio.monoAria')}
              />
            </div>

            {/* Temporizador de apagado */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <Moon className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                  <p className="text-sm font-medium text-zinc-100">
                    {t('settings.audio.sleepTimerTitle')}
                  </p>
                </div>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {sleepTimerMode === 'end-of-track'
                    ? t('settings.audio.sleepTimerEndOfTrackActive')
                    : sleepTimerMode === 'minutes' && sleepTimerRemainingSec !== null
                      ? t('settings.audio.sleepTimerMinutesActive', {
                          time: formatTime(sleepTimerRemainingSec),
                        })
                      : t('settings.audio.sleepTimerIdle')}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSleepTimerMinutes(null)}
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold transition ${
                    sleepTimerMode === 'off'
                      ? 'bg-white text-black'
                      : 'bg-[#181818] text-zinc-300 hover:bg-zinc-800'
                  }`}
                >
                  {t('settings.audio.sleepTimerOff')}
                </button>
                {[15, 30, 45, 60].map((min) => (
                  <button
                    key={min}
                    type="button"
                    onClick={() => setSleepTimerMinutes(min)}
                    className="rounded-full bg-[#181818] px-2.5 py-1 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-800 hover:text-white"
                  >
                    {min}m
                  </button>
                ))}
                <button
                  type="button"
                  onClick={setSleepTimerEndOfTrack}
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold transition ${
                    sleepTimerMode === 'end-of-track'
                      ? 'bg-[#1ed760] text-black'
                      : 'bg-[#181818] text-zinc-300 hover:bg-zinc-800'
                  }`}
                >
                  {t('settings.audio.sleepTimerEndTrack')}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-zinc-100">
                  {t('settings.audio.rightPanelTitle')}
                </p>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {t('settings.audio.rightPanelSubtitle')}
                </p>
              </div>
              <ToggleSwitch
                checked={rightPanelOpen}
                onChange={() => setRightPanelOpen(!rightPanelOpen)}
                ariaLabel={t('settings.audio.rightPanelAria')}
              />
            </div>

          </section>
        )}

        {/* 6. Detector de canciones duplicadas */}
        {showDuplicates && (
          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <CopyCheck className="h-4 w-4 text-[#1ed760]" aria-hidden="true" />
              <h2 className="text-base font-bold text-white">{t('settings.duplicates.title')}</h2>
            </div>

            <div className="space-y-4 rounded-xl bg-[#181818] p-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-white">
                    {duplicatesOpen
                      ? duplicateGroups.length > 0
                        ? duplicateGroups.length === 1
                          ? t('settings.duplicates.foundSingle', {
                              count: duplicateGroups.length,
                            })
                          : t('settings.duplicates.foundPlural', {
                              count: duplicateGroups.length,
                            })
                        : t('settings.duplicates.noneVisible')
                      : t('settings.duplicates.scanPrompt')}
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    {t('settings.duplicates.subtitle')}
                    {hiddenTrackIds.size > 0
                      ? hiddenTrackIds.size === 1
                        ? t('settings.duplicates.hiddenCountSingle', {
                            count: hiddenTrackIds.size,
                          })
                        : t('settings.duplicates.hiddenCountPlural', {
                            count: hiddenTrackIds.size,
                          })
                      : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={tracks.length < 2 && !duplicatesOpen}
                    onClick={() => setDuplicatesOpen((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-bold text-black transition hover:scale-[1.02] hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <CopyCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    {duplicatesOpen
                      ? t('settings.duplicates.hideList')
                      : t('settings.duplicates.findDuplicates')}
                  </button>

                  {hiddenTrackIds.size > 0 && (
                    <button
                      type="button"
                      onClick={handleRestoreHiddenTracks}
                      className="inline-flex items-center gap-1.5 rounded-full border border-zinc-600 px-3.5 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-white hover:text-white"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      {t('settings.duplicates.restoreHidden', { count: hiddenTrackIds.size })}
                    </button>
                  )}
                </div>
              </div>

              {duplicatesOpen && (
                duplicateGroups.length === 0 ? (
                  <p className="rounded-lg border border-white/5 bg-[#121212] px-3.5 py-3 text-xs text-zinc-400">
                    {t('settings.duplicates.emptyResult')}
                  </p>
                ) : (
                  <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
                    {duplicateGroups.map((group) => {
                      const allGroupIds = group.tracks.map((track) => track.id);
                      return (
                        <div
                          key={group.id}
                          className="space-y-2.5 rounded-lg border border-white/10 bg-[#121212] p-3.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-bold text-white">
                                {group.displayTitle}
                              </p>
                              <p className="truncate text-xs text-zinc-400">
                                {group.displayArtist}
                              </p>
                            </div>
                            <span className="shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-200">
                              {t('settings.duplicates.copiesCount', {
                                count: group.tracks.length,
                              })}
                            </span>
                          </div>

                          <div className="space-y-1.5">
                            {group.tracks.map((track) => {
                              const isRecommended = track.id === group.recommendedKeepId;
                              const isAvailable = availableTrackIds.has(track.id);
                              const extLabel =
                                track.fileName.split('.').pop()?.toUpperCase() || 'AUDIO';
                              const estimatedKbps =
                                track.duration > 0 && track.fileSize > 0
                                  ? Math.round((track.fileSize * 8) / track.duration / 1000)
                                  : null;
                              return (
                                <div
                                  key={track.id}
                                  className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-[#1a1a1a] px-3 py-2"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="truncate text-xs font-semibold text-white">
                                        {track.title}
                                      </span>
                                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-bold text-zinc-200">
                                        {extLabel}
                                      </span>
                                      {estimatedKbps !== null && (
                                        <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
                                          ~{estimatedKbps} kbps
                                        </span>
                                      )}
                                      <span className="text-[11px] text-zinc-400">
                                        {formatTime(track.duration)}
                                      </span>
                                      {isRecommended && (
                                        <span className="rounded-full bg-[#1ed760]/15 px-2 py-0.5 text-[10px] font-bold text-[#1ed760]">
                                          {t('settings.duplicates.recommended')}
                                        </span>
                                      )}
                                      {!isAvailable && (
                                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                                          {t('settings.duplicates.unlinked')}
                                        </span>
                                      )}
                                    </div>
                                    <p className="mt-0.5 truncate text-[11px] text-zinc-500">
                                      {track.relativePath || track.fileName}
                                    </p>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleKeepOneDuplicate(
                                        track.id,
                                        allGroupIds,
                                        group.displayTitle
                                      )
                                    }
                                    className="shrink-0 rounded-full border border-zinc-600 px-3 py-1 text-[11px] font-semibold text-white transition hover:border-[#1ed760] hover:text-[#1ed760]"
                                  >
                                    {t('settings.duplicates.keepThis')}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              )}
            </div>
          </section>
        )}

        {/* 7. Respaldo y migración de perfil */}
        {showBackup && (
          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <HardDriveDownload className="h-4 w-4 text-[#1ed760]" aria-hidden="true" />
              <h2 className="text-base font-bold text-white">{t('settings.backup.title')}</h2>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[#181818] p-4">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-white">
                  {t('settings.backup.subtitleTitle')}
                </p>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {t('settings.backup.subtitle', {
                    playlists: playlists.length,
                    transitions: 0,
                  })}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportFullBackup}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-bold text-black transition hover:scale-[1.02] hover:bg-zinc-200"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('settings.backup.exportButton')}
                </button>
                <button
                  type="button"
                  onClick={() => fullBackupInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-zinc-600 px-4 py-1.5 text-xs font-bold text-white transition hover:border-white"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('settings.backup.restoreButton')}
                </button>
              </div>
            </div>
          </section>
        )}

        {/* 8. Atajos de teclado */}
        {showShortcuts && (
          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <Keyboard className="h-4 w-4 text-zinc-400" aria-hidden="true" />
              <h2 className="text-base font-bold text-white">{t('settings.shortcuts.title')}</h2>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {KEYBOARD_SHORTCUT_KEYS.map((item) => (
                <div
                  key={item.keysKey}
                  className="flex items-center justify-between gap-3 rounded-lg bg-[#181818] px-3.5 py-2.5 text-xs"
                >
                  <span className="text-zinc-300">{t(item.actionKey)}</span>
                  <kbd className="shrink-0 rounded border border-zinc-700 bg-[#121212] px-2 py-0.5 font-sans text-[11px] font-semibold text-zinc-200">
                    {t(item.keysKey)}
                  </kbd>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Inputs ocultos de archivos y carpeta */}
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
      <input
        ref={fullBackupInputRef}
        type="file"
        className="hidden"
        accept=".json,application/json"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void handleImportFullBackup(file);
        }}
      />

      <LinkFolderModal open={linkModalOpen} onClose={() => setLinkModalOpen(false)} />
    </main>
  );
};
