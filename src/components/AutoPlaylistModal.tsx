import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, Check, Clock, Flame, Radio, RefreshCw, Sparkles, X } from 'lucide-react';
import { formatArtistDisplay } from '../i18n';
import { buildAutoPlaylistTrackIds } from '../utils/recommendations';
import { usePlayer } from '../state/usePlayer';
import type { AutoPlaylistMode } from '../types/music';

interface AutoPlaylistModalProps {
  open: boolean;
  onClose: () => void;
}

const MODE_ORDER: AutoPlaylistMode[] = [
  'top-played',
  'monthly-top',
  'recent-vibe',
  'recently-played',
];

const LIMIT_OPTIONS = [15, 25, 40, 50] as const;
const MIN_PLAYS_OPTIONS = [1, 2, 3, 5] as const;

function renderModeIcon(mode: AutoPlaylistMode, active: boolean) {
  const cls = `h-4 w-4 shrink-0 ${active ? 'text-[#1ed760]' : 'text-zinc-400'}`;
  switch (mode) {
    case 'top-played':
      return <Flame className={cls} aria-hidden="true" />;
    case 'monthly-top':
      return <Calendar className={cls} aria-hidden="true" />;
    case 'recent-vibe':
      return <Radio className={cls} aria-hidden="true" />;
    case 'recently-played':
      return <Clock className={cls} aria-hidden="true" />;
  }
}

export const AutoPlaylistModal: React.FC<AutoPlaylistModalProps> = ({ open, onClose }) => {
  const {
    t,
    language,
    locale,
    tracks,
    tracksById,
    analysesById,
    listeningStats,
    recentlyPlayedIds,
    playlists,
    autoPlaylistsEnabled,
    toggleAutoPlaylists,
    createAutoPlaylist,
    syncAutoPlaylistsNow,
  } = usePlayer();

  const getLocalizedModeMeta = useCallback(
    (targetMode: AutoPlaylistMode) => {
      switch (targetMode) {
        case 'top-played':
          return {
            name: t('modals.autoPlaylist.mode.topPlayed.name'),
            shortHint: t('modals.autoPlaylist.mode.topPlayed.hint'),
          };
        case 'monthly-top': {
          const now = new Date();
          const rawMonth = new Intl.DateTimeFormat(locale, { month: 'long' }).format(now);
          const monthCap = rawMonth.charAt(0).toUpperCase() + rawMonth.slice(1);
          const monthHint = language === 'es' ? rawMonth.toLowerCase() : monthCap;
          return {
            name: t('modals.autoPlaylist.mode.monthlyTop.name', {
              month: monthCap,
              year: now.getFullYear(),
            }),
            shortHint: t('modals.autoPlaylist.mode.monthlyTop.hint', { month: monthHint }),
          };
        }
        case 'recent-vibe':
          return {
            name: t('modals.autoPlaylist.mode.recentVibe.name'),
            shortHint: t('modals.autoPlaylist.mode.recentVibe.hint'),
          };
        case 'recently-played':
          return {
            name: t('modals.autoPlaylist.mode.recentlyPlayed.name'),
            shortHint: t('modals.autoPlaylist.mode.recentlyPlayed.hint'),
          };
      }
    },
    [language, locale, t]
  );

  const [mode, setMode] = useState<AutoPlaylistMode>('top-played');
  const [name, setName] = useState<string>(() => getLocalizedModeMeta('top-played').name);
  const [nameEdited, setNameEdited] = useState(false);
  const [maxTracks, setMaxTracks] = useState<number>(25);
  const [minPlays, setMinPlays] = useState<number>(1);
  const [autoSync, setAutoSync] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMode('top-played');
    setName(getLocalizedModeMeta('top-played').name);
    setNameEdited(false);
    setMaxTracks(25);
    setMinPlays(1);
    setAutoSync(true);
    setSubmitting(false);
  }, [open, getLocalizedModeMeta]);

  useEffect(() => {
    if (open && !nameEdited) {
      setName(getLocalizedModeMeta(mode).name);
    }
  }, [getLocalizedModeMeta, mode, nameEdited, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, open]);

  const listenedTrackCount = useMemo(
    () =>
      Object.values(listeningStats.tracks).filter(
        (stat) => stat.playCount > 0 || stat.listenedSec >= 10
      ).length,
    [listeningStats.tracks]
  );

  const hasAutoPlaylists = useMemo(
    () => playlists.some((pl) => Boolean(pl.autoRule)),
    [playlists]
  );

  const previewIds = useMemo(() => {
    if (!open) return [];
    return buildAutoPlaylistTrackIds({
      mode,
      tracks,
      analysesById,
      listeningStats,
      recentlyPlayedIds,
      maxTracks,
      minPlays,
    });
  }, [analysesById, listeningStats, maxTracks, minPlays, mode, open, recentlyPlayedIds, tracks]);

  const previewTracks = useMemo(
    () =>
      previewIds
        .slice(0, 4)
        .map((id) => tracksById.get(id))
        .filter((t): t is NonNullable<typeof t> => Boolean(t)),
    [previewIds, tracksById]
  );

  if (!open) return null;

  const handleSelectMode = (nextMode: AutoPlaylistMode) => {
    setMode(nextMode);
    if (!nameEdited) {
      setName(getLocalizedModeMeta(nextMode).name);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || previewIds.length === 0) return;
    setSubmitting(true);
    try {
      const created = await createAutoPlaylist({
        mode,
        name: name.trim() || getLocalizedModeMeta(mode).name,
        maxTracks,
        minPlays,
        autoSync,
      });
      if (created) {
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSyncExisting = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await syncAutoPlaylistsNow({ createMissingDefaults: false, silent: false });
    } finally {
      setSubmitting(false);
    }
  };

  const showMinPlays =
    mode === 'top-played' || mode === 'monthly-top' || mode === 'recently-played';
  const playsWord =
    listeningStats.totalPlays === 1
      ? t('modals.autoPlaylist.playSingular')
      : t('modals.autoPlaylist.playPlural');
  const tracksWord =
    listenedTrackCount === 1
      ? t('modals.autoPlaylist.trackSingular')
      : t('modals.autoPlaylist.trackPlural');
  const matchWord =
    previewIds.length === 1
      ? t('modals.autoPlaylist.matchSingular')
      : t('modals.autoPlaylist.matchPlural');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auto-playlist-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-xl border border-white/10 bg-[#181818] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-[#1ed760]" aria-hidden="true" />
              <h3 id="auto-playlist-modal-title" className="text-base font-bold text-white">
                {t('modals.autoPlaylist.title')}
              </h3>
            </div>
            <p className="mt-1 text-xs text-zinc-400">
              {t('modals.autoPlaylist.historyStats', {
                plays: listeningStats.totalPlays,
                playsWord,
                tracks: listenedTrackCount,
                tracksWord,
              })}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('modals.autoPlaylist.closeAria')}
            className="rounded-full p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleCreate} className="max-h-[82vh] space-y-4 overflow-y-auto px-5 py-4">
          {/* Modo automático continuo */}
          <div className="flex items-center justify-between gap-4 rounded-lg border border-white/[0.08] bg-[#202020] p-3.5">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-white">
                {t('modals.autoPlaylist.continuousTitle')}
              </p>
              <p className="mt-0.5 text-xs text-zinc-400">
                {t('modals.autoPlaylist.continuousDesc')}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoPlaylistsEnabled}
              aria-label={t('modals.autoPlaylist.continuousSwitchAria')}
              onClick={toggleAutoPlaylists}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
                autoPlaylistsEnabled ? 'bg-[#1ed760]' : 'bg-zinc-600'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                  autoPlaylistsEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Selector de criterios en grilla 2x2 */}
          <div className="space-y-1.5">
            <p className="text-xs font-semibold tracking-wide text-zinc-300 uppercase">
              {t('modals.autoPlaylist.chooseHeading')}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {MODE_ORDER.map((m) => {
                const meta = getLocalizedModeMeta(m);
                const selected = mode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => handleSelectMode(m)}
                    className={`flex items-start gap-2.5 rounded-lg border p-3 text-left transition ${
                      selected
                        ? 'border-[#1ed760] bg-[#1ed760]/10'
                        : 'border-white/[0.08] bg-[#202020] hover:border-white/20 hover:bg-[#262626]'
                    }`}
                  >
                    <div className="mt-0.5">{renderModeIcon(m, selected)}</div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-white">{meta.name}</p>
                      <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-zinc-400">
                        {meta.shortHint}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Nombre editable */}
          <div>
            <label htmlFor="auto-playlist-name" className="block text-xs font-medium text-zinc-300">
              {t('modals.autoPlaylist.nameLabel')}
            </label>
            <input
              id="auto-playlist-name"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setNameEdited(true);
              }}
              placeholder={getLocalizedModeMeta(mode).name}
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#242424] px-3 py-2 text-sm text-white placeholder-zinc-500 outline-none transition focus:border-[#1ed760]"
            />
          </div>

          {/* Opciones compactas: límite y mínimo */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="block text-xs font-medium text-zinc-300">
                {t('modals.autoPlaylist.maxSongsLabel')}
              </span>
              <div className="flex items-center gap-1.5">
                {LIMIT_OPTIONS.map((limitVal) => (
                  <button
                    key={limitVal}
                    type="button"
                    onClick={() => setMaxTracks(limitVal)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                      maxTracks === limitVal
                        ? 'bg-white text-black'
                        : 'bg-[#242424] text-zinc-300 hover:bg-[#2e2e2e] hover:text-white'
                    }`}
                  >
                    {limitVal}
                  </button>
                ))}
              </div>
            </div>

            {showMinPlays && (
              <div className="space-y-1">
                <span className="block text-xs font-medium text-zinc-300">
                  {t('modals.autoPlaylist.minPlaysLabel')}
                </span>
                <div className="flex items-center gap-1.5">
                  {MIN_PLAYS_OPTIONS.map((playsVal) => (
                    <button
                      key={playsVal}
                      type="button"
                      onClick={() => setMinPlays(playsVal)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                        minPlays === playsVal
                          ? 'bg-white text-black'
                          : 'bg-[#242424] text-zinc-300 hover:bg-[#2e2e2e] hover:text-white'
                      }`}
                    >
                      {playsVal}+
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Toggle de sincronización automática en esta playlist */}
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg bg-[#202020] px-3.5 py-2.5">
            <span className="text-xs font-medium text-zinc-200">
              {t('modals.autoPlaylist.autoSyncLabel')}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={autoSync}
              onClick={() => setAutoSync((prev) => !prev)}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
                autoSync ? 'bg-[#1ed760]' : 'bg-zinc-600'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition ${
                  autoSync ? 'translate-x-4.5' : 'translate-x-1'
                }`}
              />
            </button>
          </label>

          {/* Vista previa en vivo */}
          <div className="rounded-lg border border-white/[0.08] bg-[#141414] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-200">
                {t('modals.autoPlaylist.previewHeader', { count: previewIds.length, matchWord })}
              </span>
              {previewIds.length > 0 && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1ed760]">
                  <Check className="h-3 w-3" aria-hidden="true" />
                  {t('modals.autoPlaylist.readyBadge')}
                </span>
              )}
            </div>

            {previewTracks.length === 0 ? (
              <p className="mt-2 text-xs text-zinc-400">
                {t('modals.autoPlaylist.emptyPreview')}
              </p>
            ) : (
              <ul className="mt-2 space-y-1">
                {previewTracks.map((tr, idx) => (
                  <li
                    key={tr.id}
                    className="flex items-center justify-between gap-2 truncate text-xs text-zinc-300"
                  >
                    <span className="truncate">
                      <span className="mr-1.5 text-zinc-500">{idx + 1}.</span>
                      <span className="font-medium text-white">{tr.title}</span>
                      <span className="text-zinc-400">
                        {' '}
                        · {formatArtistDisplay(tr.artist, language)}
                      </span>
                    </span>
                  </li>
                ))}
                {previewIds.length > previewTracks.length && (
                  <li className="pt-0.5 text-[11px] text-zinc-500">
                    {t('modals.autoPlaylist.moreSongs', {
                      count: previewIds.length - previewTracks.length,
                    })}
                  </li>
                )}
              </ul>
            )}
          </div>

          {/* Pie de acciones */}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full px-4 py-2 text-xs font-semibold text-zinc-300 transition hover:bg-white/10 hover:text-white"
            >
              {t('common.cancel')}
            </button>

            {hasAutoPlaylists && (
              <button
                type="button"
                disabled={submitting}
                onClick={handleSyncExisting}
                className="inline-flex items-center gap-1.5 rounded-full border border-zinc-600 px-4 py-2 text-xs font-semibold text-zinc-100 transition hover:border-white disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                {t('modals.autoPlaylist.syncExisting')}
              </button>
            )}

            <button
              type="submit"
              disabled={submitting || previewIds.length === 0}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#1ed760] px-5 py-2 text-xs font-bold text-black transition hover:bg-[#1fdf64] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {submitting ? t('modals.autoPlaylist.creating') : t('modals.autoPlaylist.create')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
