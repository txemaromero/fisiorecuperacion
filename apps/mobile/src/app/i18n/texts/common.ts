import { defineTexts } from '../define';

/** Textos comuns: pestanyes, capçalera, errors i paraules que es repeteixen (ADR-051). */
export const common = defineTexts({
  ca: {
    tabs: {
      exercicis: 'Exercicis',
      xat: 'Xat',
      teleFisio: 'Tele Fisio',
      calendari: 'Calendari',
      configuracio: 'Configuració',
      unread: {
        one: '{{count}} missatge sense llegir',
        other: '{{count}} missatges sense llegir',
      },
    },
    header: {
      back: 'Enrere',
      profile: 'Perfil',
    },
    errors: {
      upload: 'No s’ha pogut pujar el fitxer.',
    },
    actions: {
      ok: 'D’acord',
      cancel: 'Cancel·lar',
      save: 'Guardar',
      close: 'Tancar',
      retry: 'Tornar-ho a provar',
      back: 'Tornar',
      delete: 'Esborrar',
      loading: 'Carregant…',
    },
    yes: 'Sí',
    no: 'No',
  },
  es: {
    tabs: {
      exercicis: 'Ejercicios',
      xat: 'Chat',
      teleFisio: 'Tele Fisio',
      calendari: 'Calendario',
      configuracio: 'Configuración',
      unread: {
        one: '{{count}} mensaje sin leer',
        other: '{{count}} mensajes sin leer',
      },
    },
    header: {
      back: 'Atrás',
      profile: 'Perfil',
    },
    errors: {
      upload: 'No se ha podido subir el archivo.',
    },
    actions: {
      ok: 'De acuerdo',
      cancel: 'Cancelar',
      save: 'Guardar',
      close: 'Cerrar',
      retry: 'Volver a intentarlo',
      back: 'Volver',
      delete: 'Borrar',
      loading: 'Cargando…',
    },
    yes: 'Sí',
    no: 'No',
  },
  en: {
    tabs: {
      exercicis: 'Exercises',
      xat: 'Chat',
      teleFisio: 'Tele Physio',
      calendari: 'Calendar',
      configuracio: 'Settings',
      unread: {
        one: '{{count}} unread message',
        other: '{{count}} unread messages',
      },
    },
    header: {
      back: 'Back',
      profile: 'Profile',
    },
    errors: {
      upload: 'The file couldn’t be uploaded.',
    },
    actions: {
      ok: 'OK',
      cancel: 'Cancel',
      save: 'Save',
      close: 'Close',
      retry: 'Try again',
      back: 'Back',
      delete: 'Delete',
      loading: 'Loading…',
    },
    yes: 'Yes',
    no: 'No',
  },
});
