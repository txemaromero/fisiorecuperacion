import { defineTexts } from '../define';

/** Textos de l'àrea «offline»: indicador de connexió, vídeos sense connexió i cua (ADR-051). */
export const offline = defineTexts({
  ca: {
    banner: {
      offline: 'Sense connexió.',
      keepGoing: 'Pots continuar: desarem els canvis i els enviarem quan tornis a tenir connexió.',
      sending: 'Enviant els canvis… ({{pending}})',
      pending: {
        one: "{{count}} canvi pendent d'enviar",
        other: "{{count}} canvis pendents d'enviar",
      },
    },
    download: {
      title: 'Fer el pla sense connexió',
      progress: 'Descarregant els vídeos… {{done}} de {{total}}',
      progressLabel: 'Vídeos descarregats',
      done: 'Vídeos descarregats: pots fer les sessions encara que no tinguis connexió.',
      remove: 'Esborrar els vídeos descarregats',
      intro:
        "Les sessions i els textos ja es desen sols. Per veure també els vídeos sense connexió, descarrega'ls ara: {{size}}.",
      needsNetwork: 'Cal connexió per descarregar-los.',
      download: 'Descarregar els vídeos',
      downloadNew: 'Descarregar els vídeos nous',
      videos: {
        one: '{{count}} vídeo',
        other: '{{count}} vídeos',
      },
      confirm: {
        header: 'Esborrar els vídeos',
        message:
          'Sense connexió no podràs veure els vídeos dels exercicis. Els pots tornar a descarregar.',
      },
    },
    media: {
      noRoom:
        'No hi ha prou espai al dispositiu per desar els vídeos. Allibera espai i torna-ho a provar.',
      failed:
        "No s'han pogut descarregar tots els vídeos. Comprova la connexió i torna-ho a provar.",
    },
    sync: {
      invalidOperation: 'Operació no vàlida',
    },
  },
  es: {
    banner: {
      offline: 'Sin conexión.',
      keepGoing:
        'Puedes continuar: guardaremos los cambios y los enviaremos cuando vuelvas a tener conexión.',
      sending: 'Enviando los cambios… ({{pending}})',
      pending: {
        one: '{{count}} cambio pendiente de enviar',
        other: '{{count}} cambios pendientes de enviar',
      },
    },
    download: {
      title: 'Hacer el plan sin conexión',
      progress: 'Descargando los vídeos… {{done}} de {{total}}',
      progressLabel: 'Vídeos descargados',
      done: 'Vídeos descargados: puedes hacer las sesiones aunque no tengas conexión.',
      remove: 'Borrar los vídeos descargados',
      intro:
        'Las sesiones y los textos ya se guardan solos. Para ver también los vídeos sin conexión, descárgalos ahora: {{size}}.',
      needsNetwork: 'Necesitas conexión para descargarlos.',
      download: 'Descargar los vídeos',
      downloadNew: 'Descargar los vídeos nuevos',
      videos: {
        one: '{{count}} vídeo',
        other: '{{count}} vídeos',
      },
      confirm: {
        header: 'Borrar los vídeos',
        message:
          'Sin conexión no podrás ver los vídeos de los ejercicios. Puedes volver a descargarlos.',
      },
    },
    media: {
      noRoom:
        'No hay suficiente espacio en el dispositivo para guardar los vídeos. Libera espacio y vuelve a intentarlo.',
      failed:
        'No se han podido descargar todos los vídeos. Comprueba la conexión y vuelve a intentarlo.',
    },
    sync: {
      invalidOperation: 'Operación no válida',
    },
  },
  en: {
    banner: {
      offline: 'No connection.',
      keepGoing: 'You can carry on: we’ll save your changes and send them when you’re back online.',
      sending: 'Sending your changes… ({{pending}})',
      pending: {
        one: '{{count}} change waiting to be sent',
        other: '{{count}} changes waiting to be sent',
      },
    },
    download: {
      title: 'Do the plan offline',
      progress: 'Downloading the videos… {{done}} of {{total}}',
      progressLabel: 'Videos downloaded',
      done: 'Videos downloaded: you can do your sessions even without a connection.',
      remove: 'Delete the downloaded videos',
      intro:
        'Sessions and texts are already saved automatically. To watch the videos offline too, download them now: {{size}}.',
      needsNetwork: 'You need a connection to download them.',
      download: 'Download the videos',
      downloadNew: 'Download the new videos',
      videos: {
        one: '{{count}} video',
        other: '{{count}} videos',
      },
      confirm: {
        header: 'Delete the videos',
        message:
          'Without a connection you won’t be able to watch the exercise videos. You can download them again.',
      },
    },
    media: {
      noRoom:
        'There isn’t enough space on the device to save the videos. Free up some space and try again.',
      failed: 'Not all the videos could be downloaded. Check your connection and try again.',
    },
    sync: {
      invalidOperation: 'Invalid operation',
    },
  },
});
