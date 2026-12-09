import { defineTexts } from '../define';

/** Textos de l'àrea «legal» (ADR-051): consentiments, revisió dels textos i text legal. */
export const legal = defineTexts({
  ca: {
    onlyCatalan: 'Aquest text només està disponible en català.',
    consents: {
      informed: 'He llegit el consentiment informat i el full informatiu, i hi estic d’acord.',
      terms: "Accepto l'avís legal i els termes d'ús.",
      privacy: 'Accepto la política de privadesa.',
      healthData: 'Consenteixo el tractament de les meves dades de salut (art. 9 RGPD).',
      healthDataFor: 'Consenteixo el tractament de les dades de salut de {{name}} (art. 9 RGPD).',
      analytics: "Vull ajudar a millorar l'app amb dades d'ús anònimes.",
      marketing: 'Vull rebre comunicacions per correu electrònic.',
      optional: '(opcional)',
      read: 'Llegir: {{title}}',
    },
    /** Nom de cada text dins de «Llegir: …». */
    docs: {
      informedConsent: 'consentiment informat',
      terms: 'avís legal',
      privacy: 'política de privadesa',
      healthData: 'tractament de dades de salut',
    },
    review: {
      title: 'Textos legals',
      minor:
        "Hi ha canvis en els textos legals. Com que tens menys de 16 anys, els ha d'acceptar el teu tutor des del seu compte.",
      nothing: "No hi ha res pendent d'acceptar.",
      continue: 'Continuar',
      intro:
        "Hem actualitzat alguns textos. Llegeix-los i accepta'ls per continuar fent servir l'app.",
      accept: 'Acceptar',
    },
    page: {
      fallbackTitle: 'Text legal',
      loading: 'Carregant el text',
      error: "No s'ha pogut carregar el text. Torna-ho a provar més tard.",
      meta: 'Versió {{version}} · {{date}}',
    },
  },
  es: {
    onlyCatalan: 'Este texto solo está disponible en catalán.',
    consents: {
      informed: 'He leído el consentimiento informado y la hoja informativa, y estoy de acuerdo.',
      terms: 'Acepto el aviso legal y los términos de uso.',
      privacy: 'Acepto la política de privacidad.',
      healthData: 'Consiento el tratamiento de mis datos de salud (art. 9 RGPD).',
      healthDataFor: 'Consiento el tratamiento de los datos de salud de {{name}} (art. 9 RGPD).',
      analytics: 'Quiero ayudar a mejorar la app con datos de uso anónimos.',
      marketing: 'Quiero recibir comunicaciones por correo electrónico.',
      optional: '(opcional)',
      read: 'Leer: {{title}}',
    },
    docs: {
      informedConsent: 'consentimiento informado',
      terms: 'aviso legal',
      privacy: 'política de privacidad',
      healthData: 'tratamiento de datos de salud',
    },
    review: {
      title: 'Textos legales',
      minor:
        'Hay cambios en los textos legales. Como tienes menos de 16 años, tiene que aceptarlos tu tutor desde su cuenta.',
      nothing: 'No hay nada pendiente de aceptar.',
      continue: 'Continuar',
      intro: 'Hemos actualizado algunos textos. Léelos y acéptalos para seguir usando la app.',
      accept: 'Aceptar',
    },
    page: {
      fallbackTitle: 'Texto legal',
      loading: 'Cargando el texto',
      error: 'No se ha podido cargar el texto. Vuelve a intentarlo más tarde.',
      meta: 'Versión {{version}} · {{date}}',
    },
  },
  en: {
    onlyCatalan: 'This text is only available in Catalan.',
    consents: {
      informed: 'I’ve read the informed consent and the information sheet, and I agree.',
      terms: 'I accept the legal notice and the terms of use.',
      privacy: 'I accept the privacy policy.',
      healthData: 'I consent to the processing of my health data (Art. 9 GDPR).',
      healthDataFor: 'I consent to the processing of {{name}}’s health data (Art. 9 GDPR).',
      analytics: 'I want to help improve the app with anonymous usage data.',
      marketing: 'I want to receive communications by email.',
      optional: '(optional)',
      read: 'Read: {{title}}',
    },
    docs: {
      informedConsent: 'informed consent',
      terms: 'legal notice',
      privacy: 'privacy policy',
      healthData: 'health data processing',
    },
    review: {
      title: 'Legal texts',
      minor:
        'The legal texts have changed. As you’re under 16, your guardian has to accept them from their account.',
      nothing: 'There’s nothing pending acceptance.',
      continue: 'Continue',
      intro: 'We’ve updated some texts. Read and accept them to keep using the app.',
      accept: 'Accept',
    },
    page: {
      fallbackTitle: 'Legal text',
      loading: 'Loading the text',
      error: 'The text couldn’t be loaded. Please try again later.',
      meta: 'Version {{version}} · {{date}}',
    },
  },
});
