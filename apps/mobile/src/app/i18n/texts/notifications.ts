import { defineTexts } from '../define';

/** Textos de l'àrea «notifications»: preferències i recordatoris del dispositiu (ADR-051). */
export const notifications = defineTexts({
  ca: {
    settings: {
      title: 'Notificacions',
      reminders: 'Recordatoris de les sessions i les tele-consultes',
      blocked:
        'Les notificacions estan blocades. Activa-les a la configuració del dispositiu (o del navegador).',
      advance: "Avisa'm",
      sound: 'So',
      tone: 'To',
      disabled: 'Notificacions desactivades.',
    },
    enable: {
      enabled: "Notificacions activades: t'avisarem {{advance}} de cada sessió.",
      denied:
        'Les notificacions estan blocades per a Fisiorecuperación. Activa-les a la configuració del dispositiu (o del navegador) i torna-ho a provar.',
      unsupported: 'Aquest dispositiu no permet notificacions.',
    },
    reminders: {
      inHours: {
        one: "d'aquí a {{count}} hora",
        other: "d'aquí a {{count}} hores",
      },
      inMinutes: {
        one: "d'aquí a {{count}} minut",
        other: "d'aquí a {{count}} minuts",
      },
      session: {
        tomorrowTitle: "Demà tens una sessió d'exercicis",
        tomorrowBody: 'A les {{time}}. Toca per veure-la.',
        soonTitle: "Sessió d'exercicis a les {{time}}",
        soonBody: 'Comença {{when}}. Toca per obrir-la.',
      },
      tele: {
        tomorrowTitle: 'Demà tens una tele-consulta',
        tomorrowBody: "A les {{time}}. L'enllaç s'activa 10 minuts abans.",
        soonTitle: 'Tele-consulta a les {{time}}',
        soonBody: "Comença {{when}}. L'enllaç s'activa 10 minuts abans.",
      },
    },
    channel: {
      name: 'Recordatoris',
      silentName: 'Recordatoris (sense so)',
      description: 'Sessions i tele-consultes',
    },
  },
  es: {
    settings: {
      title: 'Notificaciones',
      reminders: 'Recordatorios de las sesiones y las teleconsultas',
      blocked:
        'Las notificaciones están bloqueadas. Actívalas en la configuración del dispositivo (o del navegador).',
      advance: 'Avísame',
      sound: 'Sonido',
      tone: 'Tono',
      disabled: 'Notificaciones desactivadas.',
    },
    enable: {
      enabled: 'Notificaciones activadas: te avisaremos {{advance}} de cada sesión.',
      denied:
        'Las notificaciones están bloqueadas para Fisiorecuperación. Actívalas en la configuración del dispositivo (o del navegador) y vuelve a intentarlo.',
      unsupported: 'Este dispositivo no permite notificaciones.',
    },
    reminders: {
      inHours: {
        one: 'dentro de {{count}} hora',
        other: 'dentro de {{count}} horas',
      },
      inMinutes: {
        one: 'dentro de {{count}} minuto',
        other: 'dentro de {{count}} minutos',
      },
      session: {
        tomorrowTitle: 'Mañana tienes una sesión de ejercicios',
        tomorrowBody: 'A las {{time}}. Toca para verla.',
        soonTitle: 'Sesión de ejercicios a las {{time}}',
        soonBody: 'Empieza {{when}}. Toca para abrirla.',
      },
      tele: {
        tomorrowTitle: 'Mañana tienes una teleconsulta',
        tomorrowBody: 'A las {{time}}. El enlace se activa 10 minutos antes.',
        soonTitle: 'Teleconsulta a las {{time}}',
        soonBody: 'Empieza {{when}}. El enlace se activa 10 minutos antes.',
      },
    },
    channel: {
      name: 'Recordatorios',
      silentName: 'Recordatorios (sin sonido)',
      description: 'Sesiones y teleconsultas',
    },
  },
  en: {
    settings: {
      title: 'Notifications',
      reminders: 'Reminders for sessions and teleconsultations',
      blocked: 'Notifications are blocked. Turn them on in the device (or browser) settings.',
      advance: 'Remind me',
      sound: 'Sound',
      tone: 'Tone',
      disabled: 'Notifications turned off.',
    },
    enable: {
      enabled: 'Notifications turned on: we’ll remind you {{advance}} each session.',
      denied:
        'Notifications are blocked for Fisiorecuperación. Turn them on in the device (or browser) settings and try again.',
      unsupported: 'This device doesn’t support notifications.',
    },
    reminders: {
      inHours: {
        one: 'in {{count}} hour',
        other: 'in {{count}} hours',
      },
      inMinutes: {
        one: 'in {{count}} minute',
        other: 'in {{count}} minutes',
      },
      session: {
        tomorrowTitle: 'You have an exercise session tomorrow',
        tomorrowBody: 'At {{time}}. Tap to see it.',
        soonTitle: 'Exercise session at {{time}}',
        soonBody: 'Starts {{when}}. Tap to open it.',
      },
      tele: {
        tomorrowTitle: 'You have a teleconsultation tomorrow',
        tomorrowBody: 'At {{time}}. The link becomes active 10 minutes before.',
        soonTitle: 'Teleconsultation at {{time}}',
        soonBody: 'Starts {{when}}. The link becomes active 10 minutes before.',
      },
    },
    channel: {
      name: 'Reminders',
      silentName: 'Reminders (silent)',
      description: 'Sessions and teleconsultations',
    },
  },
});
