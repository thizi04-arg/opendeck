import { enCommon } from './locales/en/common';
import { enLibrary } from './locales/en/library';
import { enModals } from './locales/en/modals';
import { enPlayback } from './locales/en/playback';
import { enSettings } from './locales/en/settings';
import { esCommon } from './locales/es/common';
import { esLibrary } from './locales/es/library';
import { esModals } from './locales/es/modals';
import { esPlayback } from './locales/es/playback';
import { esSettings } from './locales/es/settings';
import type { LanguageCode, TranslationParams } from './types';

export type { LanguageCode, TranslationParams } from './types';

export const LANGUAGE_STORAGE_KEY = 'opendeck:language';

export const enDictionary = {
  ...enCommon,
  ...enLibrary,
  ...enModals,
  ...enPlayback,
  ...enSettings,
} as const;

export type TranslationKey = keyof typeof enDictionary;

export const esDictionary: Record<TranslationKey, string> = {
  ...esCommon,
  ...esLibrary,
  ...esModals,
  ...esPlayback,
  ...esSettings,
};

const DICTIONARIES: Record<LanguageCode, Record<TranslationKey, string>> = {
  en: enDictionary,
  es: esDictionary,
};

export function normalizeLanguageCode(value: unknown): LanguageCode | null {
  if (typeof value !== 'string') return null;
  const lower = value.trim().toLowerCase();
  if (lower === 'es' || lower.startsWith('es-') || lower.startsWith('es_')) return 'es';
  if (lower === 'en' || lower.startsWith('en-') || lower.startsWith('en_')) return 'en';
  return null;
}

export function detectBrowserLanguage(): LanguageCode {
  if (typeof navigator === 'undefined') return 'en';
  const candidates: string[] = [];
  if (Array.isArray(navigator.languages)) {
    for (const entry of navigator.languages) {
      if (typeof entry === 'string' && entry.trim()) {
        candidates.push(entry);
      }
    }
  }
  if (typeof navigator.language === 'string' && navigator.language.trim()) {
    candidates.push(navigator.language);
  }
  for (const candidate of candidates) {
    const matched = normalizeLanguageCode(candidate);
    if (matched) return matched;
  }
  return 'en';
}

export function readStoredLanguage(): LanguageCode {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
      const parsed = normalizeLanguageCode(stored);
      if (parsed) return parsed;
    }
  } catch {
    // Ignore restricted storage environments
  }
  return detectBrowserLanguage();
}

export function writeStoredLanguage(lang: LanguageCode): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getLocaleForLanguage(lang: LanguageCode): string {
  return lang === 'es' ? 'es-AR' : 'en-US';
}

export function translate(
  lang: LanguageCode,
  key: TranslationKey,
  params?: TranslationParams
): string {
  const dict = DICTIONARIES[lang] ?? enDictionary;
  let template = dict[key] ?? enDictionary[key] ?? key;
  if (!params) return template;
  for (const [paramKey, paramValue] of Object.entries(params)) {
    template = template.replace(new RegExp(`\\{${paramKey}\\}`, 'g'), String(paramValue));
  }
  return template;
}

let activeLanguageRef: LanguageCode = readStoredLanguage();

export function getActiveLanguage(): LanguageCode {
  return activeLanguageRef;
}

export function setActiveLanguageExternal(lang: LanguageCode): void {
  activeLanguageRef = lang;
}

export function tActive(key: TranslationKey, params?: TranslationParams): string {
  return translate(activeLanguageRef, key, params);
}

const UNKNOWN_ARTIST_LOWER = new Set(['artista desconocido', 'unknown artist']);
const UNKNOWN_ALBUM_LOWER = new Set(['álbum desconocido', 'album desconocido', 'unknown album']);

export function isUnknownArtistLabel(artist: string | null | undefined): boolean {
  if (!artist) return true;
  return UNKNOWN_ARTIST_LOWER.has(artist.trim().toLowerCase());
}

export function isUnknownAlbumLabel(album: string | null | undefined): boolean {
  if (!album) return true;
  return UNKNOWN_ALBUM_LOWER.has(album.trim().toLowerCase());
}

export function formatArtistDisplay(artist: string | null | undefined, lang: LanguageCode): string {
  if (isUnknownArtistLabel(artist)) {
    return translate(lang, 'common.unknownArtist');
  }
  return artist!.trim();
}

export function formatAlbumDisplay(album: string | null | undefined, lang: LanguageCode): string {
  if (isUnknownAlbumLabel(album)) {
    return translate(lang, 'common.unknownAlbum');
  }
  return album!.trim();
}
