const CAMELOT_BADGE_CLASSES: Record<string, string> = {
  '1A': 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30',
  '1B': 'bg-teal-500/20 text-teal-300 border-teal-400/30',
  '2A': 'bg-green-500/20 text-green-300 border-green-400/30',
  '2B': 'bg-emerald-400/20 text-emerald-200 border-emerald-300/30',
  '3A': 'bg-lime-500/20 text-lime-300 border-lime-400/30',
  '3B': 'bg-lime-400/20 text-lime-200 border-lime-300/30',
  '4A': 'bg-yellow-500/20 text-yellow-200 border-yellow-400/30',
  '4B': 'bg-amber-500/20 text-amber-300 border-amber-400/30',
  '5A': 'bg-orange-500/20 text-orange-300 border-orange-400/30',
  '5B': 'bg-orange-400/20 text-orange-200 border-orange-300/30',
  '6A': 'bg-red-500/20 text-red-300 border-red-400/30',
  '6B': 'bg-rose-500/20 text-rose-300 border-rose-400/30',
  '7A': 'bg-pink-500/20 text-pink-300 border-pink-400/30',
  '7B': 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-400/30',
  '8A': 'bg-fuchsia-400/20 text-fuchsia-200 border-fuchsia-300/30',
  '8B': 'bg-violet-500/20 text-violet-300 border-violet-400/30',
  '9A': 'bg-indigo-500/20 text-indigo-300 border-indigo-400/30',
  '9B': 'bg-purple-500/20 text-purple-300 border-purple-400/30',
  '10A': 'bg-blue-500/20 text-blue-300 border-blue-400/30',
  '10B': 'bg-indigo-400/20 text-indigo-200 border-indigo-300/30',
  '11A': 'bg-sky-500/20 text-sky-300 border-sky-400/30',
  '11B': 'bg-blue-400/20 text-blue-200 border-blue-300/30',
  '12A': 'bg-teal-400/20 text-teal-200 border-teal-300/30',
  '12B': 'bg-cyan-500/20 text-cyan-300 border-cyan-400/30',
};

const DEFAULT_CAMELOT_BADGE_CLASS = 'bg-zinc-800 text-zinc-400 border-zinc-700';

const SPOTIFY_CAMELOT_CHIP_CLASSES: Record<string, string> = {
  '1A': 'bg-emerald-300 text-black',
  '1B': 'bg-teal-300 text-black',
  '2A': 'bg-green-300 text-black',
  '2B': 'bg-emerald-200 text-black',
  '3A': 'bg-green-300 text-black',
  '3B': 'bg-lime-300 text-black',
  '4A': 'bg-amber-300 text-black',
  '4B': 'bg-yellow-200 text-black',
  '5A': 'bg-orange-300 text-black',
  '5B': 'bg-orange-200 text-black',
  '6A': 'bg-rose-300 text-black',
  '6B': 'bg-red-300 text-black',
  '7A': 'bg-pink-300 text-black',
  '7B': 'bg-fuchsia-300 text-black',
  '8A': 'bg-fuchsia-200 text-black',
  '8B': 'bg-violet-300 text-black',
  '9A': 'bg-indigo-300 text-black',
  '9B': 'bg-purple-300 text-black',
  '10A': 'bg-blue-300 text-black',
  '10B': 'bg-sky-300 text-black',
  '11A': 'bg-cyan-300 text-black',
  '11B': 'bg-sky-200 text-black',
  '12A': 'bg-teal-200 text-black',
  '12B': 'bg-cyan-200 text-black',
};

const HERO_TOP_COLORS: readonly string[] = [
  '#14532d',
  '#1e3a5f',
  '#4c1d95',
  '#7f1d1d',
  '#134e4a',
  '#78350f',
  '#581c87',
  '#312e81',
  '#701a75',
  '#0f4c5c',
  '#3f6212',
  '#7c2d12',
];

/**
 * Devuelve clases de Tailwind para la píldora de color correspondiente al código Camelot (1A..12B).
 */
export function getCamelotBadgeClass(camelotCode: string | null | undefined): string {
  if (!camelotCode) return DEFAULT_CAMELOT_BADGE_CLASS;
  const normalized = camelotCode.trim().toUpperCase();
  return CAMELOT_BADGE_CLASSES[normalized] ?? DEFAULT_CAMELOT_BADGE_CLASS;
}

/**
 * Devuelve clases estilo Spotify Mix (pastilla sólida compacta con texto oscuro) para la columna Tono.
 */
export function getSpotifyCamelotChipClass(camelotCode: string | null | undefined): string {
  if (!camelotCode) return 'bg-zinc-800/90 text-zinc-400';
  const normalized = camelotCode.trim().toUpperCase();
  return SPOTIFY_CAMELOT_CHIP_CLASSES[normalized] ?? 'bg-zinc-800/90 text-zinc-300';
}

/**
 * Genera un degradado lineal oscuro determinístico a partir de un identificador o nombre.
 */
export function getPlaylistGradient(seed: string): string {
  const input = seed.trim() || 'deckmix-default';
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const index = (hash >>> 0) % HERO_TOP_COLORS.length;
  const topColor = HERO_TOP_COLORS[index];
  return `linear-gradient(180deg, ${topColor} 0%, #121212 100%)`;
}
