import React from 'react';
import { tActive } from '../i18n';
import type { UserProfile } from '../types/music';

interface UserAvatarProps {
  profile: UserProfile;
  sizeClass?: string;
  textClass?: string;
  className?: string;
}

export const UserAvatar: React.FC<UserAvatarProps> = React.memo(({
  profile,
  sizeClass = 'h-8 w-8',
  textClass = 'text-xs',
  className = '',
}) => {
  const letter = (profile.avatarLetter || profile.displayName.slice(0, 1) || 'U')
    .trim()
    .slice(0, 2)
    .toUpperCase();

  if (profile.avatarImageDataUrl) {
    return (
      <div
        className={`relative shrink-0 overflow-hidden rounded-full bg-zinc-800 ${sizeClass} ${className}`}
      >
        <img
          src={profile.avatarImageDataUrl}
          alt={profile.displayName}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      style={{ backgroundColor: profile.avatarBgColor }}
      className={`flex shrink-0 select-none items-center justify-center rounded-full font-bold tracking-tight ${
        profile.avatarTextColor === 'light' ? 'text-white' : 'text-black'
      } ${sizeClass} ${textClass} ${className}`}
    >
      {letter}
    </div>
  );
});

UserAvatar.displayName = 'UserAvatar';

/**
 * Redimensiona y recorta en cuadrado (center-crop) una imagen subida por el usuario
 * a un máximo de 384x384 px en formato JPEG para persistirla de forma ligera en IndexedDB.
 */
export function resizeProfileImageToDataUrl(file: File, maxSize = 384): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(tActive('playback.avatar.readError')));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error(tActive('playback.avatar.invalidImage')));
      img.onload = () => {
        try {
          const srcSize = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
          const sx = Math.max(0, Math.floor(((img.naturalWidth || img.width) - srcSize) / 2));
          const sy = Math.max(0, Math.floor(((img.naturalHeight || img.height) - srcSize) / 2));
          const targetSize = Math.min(maxSize, Math.max(64, srcSize));

          const canvas = document.createElement('canvas');
          canvas.width = targetSize;
          canvas.height = targetSize;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error(tActive('playback.avatar.canvasError')));
            return;
          }
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, sx, sy, srcSize, srcSize, 0, 0, targetSize, targetSize);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
          canvas.width = 0;
          canvas.height = 0;
          resolve(dataUrl);
        } catch {
          reject(new Error(tActive('playback.avatar.processError')));
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
