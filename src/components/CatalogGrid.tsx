import React from 'react';
import { Disc, Mic2, Play } from 'lucide-react';
import {
  formatAlbumDisplay,
  formatArtistDisplay,
  type LanguageCode,
  type TranslationKey,
  type TranslationParams,
} from '../i18n';
import type { AlbumSummary, ArtistSummary } from '../types/music';

type TranslateFn = (key: TranslationKey, params?: TranslationParams) => string;

interface ArtistsGridProps {
  artists: ArtistSummary[];
  coverUrls: Map<string, string>;
  language: LanguageCode;
  t: TranslateFn;
  onSelectArtist: (artistName: string) => void;
  onPlayArtist?: (artistName: string) => void;
}

export const ArtistsGrid: React.FC<ArtistsGridProps> = React.memo(({
  artists,
  coverUrls,
  language,
  t,
  onSelectArtist,
  onPlayArtist,
}) => {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3 p-4">
      {artists.map((artist) => {
        const coverUrl = artist.coverTrackId ? coverUrls.get(artist.coverTrackId) : undefined;
        const displayArtist = formatArtistDisplay(artist.name, language);
        return (
          <div
            key={artist.name.toLowerCase()}
            role="button"
            tabIndex={0}
            onClick={() => onSelectArtist(artist.name)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectArtist(artist.name);
              }
            }}
            className="group relative flex cursor-pointer flex-col rounded-lg bg-[#181818]/60 p-3.5 text-left transition duration-200 hover:bg-[#282828] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]"
          >
            <div className="relative mb-3 aspect-square w-full">
              <div className="h-full w-full overflow-hidden rounded-full bg-[#242424] shadow-lg">
                {coverUrl ? (
                  <img
                    src={coverUrl}
                    alt={displayArtist}
                    loading="lazy"
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-zinc-600">
                    <Mic2 className="h-12 w-12" />
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (onPlayArtist) {
                    onPlayArtist(artist.name);
                  } else {
                    onSelectArtist(artist.name);
                  }
                }}
                title={t('library.common.playItem', { name: displayArtist })}
                aria-label={t('library.common.playItem', { name: displayArtist })}
                className="absolute right-1.5 bottom-1.5 flex h-11 w-11 translate-y-2 items-center justify-center rounded-full bg-[#1ed760] text-black opacity-0 shadow-xl transition-all duration-200 hover:scale-105 hover:bg-[#1fdf64] group-hover:translate-y-0 group-hover:opacity-100"
              >
                <Play className="ml-0.5 h-5 w-5 fill-current" />
              </button>
            </div>

            <p className="line-clamp-2 text-sm font-bold leading-snug text-white">
              {displayArtist}
            </p>
            <p className="mt-1 truncate text-xs text-zinc-400">
              {t('library.grid.artistMeta', {
                albumCount: artist.albumCount,
                albumUnit:
                  artist.albumCount === 1
                    ? t('library.common.albumSingular')
                    : t('library.common.albumPlural'),
                trackCount: artist.trackCount,
                songUnit: artist.trackCount === 1 ? t('common.song') : t('common.songs'),
              })}
            </p>
          </div>
        );
      })}
    </div>
  );
});

ArtistsGrid.displayName = 'ArtistsGrid';

interface AlbumsGridProps {
  albums: AlbumSummary[];
  coverUrls: Map<string, string>;
  language: LanguageCode;
  t: TranslateFn;
  onSelectAlbum: (albumKey: string) => void;
  onPlayAlbum?: (albumKey: string) => void;
}

export const AlbumsGrid: React.FC<AlbumsGridProps> = React.memo(({
  albums,
  coverUrls,
  language,
  t,
  onSelectAlbum,
  onPlayAlbum,
}) => {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3 p-4">
      {albums.map((item) => {
        const coverUrl = item.coverTrackId ? coverUrls.get(item.coverTrackId) : undefined;
        const displayAlbum = formatAlbumDisplay(item.album, language);
        const displayArtist = formatArtistDisplay(item.artist, language);
        return (
          <div
            key={item.key}
            role="button"
            tabIndex={0}
            onClick={() => onSelectAlbum(item.key)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectAlbum(item.key);
              }
            }}
            className="group relative flex cursor-pointer flex-col rounded-lg bg-[#181818]/60 p-3.5 text-left transition duration-200 hover:bg-[#282828] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]"
          >
            <div className="relative mb-3 aspect-square w-full">
              <div className="h-full w-full overflow-hidden rounded-md bg-[#242424] shadow-lg">
                {coverUrl ? (
                  <img
                    src={coverUrl}
                    alt={displayAlbum}
                    loading="lazy"
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-zinc-600">
                    <Disc className="h-12 w-12" />
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (onPlayAlbum) {
                    onPlayAlbum(item.key);
                  } else {
                    onSelectAlbum(item.key);
                  }
                }}
                title={t('library.common.playItem', { name: displayAlbum })}
                aria-label={t('library.common.playItem', { name: displayAlbum })}
                className="absolute right-2 bottom-2 flex h-11 w-11 translate-y-2 items-center justify-center rounded-full bg-[#1ed760] text-black opacity-0 shadow-xl transition-all duration-200 hover:scale-105 hover:bg-[#1fdf64] group-hover:translate-y-0 group-hover:opacity-100"
              >
                <Play className="ml-0.5 h-5 w-5 fill-current" />
              </button>
            </div>

            <p className="line-clamp-2 text-sm font-bold leading-snug text-white">
              {displayAlbum}
            </p>
            <p className="mt-1 line-clamp-1 text-xs text-zinc-400">{displayArtist}</p>
            <p className="mt-0.5 truncate text-[11px] text-zinc-500">
              {item.trackCount} {item.trackCount === 1 ? t('common.song') : t('common.songs')}
            </p>
          </div>
        );
      })}
    </div>
  );
});

AlbumsGrid.displayName = 'AlbumsGrid';
