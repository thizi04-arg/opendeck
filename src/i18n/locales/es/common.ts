import type { CommonKey } from '../en/common';

export const esCommon: Record<CommonKey, string> = {
  'common.appName': 'OpenDeck',
  'common.unknownArtist': 'Artista desconocido',
  'common.unknownAlbum': 'Álbum desconocido',
  'common.localLibrary': 'Biblioteca local',
  'common.likedSongs': 'Tus me gusta',
  'common.cancel': 'Cancelar',
  'common.save': 'Guardar',
  'common.close': 'Cerrar',
  'common.delete': 'Eliminar',
  'common.reset': 'Restablecer',
  'common.search': 'Buscar',
  'common.loading': 'Cargando...',
  'common.play': 'Reproducir',
  'common.pause': 'Pausar',
  'common.song': 'canción',
  'common.songs': 'canciones',
  'common.minutes': 'minutos',
  'common.on': 'ON',
  'common.off': 'OFF',
  'common.languageEnglish': 'English',
  'common.languageSpanish': 'Español',
  'banner.fileNotLinked':
    'El archivo no está vinculado en esta sesión. Reconectá la carpeta o volvé a arrastrarlo.',
  'banner.playbackFailed': 'No se pudo reproducir el archivo.',
  'banner.metadataRepaired': 'Metadatos y portadas actualizados desde tu carpeta local.',
  'confirm.clearLibrary':
    '¿Seguro que querés limpiar toda la biblioteca guardada y desvincular la carpeta? Tus playlists conservarán los nombres pero quedarán sin canciones hasta volver a importar.',
  'confirm.deleteTransition': '¿Seguro que querés eliminar esta transición guardada?',
  'confirm.deletePlaylist': '¿Seguro que querés eliminar la playlist "{name}"?',
  'confirm.deletePlaylistDisk':
    '¿Seguro que querés eliminar la playlist "{name}"? Esta acción no borra los archivos de tu disco.',
  'confirm.deleteFolder':
    '¿Seguro que querés eliminar la carpeta "{name}"? Las playlists que contiene volverán a tu biblioteca sin borrarse.',
  'confirm.smartReorder':
    '¿Reordenar automáticamente "{name}" minimizando saltos de BPM y maximizando compatibilidad armónica Camelot? Se reemplazará el orden actual de la playlist.',
  'common.currentTrackFallback': 'Track actual',
  'common.newFolder': 'Nueva carpeta',
  'common.createdSingle': 'creada',
  'common.createdPlural': 'creadas',
  'common.updatedSingle': 'actualizada',
  'common.updatedPlural': 'actualizadas',
  'scan.exploringFolder': 'Explorando "{folder}" ({count} canciones encontradas)...',
  'scan.noAudioMatch':
    'Se recorrieron {folders} carpeta(s) y {files} archivo(s), pero ninguno coincide con MP3, WAV, FLAC, OGG, M4A, AAC u OPUS{exts}.',
  'scan.detectedSuffix': ' (detectados: {exts})',
  'scan.noFilesDetected':
    'No se detectaron archivos dentro de las {folders} carpeta(s) seleccionada(s). Probá con el selector clásico de carpetas si el navegador restringió el acceso.',
  'scan.indexingLocal': 'Indexando carpeta local: {name}',
  'scan.readingFolder': 'Leyendo carpeta "{name}"...',
  'scan.waitingWindowsPicker': 'Esperando que elijas una carpeta en la ventana de Windows...',
  'banner.openFolderError': 'No se pudo abrir la carpeta seleccionada.',
  'banner.savedFolderPermissionDenied': 'Permiso denegado para leer la carpeta guardada.',
  'banner.reconnectFolderError': 'Error al reconectar la carpeta.',
  'banner.processFilesError': 'No se pudieron procesar los archivos seleccionados.',
  'banner.readDropError': 'No se pudieron leer los elementos arrastrados.',
  'banner.windowsPickerError': 'No se pudo abrir el selector de Windows.',
  'banner.folderAddedFromDisk':
    'Carpeta agregada desde disco: "{path}" (queda guardada al recargar).',
  'banner.folderPinned': 'Carpeta fijada en "{path}". Ya no tendrás que recargarla tras F5.',
  'banner.folderUnlinked': 'Se desvinculó la carpeta "{path}".',
  'banner.allAnalyzed':
    'Todas las canciones vinculadas en esta vista ya cuentan con análisis de BPM, tonalidad y picos.',
  'banner.reconnectForAnalysis': 'Reconectá el archivo o la carpeta para analizar esta canción.',
  'banner.timerEndedTrack': 'Temporizador finalizado al terminar la canción.',
  'banner.timerPaused': 'Temporizador finalizado: reproducción pausada.',
  'banner.autoPlaylistsSynced': 'Playlists automáticas sincronizadas ({summary}).',
  'banner.autoPlaylistsUpToDate': 'Tus playlists automáticas ya están al día con tu escucha actual.',
  'banner.playSongsFirst': 'Reproducí algunas canciones primero para generar tus playlists automáticas.',
  'banner.autoCreatePaused':
    'Auto-creación automática pausada. Las playlists ya creadas se mantienen en tu biblioteca.',
  'banner.notEnoughPlaysForList': 'Todavía no hay suficientes reproducciones para actualizar esta lista.',
  'banner.notEnoughPlaysForCriteria':
    'Todavía no hay suficientes reproducciones registradas para ese criterio. Escuchá algunas canciones o activá el modo automático.',
  'banner.playlistCreatedPlays':
    'Playlist "{name}" creada con {count} canciones según tus reproducciones.',
  'banner.playlistUpdatedCount': '"{name}" actualizada ({count} canciones).',
  'banner.playlistAutoSyncOn': 'Actualización automática activada para "{name}".',
  'banner.playlistAutoSyncOff': 'Actualización automática pausada para "{name}".',
  'banner.radioStarted': 'Radio iniciada desde "{title}" ({count} temas afines).',
  'banner.trackAlreadyInPlaylist': 'La canción ya forma parte de "{name}".',
  'banner.smartReorderMinTracks':
    'La playlist necesita al menos 3 canciones para optimizar el orden por BPM y tonalidad.',
  'banner.smartReorderDone':
    'Playlist "{name}" reordenada por flujo armónico Camelot y continuidad de BPM.',
  'error.invalidJson': 'El archivo seleccionado no es un JSON válido.',
  'error.incompatibleBackup': 'Formato de respaldo incompatible.',
  'error.wrongAppBackup': 'Este respaldo no corresponde a OpenDeck.',
  'error.emptyBackupSections':
    'El JSON no contiene datos de perfil, playlists ni configuración de OpenDeck.',
  'error.invalidTransitionsJson':
    'El archivo JSON no tiene un formato válido de transiciones OpenDeck.',
  'error.noValidTransitionsJson': 'No se encontraron transiciones válidas en el archivo JSON.',
  'error.readLocalFile': 'No se pudo leer el archivo local ({status}): {name}',
  'error.fetchLocalFile': 'No se pudo obtener el archivo local ({status}): {name}',
  'lyrics.manualDeltaReason':
    'Selección manual con diferencia de {delta}s respecto a tu archivo.',
  'lyrics.noMatchingDuration':
    'Se encontraron resultados pero ninguno coincide con la duración o versión de tu archivo.',
  'error.windowsPickerLaunch': 'No se pudo abrir el selector de carpetas de Windows.',
  'error.linkFolderPath': 'No se pudo vincular esa ruta de carpeta.',
  'banner.initLibraryError': 'Error al inicializar la biblioteca local.',
} as const;
