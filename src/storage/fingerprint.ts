const SLICE_BYTES = 32 * 1024;
const textEncoder = new TextEncoder();

function toHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function fallbackHash(bytes: Uint8Array, fileSize: number): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[bytes.length - 1 - i];
    h2 = Math.imul(h2, 0x01000193);
  }
  return `fnv-${(h1 >>> 0).toString(16)}-${(h2 >>> 0).toString(16)}-${fileSize}`;
}

async function hashFingerprintParts(
  headArr: Uint8Array,
  tailArr: Uint8Array,
  fileSize: number
): Promise<string> {
  const sizeBytes = textEncoder.encode(`:${fileSize}:`);
  const combined = new Uint8Array(headArr.length + tailArr.length + sizeBytes.length);
  combined.set(headArr, 0);
  combined.set(tailArr, headArr.length);
  combined.set(sizeBytes, headArr.length + tailArr.length);

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', combined);
    return toHex(digest).slice(0, 32);
  }

  return fallbackHash(combined, fileSize);
}

/**
 * Calcula una huella determinista y rápida para identificar un archivo de audio
 * usando primeros 32 KB + últimos 32 KB + tamaño total en bytes.
 */
export async function computeTrackFingerprint(file: File): Promise<string> {
  const size = file.size;
  const headSlice = file.slice(0, Math.min(SLICE_BYTES, size));
  const tailStart = Math.max(0, size - SLICE_BYTES);
  const tailSlice = size > SLICE_BYTES ? file.slice(tailStart, size) : new Blob([]);

  const [headBuf, tailBuf] = await Promise.all([
    headSlice.arrayBuffer(),
    tailSlice.arrayBuffer(),
  ]);

  return hashFingerprintParts(new Uint8Array(headBuf), new Uint8Array(tailBuf), size);
}

async function fetchRangeBytes(
  url: string,
  start: number,
  end: number,
  signal?: AbortSignal
): Promise<Uint8Array> {
  const res = await fetch(url, {
    headers: { Range: `bytes=${start}-${end}` },
    signal,
  });
  if (!res.ok) {
    throw new Error(`Error HTTP ${res.status} al leer rango de huella.`);
  }
  const buf = await res.arrayBuffer();
  const expectedLen = end - start + 1;
  if (res.status === 206) {
    return new Uint8Array(buf);
  }
  // Respaldo defensivo si un proxy devuelve 200 con el archivo completo
  const full = new Uint8Array(buf);
  return full.subarray(start, Math.min(full.length, start + expectedLen));
}

/**
 * Calcula la misma huella SHA-256 que `computeTrackFingerprint` sobre un archivo
 * del puente local usando únicamente 2 lecturas HTTP Range de 32 KB (64 KB total),
 * evitando descargar archivos FLAC Hi-Res completos en RAM durante el escaneo.
 */
export async function computeBridgeTrackFingerprint(
  url: string,
  fileSize: number,
  signal?: AbortSignal
): Promise<string> {
  if (fileSize <= 0) {
    return hashFingerprintParts(new Uint8Array(0), new Uint8Array(0), 0);
  }

  if (fileSize <= SLICE_BYTES) {
    const headArr = await fetchRangeBytes(url, 0, fileSize - 1, signal);
    return hashFingerprintParts(headArr, new Uint8Array(0), fileSize);
  }

  const headEnd = SLICE_BYTES - 1;
  const tailStart = fileSize - SLICE_BYTES;
  const tailEnd = fileSize - 1;

  const [headArr, tailArr] = await Promise.all([
    fetchRangeBytes(url, 0, headEnd, signal),
    fetchRangeBytes(url, tailStart, tailEnd, signal),
  ]);

  return hashFingerprintParts(headArr, tailArr, fileSize);
}
