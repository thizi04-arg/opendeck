import { useEffect, useState } from 'react';

const FALLBACK_SWATCHES = [
  '#6c0909',
  '#1e3a5f',
  '#3b1d5e',
  '#0f4c3a',
  '#5c2d0c',
  '#4a1938',
  '#1b3b4b',
  '#4f1c1c',
];

const colorCache = new Map<string, string>();

function fallbackColorForSeed(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return FALLBACK_SWATCHES[Math.abs(hash) % FALLBACK_SWATCHES.length];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Ajusta el color extraído a una luminosidad profunda y saturación rica tipo Spotify Lyrics
 * para asegurar contraste nítido con texto blanco sin quedar lavado ni negro puro.
 */
function tuneForLyricsBackground(r: number, g: number, b: number): string {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d > 0.001) {
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
    else if (max === gn) h = ((bn - rn) / d + 2) / 6;
    else h = ((rn - gn) / d + 4) / 6;
  }

  let l = (max + min) / 2;
  let s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));

  // Si la carátula es casi blanco/negro/gris, dar un tono gris azulado elegante
  if (s < 0.12) {
    return '#2b2d36';
  }

  // Enriquecer saturación y fijar luminosidad oscura estilo Spotify (0.20..0.30)
  s = Math.min(0.88, Math.max(0.45, s * 1.15));
  l = Math.min(0.28, Math.max(0.18, l * 0.65));

  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const rr = hue2rgb(p, q, h + 1 / 3) * 255;
  const gg = hue2rgb(p, q, h) * 255;
  const bb = hue2rgb(p, q, h - 1 / 3) * 255;

  return rgbToHex(rr, gg, bb);
}

function extractColorFromImageUrl(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 16;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;

        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let totalWeight = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max > 0 ? (max - min) / max : 0;
          const lum = (max + min) / 510;
          // Priorizar píxeles con color vivo y evitar extremos blanco/negro puros
          const lumWeight = lum > 0.08 && lum < 0.92 ? 1 : 0.15;
          const weight = (0.2 + sat * 2.5) * lumWeight;
          sumR += r * weight;
          sumG += g * weight;
          sumB += b * weight;
          totalWeight += weight;
        }

        if (totalWeight <= 0) {
          resolve(null);
          return;
        }
        resolve(tuneForLyricsBackground(sumR / totalWeight, sumG / totalWeight, sumB / totalWeight));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export function useCoverAccentColor(coverUrl: string | undefined, fallbackSeed: string): string {
  const [color, setColor] = useState<string>(() => {
    if (coverUrl && colorCache.has(coverUrl)) {
      return colorCache.get(coverUrl)!;
    }
    return fallbackColorForSeed(fallbackSeed);
  });

  useEffect(() => {
    if (!coverUrl) {
      setColor(fallbackColorForSeed(fallbackSeed));
      return;
    }
    const cached = colorCache.get(coverUrl);
    if (cached) {
      setColor(cached);
      return;
    }
    let cancelled = false;
    void extractColorFromImageUrl(coverUrl).then((extracted) => {
      if (cancelled) return;
      const finalColor = extracted ?? fallbackColorForSeed(fallbackSeed);
      colorCache.set(coverUrl, finalColor);
      setColor(finalColor);
    });
    return () => {
      cancelled = true;
    };
  }, [coverUrl, fallbackSeed]);

  return color;
}
