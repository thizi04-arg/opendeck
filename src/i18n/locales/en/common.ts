export const enCommon = {
  'common.appName': 'OpenDeck',
  'common.unknownArtist': 'Unknown Artist',
  'common.unknownAlbum': 'Unknown Album',
  'common.localLibrary': 'Local Library',
  'common.likedSongs': 'Liked Songs',
  'common.cancel': 'Cancel',
  'common.save': 'Save',
  'common.close': 'Close',
  'common.delete': 'Delete',
  'common.reset': 'Reset',
  'common.search': 'Search',
  'common.loading': 'Loading...',
  'common.play': 'Play',
  'common.pause': 'Pause',
  'common.song': 'song',
  'common.songs': 'songs',
  'common.minutes': 'minutes',
  'common.on': 'ON',
  'common.off': 'OFF',
  'common.languageEnglish': 'English',
  'common.languageSpanish': 'Español',
  'banner.fileNotLinked':
    'This file is not linked in the current session. Reconnect your folder or drag it in again.',
  'banner.playbackFailed': 'Could not play the audio file.',
  'banner.metadataRepaired': 'Metadata and album covers updated from your local folder.',
  'confirm.clearLibrary':
    'Are you sure you want to clear the saved library and unlink the folder? Your playlists will keep their names but remain empty until you import again.',
  'confirm.deleteTransition': 'Are you sure you want to delete this saved transition?',
  'confirm.deletePlaylist': 'Are you sure you want to delete the playlist "{name}"?',
  'confirm.deletePlaylistDisk':
    'Are you sure you want to delete playlist "{name}"? This will not delete files from your disk.',
  'confirm.deleteFolder':
    'Are you sure you want to delete folder "{name}"? Playlists inside it will return to your library without being deleted.',
  'confirm.smartReorder':
    'Automatically reorder "{name}" to minimize BPM jumps and maximize Camelot harmonic compatibility? This will replace the current playlist order.',
  'common.currentTrackFallback': 'Current track',
  'common.newFolder': 'New folder',
  'common.createdSingle': 'created',
  'common.createdPlural': 'created',
  'common.updatedSingle': 'updated',
  'common.updatedPlural': 'updated',
  'scan.exploringFolder': 'Exploring "{folder}" ({count} songs found)...',
  'scan.noAudioMatch':
    'Scanned {folders} folder(s) and {files} file(s), but none matched MP3, WAV, FLAC, OGG, M4A, AAC or OPUS{exts}.',
  'scan.detectedSuffix': ' (detected: {exts})',
  'scan.noFilesDetected':
    'No files detected in the selected {folders} folder(s). Try the classic folder picker if the browser restricted access.',
  'scan.indexingLocal': 'Indexing local folder: {name}',
  'scan.readingFolder': 'Reading folder "{name}"...',
  'scan.waitingWindowsPicker': 'Waiting for you to choose a folder in the Windows dialog...',
  'banner.openFolderError': 'Could not open the selected folder.',
  'banner.savedFolderPermissionDenied': 'Permission denied to read the saved folder.',
  'banner.reconnectFolderError': 'Error reconnecting the folder.',
  'banner.processFilesError': 'Could not process the selected files.',
  'banner.readDropError': 'Could not read the dropped items.',
  'banner.windowsPickerError': 'Could not open the Windows folder picker.',
  'banner.folderAddedFromDisk':
    'Folder added from disk: "{path}" (persists across reloads).',
  'banner.folderPinned': 'Folder pinned at "{path}". No need to reload after F5.',
  'banner.folderUnlinked': 'Unlinked folder "{path}".',
  'banner.allAnalyzed':
    'All linked songs in this view already have BPM, key, and waveform peak analysis.',
  'banner.reconnectForAnalysis': 'Reconnect the file or folder to analyze this song.',
  'banner.timerEndedTrack': 'Sleep timer finished at the end of the song.',
  'banner.timerPaused': 'Sleep timer finished: playback paused.',
  'banner.autoPlaylistsSynced': 'Auto playlists synced ({summary}).',
  'banner.autoPlaylistsUpToDate': 'Your auto playlists are already up to date.',
  'banner.playSongsFirst': 'Play a few songs first to generate your auto playlists.',
  'banner.autoCreatePaused':
    'Automatic playlist creation paused. Existing playlists remain in your library.',
  'banner.notEnoughPlaysForList': 'Not enough play history yet to refresh this playlist.',
  'banner.notEnoughPlaysForCriteria':
    'Not enough play history yet for this rule. Play some songs or enable auto mode.',
  'banner.playlistCreatedPlays':
    'Playlist "{name}" created with {count} songs from your play history.',
  'banner.playlistUpdatedCount': '"{name}" updated ({count} songs).',
  'banner.playlistAutoSyncOn': 'Auto-refresh enabled for "{name}".',
  'banner.playlistAutoSyncOff': 'Auto-refresh paused for "{name}".',
  'banner.radioStarted': 'Radio started from "{title}" ({count} matching tracks).',
  'banner.trackAlreadyInPlaylist': 'This song is already in "{name}".',
  'banner.smartReorderMinTracks':
    'A playlist needs at least 3 songs to optimize order by BPM and key.',
  'banner.smartReorderDone':
    'Playlist "{name}" reordered by Camelot harmonic flow and BPM continuity.',
  'error.invalidJson': 'The selected file is not valid JSON.',
  'error.incompatibleBackup': 'Incompatible backup format.',
  'error.wrongAppBackup': 'This backup file does not belong to OpenDeck.',
  'error.emptyBackupSections':
    'The JSON file contains no OpenDeck profile, playlists, or settings data.',
  'error.invalidTransitionsJson':
    'The JSON file does not have a valid OpenDeck transitions format.',
  'error.noValidTransitionsJson': 'No valid transitions were found in the JSON file.',
  'error.readLocalFile': 'Could not read local file ({status}): {name}',
  'error.fetchLocalFile': 'Could not fetch local file ({status}): {name}',
  'lyrics.manualDeltaReason':
    'Manual selection with {delta}s difference from your audio file.',
  'lyrics.noMatchingDuration':
    'Results were found, but none matched your audio file duration or version.',
  'error.windowsPickerLaunch': 'Could not open the Windows folder picker.',
  'error.linkFolderPath': 'Could not link that folder path.',
  'banner.initLibraryError': 'Error initializing the local library.',
} as const;

export type CommonKey = keyof typeof enCommon;
