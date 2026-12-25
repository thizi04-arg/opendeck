import { tActive } from '../i18n';

export interface BridgeAudioSource {
  kind: 'bridge';
  url: string;
  name: string;
  relativePath: string;
  size: number;
  lastModified: number;
}

export type AudioSource = File | BridgeAudioSource;

export function isBridgeAudioSource(source: AudioSource): source is BridgeAudioSource {
  return !(source instanceof File);
}

export async function readAudioSourceBuffer(
  source: AudioSource,
  signal?: AbortSignal
): Promise<ArrayBuffer> {
  if (signal?.aborted) {
    throw new DOMException('Lectura de audio cancelada.', 'AbortError');
  }
  if (source instanceof File) {
    const ab = await source.arrayBuffer();
    if (signal?.aborted) {
      throw new DOMException('Lectura de audio cancelada.', 'AbortError');
    }
    return ab;
  }
  const response = await fetch(source.url, signal ? { signal } : undefined);
  if (!response.ok) {
    throw new Error(tActive('error.readLocalFile', { status: response.status, name: source.name }));
  }
  const ab = await response.arrayBuffer();
  if (signal?.aborted) {
    throw new DOMException('Lectura de audio cancelada.', 'AbortError');
  }
  return ab;
}

export async function resolveAudioSourceAsFile(source: AudioSource): Promise<File> {
  if (source instanceof File) {
    return source;
  }
  const response = await fetch(source.url);
  if (!response.ok) {
    throw new Error(tActive('error.fetchLocalFile', { status: response.status, name: source.name }));
  }
  const blob = await response.blob();
  return new File([blob], source.name, {
    type: blob.type || 'audio/mpeg',
    lastModified: source.lastModified,
  });
}
