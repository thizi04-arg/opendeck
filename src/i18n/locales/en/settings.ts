export const enSettings = {
  'settings.language.title': 'Language',
  'settings.language.subtitle':
    'Choose the display language for OpenDeck. Changes apply immediately across the interface.',
  'settings.language.autoDetected': 'Auto-detected from browser on first launch',
  'settings.language.changed': 'Language switched to {label}.',

  'settings.title': 'Settings',
  'settings.search.placeholder': 'Search in settings',
  'settings.search.openAria': 'Search in settings',
  'settings.search.closeAria': 'Close search',
  'settings.search.noResults': 'No settings matched "{query}".',

  'settings.profile.title': 'Profile',
  'settings.profile.subtitle':
    'Change your profile picture, display name, initial, and background color',
  'settings.profile.edit': 'Edit profile',

  'settings.zoom.title': 'Zoom level',
  'settings.zoom.description':
    'Adjusting the zoom level can help you get the most out of OpenDeck and adapt it to your preferences or needs.',
  'settings.zoom.shortcutPrefix': 'You can also change the zoom level by pressing',
  'settings.zoom.shortcutOr': 'or',
  'settings.zoom.compact': 'Compact',
  'settings.zoom.default': 'Default',
  'settings.zoom.spacious': 'Spacious',
  'settings.zoom.groupAria': 'Interface zoom level',

  'settings.library.title': 'Local library and folders',
  'settings.library.pinnedTitle': 'Pinned disk folders (persist across reload)',
  'settings.library.pinnedCountSingle':
    '{count} linked folder. Loaded automatically every time you open OpenDeck.',
  'settings.library.pinnedCountPlural':
    '{count} linked folders. Loaded automatically every time you open OpenDeck.',
  'settings.library.pinnedEmpty':
    'No pinned folders linked. Add one or more music folders to reconnect automatically.',
  'settings.library.removeFolderTitle': 'Remove "{path}" from pinned folders',
  'settings.library.remove': 'Remove',
  'settings.library.confirmRemoveFolder':
    'Are you sure you want to unlink the folder "{path}"? Your files on disk will not be modified.',
  'settings.library.addFolder': 'Add folder',
  'settings.library.pastePath': 'Paste path',
  'settings.library.addFolderPath': 'Add folder path',
  'settings.library.rescanTitle': 'Scan your pinned folders for new files',
  'settings.library.rescan': 'Rescan',
  'settings.library.repairCoversTitle':
    'Re-read album covers, titles, and durations directly from disk',
  'settings.library.repairCovers': 'Repair covers',
  'settings.library.confirmUnlinkAll': 'Are you sure you want to unlink all pinned folders?',
  'settings.library.unlinkAllTitle': 'Unlink all pinned folders',
  'settings.library.removeAll': 'Remove all',
  'settings.library.sessionFolderTitle': 'Open music folder (session)',
  'settings.library.sessionFolderLoadedSingle':
    'Last loaded folder: {name} ({count} indexed song)',
  'settings.library.sessionFolderLoadedPlural':
    'Last loaded folder: {name} ({count} indexed songs)',
  'settings.library.sessionFolderEmpty':
    'Browse subfolders by artist and album from your browser.',
  'settings.library.reconnect': 'Reconnect',
  'settings.library.openFolder': 'Open folder',
  'settings.library.importFilesTitle': 'Import individual files',
  'settings.library.importFilesSubtitle':
    'Add individual files (MP3, FLAC, WAV, OGG, M4A, AAC, OPUS). You can also drag and drop them into the window.',
  'settings.library.chooseFiles': 'Choose files',
  'settings.library.clearTitle': 'Clear local library',
  'settings.library.clearSubtitle':
    'Clears the local index, analyses, and cover cache in the browser. Your files on disk remain untouched.',
  'settings.library.clearButton': 'Clear library',

  'settings.audio.title': 'Audio and playback',
  'settings.audio.crossfadeTitle': 'Simple crossfade between songs',
  'settings.audio.crossfadeSubtitle':
    'Applies automatically when Mix mode is turned off. At 0 s, playback is gapless.',
  'settings.audio.crossfadeGapless': 'Gapless (0 s)',
  'settings.audio.crossfadeSec': '{sec} s',
  'settings.audio.crossfadeRangeAria': 'Simple crossfade duration in seconds',
  'settings.audio.autoGainTitle': 'Normalize volume (Auto-Gain LUFS)',
  'settings.audio.autoGainSubtitle': 'Sets the same perceived loudness level for all songs.',
  'settings.audio.autoGainAria': 'Toggle Auto-Gain LUFS',
  'settings.audio.autoGainLevelLabel': 'Volume level',
  'settings.audio.autoGainLoud': 'Loud (-11 LUFS)',
  'settings.audio.autoGainNormal': 'Normal (-14 LUFS)',
  'settings.audio.autoGainQuiet': 'Quiet (-18 LUFS)',
  'settings.audio.autoplayTitle': 'Autoplay (Smart Radio)',
  'settings.audio.autoplaySubtitle':
    'When a playlist or song ends, automatically plays similar tracks from your library using BPM, Camelot key, and energy.',
  'settings.audio.autoplayAria': 'Toggle smart Autoplay',
  'settings.audio.autoPlaylistsTitle': 'Auto-create playlists from plays',
  'settings.audio.autoPlaylistsSubtitle':
    'Automatically creates and updates playlists like "Your Top Played" and "Mix Based on Your Listening" as you play music.',
  'settings.audio.autoPlaylistsAria': 'Toggle automatic playlist creation from plays',
  'settings.audio.autoPlaylistsCountSingle': '{count} active auto-playlist',
  'settings.audio.autoPlaylistsCountPlural': '{count} active auto-playlists',
  'settings.audio.autoPlaylistsSyncFeedback':
    'Auto-playlists synced ({created} created, {updated} updated).',
  'settings.audio.autoPlaylistsNoChanges': 'Sync complete: no new changes right now.',
  'settings.audio.autoPlaylistsSyncButton': 'Generate / Update now',
  'settings.audio.monoTitle': 'Mono audio',
  'settings.audio.monoSubtitle':
    'Combines left and right channels into a single signal (useful with a single earbud).',
  'settings.audio.monoAria': 'Toggle mono audio',
  'settings.audio.sleepTimerTitle': 'Sleep timer',
  'settings.audio.sleepTimerEndOfTrackActive':
    'Active: playback will pause when the current song ends.',
  'settings.audio.sleepTimerMinutesActive': 'Active: gentle fade-out in {time}.',
  'settings.audio.sleepTimerIdle': 'Automatically pauses playback after the selected duration.',
  'settings.audio.sleepTimerOff': 'Off',
  'settings.audio.sleepTimerEndTrack': 'End of track',
  'settings.audio.rightPanelTitle': 'Show "Now Playing" side panel',
  'settings.audio.rightPanelSubtitle':
    'Shows album art, synced lyrics preview, queue, and transition editor on the right.',
  'settings.audio.rightPanelAria': 'Show or hide right side panel',
  'settings.audio.mixedListsTitle': 'Lists with Mix mode active',
  'settings.audio.mixedListsEmpty':
    'No lists currently have Mix enabled (using simple crossfade).',
  'settings.audio.mixedListsSingle': '{count} list has Mix enabled.',
  'settings.audio.mixedListsPlural': '{count} lists have Mix enabled.',
  'settings.audio.mixedListsCleared': 'Turned off Mix mode on all lists.',
  'settings.audio.mixedListsDisableAll': 'Disable on all',

  'settings.eq.title': 'Graphic equalizer (6 bands)',
  'settings.eq.subtitle':
    'Native filters on the Master bus (0% extra CPU when disabled or flat).',
  'settings.eq.aria': 'Toggle graphic equalizer',
  'settings.eq.preset.flat': 'Flat',
  'settings.eq.preset.bassBooster': 'Bass Booster',
  'settings.eq.preset.electronic': 'Electronic',
  'settings.eq.preset.pop': 'Pop',
  'settings.eq.preset.rock': 'Rock',
  'settings.eq.preset.vocal': 'Vocal',
  'settings.eq.preset.acoustic': 'Acoustic',
  'settings.eq.preset.custom': 'Custom',
  'settings.eq.bandAria': 'Band {label}',

  'settings.dsp.title': 'DSP Analysis (BPM, Key, and Vocals)',
  'settings.dsp.status': 'Library status: {analyzed} / {total} analyzed',
  'settings.dsp.analyzing': 'Analyzing ({completed}/{total}{parallel}): {title}',
  'settings.dsp.parallelSuffix': ' · {count} in parallel',
  'settings.dsp.vocalIdle':
    'Dedicated vocal profile on {count} songs (others use RGB spectral analysis).',
  'settings.dsp.cancelBatch': 'Cancel batch',
  'settings.dsp.analyzePending': 'Analyze pending ({count})',
  'settings.dsp.analyzingFeedback': 'Analyzing {count} pending songs.',
  'settings.dsp.reanalyzeAll': 'Re-analyze all',
  'settings.dsp.confirmReanalyzeAll':
    'Re-analyze all {count} songs in the background to update BPM, Camelot key, and vocal profile?',
  'settings.dsp.reanalyzeQueued': 'Queued {count} songs for full analysis.',

  'settings.transitions.title': 'Saved Mix transitions',
  'settings.transitions.summarySingle': 'JSON backup of your mixes ({count} transition)',
  'settings.transitions.summaryPlural': 'JSON backup of your mixes ({count} transitions)',
  'settings.transitions.subtitle':
    'Export all your custom transitions or restore a previous backup.',
  'settings.transitions.exportJson': 'Export JSON',
  'settings.transitions.importJson': 'Import JSON',
  'settings.transitions.exportedFeedback': 'Exported {count} transitions to JSON.',
  'settings.transitions.importedFeedback': 'Imported {count} transitions successfully.',
  'settings.transitions.importError': 'Could not import the JSON file.',

  'settings.duplicates.title': 'Duplicate song detector',
  'settings.duplicates.foundSingle': '{count} duplicate group detected',
  'settings.duplicates.foundPlural': '{count} duplicate groups detected',
  'settings.duplicates.noneVisible': 'No visible duplicate copies',
  'settings.duplicates.scanPrompt': 'Scan for duplicate copies in your library',
  'settings.duplicates.subtitle':
    'Compares title and artist (ignoring remasters/suffixes), keeps the best quality, and merges your playlists.',
  'settings.duplicates.hiddenCountSingle': ' Currently {count} hidden copy.',
  'settings.duplicates.hiddenCountPlural': ' Currently {count} hidden copies.',
  'settings.duplicates.hideList': 'Hide list',
  'settings.duplicates.findDuplicates': 'Find duplicates',
  'settings.duplicates.restoreHidden': 'Restore hidden ({count})',
  'settings.duplicates.emptyResult': 'No duplicate songs found in your visible library.',
  'settings.duplicates.copiesCount': '{count} copies',
  'settings.duplicates.recommended': 'Recommended',
  'settings.duplicates.unlinked': 'Unlinked',
  'settings.duplicates.keepThis': 'Keep this and hide others',
  'settings.duplicates.confirmKeepSingle':
    'Keep the selected copy of "{title}" and hide 1 duplicate copy? Your playlists and Liked Songs will automatically point to the kept copy.',
  'settings.duplicates.confirmKeepPlural':
    'Keep the selected copy of "{title}" and hide {count} duplicate copies? Your playlists and Liked Songs will automatically point to the kept copy.',
  'settings.duplicates.keptWithPlaylists': 'Hid {hidden} copies and merged {playlists} playlists.',
  'settings.duplicates.keptOnly': 'Hid {hidden} duplicate copies from your library.',
  'settings.duplicates.confirmRestore':
    'Restore all {count} hidden songs to show them in your library again?',
  'settings.duplicates.restoredFeedback': 'Restored {count} songs to your library.',

  'settings.backup.title': 'Profile backup and migration',
  'settings.backup.subtitleTitle': 'Export or restore full profile (.json)',
  'settings.backup.subtitle':
    'Includes playlists ({playlists}), folders, Liked Songs, Wrapped, and audio settings. Does not include music files.',
  'settings.backup.exportButton': 'Export backup',
  'settings.backup.restoreButton': 'Restore backup',
  'settings.backup.exportedFeedback': 'Full profile backup exported to JSON.',
  'settings.backup.confirmRestore':
    'Restore this backup over your current profile? Playlists, Liked Songs, Wrapped stats, and audio settings will be updated (your music files are not modified).',
  'settings.backup.restoredFeedback':
    'Backup restored: {playlists} playlists, {transitions} transitions, {analyses} analyses, and {liked} Liked Songs.',
  'settings.backup.restoreError': 'Could not restore the JSON backup.',

  'settings.shortcuts.title': 'Keyboard shortcuts',
  'settings.shortcuts.space.keys': 'Space',
  'settings.shortcuts.space.action': 'Play or pause',
  'settings.shortcuts.search.keys': 'Ctrl + K / /',
  'settings.shortcuts.search.action': 'Focus search bar',
  'settings.shortcuts.next.keys': 'N / Shift + Right',
  'settings.shortcuts.next.action': 'Next song',
  'settings.shortcuts.prev.keys': 'P / Shift + Left',
  'settings.shortcuts.prev.action': 'Previous song',
  'settings.shortcuts.seek5.keys': 'Left / Right Arrow',
  'settings.shortcuts.seek5.action': 'Rewind or fast-forward 5 seconds',
  'settings.shortcuts.seek10.keys': 'J / K',
  'settings.shortcuts.seek10.action': 'Rewind or fast-forward 10 seconds',
  'settings.shortcuts.percent.keys': '0 – 9',
  'settings.shortcuts.percent.action': 'Jump from 0% to 90% of the song',
  'settings.shortcuts.volume.keys': 'Up / Down Arrow',
  'settings.shortcuts.volume.action': 'Increase or decrease volume (5%)',
  'settings.shortcuts.mute.keys': 'M',
  'settings.shortcuts.mute.action': 'Mute or unmute',
  'settings.shortcuts.shuffle.keys': 'S',
  'settings.shortcuts.shuffle.action': 'Toggle Shuffle',
  'settings.shortcuts.repeat.keys': 'R',
  'settings.shortcuts.repeat.action': 'Cycle Repeat mode',
  'settings.shortcuts.lyrics.keys': 'L',
  'settings.shortcuts.lyrics.action': 'Toggle Lyrics (Theater Mode)',
  'settings.shortcuts.fullscreen.keys': 'F',
  'settings.shortcuts.fullscreen.action': 'Toggle Fullscreen',
  'settings.shortcuts.like.keys': 'G',
  'settings.shortcuts.like.action': 'Save to or remove from Liked Songs',
  'settings.shortcuts.queue.keys': 'Q',
  'settings.shortcuts.queue.action': 'Open or close play queue',
  'settings.shortcuts.zoom.keys': 'Ctrl + + / Ctrl + -',
  'settings.shortcuts.zoom.action': 'Zoom in or zoom out',
  'settings.shortcuts.zoomReset.keys': 'Ctrl + 0',
  'settings.shortcuts.zoomReset.action': 'Reset zoom level (100%)',
} as const;

export type SettingsKey = keyof typeof enSettings;
