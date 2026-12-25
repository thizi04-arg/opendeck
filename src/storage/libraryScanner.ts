import { parseBlob, selectCover, type IAudioMetadata } from 'music-metadata';
import { normalizeMusicalKey, validateBpm } from '../analysis/musicalKey';
import type {
  FolderPermissionState,
  ScanProgress,
  TrackAnalysis,
  TrackRecord,
} from '../types/music';
import {
  getAudioExtension,
  getFileExtension,
  isSupportedAudioFileName,
  stripAudioExtension,
} from '../utils/formatTime';
import { mergeTrackAnalysis, saveCoverBlobs, upsertTracks } from './db';
import { computeTrackFingerprint } from './fingerprint';
import { compressCoverBlobIfLarge } from './localBridge';

const BPM_TAG_IDS = new Set(['tbpm', 'bpm', 'tempo', 'tmpo', '----:com.apple.itunes:bpm']);
const KEY_TAG_IDS = new Set([
  'tkey',
  'initialkey',
  'key',
  '----:com.apple.itunes:initialkey',
]);

export interface ScannedFileEntry {
  file: File;
  relativePath: string;
}

export interface CollectionStats {
  foldersVisited: number;
  totalFilesSeen: number;
  audioFilesFound: number;
  ignoredExtensions: Set<string>;
}

export interface CollectionResult {
  entries: ScannedFileEntry[];
  stats: CollectionStats;
  singleDirectoryHandle?: FileSystemDirectoryHandle | null;
}

export interface ScanResult {
  tracks: TrackRecord[];
  fileMap: Map<string, File>;
  newCovers: Map<string, Blob>;
}

export interface CapturedDropData {
  handlePromises: Promise<FileSystemHandle | null>[];
  webkitEntries: FileSystemEntry[];
  fallbackFiles: File[];
}

type DirectoryHandleWithPermissions = FileSystemDirectoryHandle & {
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  values?: () => AsyncIterable<FileSystemHandle>;
  entries?: () => AsyncIterable<[string, FileSystemHandle]>;
};

export function createEmptyStats(): CollectionStats {
  return {
    foldersVisited: 0,
    totalFilesSeen: 0,
    audioFilesFound: 0,
    ignoredExtensions: new Set<string>(),
  };
}

export function supportsFileSystemAccess(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

export async function pickDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
  if (!supportsFileSystemAccess()) return null;
  const picker = (
    window as unknown as {
      showDirectoryPicker: (opts?: {
        mode?: 'read' | 'readwrite';
      }) => Promise<FileSystemDirectoryHandle>;
    }
  ).showDirectoryPicker;
  return picker({ mode: 'read' });
}

export async function queryFolderPermission(
  handle: FileSystemDirectoryHandle | undefined
): Promise<FolderPermissionState> {
  if (!handle) return 'none';
  const ext = handle as DirectoryHandleWithPermissions;
  if (!ext.queryPermission) return 'granted';
  const state = await ext.queryPermission({ mode: 'read' });
  return state;
}

export async function requestFolderPermission(
  handle: FileSystemDirectoryHandle
): Promise<FolderPermissionState> {
  const ext = handle as DirectoryHandleWithPermissions;
  if (!ext.requestPermission) return 'granted';
  const state = await ext.requestPermission({ mode: 'read' });
  return state;
}

export async function collectFilesFromDirectoryHandle(
  rootHandle: FileSystemDirectoryHandle,
  prefix = '',
  stats: CollectionStats = createEmptyStats(),
  onVisit?: (folderPath: string, stats: CollectionStats) => void
): Promise<CollectionResult> {
  const entries: ScannedFileEntry[] = [];
  const dir = rootHandle as DirectoryHandleWithPermissions;

  stats.foldersVisited += 1;
  onVisit?.(prefix || rootHandle.name, stats);

  const iterator: AsyncIterable<FileSystemHandle> | null = dir.values
    ? dir.values()
    : dir.entries
      ? (async function* () {
          for await (const [, h] of dir.entries!()) {
            yield h;
          }
        })()
      : null;

  if (!iterator) return { entries, stats };

  for await (const handle of iterator) {
    const rel = prefix ? `${prefix}/${handle.name}` : handle.name;
    if (handle.kind === 'file') {
      stats.totalFilesSeen += 1;
      if (isSupportedAudioFileName(handle.name)) {
        try {
          const fileHandle = handle as FileSystemFileHandle;
          const file = await fileHandle.getFile();
          entries.push({ file, relativePath: rel });
          stats.audioFilesFound += 1;
        } catch {
          // Omitimos archivos inaccesibles sin detener el resto de la carpeta.
        }
      } else {
        const ext = getFileExtension(handle.name);
        if (ext) stats.ignoredExtensions.add(`.${ext}`);
      }
    } else if (handle.kind === 'directory') {
      try {
        const sub = await collectFilesFromDirectoryHandle(
          handle as FileSystemDirectoryHandle,
          rel,
          stats,
          onVisit
        );
        entries.push(...sub.entries);
      } catch {
        // Omitimos subcarpetas sin permiso sin abortar el escaneo.
      }
    }
  }

  return { entries, stats };
}

export function collectFilesFromFileList(fileList: FileList | File[]): CollectionResult {
  const entries: ScannedFileEntry[] = [];
  const stats = createEmptyStats();
  const files = Array.from(fileList);

  for (const file of files) {
    stats.totalFilesSeen += 1;
    if (!isSupportedAudioFileName(file.name)) {
      const ext = getFileExtension(file.name);
      if (ext) stats.ignoredExtensions.add(`.${ext}`);
      continue;
    }
    const withRel = file as File & { webkitRelativePath?: string };
    const relativePath =
      withRel.webkitRelativePath && withRel.webkitRelativePath.length > 0
        ? withRel.webkitRelativePath
        : file.name;
    entries.push({ file, relativePath });
    stats.audioFilesFound += 1;
  }

  return { entries, stats };
}

async function readWebkitEntry(
  entry: FileSystemEntry,
  prefix = '',
  stats: CollectionStats = createEmptyStats(),
  onVisit?: (folderPath: string, stats: CollectionStats) => void
): Promise<ScannedFileEntry[]> {
  if (entry.isFile) {
    stats.totalFilesSeen += 1;
    if (!isSupportedAudioFileName(entry.name)) {
      const ext = getFileExtension(entry.name);
      if (ext) stats.ignoredExtensions.add(`.${ext}`);
      return [];
    }
    try {
      const fileEntry = entry as FileSystemFileEntry;
      const file = await new Promise<File>((resolve, reject) => {
        fileEntry.file(resolve, reject);
      });
      const relativePath = prefix ? `${prefix}/${file.name}` : file.name;
      stats.audioFilesFound += 1;
      return [{ file, relativePath }];
    } catch {
      return [];
    }
  }

  if (entry.isDirectory) {
    const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
    stats.foldersVisited += 1;
    onVisit?.(nextPrefix, stats);

    try {
      const dirEntry = entry as FileSystemDirectoryEntry;
      const reader = dirEntry.createReader();
      const allSubEntries: FileSystemEntry[] = [];

      while (true) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
          reader.readEntries(resolve, reject);
        });
        if (batch.length === 0) break;
        allSubEntries.push(...batch);
      }

      const nested: ScannedFileEntry[] = [];
      for (const child of allSubEntries) {
        const childFiles = await readWebkitEntry(child, nextPrefix, stats, onVisit);
        nested.push(...childFiles);
      }
      return nested;
    } catch {
      return [];
    }
  }

  return [];
}

/**
 * Captura de forma síncrona las referencias de DataTransfer dentro del evento onDrop,
 * ya que los navegadores invalidan DataTransferItemList tras finalizar el tick del evento.
 */
export function captureDropData(dataTransfer: DataTransfer): CapturedDropData {
  const items = Array.from(dataTransfer.items || []);
  const handlePromises: Promise<FileSystemHandle | null>[] = [];
  const webkitEntries: FileSystemEntry[] = [];

  for (const item of items) {
    if (item.kind !== 'file') continue;

    const itemWithHandle = item as DataTransferItem & {
      getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>;
      webkitGetAsEntry?: () => FileSystemEntry | null;
    };

    if (typeof itemWithHandle.webkitGetAsEntry === 'function') {
      try {
        const entry = itemWithHandle.webkitGetAsEntry();
        if (entry) webkitEntries.push(entry);
      } catch {
        // Ignorado si no pudo leerse el entry.
      }
    }

    if (typeof itemWithHandle.getAsFileSystemHandle === 'function') {
      try {
        handlePromises.push(
          itemWithHandle.getAsFileSystemHandle().catch(() => null)
        );
      } catch {
        // Ignorado si la API no responde en este item.
      }
    }
  }

  const fallbackFiles = Array.from(dataTransfer.files || []);
  return { handlePromises, webkitEntries, fallbackFiles };
}

export async function collectFilesFromCapturedDrop(
  captured: CapturedDropData,
  onVisit?: (folderPath: string, stats: CollectionStats) => void
): Promise<CollectionResult> {
  // 1) Intentar primero con File System Access API (permite recorrer carpetas profundas).
  if (captured.handlePromises.length > 0) {
    const resolvedHandles = (await Promise.all(captured.handlePromises)).filter(
      (h): h is FileSystemHandle => h !== null
    );

    if (resolvedHandles.length > 0) {
      const entries: ScannedFileEntry[] = [];
      const stats = createEmptyStats();
      const singleDirectoryHandle =
        resolvedHandles.length === 1 && resolvedHandles[0].kind === 'directory'
          ? (resolvedHandles[0] as FileSystemDirectoryHandle)
          : null;

      for (const handle of resolvedHandles) {
        if (handle.kind === 'file') {
          stats.totalFilesSeen += 1;
          if (isSupportedAudioFileName(handle.name)) {
            try {
              const file = await (handle as FileSystemFileHandle).getFile();
              entries.push({ file, relativePath: file.name });
              stats.audioFilesFound += 1;
            } catch {
              // Omitir archivo inaccesible.
            }
          } else {
            const ext = getFileExtension(handle.name);
            if (ext) stats.ignoredExtensions.add(`.${ext}`);
          }
        } else if (handle.kind === 'directory') {
          const dirHandle = handle as FileSystemDirectoryHandle;
          const res = await collectFilesFromDirectoryHandle(
            dirHandle,
            dirHandle.name,
            stats,
            onVisit
          );
          entries.push(...res.entries);
        }
      }

      if (entries.length > 0) {
        return { entries, stats, singleDirectoryHandle };
      }
    }
  }

  // 2) Fallback con webkitGetAsEntry para navegadores/entornos donde getAsFileSystemHandle no lea archivos.
  if (captured.webkitEntries.length > 0) {
    const entries: ScannedFileEntry[] = [];
    const stats = createEmptyStats();
    for (const entry of captured.webkitEntries) {
      const collected = await readWebkitEntry(entry, '', stats, onVisit);
      entries.push(...collected);
    }
    if (entries.length > 0 || stats.totalFilesSeen > 0) {
      return { entries, stats, singleDirectoryHandle: null };
    }
  }

  // 3) Último respaldo para archivos sueltos en dataTransfer.files.
  const fallback = collectFilesFromFileList(captured.fallbackFiles);
  return { ...fallback, singleDirectoryHandle: null };
}

async function parseBlobWithTimeout(file: File, timeoutMs = 12000): Promise<IAudioMetadata> {
  const runParse = (withDuration: boolean) => {
    let timerId: number | undefined;
    return Promise.race([
      parseBlob(file, { duration: withDuration }),
      new Promise<never>((_, reject) => {
        timerId = window.setTimeout(() => reject(new Error('Metadata parse timeout')), timeoutMs);
      }),
    ]).finally(() => {
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
      }
    });
  };

  try {
    return await runParse(true);
  } catch {
    // Fallback sin escaneo completo de duración para al menos rescatar título, artista y carátula
    return await runParse(false);
  }
}

function extractBpmAndKeyFromTags(metadata: IAudioMetadata): {
  bpm: number | null;
  keyName: string | null;
  camelotCode: string | null;
} {
  let bpm = validateBpm(metadata.common.bpm);
  let keyInfo = normalizeMusicalKey(metadata.common.key);

  if (bpm === null || keyInfo === null) {
    for (const tagList of Object.values(metadata.native)) {
      for (const tag of tagList) {
        const normId = tag.id.toLowerCase();
        if (bpm === null && BPM_TAG_IDS.has(normId)) {
          const candidate = validateBpm(tag.value);
          if (candidate !== null) bpm = candidate;
        }
        if (keyInfo === null && KEY_TAG_IDS.has(normId) && typeof tag.value === 'string') {
          const candidate = normalizeMusicalKey(tag.value);
          if (candidate !== null) keyInfo = candidate;
        }
        if (bpm !== null && keyInfo !== null) break;
      }
      if (bpm !== null && keyInfo !== null) break;
    }
  }

  return {
    bpm,
    keyName: keyInfo?.keyName ?? null,
    camelotCode: keyInfo?.camelotCode ?? null,
  };
}

export interface ScanCallbacks {
  onProgress?: (progress: ScanProgress) => void;
  onBatch?: (
    tracks: TrackRecord[],
    fileMap: Map<string, File>,
    covers: Map<string, Blob>,
    analyses: TrackAnalysis[]
  ) => void;
}

/**
 * Escanea archivos de forma incremental: reutiliza metadatos cacheados en IndexedDB
 * cuando la huella coincide y emite lotes periódicos para reflejar canciones en vivo.
 */
export async function scanAudioFiles(
  entries: ScannedFileEntry[],
  existingTracksById: Map<string, TrackRecord>,
  callbacks: ScanCallbacks = {}
): Promise<ScanResult> {
  const { onProgress, onBatch } = callbacks;
  const tracks: TrackRecord[] = [];
  const fileMap = new Map<string, File>();
  const newCovers = new Map<string, Blob>();

  let batchTracks: TrackRecord[] = [];
  let batchTracksToSave: TrackRecord[] = [];
  let batchFileMap = new Map<string, File>();
  let batchCovers = new Map<string, Blob>();
  let batchAnalyses: TrackAnalysis[] = [];

  const flushBatch = async () => {
    if (batchTracks.length === 0) return;
    if (batchCovers.size > 0) {
      await saveCoverBlobs(batchCovers);
    }
    if (batchTracksToSave.length > 0) {
      await upsertTracks(batchTracksToSave);
    }
    onBatch?.(batchTracks, batchFileMap, batchCovers, batchAnalyses);
    batchTracks = [];
    batchTracksToSave = [];
    batchFileMap = new Map<string, File>();
    batchCovers = new Map<string, Blob>();
    batchAnalyses = [];
  };

  const total = entries.length;
  let lastProgressAt = 0;
  for (let i = 0; i < total; i++) {
    const { file, relativePath } = entries[i];
    const now = performance.now();
    if (i === 0 || i === total - 1 || now - lastProgressAt >= 60) {
      lastProgressAt = now;
      onProgress?.({
        scanning: true,
        processed: i + 1,
        total,
        currentFile: file.name,
      });
    }

    const id = await computeTrackFingerprint(file);
    fileMap.set(id, file);
    batchFileMap.set(id, file);

    const cached = existingTracksById.get(id);
    if (cached && cached.duration > 0 && cached.hasCover) {
      const updated =
        cached.relativePath !== relativePath
          ? { ...cached, relativePath, fileName: file.name }
          : cached;
      tracks.push(updated);
      batchTracks.push(updated);
      if (updated !== cached) {
        batchTracksToSave.push(updated);
      }
      if (batchTracks.length >= 15) {
        await flushBatch();
      }
      continue;
    }

    let title = cached?.title || stripAudioExtension(file.name);
    let artist = cached?.artist || 'Artista desconocido';
    let album = cached?.album || 'Álbum desconocido';
    let albumArtist: string | undefined = cached?.albumArtist;
    let genre: string | undefined = cached?.genre;
    let trackNumber: number | undefined = cached?.trackNumber;
    let discNumber: number | undefined = cached?.discNumber;
    let duration = cached?.duration ?? 0;
    let hasCover = cached?.hasCover ?? false;

    try {
      const metadata = await parseBlobWithTimeout(file);
      if (metadata.common.title?.trim()) {
        title = metadata.common.title.trim();
      }
      if (metadata.common.artist?.trim()) {
        artist = metadata.common.artist.trim();
      } else if (metadata.common.albumartist?.trim()) {
        artist = metadata.common.albumartist.trim();
      }
      if (metadata.common.albumartist?.trim()) {
        albumArtist = metadata.common.albumartist.trim();
      }
      if (metadata.common.album?.trim()) {
        album = metadata.common.album.trim();
      }
      if (Array.isArray(metadata.common.genre) && metadata.common.genre[0]?.trim()) {
        genre = metadata.common.genre[0].trim();
      }
      if (metadata.common.track?.no && Number.isFinite(metadata.common.track.no)) {
        trackNumber = metadata.common.track.no;
      }
      if (metadata.common.disk?.no && Number.isFinite(metadata.common.disk.no)) {
        discNumber = metadata.common.disk.no;
      }
      if (metadata.format.duration && Number.isFinite(metadata.format.duration)) {
        duration = metadata.format.duration;
      }

      const picture = selectCover(metadata.common.picture);
      if (picture && picture.data.length > 0) {
        const bytes = new Uint8Array(picture.data);
        const rawBlob = new Blob([bytes], {
          type: picture.format || 'image/jpeg',
        });
        const coverBlob = await compressCoverBlobIfLarge(rawBlob);
        newCovers.set(id, coverBlob);
        batchCovers.set(id, coverBlob);
        hasCover = true;
      }

      const tagMusical = extractBpmAndKeyFromTags(metadata);
      if (tagMusical.bpm !== null || tagMusical.keyName !== null) {
        const savedAnalysis = await mergeTrackAnalysis({
          trackId: id,
          analysisVersion: 0,
          bpm: tagMusical.bpm ?? undefined,
          bpmConfidence: tagMusical.bpm !== null ? null : undefined,
          firstBeatOffsetSec: null,
          bpmSource: tagMusical.bpm !== null ? 'tag' : undefined,
          keyName: tagMusical.keyName ?? undefined,
          camelotCode: tagMusical.camelotCode ?? undefined,
          keyConfidence: tagMusical.keyName !== null ? null : undefined,
          keySource: tagMusical.keyName !== null ? 'tag' : undefined,
          durationSec: duration,
          analyzedAt: Date.now(),
        });
        batchAnalyses.push(savedAnalysis);
      }
    } catch {
      // Si el tag está dañado, tarda demasiado o el WAV no tiene metadata, mantenemos el fallback.
    }

    // Fallback desde estructura carpeta/artista/album/archivo si faltan tags embebidos.
    const pathParts = relativePath.split('/').filter(Boolean);
    if (pathParts.length >= 2 && album === 'Álbum desconocido') {
      album = pathParts[pathParts.length - 2];
    }
    if (pathParts.length >= 3 && artist === 'Artista desconocido') {
      artist = pathParts[pathParts.length - 3];
    }

    const record: TrackRecord = {
      id,
      title,
      artist,
      album,
      albumArtist,
      genre,
      trackNumber,
      discNumber,
      duration,
      format: getAudioExtension(file.name),
      fileName: file.name,
      relativePath,
      fileSize: file.size,
      lastModified: file.lastModified,
      hasCover,
      addedAt: cached?.addedAt ?? Date.now(),
    };

    tracks.push(record);
    batchTracksToSave.push(record);
    batchTracks.push(record);

    if (batchTracks.length >= 15) {
      await flushBatch();
    }
  }

  await flushBatch();

  onProgress?.({
    scanning: false,
    processed: total,
    total,
    currentFile: '',
  });

  return { tracks, fileMap, newCovers };
}
