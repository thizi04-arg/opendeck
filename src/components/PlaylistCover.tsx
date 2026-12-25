import React, { useMemo } from 'react';
import { ListMusic } from 'lucide-react';
import { usePlayer } from '../state/usePlayer';

export interface PlaylistCoverProps {
  trackIds: string[];
  coverUrls: Map<string, string>;
  customCoverUrl?: string | null;
  sizeClass?: string;
  roundedClass?: string;
  iconSizeClass?: string;
}

export const PlaylistCover: React.FC<PlaylistCoverProps> = React.memo(({
  trackIds,
  coverUrls,
  customCoverUrl,
  sizeClass = 'w-12 h-12',
  roundedClass = 'rounded-md',
  iconSizeClass = 'w-5 h-5',
}) => {
  const { t } = usePlayer();
  const uniqueCovers = useMemo(() => {
    if (customCoverUrl) return [];
    const picked: string[] = [];
    const seen = new Set<string>();
    for (const id of trackIds) {
      const url = coverUrls.get(id);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      picked.push(url);
      if (picked.length === 4) break;
    }
    return picked;
  }, [trackIds, coverUrls, customCoverUrl]);

  if (customCoverUrl) {
    return (
      <div className={`overflow-hidden bg-zinc-800 shrink-0 ${sizeClass} ${roundedClass}`}>
        <img
          src={customCoverUrl}
          alt={t('library.cover.customPlaylistAlt')}
          loading="lazy"
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  if (uniqueCovers.length >= 4) {
    return (
      <div
        className={`grid grid-cols-2 grid-rows-2 overflow-hidden bg-zinc-800 shrink-0 ${sizeClass} ${roundedClass}`}
      >
        {uniqueCovers.slice(0, 4).map((url, idx) => (
          <img
            key={`${url}-${idx}`}
            src={url}
            alt={t('library.cover.playlistAlt')}
            loading="lazy"
            className="w-full h-full object-cover"
          />
        ))}
      </div>
    );
  }

  if (uniqueCovers.length >= 1) {
    return (
      <div className={`overflow-hidden bg-zinc-800 shrink-0 ${sizeClass} ${roundedClass}`}>
        <img
          src={uniqueCovers[0]}
          alt={t('library.cover.playlistAlt')}
          loading="lazy"
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`flex items-center justify-center bg-zinc-800/90 text-zinc-400 shrink-0 ${sizeClass} ${roundedClass}`}
    >
      <ListMusic className={iconSizeClass} aria-hidden="true" />
    </div>
  );
});

PlaylistCover.displayName = 'PlaylistCover';
