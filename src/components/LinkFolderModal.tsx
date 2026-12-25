import React, { useEffect, useState } from 'react';
import { Check, FolderPlus, RefreshCw, Trash2, Unlink, X } from 'lucide-react';
import { usePlayer } from '../state/usePlayer';

interface LinkFolderModalProps {
  open: boolean;
  onClose: () => void;
}

export const LinkFolderModal: React.FC<LinkFolderModalProps> = ({ open, onClose }) => {
  const {
    t,
    bridgeNativePickerAvailable,
    bridgeFolderPaths,
    addFolderWithNativePicker,
    addFolderByPath,
    removeBridgeFolderPath,
    unlinkBridgeFolder,
    rescanBridgeFolder,
  } = usePlayer();

  const [pathInput, setPathInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPathInput('');
      setError(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleNativePick = async () => {
    setBusy(true);
    setError(null);
    try {
      const ok = await addFolderWithNativePicker();
      if (ok) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('modals.linkFolder.pickerError'));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitPath = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pathInput.trim();
    if (!trimmed) return;
    setBusy(true);
    setError(null);
    try {
      await addFolderByPath(trimmed);
      setPathInput('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('modals.linkFolder.linkError'));
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveFolder = async (folderPath: string) => {
    const confirmed = window.confirm(t('modals.linkFolder.confirmRemove', { path: folderPath }));
    if (!confirmed) return;
    setBusy(true);
    try {
      await removeBridgeFolderPath(folderPath);
    } finally {
      setBusy(false);
    }
  };

  const handleUnlinkAll = async () => {
    const confirmed = window.confirm(t('modals.linkFolder.confirmUnlinkAll'));
    if (!confirmed) return;
    setBusy(true);
    try {
      await unlinkBridgeFolder();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-zinc-800 bg-[#181818] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-white">
              {t('modals.linkFolder.title')}
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              {t('modals.linkFolder.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
            aria-label={t('common.close')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {bridgeFolderPaths.length > 0 && (
          <div className="mb-4 space-y-2 rounded-lg border border-[#1ed760]/25 bg-[#121212] p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold text-[#1ed760]">
                {t('modals.linkFolder.linkedCount', { count: bridgeFolderPaths.length })}
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void rescanBridgeFolder().then(onClose)}
                  title={t('modals.linkFolder.rescanTitle')}
                  className="inline-flex items-center gap-1 rounded-md bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200 transition hover:bg-zinc-800"
                >
                  <RefreshCw className="h-3 w-3" />
                  {t('modals.linkFolder.rescan')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleUnlinkAll()}
                  title={t('modals.linkFolder.removeAllTitle')}
                  className="inline-flex items-center gap-1 rounded-md bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 transition hover:text-rose-400"
                >
                  <Unlink className="h-3 w-3" />
                  {t('modals.linkFolder.removeAll')}
                </button>
              </div>
            </div>

            <div className="max-h-36 space-y-1.5 overflow-y-auto">
              {bridgeFolderPaths.map((fp) => (
                <div
                  key={fp}
                  className="flex items-center justify-between gap-2 rounded-md bg-[#181818] px-2.5 py-1.5"
                >
                  <span className="min-w-0 flex-1 truncate text-zinc-200" title={fp}>
                    {fp}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRemoveFolder(fp)}
                    title={t('modals.linkFolder.removeSingleTitle', { path: fp })}
                    className="shrink-0 rounded p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {bridgeNativePickerAvailable && (
          <div className="mb-4">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleNativePick()}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-[#1ed760] px-4 py-2.5 text-xs font-bold text-black transition hover:bg-[#1fdf64] disabled:opacity-50"
            >
              <FolderPlus className="h-4 w-4" />
              {busy ? t('modals.linkFolder.openingPicker') : t('modals.linkFolder.openPicker')}
            </button>
          </div>
        )}

        <form
          onSubmit={handleSubmitPath}
          className={`space-y-3 ${bridgeNativePickerAvailable ? 'border-t border-zinc-800 pt-3' : ''}`}
        >
          <div>
            <label htmlFor="bridge-folder-path" className="mb-1.5 block text-xs font-medium text-zinc-300">
              {bridgeNativePickerAvailable
                ? t('modals.linkFolder.orPastePath')
                : t('modals.linkFolder.pastePath')}
            </label>
            <input
              id="bridge-folder-path"
              type="text"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              placeholder={t('modals.linkFolder.placeholder')}
              className="w-full rounded-lg border border-zinc-700 bg-[#121212] px-3 py-2 text-sm text-white placeholder-zinc-500 outline-none focus:border-[#1ed760]"
            />
          </div>

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full px-4 py-2 text-xs font-semibold text-zinc-300 transition hover:bg-zinc-800"
            >
              {t('common.close')}
            </button>
            <button
              type="submit"
              disabled={busy || !pathInput.trim()}
              className="flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-black transition hover:bg-zinc-200 disabled:opacity-40"
            >
              <Check className="h-3.5 w-3.5" />
              {t('modals.linkFolder.addPath')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
