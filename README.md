# OpenDeck

[Leer en español](./README.es.md)

**OpenDeck** is an archived, open-source (**GPL-3.0**) local music player built with **React**, **TypeScript**, **Tailwind CSS**, and the **Web Audio API**.

> **Status: Archived / Frozen.** This repository is published as a one-time open-source community edition and will not receive further updates or pull requests.

## Features
- Local library scanning with cover art extraction and IndexedDB persistence.
- Playlists, folders, liked tracks, duplicate detector, and local JSON backup/restore.
- Smooth local playback via Web Audio API with mono toggle, sleep timer, and simple crossfade.
- Inline synchronized lyrics via LRCLIB with local caching.
- Smart local recommendations and listening stats.
- Bilingual UI (`en` / `es`).

## Getting Started

```bash
npm install
npm run dev
```

To build for production:

```bash
npm run build
```

## License

Released under the [GNU General Public License v3.0](./LICENSE).
