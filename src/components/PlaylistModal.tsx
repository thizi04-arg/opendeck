import React, { useEffect, useRef, useState } from 'react';
import { Camera, ListMusic, Trash2, X } from 'lucide-react';
import { usePlayer } from '../state/usePlayer';
import { resizeProfileImageToDataUrl } from './UserAvatar';

export interface PlaylistEditPayload {
  name: string;
  description?: string;
  coverImageDataUrl?: string | null;
}

interface PlaylistModalProps {
  open: boolean;
  mode: 'create' | 'rename' | 'create-folder' | 'rename-folder';
  initialName?: string;
  initialDescription?: string;
  initialCoverDataUrl?: string | null;
  onClose: () => void;
  onSubmit: (name: string, details?: PlaylistEditPayload) => Promise<void> | void;
}

export const PlaylistModal: React.FC<PlaylistModalProps> = ({
  open,
  mode,
  initialName = '',
  initialDescription = '',
  initialCoverDataUrl = null,
  onClose,
  onSubmit,
}) => {
  const { t } = usePlayer();
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const [coverDataUrl, setCoverDataUrl] = useState<string | null>(initialCoverDataUrl ?? null);
  const [coverError, setCoverError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isFolderMode = mode === 'create-folder' || mode === 'rename-folder';
  const showRichEditor = mode === 'rename';

  useEffect(() => {
    if (!open) return;
    setName(initialName);
    setDescription(initialDescription ?? '');
    setCoverDataUrl(initialCoverDataUrl ?? null);
    setCoverError(null);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [open, initialName, initialDescription, initialCoverDataUrl]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleCoverFile = async (file: File) => {
    setCoverError(null);
    try {
      const dataUrl = await resizeProfileImageToDataUrl(file, 512);
      setCoverDataUrl(dataUrl);
    } catch (err) {
      setCoverError(err instanceof Error ? err.message : t('modals.playlistModal.coverError'));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    await onSubmit(trimmed, {
      name: trimmed,
      description: description.trim(),
      coverImageDataUrl: coverDataUrl,
    });
    onClose();
  };

  const title =
    mode === 'create'
      ? t('modals.playlistModal.titleCreate')
      : mode === 'rename'
        ? t('modals.playlistModal.titleRename')
        : mode === 'create-folder'
          ? t('modals.playlistModal.titleCreateFolder')
          : t('modals.playlistModal.titleRenameFolder');

  const submitLabel =
    mode === 'create'
      ? t('modals.playlistModal.submitCreate')
      : mode === 'create-folder'
        ? t('modals.playlistModal.submitCreateFolder')
        : t('common.save');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className={`w-full ${showRichEditor ? 'max-w-lg' : 'max-w-md'} rounded-xl border border-zinc-800 bg-[#242424] p-5 shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-bold text-white">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
            aria-label={t('common.close')}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {showRichEditor ? (
            <div className="flex flex-col gap-4 sm:flex-row">
              {/* Selector de portada personalizada */}
              <div className="flex shrink-0 flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title={t('modals.playlistModal.coverPickerTitle')}
                  className="group relative flex h-40 w-40 items-center justify-center overflow-hidden rounded-lg bg-[#181818] text-zinc-500 shadow-lg ring-1 ring-white/10 transition hover:ring-white/30"
                >
                  {coverDataUrl ? (
                    <img
                      src={coverDataUrl}
                      alt={t('modals.playlistModal.coverAlt')}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <ListMusic className="h-12 w-12" aria-hidden="true" />
                  )}
                  <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/65 text-xs font-semibold text-white opacity-0 transition group-hover:opacity-100">
                    <Camera className="h-5 w-5" aria-hidden="true" />
                    <span>{t('modals.playlistModal.choosePhoto')}</span>
                  </span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-zinc-100 transition hover:bg-white/20"
                  >
                    {coverDataUrl
                      ? t('modals.playlistModal.changeCover')
                      : t('modals.playlistModal.uploadCover')}
                  </button>
                  {coverDataUrl && (
                    <button
                      type="button"
                      onClick={() => setCoverDataUrl(null)}
                      title={t('modals.playlistModal.removeCoverTitle')}
                      className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-300 transition hover:bg-rose-500/25"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      {t('modals.playlistModal.removeCover')}
                    </button>
                  )}
                </div>
                {coverError && <p className="max-w-40 text-center text-[11px] text-rose-400">{coverError}</p>}
              </div>

              {/* Nombre y descripción */}
              <div className="flex min-w-0 flex-1 flex-col gap-3">
                <div>
                  <label htmlFor="playlist-name" className="mb-1 block text-xs font-semibold text-zinc-300">
                    {t('modals.playlistModal.nameLabel')}
                  </label>
                  <input
                    ref={inputRef}
                    id="playlist-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t('modals.playlistModal.namePlaceholder')}
                    maxLength={80}
                    className="w-full rounded-md border border-zinc-700 bg-[#181818] px-3 py-2 text-sm text-white placeholder-zinc-500 outline-none transition focus:border-white"
                  />
                </div>

                <div className="flex flex-1 flex-col">
                  <label
                    htmlFor="playlist-description"
                    className="mb-1 block text-xs font-semibold text-zinc-300"
                  >
                    {t('modals.playlistModal.descLabel')}
                  </label>
                  <textarea
                    id="playlist-description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={t('modals.playlistModal.descPlaceholder')}
                    maxLength={240}
                    rows={4}
                    className="w-full flex-1 resize-none rounded-md border border-zinc-700 bg-[#181818] px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none transition focus:border-white"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div>
              <label htmlFor="playlist-name" className="mb-1.5 block text-xs font-medium text-zinc-300">
                {isFolderMode
                  ? t('modals.playlistModal.folderNameLabel')
                  : t('modals.playlistModal.playlistNameLabel')}
              </label>
              <input
                ref={inputRef}
                id="playlist-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  isFolderMode
                    ? t('modals.playlistModal.folderPlaceholder')
                    : t('modals.playlistModal.playlistPlaceholder')
                }
                maxLength={80}
                className="w-full rounded-lg border border-zinc-700 bg-[#181818] px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-[#1ed760]"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full px-4 py-2 text-xs font-semibold text-zinc-300 transition hover:bg-white/10"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={!name.trim()}
              className="rounded-full bg-white px-5 py-2 text-xs font-bold text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {submitLabel}
            </button>
          </div>
        </form>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void handleCoverFile(file);
          }}
        />
      </div>
    </div>
  );
};
