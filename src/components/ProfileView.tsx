import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Camera,
  Check,
  Clock,
  Mic2,
  Music2,
  Pencil,
  Play,
  Settings,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import { formatArtistDisplay } from '../i18n';
import type { PlaybackKey } from '../i18n/locales/en/playback';
import { getCurrentMonthKey } from '../utils/recommendations';
import { usePlayer } from '../state/usePlayer';
import type { UserProfile } from '../types/music';
import { formatTime } from '../utils/formatTime';
import { PlaylistCover } from './PlaylistCover';
import { resizeProfileImageToDataUrl, UserAvatar } from './UserAvatar';

const AVATAR_COLOR_PRESETS: Array<{ hex: string; labelKey: PlaybackKey; text: 'dark' | 'light' }> = [
  { hex: '#f472b6', labelKey: 'playback.profile.colorPink', text: 'dark' },
  { hex: '#1ed760', labelKey: 'playback.profile.colorGreen', text: 'dark' },
  { hex: '#a855f7', labelKey: 'playback.profile.colorViolet', text: 'light' },
  { hex: '#6366f1', labelKey: 'playback.profile.colorIndigo', text: 'light' },
  { hex: '#38bdf8', labelKey: 'playback.profile.colorSky', text: 'dark' },
  { hex: '#2dd4bf', labelKey: 'playback.profile.colorTeal', text: 'dark' },
  { hex: '#f59e0b', labelKey: 'playback.profile.colorAmber', text: 'dark' },
  { hex: '#fb923c', labelKey: 'playback.profile.colorOrange', text: 'dark' },
  { hex: '#f43f5e', labelKey: 'playback.profile.colorCoral', text: 'light' },
  { hex: '#52525b', labelKey: 'playback.profile.colorGraphite', text: 'light' },
];

export const ProfileView: React.FC = () => {
  const {
    t,
    language,
    locale,
    userProfile,
    updateUserProfile,
    tracks,
    tracksById,
    artistsSummary,
    playlists,
    coverUrls,
    mixedScopeIds,
    recentlyPlayedIds,
    listeningStats,
    likedTracksOrdered,
    setActiveView,
    navigateToArtist,
    playTrackFromList,
  } = usePlayer();

  const [editOpen, setEditOpen] = useState(false);
  const [draftName, setDraftName] = useState(userProfile.displayName);
  const [draftLetter, setDraftLetter] = useState(userProfile.avatarLetter);
  const [draftBg, setDraftBg] = useState(userProfile.avatarBgColor);
  const [draftText, setDraftText] = useState<'dark' | 'light'>(userProfile.avatarTextColor);
  const [draftImage, setDraftImage] = useState<string | null>(userProfile.avatarImageDataUrl);
  const [imageError, setImageError] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  const openEditor = () => {
    setDraftName(userProfile.displayName);
    setDraftLetter(userProfile.avatarLetter);
    setDraftBg(userProfile.avatarBgColor);
    setDraftText(userProfile.avatarTextColor);
    setDraftImage(userProfile.avatarImageDataUrl);
    setImageError(null);
    setEditOpen(true);
  };

  useEffect(() => {
    if (!editOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editOpen]);

  const handlePhotoSelect = async (file: File) => {
    setImageError(null);
    try {
      const dataUrl = await resizeProfileImageToDataUrl(file, 384);
      setDraftImage(dataUrl);
    } catch (err) {
      setImageError(err instanceof Error ? err.message : t('playback.profile.imageLoadError'));
    }
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    updateUserProfile({
      displayName: draftName,
      avatarLetter: draftLetter,
      avatarBgColor: draftBg,
      avatarTextColor: draftText,
      avatarImageDataUrl: draftImage,
    });
    setEditOpen(false);
  };

  const previewProfile: UserProfile = {
    displayName: draftName.trim() || t('playback.profile.defaultUser'),
    avatarLetter: (draftLetter.trim() || draftName.trim().slice(0, 1) || 'U')
      .slice(0, 2)
      .toUpperCase(),
    avatarBgColor: draftBg,
    avatarTextColor: draftText,
    avatarImageDataUrl: draftImage,
  };

  const currentMonthKey = getCurrentMonthKey();

  // Artistas principales ordenados por escuchas reales del mes / totales + biblioteca
  const topArtists = useMemo(() => {
    const artistStats = new Map<string, { plays: number; monthlyPlays: number; listenedSec: number }>();
    for (const tr of tracks) {
      const stat = listeningStats.tracks[tr.id];
      if (!stat) continue;
      const key = (tr.artist.trim() || 'Artista desconocido').toLowerCase();
      const prev = artistStats.get(key) ?? { plays: 0, monthlyPlays: 0, listenedSec: 0 };
      prev.plays += stat.playCount;
      prev.monthlyPlays += stat.monthlyPlays?.[currentMonthKey] ?? 0;
      prev.listenedSec += stat.listenedSec;
      artistStats.set(key, prev);
    }

    return [...artistsSummary]
      .map((artist) => {
        const s = artistStats.get(artist.name.toLowerCase());
        return {
          ...artist,
          plays: s?.plays ?? 0,
          monthlyPlays: s?.monthlyPlays ?? 0,
          listenedSec: s?.listenedSec ?? 0,
        };
      })
      .sort((a, b) => {
        const scoreA = a.monthlyPlays * 40 + a.plays * 15 + a.listenedSec * 0.05 + a.trackCount;
        const scoreB = b.monthlyPlays * 40 + b.plays * 15 + b.listenedSec * 0.05 + b.trackCount;
        return scoreB - scoreA;
      })
      .slice(0, 6);
  }, [artistsSummary, currentMonthKey, listeningStats.tracks, tracks]);

  // Top canciones del mes reales (o totales si el mes actual aún tiene pocas)
  const topMonthlyTracks = useMemo(() => {
    const entries = tracks
      .map((tr) => {
        const stat = listeningStats.tracks[tr.id];
        const monthPlays = stat?.monthlyPlays?.[currentMonthKey] ?? 0;
        return {
          track: tr,
          monthPlays,
          totalPlays: stat?.playCount ?? 0,
          listenedSec: stat?.listenedSec ?? 0,
        };
      })
      .filter((e) => e.totalPlays > 0 || e.listenedSec >= 10);

    const hasMonthly = entries.some((e) => e.monthPlays > 0);
    return entries
      .sort((a, b) =>
        hasMonthly
          ? b.monthPlays - a.monthPlays || b.totalPlays - a.totalPlays || b.listenedSec - a.listenedSec
          : b.totalPlays - a.totalPlays || b.listenedSec - a.listenedSec
      )
      .slice(0, 8);
  }, [currentMonthKey, listeningStats.tracks, tracks]);

  const totalListenedMinutes = Math.floor(listeningStats.totalListenedSec / 60);
  const distinctTracksCount = Object.keys(listeningStats.tracks).length;
  const topArtistHeadline =
    topArtists[0]?.plays > 0
      ? formatArtistDisplay(topArtists[0].name, language)
      : t('playback.profile.inProgress');

  const recentTracks = useMemo(
    () =>
      recentlyPlayedIds
        .map((id) => tracksById.get(id))
        .filter((t): t is NonNullable<typeof t> => Boolean(t))
        .slice(0, 8),
    [recentlyPlayedIds, tracksById]
  );

  const bannerGradientStyle = useMemo(
    () => ({
      background: `linear-gradient(180deg, ${userProfile.avatarBgColor}55 0%, ${userProfile.avatarBgColor}1f 52%, #121212 100%)`,
    }),
    [userProfile.avatarBgColor]
  );

  return (
    <main className="flex min-w-0 flex-1 flex-col overflow-y-auto rounded-lg bg-[#121212]">
      {/* Banner superior estilo Spotify */}
      <section style={bannerGradientStyle} className="px-6 pt-10 pb-6 sm:px-8">
        <div className="flex flex-col items-start gap-6 sm:flex-row sm:items-end">
          <button
            type="button"
            onClick={openEditor}
            title={t('playback.profile.changeAvatarTooltip')}
            className="group relative shrink-0 rounded-full shadow-[0_14px_40px_rgba(0,0,0,0.6)] focus:outline-none focus:ring-2 focus:ring-white/60"
          >
            <UserAvatar
              profile={userProfile}
              sizeClass="h-36 w-36 sm:h-48 sm:w-48"
              textClass="text-6xl sm:text-7xl"
            />
            <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 rounded-full bg-black/65 text-xs font-semibold text-white opacity-0 transition group-hover:opacity-100">
              <Pencil className="h-6 w-6" aria-hidden="true" />
              <span>{t('playback.profile.choosePhoto')}</span>
            </span>
          </button>

          <div className="min-w-0 flex-1 pb-1">
            <p className="text-xs font-semibold tracking-wide text-zinc-200">
              {t('playback.profile.heading')}
            </p>
            <button
              type="button"
              onClick={openEditor}
              title={t('playback.profile.editDetailsTooltip')}
              className="mt-1 block max-w-full truncate text-left text-4xl font-black tracking-tight text-white transition hover:opacity-90 sm:text-6xl"
            >
              {userProfile.displayName}
            </button>
            <p className="mt-3 text-xs font-medium text-zinc-300 sm:text-sm">
              {playlists.length.toLocaleString(locale)}{' '}
              {playlists.length === 1
                ? t('playback.profile.playlistSingular')
                : t('playback.profile.playlistPlural')}
              {' · '}
              {tracks.length.toLocaleString(locale)}{' '}
              {tracks.length === 1 ? t('common.song') : t('common.songs')}
              {' · '}
              {artistsSummary.length.toLocaleString(locale)}{' '}
              {artistsSummary.length === 1
                ? t('playback.profile.artistSingular')
                : t('playback.profile.artistPlural')}
              {likedTracksOrdered.length > 0 &&
                ` · ${likedTracksOrdered.length.toLocaleString(locale)} ${t(
                  'playback.profile.likesCountLabel'
                )}`}
            </p>
          </div>
        </div>
      </section>

      {/* Barra de acciones debajo del banner (Configuración + Editar perfil) */}
      <div className="flex items-center gap-3 px-6 py-4 sm:px-8">
        <button
          type="button"
          onClick={() => setActiveView({ kind: 'settings' })}
          title={t('playback.profile.openSettings')}
          aria-label={t('playback.profile.openSettings')}
          className="flex h-10 w-10 items-center justify-center rounded-full border border-zinc-700/80 text-zinc-300 transition hover:scale-105 hover:border-white hover:text-white"
        >
          <Settings className="h-5 w-5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={openEditor}
          className="inline-flex items-center gap-2 rounded-full border border-zinc-700/80 px-4 py-2 text-xs font-semibold text-zinc-100 transition hover:border-white hover:bg-white/5"
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          {t('playback.profile.editProfile')}
        </button>
      </div>

      <div className="space-y-8 px-6 pb-10 sm:px-8">
        {/* Resumen Wrapped / Estadísticas reales locales */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg bg-[#181818] p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-400">
              <Clock className="h-3.5 w-3.5 text-[#1ed760]" aria-hidden="true" />
              <span>{t('playback.profile.listeningTime')}</span>
            </div>
            <p className="mt-1.5 text-2xl font-black tabular-nums text-white">
              {totalListenedMinutes >= 60
                ? t('playback.profile.hoursMinutes', {
                    hours: Math.floor(totalListenedMinutes / 60).toLocaleString(locale),
                    minutes: totalListenedMinutes % 60,
                  })
                : t('playback.profile.minutesOnly', {
                    minutes: totalListenedMinutes.toLocaleString(locale),
                  })}
            </p>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              {t('playback.profile.recordedLocally')}
            </p>
          </div>

          <div className="rounded-lg bg-[#181818] p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-400">
              <BarChart3 className="h-3.5 w-3.5 text-[#38bdf8]" aria-hidden="true" />
              <span>{t('playback.profile.totalPlays')}</span>
            </div>
            <p className="mt-1.5 text-2xl font-black tabular-nums text-white">
              {listeningStats.totalPlays.toLocaleString(locale)}
            </p>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              {distinctTracksCount === 1
                ? t('playback.profile.distinctSongSingular')
                : t('playback.profile.distinctSongsPlural', {
                    count: distinctTracksCount.toLocaleString(locale),
                  })}
            </p>
          </div>

          <div className="rounded-lg bg-[#181818] p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-400">
              <Mic2 className="h-3.5 w-3.5 text-[#f472b6]" aria-hidden="true" />
              <span>{t('playback.profile.topArtistMonth')}</span>
            </div>
            <p className="mt-1.5 truncate text-xl font-black text-white" title={topArtistHeadline}>
              {topArtistHeadline}
            </p>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              {topArtists[0]?.plays > 0
                ? `${topArtists[0].plays.toLocaleString(locale)} ${
                    topArtists[0].plays === 1
                      ? t('playback.profile.recordedPlaySingular')
                      : t('playback.profile.recordedPlayPlural')
                  }`
                : t('playback.profile.wrappedHint')}
            </p>
          </div>
        </section>

        {/* Artistas principales (tarjetas circulares estilo Spotify) */}
        <section>
          <div className="mb-4 flex items-end justify-between gap-2">
            <div>
              <h2 className="text-xl font-bold text-white">
                {t('playback.profile.topArtistsThisMonth')}
              </h2>
              <p className="text-xs text-zinc-400">{t('playback.profile.topArtistsSubtitle')}</p>
            </div>
            {artistsSummary.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveView({ kind: 'artists' })}
                className="text-xs font-bold text-zinc-400 transition hover:text-white hover:underline"
              >
                {t('playback.profile.showAll')}
              </button>
            )}
          </div>

          {topArtists.length === 0 ? (
            <div className="rounded-lg bg-[#181818] px-4 py-6 text-xs text-zinc-400">
              {t('playback.profile.noArtistsYetPrefix')}{' '}
              <button
                type="button"
                onClick={() => setActiveView({ kind: 'settings' })}
                className="font-semibold text-[#1ed760] hover:underline"
              >
                {t('playback.profile.settingsLink')}
              </button>
              .
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
              {topArtists.map((artist) => {
                const cover = artist.coverTrackId ? coverUrls.get(artist.coverTrackId) : undefined;
                const artistDisplay = formatArtistDisplay(artist.name, language);
                return (
                  <button
                    key={artist.name}
                    type="button"
                    onClick={() => navigateToArtist(artist.name)}
                    className="group rounded-lg bg-[#181818]/70 p-3.5 text-left transition hover:bg-[#242424]"
                  >
                    <div className="relative mb-3 aspect-square w-full overflow-hidden rounded-full bg-zinc-800 shadow-lg">
                      {cover ? (
                        <img
                          src={cover}
                          alt={artistDisplay}
                          loading="lazy"
                          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-500">
                          <Mic2 className="h-10 w-10" aria-hidden="true" />
                        </div>
                      )}
                    </div>
                    <p className="truncate text-sm font-bold text-white">{artistDisplay}</p>
                    <p className="mt-0.5 truncate text-xs text-zinc-400">
                      {artist.plays > 0
                        ? `${t('playback.profile.artistBadge')} · ${artist.plays.toLocaleString(
                            locale
                          )} ${
                            artist.plays === 1
                              ? t('playback.stats.playSingular')
                              : t('playback.stats.playPlural')
                          }`
                        : `${t('playback.profile.artistBadge')} · ${artist.trackCount.toLocaleString(
                            locale
                          )} ${
                            artist.trackCount === 1
                              ? t('playback.artist.trackSingular')
                              : t('playback.artist.trackPlural')
                          }`}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Top canciones del mes (Wrapped real) */}
        {topMonthlyTracks.length > 0 && (
          <section>
            <div className="mb-3 flex items-end justify-between gap-2">
              <div>
                <h2 className="text-xl font-bold text-white">
                  {t('playback.profile.topSongsThisMonth')}
                </h2>
                <p className="text-xs text-zinc-400">{t('playback.profile.topSongsSubtitle')}</p>
              </div>
            </div>

            <div className="divide-y divide-white/[0.04] rounded-lg bg-[#181818]/50">
              {topMonthlyTracks.map((item, idx) => {
                const tr = item.track;
                const cover = coverUrls.get(tr.id);
                const playsDisplay = item.monthPlays > 0 ? item.monthPlays : item.totalPlays;
                return (
                  <button
                    key={tr.id}
                    type="button"
                    onClick={() =>
                      void playTrackFromList(
                        tr.id,
                        topMonthlyTracks.map((x) => x.track.id)
                      )
                    }
                    className="group flex w-full items-center gap-3 px-3 py-2 text-left transition hover:bg-white/[0.06]"
                  >
                    <span className="w-5 shrink-0 text-right text-xs font-bold tabular-nums text-zinc-400">
                      {idx + 1}
                    </span>
                    <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded bg-zinc-800">
                      {cover ? (
                        <img
                          src={cover}
                          alt={tr.title}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-500">
                          <Music2 className="h-4 w-4" aria-hidden="true" />
                        </div>
                      )}
                      <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-white opacity-0 transition group-hover:opacity-100">
                        <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-white">{tr.title}</p>
                      <p className="truncate text-xs text-zinc-400">
                        {formatArtistDisplay(tr.artist, language)}
                      </p>
                    </div>
                    <span className="hidden shrink-0 rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-zinc-300 sm:inline">
                      {playsDisplay.toLocaleString(locale)}{' '}
                      {playsDisplay === 1
                        ? t('playback.profile.timeSingular')
                        : t('playback.profile.timePlural')}
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-zinc-400">
                      {formatTime(tr.duration)}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Tus playlists */}
        {playlists.length > 0 && (
          <section>
            <div className="mb-4 flex items-end justify-between gap-2">
              <h2 className="text-xl font-bold text-white">
                {t('playback.profile.yourPlaylists')}
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
              {playlists.map((pl) => {
                const hasMix = mixedScopeIds.has(pl.id);
                return (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => setActiveView({ kind: 'playlist', playlistId: pl.id })}
                    className="group rounded-lg bg-[#181818]/70 p-3.5 text-left transition hover:bg-[#242424]"
                  >
                    <div className="mb-3 aspect-square w-full overflow-hidden rounded-md shadow-lg">
                      <PlaylistCover
                        trackIds={pl.trackIds}
                        coverUrls={coverUrls}
                        customCoverUrl={pl.coverImageDataUrl}
                        sizeClass="h-full w-full"
                        roundedClass="rounded-md"
                      />
                    </div>
                    <p className="truncate text-sm font-bold text-white">{pl.name}</p>
                    <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-zinc-400">
                      {hasMix && (
                        <Sliders className="h-3 w-3 shrink-0 text-[#1ed760]" aria-hidden="true" />
                      )}
                      <span className="truncate">
                        {hasMix ? `${t('playback.profile.mixedBadge')} · ` : ''}
                        {pl.trackIds.length.toLocaleString(locale)}{' '}
                        {pl.trackIds.length === 1 ? t('common.song') : t('common.songs')}
                      </span>
                    </p>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Reproducidas recientemente */}
        {recentTracks.length > 0 && (
          <section>
            <div className="mb-3 flex items-end justify-between gap-2">
              <div>
                <h2 className="text-xl font-bold text-white">
                  {t('playback.panel.recentlyPlayed')}
                </h2>
                <p className="text-xs text-zinc-400">
                  {t('playback.profile.recentlyPlayedSubtitle')}
                </p>
              </div>
            </div>

            <div className="divide-y divide-white/[0.04] rounded-lg bg-[#181818]/50">
              {recentTracks.map((tr) => {
                const cover = coverUrls.get(tr.id);
                return (
                  <button
                    key={tr.id}
                    type="button"
                    onClick={() =>
                      void playTrackFromList(
                        tr.id,
                        recentTracks.map((item) => item.id)
                      )
                    }
                    className="group flex w-full items-center gap-3 px-3 py-2 text-left transition hover:bg-white/[0.06]"
                  >
                    <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded bg-zinc-800">
                      {cover ? (
                        <img
                          src={cover}
                          alt={tr.title}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-500">
                          <Music2 className="h-4 w-4" aria-hidden="true" />
                        </div>
                      )}
                      <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-white opacity-0 transition group-hover:opacity-100">
                        <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-white">{tr.title}</p>
                      <p className="truncate text-xs text-zinc-400">
                        {formatArtistDisplay(tr.artist, language)}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs tabular-nums text-zinc-400">
                      {formatTime(tr.duration)}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {/* Modal Editar perfil */}
      {editOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setEditOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-xl border border-zinc-800 bg-[#242424] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">{t('playback.profile.modalTitle')}</h2>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                aria-label={t('playback.profile.closeEditorAria')}
                className="rounded-full p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-5">
              {/* Vista previa avatar + botones de foto */}
              <div className="flex flex-col items-center gap-5 sm:flex-row">
                <div className="relative shrink-0">
                  <UserAvatar
                    profile={previewProfile}
                    sizeClass="h-32 w-32"
                    textClass="text-5xl"
                    className="shadow-xl ring-4 ring-black/30"
                  />
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    title={t('playback.profile.uploadPhoto')}
                    className="absolute right-0 bottom-0 flex h-9 w-9 items-center justify-center rounded-full bg-[#1ed760] text-black shadow-lg transition hover:scale-105 hover:bg-[#1fdf64]"
                  >
                    <Camera className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="w-full flex-1 space-y-3">
                  <div>
                    <label
                      htmlFor="profile-display-name"
                      className="mb-1 block text-xs font-semibold text-zinc-300"
                    >
                      {t('playback.profile.nameLabel')}
                    </label>
                    <input
                      id="profile-display-name"
                      type="text"
                      maxLength={32}
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      placeholder={t('playback.profile.namePlaceholder')}
                      className="w-full rounded-md border border-zinc-700 bg-[#181818] px-3 py-2 text-sm text-white placeholder-zinc-500 outline-none focus:border-white"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20"
                    >
                      <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                      {draftImage
                        ? t('playback.profile.changePhoto')
                        : t('playback.profile.uploadPhotoShort')}
                    </button>
                    {draftImage && (
                      <button
                        type="button"
                        onClick={() => setDraftImage(null)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/25"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        {t('playback.profile.useLetter')}
                      </button>
                    )}
                  </div>

                  {imageError && <p className="text-xs text-rose-400">{imageError}</p>}
                </div>
              </div>

              {/* Personalización de letra y fondo */}
              <div className="space-y-3 rounded-lg border border-white/[0.06] bg-[#181818] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <label
                      htmlFor="profile-avatar-letter"
                      className="text-xs font-semibold text-zinc-300"
                    >
                      {t('playback.profile.letterLabel')}
                    </label>
                    <input
                      id="profile-avatar-letter"
                      type="text"
                      maxLength={2}
                      value={draftLetter}
                      onChange={(e) => setDraftLetter(e.target.value.toUpperCase())}
                      placeholder="T"
                      className="w-16 rounded-md border border-zinc-700 bg-[#121212] px-2.5 py-1 text-center text-sm font-bold uppercase text-white outline-none focus:border-[#1ed760]"
                    />
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-zinc-400">
                      {t('playback.profile.textColorLabel')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDraftText('dark')}
                      className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                        draftText === 'dark'
                          ? 'bg-white text-black'
                          : 'bg-[#121212] text-zinc-300 hover:bg-zinc-800'
                      }`}
                    >
                      {t('playback.profile.textDark')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraftText('light')}
                      className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                        draftText === 'light'
                          ? 'bg-white text-black'
                          : 'bg-[#121212] text-zinc-300 hover:bg-zinc-800'
                      }`}
                    >
                      {t('playback.profile.textLight')}
                    </button>
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-semibold text-zinc-300">
                    {t('playback.profile.bgColorLabel')}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {AVATAR_COLOR_PRESETS.map((preset) => {
                      const active = draftBg.toLowerCase() === preset.hex.toLowerCase();
                      const colorName = t(preset.labelKey);
                      return (
                        <button
                          key={preset.hex}
                          type="button"
                          title={colorName}
                          aria-label={t('playback.profile.colorAria', { color: colorName })}
                          onClick={() => {
                            setDraftBg(preset.hex);
                            setDraftText(preset.text);
                          }}
                          style={{ backgroundColor: preset.hex }}
                          className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
                            active ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#181818]' : 'hover:scale-105'
                          }`}
                        >
                          {active && (
                            <Check
                              className={`h-3.5 w-3.5 ${
                                preset.text === 'light' ? 'text-white' : 'text-black'
                              }`}
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      );
                    })}

                    <label
                      title={t('playback.profile.customColorTitle')}
                      className="flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-zinc-700 bg-[#121212] px-2.5 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-500"
                    >
                      <input
                        type="color"
                        value={draftBg}
                        onChange={(e) => setDraftBg(e.target.value)}
                        className="h-4 w-4 cursor-pointer border-0 bg-transparent p-0"
                      />
                      {t('playback.profile.customColor')}
                    </label>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  className="rounded-full px-4 py-2 text-xs font-semibold text-zinc-300 transition hover:bg-white/10"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  className="rounded-full bg-white px-6 py-2 text-xs font-bold text-black transition hover:scale-[1.02] hover:bg-zinc-200"
                >
                  {t('common.save')}
                </button>
              </div>
            </form>

            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void handlePhotoSelect(file);
              }}
            />
          </div>
        </div>
      )}
    </main>
  );
};
