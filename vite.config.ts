import { execFile } from 'node:child_process';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_FILE_PATH = path.join(__dirname, '.deckmix-library.json');

const SUPPORTED_EXT = new Set([
  '.mp3',
  '.wav',
  '.flac',
  '.ogg',
  '.m4a',
  '.mp4',
  '.aac',
  '.opus',
  '.webm',
]);

const MIME_BY_EXT: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.aac': 'audio/aac',
  '.opus': 'audio/opus',
  '.webm': 'audio/webm',
};

const COVER_IMAGE_CANDIDATES = [
  'cover.jpg',
  'cover.jpeg',
  'cover.png',
  'cover.webp',
  'folder.jpg',
  'folder.jpeg',
  'folder.png',
  'front.jpg',
  'front.jpeg',
  'front.png',
  'album.jpg',
  'album.png',
];

function findFolderSidecarCover(audioFilePath: string): { filePath: string; mime: string } | null {
  try {
    const dir = path.dirname(audioFilePath);
    const entries = fs.readdirSync(dir);
    const byLower = new Map(entries.map((name) => [name.toLowerCase(), name]));
    for (const candidate of COVER_IMAGE_CANDIDATES) {
      const actual = byLower.get(candidate);
      if (!actual) continue;
      const full = path.join(dir, actual);
      if (!fs.statSync(full).isFile()) continue;
      const ext = path.extname(actual).toLowerCase();
      const mime =
        ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      return { filePath: full, mime };
    }
  } catch {
    // ignore
  }
  return null;
}

let mmModulePromise: Promise<typeof import('music-metadata')> | null = null;
function loadMusicMetadataNode(): Promise<typeof import('music-metadata')> {
  if (!mmModulePromise) {
    mmModulePromise = import('music-metadata');
  }
  return mmModulePromise;
}

interface BridgeConfig {
  folderPaths: string[];
  folderPath: string | null;
}

interface ScannedBridgeFile {
  relativePath: string;
  name: string;
  size: number;
  lastModified: number;
  url: string;
}

function normalizeFolderPathsList(rawPaths: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of rawPaths) {
    if (typeof item !== 'string' || !item.trim()) continue;
    const resolved = path.resolve(item.trim().replace(/^"|"$/g, ''));
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(resolved);
  }
  return out;
}

function readBridgeConfig(): BridgeConfig {
  try {
    if (!fs.existsSync(CONFIG_FILE_PATH)) return { folderPaths: [], folderPath: null };
    const raw = fs.readFileSync(CONFIG_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<BridgeConfig>;
    const list: string[] = [];
    if (Array.isArray(parsed.folderPaths)) {
      list.push(...parsed.folderPaths);
    }
    if (typeof parsed.folderPath === 'string' && parsed.folderPath.trim().length > 0) {
      list.push(parsed.folderPath);
    }
    const clean = normalizeFolderPathsList(list);
    return { folderPaths: clean, folderPath: clean[0] ?? null };
  } catch {
    // Si el JSON está dañado, lo tratamos como vacío.
  }
  return { folderPaths: [], folderPath: null };
}

function writeBridgeConfig(folderPaths: string[]): BridgeConfig {
  const clean = normalizeFolderPathsList(folderPaths);
  if (clean.length === 0) {
    if (fs.existsSync(CONFIG_FILE_PATH)) {
      fs.unlinkSync(CONFIG_FILE_PATH);
    }
    return { folderPaths: [], folderPath: null };
  }
  const payload: BridgeConfig = {
    folderPaths: clean,
    folderPath: clean[0],
  };
  fs.writeFileSync(CONFIG_FILE_PATH, JSON.stringify(payload, null, 2), 'utf8');
  return payload;
}

function safeStatSync(filePath: string): fs.Stats | null {
  try {
    return fs.statSync(filePath);
  } catch {
    return null;
  }
}

function isExistingDirectory(dirPath: string): boolean {
  const st = safeStatSync(dirPath);
  return Boolean(st && st.isDirectory());
}

function resolveAuthorizedBridgeFile(
  rel: string,
  folderPaths: string[]
): { rootResolved: string; targetResolved: string } | null {
  if (!rel || rel.includes('\0') || folderPaths.length === 0) return null;

  const prefixed = /^f:(\d+)\/(.+)$/.exec(rel);
  if (prefixed) {
    const idx = parseInt(prefixed[1], 10);
    const innerRel = prefixed[2];
    const rootDir = folderPaths[idx];
    if (!rootDir) return null;
    const rootResolved = path.resolve(rootDir);
    const targetResolved = path.resolve(rootResolved, innerRel);
    if (!isPathInsideRoot(rootResolved, targetResolved)) return null;
    return { rootResolved, targetResolved };
  }

  for (const rootDir of folderPaths) {
    const rootResolved = path.resolve(rootDir);
    const targetResolved = path.resolve(rootResolved, rel);
    if (!isPathInsideRoot(rootResolved, targetResolved)) continue;
    if (safeStatSync(targetResolved)?.isFile()) {
      return { rootResolved, targetResolved };
    }
  }

  // Fallback seguro a la carpeta principal (p. ej. para probar sidecar .lrc inexistente)
  const fallbackRoot = path.resolve(folderPaths[0]);
  const fallbackTarget = path.resolve(fallbackRoot, rel);
  if (isPathInsideRoot(fallbackRoot, fallbackTarget)) {
    return { rootResolved: fallbackRoot, targetResolved: fallbackTarget };
  }
  return null;
}

function isLocalhostRequest(req: IncomingMessage): boolean {
  const remote = req.socket?.remoteAddress ?? '';
  return (
    remote === '127.0.0.1' ||
    remote === '::1' ||
    remote === '::ffff:127.0.0.1' ||
    remote === ''
  );
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  if (res.writableEnded || res.destroyed) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

const MAX_JSON_BODY_BYTES = 64 * 1024;

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_JSON_BODY_BYTES) {
        settled = true;
        req.destroy();
        reject(new Error('Cuerpo de solicitud demasiado grande.'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        resolve(text ? (JSON.parse(text) as Record<string, unknown>) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
    req.on('close', () => {
      if (!settled && !req.complete) {
        settled = true;
        reject(new Error('Solicitud abortada por el cliente.'));
      }
    });
  });
}

function isPathInsideRoot(rootDir: string, targetPath: string): boolean {
  const normRoot = process.platform === 'win32' ? rootDir.toLowerCase() : rootDir;
  const normTarget = process.platform === 'win32' ? targetPath.toLowerCase() : targetPath;
  const rel = path.relative(normRoot, normTarget);
  return (
    rel !== '' &&
    rel !== '..' &&
    !rel.startsWith(`..${path.sep}`) &&
    !rel.startsWith('../') &&
    !path.isAbsolute(rel)
  );
}

function streamFileToResponse(
  filePath: string,
  req: IncomingMessage,
  res: ServerResponse,
  range?: { start: number; end: number }
): void {
  const stream = range
    ? fs.createReadStream(filePath, {
        start: range.start,
        end: range.end,
        highWaterMark: 256 * 1024,
      })
    : fs.createReadStream(filePath, { highWaterMark: 256 * 1024 });

  const cleanup = () => {
    if (!stream.destroyed) {
      stream.destroy();
    }
  };

  req.once('aborted', cleanup);
  res.once('close', cleanup);
  res.once('error', cleanup);

  stream.once('close', () => {
    req.off('aborted', cleanup);
    res.off('close', cleanup);
    res.off('error', cleanup);
  });

  stream.on('error', () => {
    cleanup();
    if (!res.headersSent && !res.writableEnded && !res.destroyed) {
      sendJson(res, 500, { error: 'Error al leer el archivo local.' });
    } else if (!res.destroyed) {
      res.destroy();
    }
  });

  stream.pipe(res);
}

function collectAudioFilesRecursive(
  rootDir: string,
  currentDir: string,
  out: ScannedBridgeFile[],
  relPrefix = ''
): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(currentDir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectAudioFilesRecursive(rootDir, fullPath, out, relPrefix);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!SUPPORTED_EXT.has(ext)) continue;
      try {
        const stat = fs.statSync(fullPath);
        const baseRel = path.relative(rootDir, fullPath).split(path.sep).join('/');
        const rel = relPrefix ? `${relPrefix}${baseRel}` : baseRel;
        out.push({
          relativePath: rel,
          name: entry.name,
          size: stat.size,
          lastModified: Math.round(stat.mtimeMs),
          url: `/api/local-library/file?rel=${encodeURIComponent(rel)}`,
        });
      } catch {
        // Omitir archivo inaccesible.
      }
    }
  }
}

let pickerInFlight = false;

function openWindowsFolderPicker(initialPath?: string | null): Promise<string | null> {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32') {
      reject(
        new Error(
          'El selector nativo de carpetas usa PowerShell y solo está disponible en Windows.'
        )
      );
      return;
    }

    const safeInitial =
      initialPath && isExistingDirectory(initialPath)
        ? initialPath.replace(/[\r\n]/g, '').replace(/'/g, "''")
        : '';
    const script = [
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      'Add-Type -AssemblyName System.Windows.Forms',
      '$owner = New-Object System.Windows.Forms.Form',
      '$owner.TopMost = $true',
      '$owner.ShowInTaskbar = $false',
      '$owner.StartPosition = "CenterScreen"',
      '$owner.FormBorderStyle = "None"',
      '$owner.Width = 1',
      '$owner.Height = 1',
      '$owner.Opacity = 0',
      '$dialog = New-Object System.Windows.Forms.FolderBrowserDialog',
      '$dialog.Description = "Seleccioná tu carpeta raíz de música (ej. D:\\Musica)"',
      '$dialog.UseDescriptionForTitle = $true',
      '$dialog.AutoUpgradeEnabled = $true',
      safeInitial ? `$dialog.SelectedPath = '${safeInitial}'` : '',
      '$result = $dialog.ShowDialog($owner)',
      '$owner.Dispose()',
      'if ($result -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($dialog.SelectedPath) }',
    ]
      .filter(Boolean)
      .join('; ');

    execFile(
      'powershell.exe',
      ['-NoProfile', '-STA', '-Command', script],
      { windowsHide: true, encoding: 'utf8' },
      (err, stdout) => {
        if (err) {
          reject(err);
          return;
        }
        const selected = stdout.trim();
        resolve(selected.length > 0 ? selected : null);
      }
    );
  });
}

function attachBridgeMiddleware(middlewares: {
  use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void;
}): void {
  const autoShutdownEnabled = process.env.DECKMIX_AUTO_SHUTDOWN === '1';
  let activeAppSessions = 0;
  let shutdownTimer: ReturnType<typeof setTimeout> | null = null;

  const cancelShutdown = () => {
    if (shutdownTimer !== null) {
      clearTimeout(shutdownTimer);
      shutdownTimer = null;
    }
  };

  const scheduleShutdown = (delayMs: number) => {
    if (!autoShutdownEnabled) return;
    cancelShutdown();
    shutdownTimer = setTimeout(() => {
      if (activeAppSessions <= 0) {
        process.exit(0);
      }
    }, delayMs);
  };

  if (autoShutdownEnabled) {
    // Respaldo inicial si la ventana de Chrome nunca llega a conectarse
    scheduleShutdown(45000);
  }

  middlewares.use((req, res, next) => {
    const urlStr = req.url || '';

    // Canal SSE pasivo para detectar el cierre de la ventana --app de Chrome
    if (urlStr.startsWith('/api/app-session/stream') && req.method === 'GET') {
      if (!isLocalhostRequest(req)) {
        sendJson(res, 403, { error: 'Acceso permitido solo desde localhost.' });
        return;
      }
      if (!autoShutdownEnabled) {
        res.statusCode = 204;
        res.end();
        return;
      }

      cancelShutdown();
      activeAppSessions += 1;
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();
      res.write(': connected\n\n');

      const heartbeat = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          // ignore
        }
      }, 25000);

      let closed = false;
      const handleDisconnect = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        activeAppSessions = Math.max(0, activeAppSessions - 1);
        if (activeAppSessions === 0) {
          // Margen de 3.5 s para permitir recargas con F5 sin matar el servidor
          scheduleShutdown(3500);
        }
      };

      req.on('close', handleDisconnect);
      res.on('close', handleDisconnect);
      res.on('error', handleDisconnect);
      return;
    }

    if (!urlStr.startsWith('/api/local-library/')) {
      next();
      return;
    }

    if (!isLocalhostRequest(req)) {
      sendJson(res, 403, { error: 'Acceso permitido solo desde localhost.' });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(urlStr, 'http://127.0.0.1');
    } catch {
      sendJson(res, 400, { error: 'URL de solicitud inválida.' });
      return;
    }
    const pathname = parsedUrl.pathname;

    if (pathname === '/api/local-library/status' && req.method === 'GET') {
      const cfg = readBridgeConfig();
      const existingPaths = cfg.folderPaths.filter((p) => isExistingDirectory(p));
      const primary = existingPaths[0] ?? null;
      sendJson(res, 200, {
        available: true,
        nativePickerAvailable: process.platform === 'win32',
        folderPaths: existingPaths,
        folderPath: primary,
        folderName: primary ? path.basename(primary) || primary : null,
      });
      return;
    }

    if (pathname === '/api/local-library/path' && req.method === 'DELETE') {
      try {
        const targetToRemove = parsedUrl.searchParams.get('path');
        if (targetToRemove && targetToRemove.trim().length > 0) {
          const cfg = readBridgeConfig();
          const normalizePathKey = (p: string) =>
            process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p);
          const normTarget = normalizePathKey(targetToRemove);
          const remaining = cfg.folderPaths.filter(
            (p) => normalizePathKey(p) !== normTarget
          );
          const saved = writeBridgeConfig(remaining);
          sendJson(res, 200, {
            ok: true,
            folderPaths: saved.folderPaths,
            folderPath: saved.folderPath,
            folderName: saved.folderPath ? path.basename(saved.folderPath) || saved.folderPath : null,
          });
        } else {
          writeBridgeConfig([]);
          sendJson(res, 200, { ok: true, folderPaths: [], folderPath: null, folderName: null });
        }
      } catch {
        sendJson(res, 500, { error: 'No se pudo desvincular la carpeta local.' });
      }
      return;
    }

    if (pathname === '/api/local-library/set-path' && req.method === 'POST') {
      void readJsonBody(req)
        .then((body) => {
          const rawPath = typeof body.path === 'string' ? body.path.trim().replace(/^"|"$/g, '') : '';
          const mode = body.mode === 'replace' ? 'replace' : 'add';
          if (!rawPath) {
            sendJson(res, 400, { error: 'Ingresá una ruta válida de carpeta.' });
            return;
          }
          const resolved = path.resolve(rawPath);
          if (!isExistingDirectory(resolved)) {
            sendJson(res, 404, { error: `La carpeta no existe: ${resolved}` });
            return;
          }
          const cfg = readBridgeConfig();
          const nextList = mode === 'replace' ? [resolved] : [...cfg.folderPaths, resolved];
          const saved = writeBridgeConfig(nextList);
          sendJson(res, 200, {
            folderPaths: saved.folderPaths,
            folderPath: resolved,
            folderName: path.basename(resolved) || resolved,
          });
        })
        .catch(() => {
          sendJson(res, 400, { error: 'No se pudo leer la solicitud.' });
        });
      return;
    }

    if (pathname === '/api/local-library/pick' && req.method === 'POST') {
      if (process.platform !== 'win32') {
        sendJson(res, 501, {
          unsupported: true,
          error:
            'El selector nativo de carpetas usa PowerShell y solo está disponible en Windows. En macOS/Linux usá el selector del navegador, arrastrá archivos o pegá la ruta manual de la carpeta.',
        });
        return;
      }
      if (pickerInFlight) {
        sendJson(res, 200, { cancelled: true, folderPath: null, folderName: null, folderPaths: [] });
        return;
      }
      pickerInFlight = true;
      const cfg = readBridgeConfig();
      void readJsonBody(req)
        .catch(() => ({}))
        .then((body) => {
          const mode = body.mode === 'replace' ? 'replace' : 'add';
          return openWindowsFolderPicker(cfg.folderPath).then((selected) => ({ selected, mode }));
        })
        .then(({ selected, mode }) => {
          if (!selected) {
            sendJson(res, 200, {
              cancelled: true,
              folderPath: null,
              folderName: null,
              folderPaths: cfg.folderPaths,
            });
            return;
          }
          const resolved = path.resolve(selected);
          const nextList = mode === 'replace' ? [resolved] : [...cfg.folderPaths, resolved];
          const saved = writeBridgeConfig(nextList);
          sendJson(res, 200, {
            cancelled: false,
            folderPaths: saved.folderPaths,
            folderPath: resolved,
            folderName: path.basename(resolved) || resolved,
          });
        })
        .catch((err) => {
          sendJson(res, 500, {
            error: err instanceof Error ? err.message : 'No se pudo abrir el selector de Windows.',
          });
        })
        .finally(() => {
          pickerInFlight = false;
        });
      return;
    }

    if (pathname === '/api/local-library/scan' && req.method === 'GET') {
      const cfg = readBridgeConfig();
      const existingEntries: Array<{ folderDir: string; idx: number }> = [];
      cfg.folderPaths.forEach((folderDir, idx) => {
        if (isExistingDirectory(folderDir)) {
          existingEntries.push({ folderDir, idx });
        }
      });
      if (existingEntries.length === 0) {
        sendJson(res, 200, { folderPaths: [], folderPath: null, folderName: null, files: [] });
        return;
      }
      const files: ScannedBridgeFile[] = [];
      for (const { folderDir, idx } of existingEntries) {
        // Carpeta índice 0 mantiene rutas sin prefijo para compatibilidad 100% con tracks ya indexados;
        // los índices originales se preservan para coincidir siempre con resolveAuthorizedBridgeFile.
        const prefix = idx === 0 ? '' : `f:${idx}/`;
        collectAudioFilesRecursive(folderDir, folderDir, files, prefix);
      }
      const existingPaths = existingEntries.map((e) => e.folderDir);
      const primary = existingPaths[0];
      sendJson(res, 200, {
        folderPaths: existingPaths,
        folderPath: primary,
        folderName:
          existingPaths.length === 1
            ? path.basename(primary) || primary
            : `${path.basename(primary) || primary} (+${existingPaths.length - 1})`,
        files,
      });
      return;
    }

    if (pathname === '/api/local-library/lyrics' && req.method === 'GET') {
      const cfg = readBridgeConfig();
      if (cfg.folderPaths.length === 0) {
        sendJson(res, 200, { found: false });
        return;
      }

      const rel = parsedUrl.searchParams.get('rel') || '';
      const resolvedPair = resolveAuthorizedBridgeFile(rel, cfg.folderPaths);
      if (!resolvedPair) {
        sendJson(res, 403, { error: 'Ruta fuera de la carpeta autorizada.' });
        return;
      }
      const parsedAudio = path.parse(resolvedPair.targetResolved);
      const lrcCandidate = path.join(parsedAudio.dir, `${parsedAudio.name}.lrc`);

      if (!isPathInsideRoot(resolvedPair.rootResolved, lrcCandidate)) {
        sendJson(res, 403, { error: 'Ruta fuera de la carpeta autorizada.' });
        return;
      }

      try {
        if (safeStatSync(lrcCandidate)?.isFile()) {
          const lrc = fs.readFileSync(lrcCandidate, 'utf8');
          sendJson(res, 200, { found: true, lrc });
          return;
        }
      } catch {
        // Ignorar error de lectura y devolver found: false
      }
      sendJson(res, 200, { found: false });
      return;
    }

    if (pathname === '/api/local-library/metadata' && req.method === 'GET') {
      const cfg = readBridgeConfig();
      if (cfg.folderPaths.length === 0) {
        sendJson(res, 404, { error: 'No hay carpeta fija vinculada.' });
        return;
      }
      const rel = parsedUrl.searchParams.get('rel') || '';
      const resolvedPair = resolveAuthorizedBridgeFile(rel, cfg.folderPaths);
      if (!resolvedPair) {
        sendJson(res, 403, { error: 'Ruta fuera de la carpeta autorizada.' });
        return;
      }
      const targetResolved = resolvedPair.targetResolved;
      if (!safeStatSync(targetResolved)?.isFile()) {
        sendJson(res, 404, { error: 'Archivo no encontrado.' });
        return;
      }

      void (async () => {
        try {
          const mm = await loadMusicMetadataNode();
          let meta;
          try {
            meta = await mm.parseFile(targetResolved, { duration: true });
          } catch {
            meta = await mm.parseFile(targetResolved, { duration: false });
          }
          const pic = mm.selectCover(meta.common.picture);
          const hasEmbeddedCover = Boolean(pic && pic.data && pic.data.length > 0);
          const sidecar = hasEmbeddedCover ? null : findFolderSidecarCover(targetResolved);

          let bpm: number | null =
            typeof meta.common.bpm === 'number' && Number.isFinite(meta.common.bpm)
              ? meta.common.bpm
              : null;
          let keyRaw: string | null =
            typeof meta.common.key === 'string' && meta.common.key.trim()
              ? meta.common.key.trim()
              : null;

          if (bpm === null || keyRaw === null) {
            const bpmTagIds = new Set(['tbpm', 'bpm', 'tempo', 'tmpo', '----:com.apple.itunes:bpm']);
            const keyTagIds = new Set(['tkey', 'initialkey', 'key', '----:com.apple.itunes:initialkey']);
            for (const tagList of Object.values(meta.native)) {
              for (const tag of tagList) {
                const normId = tag.id.toLowerCase();
                if (bpm === null && bpmTagIds.has(normId)) {
                  const n = Number(tag.value);
                  if (Number.isFinite(n) && n >= 40 && n <= 240) bpm = n;
                }
                if (keyRaw === null && keyTagIds.has(normId) && typeof tag.value === 'string' && tag.value.trim()) {
                  keyRaw = tag.value.trim();
                }
              }
            }
          }

          sendJson(res, 200, {
            ok: true,
            title: meta.common.title?.trim() || null,
            artist: meta.common.artist?.trim() || meta.common.albumartist?.trim() || null,
            album: meta.common.album?.trim() || null,
            albumArtist: meta.common.albumartist?.trim() || null,
            genre: Array.isArray(meta.common.genre) && meta.common.genre[0]?.trim()
              ? meta.common.genre[0].trim()
              : null,
            trackNumber:
              meta.common.track?.no && Number.isFinite(meta.common.track.no)
                ? meta.common.track.no
                : null,
            discNumber:
              meta.common.disk?.no && Number.isFinite(meta.common.disk.no)
                ? meta.common.disk.no
                : null,
            duration:
              meta.format.duration && Number.isFinite(meta.format.duration)
                ? meta.format.duration
                : 0,
            bpm,
            keyRaw,
            hasCover: hasEmbeddedCover || Boolean(sidecar),
          });
        } catch {
          const sidecar = findFolderSidecarCover(targetResolved);
          sendJson(res, 200, {
            ok: false,
            title: null,
            artist: null,
            album: null,
            albumArtist: null,
            genre: null,
            trackNumber: null,
            discNumber: null,
            duration: 0,
            bpm: null,
            keyRaw: null,
            hasCover: Boolean(sidecar),
          });
        }
      })();
      return;
    }

    if (pathname === '/api/local-library/cover' && req.method === 'GET') {
      const cfg = readBridgeConfig();
      if (cfg.folderPaths.length === 0) {
        res.statusCode = 404;
        res.end();
        return;
      }
      const rel = parsedUrl.searchParams.get('rel') || '';
      const resolvedPair = resolveAuthorizedBridgeFile(rel, cfg.folderPaths);
      if (!resolvedPair) {
        res.statusCode = 403;
        res.end();
        return;
      }
      const targetResolved = resolvedPair.targetResolved;
      if (!safeStatSync(targetResolved)?.isFile()) {
        res.statusCode = 404;
        res.end();
        return;
      }

      void (async () => {
        try {
          const mm = await loadMusicMetadataNode();
          const meta = await mm.parseFile(targetResolved, { duration: false });
          if (res.writableEnded || res.destroyed) return;
          const pic = mm.selectCover(meta.common.picture);
          if (pic && pic.data && pic.data.length > 0) {
            res.statusCode = 200;
            res.setHeader('Content-Type', pic.format || 'image/jpeg');
            res.setHeader('Cache-Control', 'public, max-age=86400');
            res.end(Buffer.from(pic.data));
            return;
          }
        } catch {
          // Intentar con portada de carpeta (cover.jpg / folder.jpg)
        }

        if (res.writableEnded || res.destroyed) return;

        const sidecar = findFolderSidecarCover(targetResolved);
        if (sidecar) {
          try {
            const bytes = fs.readFileSync(sidecar.filePath);
            if (res.writableEnded || res.destroyed) return;
            res.statusCode = 200;
            res.setHeader('Content-Type', sidecar.mime);
            res.setHeader('Cache-Control', 'public, max-age=86400');
            res.end(bytes);
            return;
          } catch {
            // ignore
          }
        }

        if (res.writableEnded || res.destroyed) return;
        res.statusCode = 404;
        res.end();
      })();
      return;
    }

    if (pathname === '/api/local-library/file' && (req.method === 'GET' || req.method === 'HEAD')) {
      const cfg = readBridgeConfig();
      if (cfg.folderPaths.length === 0) {
        sendJson(res, 404, { error: 'No hay carpeta fija vinculada.' });
        return;
      }

      const rel = parsedUrl.searchParams.get('rel') || '';
      const resolvedPair = resolveAuthorizedBridgeFile(rel, cfg.folderPaths);
      if (!resolvedPair) {
        sendJson(res, 403, { error: 'Ruta fuera de la carpeta autorizada.' });
        return;
      }
      const targetResolved = resolvedPair.targetResolved;

      let stat: fs.Stats;
      try {
        stat = fs.statSync(targetResolved);
      } catch {
        sendJson(res, 404, { error: 'Archivo no encontrado.' });
        return;
      }
      if (!stat.isFile()) {
        sendJson(res, 404, { error: 'Archivo no encontrado.' });
        return;
      }

      const ext = path.extname(targetResolved).toLowerCase();
      if (!SUPPORTED_EXT.has(ext)) {
        sendJson(res, 403, { error: 'Extensión de archivo no permitida.' });
        return;
      }

      const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
      const rangeHeader = req.headers.range;
      const etag = `"${stat.size}-${Math.floor(stat.mtimeMs)}"`;

      res.setHeader('Content-Type', mime);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'private, max-age=300');

      if (!rangeHeader && req.headers['if-none-match'] === etag) {
        res.statusCode = 304;
        res.end();
        return;
      }

      if (rangeHeader && stat.size > 0) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
        if (match && (match[1] !== '' || match[2] !== '')) {
          let start: number;
          let end: number;

          if (match[1] === '') {
            // Rango sufijo: bytes=-N (últimos N bytes)
            const suffixLen = parseInt(match[2], 10);
            start = Math.max(0, stat.size - suffixLen);
            end = stat.size - 1;
          } else {
            start = parseInt(match[1], 10);
            end = match[2] ? Math.min(stat.size - 1, parseInt(match[2], 10)) : stat.size - 1;
          }

          if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start <= end && start < stat.size) {
            res.statusCode = 206;
            res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
            res.setHeader('Content-Length', end - start + 1);
            if (req.method === 'HEAD') {
              res.end();
              return;
            }
            streamFileToResponse(targetResolved, req, res, { start, end });
            return;
          }

          res.statusCode = 416;
          res.setHeader('Content-Range', `bytes */${stat.size}`);
          res.end();
          return;
        }
      }

      res.statusCode = 200;
      res.setHeader('Content-Length', stat.size);
      if (req.method === 'HEAD' || stat.size === 0) {
        res.end();
        return;
      }
      streamFileToResponse(targetResolved, req, res);
      return;
    }

    sendJson(res, 404, { error: 'Endpoint no encontrado.' });
  });
}

function localLibraryBridgePlugin(): Plugin {
  return {
    name: 'deckmix-local-library-bridge',
    configureServer(server) {
      attachBridgeMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachBridgeMiddleware(server.middlewares);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localLibraryBridgePlugin()],
});
