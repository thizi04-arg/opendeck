import type { SettingsKey } from '../en/settings';

export const esSettings: Record<SettingsKey, string> = {
  'settings.language.title': 'Idioma',
  'settings.language.subtitle':
    'Elegí el idioma de la interfaz de OpenDeck. El cambio se aplica al instante sin recargar.',
  'settings.language.autoDetected': 'Detectado automáticamente del navegador al iniciar por primera vez',
  'settings.language.changed': 'Idioma cambiado a {label}.',

  'settings.title': 'Configuración',
  'settings.search.placeholder': 'Buscar en configuración',
  'settings.search.openAria': 'Buscar en configuración',
  'settings.search.closeAria': 'Cerrar búsqueda',
  'settings.search.noResults': 'No encontramos ninguna opción para "{query}".',

  'settings.profile.title': 'Perfil',
  'settings.profile.subtitle': 'Cambiá tu foto de perfil, nombre, inicial y color de fondo',
  'settings.profile.edit': 'Editar perfil',

  'settings.zoom.title': 'Nivel de zoom',
  'settings.zoom.description':
    'Ajustar el nivel de zoom puede ayudarte a aprovechar OpenDeck al máximo y adaptarlo a tus preferencias o necesidades.',
  'settings.zoom.shortcutPrefix': 'También podés cambiar el nivel de zoom presionando',
  'settings.zoom.shortcutOr': 'o',
  'settings.zoom.compact': 'Compacto',
  'settings.zoom.default': 'Predeterminado',
  'settings.zoom.spacious': 'Espaciado',
  'settings.zoom.groupAria': 'Nivel de zoom de la interfaz',

  'settings.library.title': 'Biblioteca local y carpetas',
  'settings.library.pinnedTitle': 'Carpetas fijas en disco (permanentes tras F5)',
  'settings.library.pinnedCountSingle':
    '{count} carpeta vinculada. Se carga automáticamente cada vez que abrís OpenDeck.',
  'settings.library.pinnedCountPlural':
    '{count} carpetas vinculadas. Se cargan automáticamente cada vez que abrís OpenDeck.',
  'settings.library.pinnedEmpty':
    'Sin carpetas fijas vinculadas. Agregá una o más carpetas de música para reconectar automáticamente.',
  'settings.library.removeFolderTitle': 'Quitar "{path}" de las carpetas fijas',
  'settings.library.remove': 'Quitar',
  'settings.library.confirmRemoveFolder':
    '¿Seguro que querés desvincular la carpeta "{path}"? Tus archivos reales en disco no se tocan.',
  'settings.library.addFolder': 'Agregar carpeta',
  'settings.library.pastePath': 'Pegar ruta',
  'settings.library.addFolderPath': 'Agregar ruta de carpeta',
  'settings.library.rescanTitle': 'Buscar archivos nuevos en tus carpetas fijas',
  'settings.library.rescan': 'Re-escanear',
  'settings.library.repairCoversTitle':
    'Re-leer carátulas, títulos y duraciones directo desde disco',
  'settings.library.repairCovers': 'Reparar portadas',
  'settings.library.confirmUnlinkAll': '¿Seguro que querés desvincular todas las carpetas fijas?',
  'settings.library.unlinkAllTitle': 'Desvincular todas las carpetas fijas',
  'settings.library.removeAll': 'Quitar todas',
  'settings.library.sessionFolderTitle': 'Abrir carpeta de música (sesión)',
  'settings.library.sessionFolderLoadedSingle':
    'Última carpeta cargada: {name} ({count} canción indexada)',
  'settings.library.sessionFolderLoadedPlural':
    'Última carpeta cargada: {name} ({count} canciones indexadas)',
  'settings.library.sessionFolderEmpty':
    'Recorre subcarpetas por artista y álbum desde el navegador.',
  'settings.library.reconnect': 'Reconectar',
  'settings.library.openFolder': 'Abrir carpeta',
  'settings.library.importFilesTitle': 'Importar archivos sueltos',
  'settings.library.importFilesSubtitle':
    'Agregá archivos individuales (MP3, FLAC, WAV, OGG, M4A, AAC, OPUS). También podés arrastrarlos a la ventana.',
  'settings.library.chooseFiles': 'Elegir archivos',
  'settings.library.clearTitle': 'Limpiar biblioteca local',
  'settings.library.clearSubtitle':
    'Borra el índice local, análisis y caché de carátulas en el navegador. Tus archivos en disco permanecen intactos.',
  'settings.library.clearButton': 'Limpiar biblioteca',

  'settings.audio.title': 'Audio y reproducción',
  'settings.audio.crossfadeTitle': 'Crossfade simple entre canciones',
  'settings.audio.crossfadeSubtitle':
    'Aplica automáticamente cuando el modo Mixear está desactivado. En 0 s reproduce sin pausas (Gapless).',
  'settings.audio.crossfadeGapless': 'Gapless (0 s)',
  'settings.audio.crossfadeSec': '{sec} s',
  'settings.audio.crossfadeRangeAria': 'Duración del crossfade simple en segundos',
  'settings.audio.autoGainTitle': 'Normalizar volumen (Auto-Gain LUFS)',
  'settings.audio.autoGainSubtitle':
    'Establece el mismo nivel de sonoridad percibida para todas las canciones.',
  'settings.audio.autoGainAria': 'Activar o desactivar Auto-Gain LUFS',
  'settings.audio.autoGainLevelLabel': 'Nivel de volumen',
  'settings.audio.autoGainLoud': 'Alto (-11 LUFS)',
  'settings.audio.autoGainNormal': 'Normal (-14 LUFS)',
  'settings.audio.autoGainQuiet': 'Suave (-18 LUFS)',
  'settings.audio.autoplayTitle': 'Autoplay (Radio inteligente)',
  'settings.audio.autoplaySubtitle':
    'Cuando termina una lista o canción, reproduce automáticamente temas similares de tu biblioteca usando BPM, tonalidad Camelot y energía.',
  'settings.audio.autoplayAria': 'Activar o desactivar Autoplay inteligente',
  'settings.audio.autoPlaylistsTitle': 'Auto-crear playlists según reproducciones',
  'settings.audio.autoPlaylistsSubtitle':
    'Crea y mantiene actualizadas automáticamente playlists como "Tus más escuchadas" y "Mix según tu escucha" a medida que reproducís música.',
  'settings.audio.autoPlaylistsAria':
    'Activar o desactivar auto-creación de playlists por reproducciones',
  'settings.audio.autoPlaylistsCountSingle': '{count} playlist automática activa',
  'settings.audio.autoPlaylistsCountPlural': '{count} playlists automáticas activas',
  'settings.audio.autoPlaylistsSyncFeedback':
    'Playlists automáticas sincronizadas ({created} creadas, {updated} actualizadas).',
  'settings.audio.autoPlaylistsNoChanges': 'Sincronización completada: sin cambios nuevos por ahora.',
  'settings.audio.autoPlaylistsSyncButton': 'Generar / Actualizar ahora',
  'settings.audio.monoTitle': 'Audio mono',
  'settings.audio.monoSubtitle':
    'Combina los canales izquierdo y derecho en una sola señal (útil con un solo auricular).',
  'settings.audio.monoAria': 'Activar o desactivar audio mono',
  'settings.audio.sleepTimerTitle': 'Temporizador de apagado',
  'settings.audio.sleepTimerEndOfTrackActive':
    'Activo: se pausará al terminar la canción actual.',
  'settings.audio.sleepTimerMinutesActive': 'Activo: pausa suave en {time}.',
  'settings.audio.sleepTimerIdle':
    'Pausa la reproducción automáticamente después del tiempo elegido.',
  'settings.audio.sleepTimerOff': 'Off',
  'settings.audio.sleepTimerEndTrack': 'Fin tema',
  'settings.audio.rightPanelTitle': 'Mostrar panel lateral "En reproducción"',
  'settings.audio.rightPanelSubtitle':
    'Muestra carátula, muestra de letra sincronizada, cola y editor de transición a la derecha.',
  'settings.audio.rightPanelAria': 'Mostrar u ocultar panel lateral derecho',
  'settings.audio.mixedListsTitle': 'Listas con modo Mixear activo',
  'settings.audio.mixedListsEmpty':
    'Ninguna lista tiene Mixear activado actualmente (usa Crossfade simple).',
  'settings.audio.mixedListsSingle': '{count} lista tiene Mixear activado.',
  'settings.audio.mixedListsPlural': '{count} listas tienen Mixear activado.',
  'settings.audio.mixedListsCleared': 'Se desactivó el modo Mixear en todas las listas.',
  'settings.audio.mixedListsDisableAll': 'Desactivar en todas',

  'settings.eq.title': 'Ecualizador gráfico (6 bandas)',
  'settings.eq.subtitle':
    'Filtros nativos en el bus Master (0% uso extra cuando está desactivado o plano).',
  'settings.eq.aria': 'Activar o desactivar ecualizador gráfico',
  'settings.eq.preset.flat': 'Plano',
  'settings.eq.preset.bassBooster': 'Bass Booster',
  'settings.eq.preset.electronic': 'Electrónica',
  'settings.eq.preset.pop': 'Pop',
  'settings.eq.preset.rock': 'Rock',
  'settings.eq.preset.vocal': 'Vocal',
  'settings.eq.preset.acoustic': 'Acústico',
  'settings.eq.preset.custom': 'Personalizado',
  'settings.eq.bandAria': 'Banda {label}',

  'settings.dsp.title': 'Análisis DSP (BPM, Tono y Voz)',
  'settings.dsp.status': 'Estado de la biblioteca: {analyzed} / {total} analizadas',
  'settings.dsp.analyzing': 'Analizando ({completed}/{total}{parallel}): {title}',
  'settings.dsp.parallelSuffix': ' · {count} en paralelo',
  'settings.dsp.vocalIdle':
    'Perfil vocal dedicado en {count} canciones (las demás usan análisis espectral RGB).',
  'settings.dsp.cancelBatch': 'Cancelar lote',
  'settings.dsp.analyzePending': 'Analizar pendientes ({count})',
  'settings.dsp.analyzingFeedback': 'Analizando {count} canciones pendientes.',
  'settings.dsp.reanalyzeAll': 'Re-analizar todo',
  'settings.dsp.confirmReanalyzeAll':
    '¿Re-analizar las {count} canciones en segundo plano para actualizar BPM, tono Camelot y perfil vocal?',
  'settings.dsp.reanalyzeQueued': 'Encoladas {count} canciones para análisis completo.',

  'settings.transitions.title': 'Transiciones Mix guardadas',
  'settings.transitions.summarySingle': 'Respaldo JSON de tus mezclas ({count} transición)',
  'settings.transitions.summaryPlural': 'Respaldo JSON de tus mezclas ({count} transiciones)',
  'settings.transitions.subtitle':
    'Exportá todas tus transiciones personalizadas o restaurá un respaldo anterior.',
  'settings.transitions.exportJson': 'Exportar JSON',
  'settings.transitions.importJson': 'Importar JSON',
  'settings.transitions.exportedFeedback': 'Exportadas {count} transiciones a JSON.',
  'settings.transitions.importedFeedback': 'Se importaron {count} transiciones correctamente.',
  'settings.transitions.importError': 'No se pudo importar el archivo JSON.',

  'settings.duplicates.title': 'Detector de canciones duplicadas',
  'settings.duplicates.foundSingle': '{count} grupo duplicado detectado',
  'settings.duplicates.foundPlural': '{count} grupos duplicados detectados',
  'settings.duplicates.noneVisible': 'Sin copias duplicadas visibles',
  'settings.duplicates.scanPrompt': 'Escaneá copias repetidas en tu biblioteca',
  'settings.duplicates.subtitle':
    'Compara título y artista (ignorando remasters/sufijos), conserva la mejor calidad y unifica tus playlists.',
  'settings.duplicates.hiddenCountSingle': ' Actualmente hay {count} copia oculta.',
  'settings.duplicates.hiddenCountPlural': ' Actualmente hay {count} copias ocultas.',
  'settings.duplicates.hideList': 'Ocultar lista',
  'settings.duplicates.findDuplicates': 'Buscar duplicados',
  'settings.duplicates.restoreHidden': 'Restaurar ocultas ({count})',
  'settings.duplicates.emptyResult': 'No se encontraron canciones duplicadas en tu biblioteca visible.',
  'settings.duplicates.copiesCount': '{count} copias',
  'settings.duplicates.recommended': 'Recomendada',
  'settings.duplicates.unlinked': 'Sin enlace',
  'settings.duplicates.keepThis': 'Conservar esta y ocultar las demás',
  'settings.duplicates.confirmKeepSingle':
    '¿Conservar la copia elegida de "{title}" y ocultar 1 copia duplicada? Tus playlists y Me gusta apuntarán automáticamente a la copia conservada.',
  'settings.duplicates.confirmKeepPlural':
    '¿Conservar la copia elegida de "{title}" y ocultar {count} copias duplicadas? Tus playlists y Me gusta apuntarán automáticamente a la copia conservada.',
  'settings.duplicates.keptWithPlaylists':
    'Ocultadas {hidden} copias y unificadas {playlists} playlists.',
  'settings.duplicates.keptOnly': 'Ocultadas {hidden} copias duplicadas de la biblioteca.',
  'settings.duplicates.confirmRestore':
    '¿Restaurar las {count} canciones ocultas para volver a mostrarlas en tu biblioteca?',
  'settings.duplicates.restoredFeedback': 'Restauradas {count} canciones en tu biblioteca.',

  'settings.backup.title': 'Respaldo y migración de perfil',
  'settings.backup.subtitleTitle': 'Exportar o restaurar perfil completo (.json)',
  'settings.backup.subtitle':
    'Incluye playlists ({playlists}), carpetas, Me gusta, Wrapped y ajustes de audio. No incluye archivos de música.',
  'settings.backup.exportButton': 'Exportar respaldo',
  'settings.backup.restoreButton': 'Restaurar respaldo',
  'settings.backup.exportedFeedback': 'Respaldo completo del perfil exportado a JSON.',
  'settings.backup.confirmRestore':
    '¿Restaurar este respaldo sobre tu perfil actual? Se actualizarán playlists, me gusta, estadísticas Wrapped y ajustes de audio (no modifica archivos de música).',
  'settings.backup.restoredFeedback':
    'Respaldo restaurado: {playlists} playlists, {transitions} transiciones, {analyses} análisis y {liked} Me gusta.',
  'settings.backup.restoreError': 'No se pudo restaurar el respaldo JSON.',

  'settings.shortcuts.title': 'Atajos de teclado',
  'settings.shortcuts.space.keys': 'Espacio',
  'settings.shortcuts.space.action': 'Reproducir o pausar',
  'settings.shortcuts.search.keys': 'Ctrl + K / /',
  'settings.shortcuts.search.action': 'Enfocar barra de búsqueda',
  'settings.shortcuts.next.keys': 'N / Shift + Der',
  'settings.shortcuts.next.action': 'Siguiente canción',
  'settings.shortcuts.prev.keys': 'P / Shift + Izq',
  'settings.shortcuts.prev.action': 'Canción anterior',
  'settings.shortcuts.seek5.keys': 'Flecha Izq / Der',
  'settings.shortcuts.seek5.action': 'Retroceder o adelantar 5 segundos',
  'settings.shortcuts.seek10.keys': 'J / K',
  'settings.shortcuts.seek10.action': 'Retroceder o adelantar 10 segundos',
  'settings.shortcuts.percent.keys': '0 – 9',
  'settings.shortcuts.percent.action': 'Saltar del 0% al 90% de la canción',
  'settings.shortcuts.volume.keys': 'Flecha Arriba / Abajo',
  'settings.shortcuts.volume.action': 'Subir o bajar volumen (5%)',
  'settings.shortcuts.mute.keys': 'M',
  'settings.shortcuts.mute.action': 'Silenciar o activar sonido',
  'settings.shortcuts.shuffle.keys': 'S',
  'settings.shortcuts.shuffle.action': 'Alternar modo Aleatorio',
  'settings.shortcuts.repeat.keys': 'R',
  'settings.shortcuts.repeat.action': 'Cambiar modo Repetir',
  'settings.shortcuts.lyrics.keys': 'L',
  'settings.shortcuts.lyrics.action': 'Alternar Letras (Modo Cine)',
  'settings.shortcuts.fullscreen.keys': 'F',
  'settings.shortcuts.fullscreen.action': 'Alternar Pantalla completa',
  'settings.shortcuts.like.keys': 'G',
  'settings.shortcuts.like.action': 'Guardar o quitar de Tus me gusta',
  'settings.shortcuts.queue.keys': 'Q',
  'settings.shortcuts.queue.action': 'Abrir o cerrar la cola de reproducción',
  'settings.shortcuts.zoom.keys': 'Ctrl + + / Ctrl + -',
  'settings.shortcuts.zoom.action': 'Acercar o alejar nivel de zoom',
  'settings.shortcuts.zoomReset.keys': 'Ctrl + 0',
  'settings.shortcuts.zoomReset.action': 'Restablecer nivel de zoom (100%)',
};
