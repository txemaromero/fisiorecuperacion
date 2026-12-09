import { defineTexts } from '../define';

/** Textos de l'àrea «ui»: components del sistema de disseny i avisos de l'arrel de la app (ADR-051). */
export const ui = defineTexts({
  ca: {
    /** Botó per veure la contrasenya (ErPasswordToggle; el d'Ionic només ho diu en anglès). */
    password: {
      show: 'Mostrar la contrasenya',
      hide: 'Amagar la contrasenya',
    },
    brand: {
      tagline: 'FISIOTERÀPIA ONLINE',
    },
    video: {
      label: 'Vídeo de l’exercici: {{title}}',
      unsupported:
        'El teu navegador no pot reproduir aquest vídeo. Llegeix la descripció de l’exercici.',
      notDownloadedLabel: 'Vídeo no descarregat: {{title}}',
      notDownloaded:
        "Aquest vídeo no està descarregat. Connecta't per veure'l, o segueix la descripció de l’exercici.",
      unavailableLabel: 'Vídeo no disponible: {{title}}',
      unavailable: 'Vídeo no disponible. Segueix la descripció de l’exercici.',
      cannotPlayLabel: 'Vídeo que no es pot reproduir: {{title}}',
      cannotPlay:
        'Aquest dispositiu no pot reproduir aquest vídeo. Segueix la descripció de l’exercici.',
      failedLabel: 'Vídeo que no s’ha pogut carregar: {{title}}',
      failed: 'No s’ha pogut carregar el vídeo. Segueix la descripció de l’exercici.',
    },
    rating: {
      min: 'Molt malament',
      max: 'Molt bé',
      none: 'Sense valorar',
      value: '{{value}} de {{max}}',
      valueExtreme: '{{value}} de {{max}} ({{label}})',
    },
    app: {
      rejected: {
        session: "No s'ha pogut desar la sessió del {{date}}: {{reason}}",
        feedback: "No s'ha pogut desar la valoració del {{date}}: {{reason}}",
        questionnaire:
          "No s'han pogut desar les respostes del qüestionari del {{date}}: {{reason}}",
        attachments:
          "No s'ha pogut enviar una foto o un vídeo de la valoració del {{date}}: {{reason}}",
      },
    },
  },
  es: {
    password: {
      show: 'Mostrar la contraseña',
      hide: 'Ocultar la contraseña',
    },
    brand: {
      tagline: 'FISIOTERAPIA ONLINE',
    },
    video: {
      label: 'Vídeo del ejercicio: {{title}}',
      unsupported: 'Tu navegador no puede reproducir este vídeo. Lee la descripción del ejercicio.',
      notDownloadedLabel: 'Vídeo no descargado: {{title}}',
      notDownloaded:
        'Este vídeo no está descargado. Conéctate para verlo, o sigue la descripción del ejercicio.',
      unavailableLabel: 'Vídeo no disponible: {{title}}',
      unavailable: 'Vídeo no disponible. Sigue la descripción del ejercicio.',
      cannotPlayLabel: 'Vídeo que no se puede reproducir: {{title}}',
      cannotPlay:
        'Este dispositivo no puede reproducir este vídeo. Sigue la descripción del ejercicio.',
      failedLabel: 'Vídeo que no se ha podido cargar: {{title}}',
      failed: 'No se ha podido cargar el vídeo. Sigue la descripción del ejercicio.',
    },
    rating: {
      min: 'Muy mal',
      max: 'Muy bien',
      none: 'Sin valorar',
      value: '{{value}} de {{max}}',
      valueExtreme: '{{value}} de {{max}} ({{label}})',
    },
    app: {
      rejected: {
        session: 'No se ha podido guardar la sesión del {{date}}: {{reason}}',
        feedback: 'No se ha podido guardar la valoración del {{date}}: {{reason}}',
        questionnaire:
          'No se han podido guardar las respuestas del cuestionario del {{date}}: {{reason}}',
        attachments:
          'No se ha podido enviar una foto o un vídeo de la valoración del {{date}}: {{reason}}',
      },
    },
  },
  en: {
    password: {
      show: 'Show password',
      hide: 'Hide password',
    },
    brand: {
      tagline: 'ONLINE PHYSIOTHERAPY',
    },
    video: {
      label: 'Exercise video: {{title}}',
      unsupported: 'Your browser can’t play this video. Read the exercise description.',
      notDownloadedLabel: 'Video not downloaded: {{title}}',
      notDownloaded:
        'This video isn’t downloaded. Connect to watch it, or follow the exercise description.',
      unavailableLabel: 'Video not available: {{title}}',
      unavailable: 'Video not available. Follow the exercise description.',
      cannotPlayLabel: 'Video that can’t be played: {{title}}',
      cannotPlay: 'This device can’t play this video. Follow the exercise description.',
      failedLabel: 'Video that couldn’t be loaded: {{title}}',
      failed: 'The video couldn’t be loaded. Follow the exercise description.',
    },
    rating: {
      min: 'Very bad',
      max: 'Very good',
      none: 'Not rated',
      value: '{{value}} of {{max}}',
      valueExtreme: '{{value}} of {{max}} ({{label}})',
    },
    app: {
      rejected: {
        session: 'Your session from {{date}} couldn’t be saved: {{reason}}',
        feedback: 'Your rating from {{date}} couldn’t be saved: {{reason}}',
        questionnaire: 'Your questionnaire answers from {{date}} couldn’t be saved: {{reason}}',
        attachments: 'A photo or video of your rating from {{date}} couldn’t be sent: {{reason}}',
      },
    },
  },
});
