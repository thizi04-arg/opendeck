# OpenDeck

[Read in English](./README.md)

**OpenDeck** es un reproductor de música local de código abierto (**GPL-3.0**), construido con **React**, **TypeScript**, **Tailwind CSS** y la **Web Audio API**.

> **Estado: Archivado / Congelado.** Este repositorio se publica como una edición comunitaria única de código abierto y no volverá a recibir actualizaciones.

## Características
- Escaneo de biblioteca local con extracción de portadas y persistencia en IndexedDB.
- Playlists, carpetas, canciones con Me gusta, detector de duplicados y respaldo/restauración en JSON.
- Reproducción local con Web Audio API, modo mono, temporizador de apagado y crossfade simple.
- Letras sincronizadas integradas vía LRCLIB con caché local.
- Recomendaciones locales y estadísticas de escucha.
- Interfaz bilingüe (`es` / `en`).

## Uso

```bash
npm install
npm run dev
```

Para compilar:

```bash
npm run build
```

## Licencia

Distribuido bajo la licencia [GNU General Public License v3.0](./LICENSE).
