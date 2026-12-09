import { defineTexts } from '../define';

/** Textos de l'àrea «chat»: pestanya Xat, missatges i exercici enviat pel xat (ADR-051). */
export const chat = defineTexts({
  ca: {
    title: 'Xat',
    days: {
      today: 'Avui',
      yesterday: 'Ahir',
    },
    page: {
      messages: 'Missatges',
      closed:
        "Ara som fora de l'horari d'atenció ({{hours}}). Et respondrem com a màxim en {{sla}}.",
      with: 'Parles amb {{name}}',
      team: "l'equip de Fisiorecuperación",
      older: 'Veure missatges anteriors',
      empty: 'Escriu el primer missatge al teu fisioterapeuta.',
      typing: '{{name}} està escrivint…',
      offline: {
        one: 'Sense connexió: {{count}} missatge s’enviarà quan torni.',
        other: 'Sense connexió: {{count}} missatges s’enviaran quan torni.',
      },
    },
    guardian: {
      title: 'Converses dels teus menors',
      noMessages: 'Encara no hi ha missatges',
      noWards: 'No tens cap menor vinculat.',
      conversation: 'Conversa de {{name}} (només lectura)',
    },
    composer: {
      label: 'Escriu un missatge',
      attach: 'Adjuntar una foto o un vídeo',
      send: 'Enviar',
      uploading: 'Pujant el fitxer…',
    },
    message: {
      team: 'Equip de Fisiorecuperación',
      autoReply: 'Resposta automàtica',
      session: 'Sessió del {{date}}',
      photo: 'Foto adjunta',
      photoWithCaption: 'Foto: {{caption}}',
      video: 'Vídeo adjunt',
      viewExercise: "Veure l'exercici",
      openLink: "Obrir l'enllaç (s'obre fora de l'app)",
      state: {
        pending: 'Pendent d’enviar',
        failed: 'No s’ha pogut enviar',
        sent: 'Enviat',
        delivered: 'Lliurat',
        read: 'Llegit',
      },
    },
    errors: {
      fileType: 'Només es poden enviar fotos (JPEG, PNG, WebP) o vídeos (MP4, WebM).',
    },
    exercise: {
      title: 'Exercici',
      heading: 'Exercici del xat',
      loading: "Carregant l'exercici",
      error: "No s'ha trobat aquest exercici.",
    },
  },
  es: {
    title: 'Chat',
    days: {
      today: 'Hoy',
      yesterday: 'Ayer',
    },
    page: {
      messages: 'Mensajes',
      closed:
        'Ahora estamos fuera del horario de atención ({{hours}}). Te responderemos como máximo en {{sla}}.',
      with: 'Hablas con {{name}}',
      team: 'el equipo de Fisiorecuperación',
      older: 'Ver mensajes anteriores',
      empty: 'Escribe el primer mensaje a tu fisioterapeuta.',
      typing: '{{name}} está escribiendo…',
      offline: {
        one: 'Sin conexión: {{count}} mensaje se enviará cuando vuelva la conexión.',
        other: 'Sin conexión: {{count}} mensajes se enviarán cuando vuelva la conexión.',
      },
    },
    guardian: {
      title: 'Conversaciones de tus menores',
      noMessages: 'Todavía no hay mensajes',
      noWards: 'No tienes ningún menor vinculado.',
      conversation: 'Conversación de {{name}} (solo lectura)',
    },
    composer: {
      label: 'Escribe un mensaje',
      attach: 'Adjuntar una foto o un vídeo',
      send: 'Enviar',
      uploading: 'Subiendo el archivo…',
    },
    message: {
      team: 'Equipo de Fisiorecuperación',
      autoReply: 'Respuesta automática',
      session: 'Sesión del {{date}}',
      photo: 'Foto adjunta',
      photoWithCaption: 'Foto: {{caption}}',
      video: 'Vídeo adjunto',
      viewExercise: 'Ver el ejercicio',
      openLink: 'Abrir el enlace (se abre fuera de la app)',
      state: {
        pending: 'Pendiente de enviar',
        failed: 'No se ha podido enviar',
        sent: 'Enviado',
        delivered: 'Entregado',
        read: 'Leído',
      },
    },
    errors: {
      fileType: 'Solo se pueden enviar fotos (JPEG, PNG, WebP) o vídeos (MP4, WebM).',
    },
    exercise: {
      title: 'Ejercicio',
      heading: 'Ejercicio del chat',
      loading: 'Cargando el ejercicio',
      error: 'No se ha encontrado este ejercicio.',
    },
  },
  en: {
    title: 'Chat',
    days: {
      today: 'Today',
      yesterday: 'Yesterday',
    },
    page: {
      messages: 'Messages',
      closed:
        'We’re currently outside our opening hours ({{hours}}). We’ll reply within {{sla}} at the latest.',
      with: 'You’re talking to {{name}}',
      team: 'the Fisiorecuperación team',
      older: 'Show earlier messages',
      empty: 'Write the first message to your physiotherapist.',
      typing: '{{name}} is typing…',
      offline: {
        one: 'No connection: {{count}} message will be sent when you’re back online.',
        other: 'No connection: {{count}} messages will be sent when you’re back online.',
      },
    },
    guardian: {
      title: 'Conversations of the minors in your care',
      noMessages: 'No messages yet',
      noWards: 'You don’t have any linked minors.',
      conversation: '{{name}}’s conversation (read-only)',
    },
    composer: {
      label: 'Write a message',
      attach: 'Attach a photo or a video',
      send: 'Send',
      uploading: 'Uploading the file…',
    },
    message: {
      team: 'Fisiorecuperación team',
      autoReply: 'Automatic reply',
      session: 'Session on {{date}}',
      photo: 'Attached photo',
      photoWithCaption: 'Photo: {{caption}}',
      video: 'Attached video',
      viewExercise: 'View the exercise',
      openLink: 'Open the link (opens outside the app)',
      state: {
        pending: 'Waiting to send',
        failed: 'Couldn’t be sent',
        sent: 'Sent',
        delivered: 'Delivered',
        read: 'Read',
      },
    },
    errors: {
      fileType: 'You can only send photos (JPEG, PNG, WebP) or videos (MP4, WebM).',
    },
    exercise: {
      title: 'Exercise',
      heading: 'Exercise from the chat',
      loading: 'Loading the exercise',
      error: 'This exercise couldn’t be found.',
    },
  },
});
