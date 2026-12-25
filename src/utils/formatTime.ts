import type { TrackRecord } from '../types/music';

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export const SUPPORTED_AUDIO_EXTENSIONS = [
  'mp3',
  'wav',
  'flac',
  'ogg',
  'm4a',
  'mp4',
  'aac',
  'opus',
  'webm',
] as const;

const SUPPORTED_EXTENSIONS = new Set<string>(SUPPORTED_AUDIO_EXTENSIONS);

export function stripAudioExtension(fileName: string): string {
  return fileName.replace(/\.(mp3|wav|flac|ogg|m4a|mp4|aac|opus|webm)$/i, '');
}

export function getFileExtension(fileName: string): string {
  const dotIndex = fileName.lastIndexOf('.');
  if (dotIndex === -1 || dotIndex === fileName.length - 1) return '';
  return fileName.slice(dotIndex + 1).toLowerCase();
}

export function isSupportedAudioFileName(fileName: string): boolean {
  const ext = getFileExtension(fileName);
  return ext.length > 0 && SUPPORTED_EXTENSIONS.has(ext);
}

export function getAudioExtension(fileName: string): string {
  const ext = getFileExtension(fileName);
  return ext ? ext.toUpperCase() : 'AUDIO';
}

export function getAlbumDisplayArtist(track: TrackRecord): string {
  return track.albumArtist?.trim() || track.artist;
}

export function makeAlbumKey(track: TrackRecord): string {
  const albumNorm = track.album.trim().toLowerCase();
  const artistNorm = getAlbumDisplayArtist(track).trim().toLowerCase();
  return `${albumNorm}\u0000${artistNorm}`;
}
