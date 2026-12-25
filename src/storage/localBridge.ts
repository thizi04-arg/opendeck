import { tActive } from '../i18n';
import type { BridgeAudioSource } from '../utils/audioSource';

export interface BridgeScanFile {
  relativePath: string;
  name: string;
  size: number;
  lastModified: number;
  url: string;
}

export interface BridgeStatusResponse {
  available: boolean;
  nativePickerAvailable: boolean;
  folderPaths: string[];
  folderPath: string | null;
  folderName: string | null;
}

export interface BridgeScanResponse {
  folderPaths: string[];
  folderPath: string | null;
  folderName: string | null;
  files: BridgeScanFile[];
}

async function safeParseJson<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function getLocalBridgeStatus(signal?: AbortSignal): Promise<BridgeStatusResponse> {
  try {
    const res = await fetch('/api/local-library/status', signal ? { signal } : undefined);
    if (!res.ok) {
      return {
        available: false,
        nativePickerAvailable: false,
        folderPaths: [],
        folderPath: null,
        folderName: null,
      };
    }
    const data = (await safeParseJson<Partial<BridgeStatusResponse>>(res)) ?? {};
    const folderPaths = Array.isArray(data.folderPaths)
      ? data.folderPaths
      : data.folderPath
        ? [data.folderPath]
        : [];
    return {
      available: Boolean(data.available),
      nativePickerAvailable: Boolean(data.nativePickerAvailable),
      folderPaths,
      folderPath: data.folderPath ?? folderPaths[0] ?? null,
      folderName: data.folderName ?? null,
    };
  } catch {
    return {
      available: false,
      nativePickerAvailable: false,
      folderPaths: [],
      folderPath: null,
      folderName: null,
    };
  }
}

export async function pickLocalBridgeFolder(mode: 'add' | 'replace' = 'add'): Promise<{
  cancelled: boolean;
  folderPaths: string[];
  folderPath: string | null;
  folderName: string | null;
}> {
  const res = await fetch('/api/local-library/pick', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode }),
  });
  const data =
    (await safeParseJson<{
      cancelled?: boolean;
      folderPaths?: string[];
      folderPath?: string | null;
      folderName?: string | null;
      error?: string;
    }>(res)) ?? {};
  if (!res.ok) {
    throw new Error(data.error || tActive('error.windowsPickerLaunch'));
  }
  const folderPaths = Array.isArray(data.folderPaths)
    ? data.folderPaths
    : data.folderPath
      ? [data.folderPath]
      : [];
  return {
    cancelled: Boolean(data.cancelled),
    folderPaths,
    folderPath: data.folderPath ?? null,
    folderName: data.folderName ?? null,
  };
}

export async function setLocalBridgeFolderPath(
  folderPath: string,
  mode: 'add' | 'replace' = 'add'
): Promise<{
  folderPaths: string[];
  folderPath: string;
  folderName: string;
}> {
  const res = await fetch('/api/local-library/set-path', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: folderPath, mode }),
  });
  const data =
    (await safeParseJson<{
      folderPaths?: string[];
      folderPath?: string;
      folderName?: string;
      error?: string;
    }>(res)) ?? {};
  if (!res.ok || !data.folderPath) {
    throw new Error(data.error || tActive('error.linkFolderPath'));
  }
  const folderPaths = Array.isArray(data.folderPaths) ? data.folderPaths : [data.folderPath];
  return {
    folderPaths,
    folderPath: data.folderPath,
    folderName: data.folderName || data.folderPath,
  };
}

export async function clearLocalBridgeFolderPath(targetPath?: string): Promise<void> {
  try {
    const url = targetPath
      ? `/api/local-library/path?path=${encodeURIComponent(targetPath)}`
      : '/api/local-library/path';
    await fetch(url, { method: 'DELETE' });
  } catch {
    // Ignorar si no está activo el servidor Vite local.
  }
}

export async function scanLocalBridgeFolder(
  signal?: AbortSignal
): Promise<BridgeScanResponse | null> {
  try {
    const res = await fetch('/api/local-library/scan', signal ? { signal } : undefined);
    if (!res.ok) return null;
    return await safeParseJson<BridgeScanResponse>(res);
  } catch {
    return null;
  }
}

export function toBridgeAudioSource(item: BridgeScanFile): BridgeAudioSource {
  return {
    kind: 'bridge',
    url: item.url,
    name: item.name,
    relativePath: item.relativePath,
    size: item.size,
    lastModified: item.lastModified,
  };
}

export interface BridgeTrackMetadataResponse {
  ok: boolean;
  title: string | null;
  artist: string | null;
  album: string | null;
  albumArtist: string | null;
  genre: string | null;
  trackNumber: number | null;
  discNumber: number | null;
  duration: number;
  bpm: number | null;
  keyRaw: string | null;
  hasCover: boolean;
}

export async function fetchBridgeTrackMetadata(
  relativePath: string,
  signal?: AbortSignal
): Promise<BridgeTrackMetadataResponse | null> {
  try {
    const res = await fetch(
      `/api/local-library/metadata?rel=${encodeURIComponent(relativePath)}`,
      signal ? { signal } : undefined
    );
    if (!res.ok) return null;
    return await safeParseJson<BridgeTrackMetadataResponse>(res);
  } catch {
    return null;
  }
}

export async function compressCoverBlobIfLarge(blob: Blob, maxEdge = 512): Promise<Blob> {
  if (blob.size <= 260 * 1024) return blob;
  try {
    const bitmap = await createImageBitmap(blob);
    let canvas: HTMLCanvasElement | null = null;
    try {
      const width = bitmap.width;
      const height = bitmap.height;
      const scale = Math.min(1, maxEdge / Math.max(width, height, 1));
      const targetW = Math.max(64, Math.round(width * scale));
      const targetH = Math.max(64, Math.round(height * scale));
      canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return blob;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, targetW, targetH);
      const compressed = await new Promise<Blob | null>((resolve) => {
        canvas!.toBlob((out) => resolve(out), 'image/jpeg', 0.86);
      });
      return compressed && compressed.size < blob.size ? compressed : blob;
    } finally {
      bitmap.close();
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    }
  } catch {
    return blob;
  }
}

export async function fetchBridgeTrackCoverBlob(
  relativePath: string,
  signal?: AbortSignal
): Promise<Blob | null> {
  try {
    const res = await fetch(
      `/api/local-library/cover?rel=${encodeURIComponent(relativePath)}`,
      signal ? { signal } : undefined
    );
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob || blob.size === 0) return null;
    return await compressCoverBlobIfLarge(blob);
  } catch {
    return null;
  }
}
