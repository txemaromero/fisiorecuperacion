import { APP_NAME, type Locale, MEDICAL_DISCLAIMER } from '@e-rehab/shared';
import type { MailMessage } from './mailer';

export type Texts = Record<Locale, string>;

const TEAM: Texts = {
  ca: `L'equip de ${APP_NAME}`,
  es: `El equipo de ${APP_NAME}`,
  en: `The ${APP_NAME} team`,
};

const signature = (locale: Locale) => `\n\n— ${TEAM[locale]}\n\n${MEDICAL_DISCLAIMER[locale]}`;

const hello = (locale: Locale, name?: string): string => {
  const word = { ca: 'Hola', es: 'Hola', en: 'Hello' }[locale];
  return name ? `${word}, ${name}:` : `${word}:`;
};

const mail = (to: string, locale: Locale, subject: Texts, body: Texts): MailMessage => ({
  to,
  subject: `${APP_NAME} · ${subject[locale]}`,
  text: `${body[locale]}${signature(locale)}`,
});

/**
 * Textos dels correus en l'idioma del destinatari (ADR-052): català, castellà o anglès. L'idioma és
 * l'últim paràmetre (per defecte, el català).
 */
export const MailTemplates = {
  verifyEmail(to: string, name: string, link: string, locale: Locale = 'ca'): MailMessage {
    return mail(
      to,
      locale,
      { ca: 'Confirma el teu correu', es: 'Confirma tu correo', en: 'Confirm your email' },
      {
        ca: `${hello('ca', name)}\n\nPer activar el compte, confirma la teva adreça amb aquest enllaç (caduca d'aquí a 24 hores):\n\n${link}\n\nSi no t'has registrat a ${APP_NAME}, ignora aquest missatge.`,
        es: `${hello('es', name)}\n\nPara activar la cuenta, confirma tu dirección con este enlace (caduca dentro de 24 horas):\n\n${link}\n\nSi no te has registrado en ${APP_NAME}, ignora este mensaje.`,
        en: `${hello('en', name)}\n\nTo activate your account, confirm your address with this link (it expires in 24 hours):\n\n${link}\n\nIf you didn't sign up for ${APP_NAME}, please ignore this message.`,
      },
    );
  },

  /** Algú ha intentat registrar-se amb una adreça que ja té compte (no es revela en la resposta de l'API). */
  accountExists(
    to: string,
    loginLink: string,
    resetLink: string,
    locale: Locale = 'ca',
  ): MailMessage {
    return mail(
      to,
      locale,
      { ca: 'Ja tens un compte', es: 'Ya tienes una cuenta', en: 'You already have an account' },
      {
        ca: `${hello('ca')}\n\nS'ha intentat crear un compte nou amb aquesta adreça, però ja en tens un.\n\nInicia sessió: ${loginLink}\nSi no recordes la contrasenya: ${resetLink}\n\nSi no has estat tu, pots ignorar aquest missatge.`,
        es: `${hello('es')}\n\nSe ha intentado crear una cuenta nueva con esta dirección, pero ya tienes una.\n\nInicia sesión: ${loginLink}\nSi no recuerdas la contraseña: ${resetLink}\n\nSi no has sido tú, puedes ignorar este mensaje.`,
        en: `${hello('en')}\n\nSomeone tried to create a new account with this address, but you already have one.\n\nSign in: ${loginLink}\nIf you forgot your password: ${resetLink}\n\nIf this wasn't you, you can ignore this message.`,
      },
    );
  },

  resetPassword(to: string, name: string, link: string, locale: Locale = 'ca'): MailMessage {
    return mail(
      to,
      locale,
      {
        ca: 'Restableix la contrasenya',
        es: 'Restablece la contraseña',
        en: 'Reset your password',
      },
      {
        ca: `${hello('ca', name)}\n\nPer triar una contrasenya nova, obre aquest enllaç (caduca d'aquí a 1 hora):\n\n${link}\n\nEn canviar-la, es tancaran totes les sessions obertes.\n\nSi no ho has demanat tu, ignora aquest missatge: la contrasenya actual continua sent vàlida.`,
        es: `${hello('es', name)}\n\nPara elegir una contraseña nueva, abre este enlace (caduca dentro de 1 hora):\n\n${link}\n\nAl cambiarla, se cerrarán todas las sesiones abiertas.\n\nSi no lo has pedido tú, ignora este mensaje: la contraseña actual sigue siendo válida.`,
        en: `${hello('en', name)}\n\nTo choose a new password, open this link (it expires in 1 hour):\n\n${link}\n\nChanging it will sign you out of every session.\n\nIf you didn't ask for this, ignore this message: your current password is still valid.`,
      },
    );
  },

  /** Recordatori amable després de tres sessions perdudes seguides. */
  missedSessions(to: string, name: string, link: string, locale: Locale = 'ca'): MailMessage {
    return mail(
      to,
      locale,
      {
        ca: "T'esperem a la propera sessió",
        es: 'Te esperamos en la próxima sesión',
        en: 'See you at your next session',
      },
      {
        ca: `${hello('ca', name)}\n\nHem vist que les últimes sessions no s'han pogut fer. No passa res: el més important és reprendre-ho a poc a poc.\n\nQuan puguis, obre l'app i fes la sessió d'avui:\n\n${link}\n\nSi alguna cosa et fa mal o tens dubtes, escriu al teu fisioterapeuta.`,
        es: `${hello('es', name)}\n\nHemos visto que las últimas sesiones no se han podido hacer. No pasa nada: lo más importante es retomarlo poco a poco.\n\nCuando puedas, abre la app y haz la sesión de hoy:\n\n${link}\n\nSi algo te duele o tienes dudas, escribe a tu fisioterapeuta.`,
        en: `${hello('en', name)}\n\nWe noticed your last sessions couldn't be done. That's fine: what matters is getting back to it little by little.\n\nWhen you can, open the app and do today's session:\n\n${link}\n\nIf anything hurts or you have questions, write to your physiotherapist.`,
      },
    );
  },

  /** Tele-consulta (RF-11, ADR-043): el pacient n'ha demanat una (a l'equip). */
  teleconsultationRequested(
    to: string,
    name: string,
    patient: string,
    link: string,
    locale: Locale = 'ca',
  ): MailMessage {
    return mail(
      to,
      locale,
      {
        ca: `${patient} demana una tele-consulta`,
        es: `${patient} pide una teleconsulta`,
        en: `${patient} is asking for a teleconsultation`,
      },
      {
        ca: `${hello('ca', name)}\n\n${patient} ha demanat una tele-consulta. Pots veure el motiu i les franges que prefereix, i confirmar-la, des del backoffice:\n\n${link}`,
        es: `${hello('es', name)}\n\n${patient} ha pedido una teleconsulta. Puedes ver el motivo y las franjas que prefiere, y confirmarla, desde el backoffice:\n\n${link}`,
        en: `${hello('en', name)}\n\n${patient} has asked for a teleconsultation. You can see the reason and preferred times, and confirm it, from the back office:\n\n${link}`,
      },
    );
  },

  /** Tele-consulta programada o reprogramada (al pacient). */
  teleconsultationScheduled(
    to: string,
    name: string,
    when: string,
    physio: string,
    provider: string,
    link: string,
    rescheduled: boolean,
    locale: Locale = 'ca',
  ): MailMessage {
    return mail(
      to,
      locale,
      rescheduled
        ? {
            ca: 'Tele-consulta canviada',
            es: 'Teleconsulta modificada',
            en: 'Teleconsultation changed',
          }
        : {
            ca: 'Tele-consulta confirmada',
            es: 'Teleconsulta confirmada',
            en: 'Teleconsultation confirmed',
          },
      {
        ca: `${hello('ca', name)}\n\n${rescheduled ? 'Hem canviat la teva tele-consulta' : 'Tens una tele-consulta'} amb ${physio} el ${when} (${provider}).\n\nA l'hora acordada, obre l'app i prem «Unir-se»:\n\n${link}`,
        es: `${hello('es', name)}\n\n${rescheduled ? 'Hemos cambiado tu teleconsulta' : 'Tienes una teleconsulta'} con ${physio} el ${when} (${provider}).\n\nA la hora acordada, abre la app y pulsa «Unirse»:\n\n${link}`,
        en: `${hello('en', name)}\n\n${rescheduled ? 'We have changed your teleconsultation' : 'You have a teleconsultation'} with ${physio} on ${when} (${provider}).\n\nAt the agreed time, open the app and tap “Join”:\n\n${link}`,
      },
    );
  },

  /** Tele-consulta cancel·lada per l'altra part. */
  teleconsultationCancelled(
    to: string,
    name: string,
    detail: string,
    reason: string | null,
    link: string,
    locale: Locale = 'ca',
  ): MailMessage {
    const reasonLabel = { ca: 'Motiu', es: 'Motivo', en: 'Reason' }[locale];
    const extra = reason ? `\n\n${reasonLabel}: ${reason}` : '';
    const body = `${hello(locale, name)}\n\n${detail}${extra}\n\n${link}`;
    return mail(
      to,
      locale,
      {
        ca: 'Tele-consulta cancel·lada',
        es: 'Teleconsulta cancelada',
        en: 'Teleconsultation cancelled',
      },
      { ca: body, es: body, en: body },
    );
  },

  /** Recordatori 24 hores abans (al pacient). */
  teleconsultationReminder(
    to: string,
    name: string,
    when: string,
    physio: string,
    link: string,
    locale: Locale = 'ca',
  ): MailMessage {
    return mail(
      to,
      locale,
      {
        ca: 'Recordatori de la tele-consulta',
        es: 'Recordatorio de la teleconsulta',
        en: 'Teleconsultation reminder',
      },
      {
        ca: `${hello('ca', name)}\n\nEt recordem la tele-consulta amb ${physio} el ${when}. Busca un lloc tranquil i amb espai per moure't.\n\nA l'hora acordada, obre l'app i prem «Unir-se»:\n\n${link}`,
        es: `${hello('es', name)}\n\nTe recordamos la teleconsulta con ${physio} el ${when}. Busca un lugar tranquilo y con espacio para moverte.\n\nA la hora acordada, abre la app y pulsa «Unirse»:\n\n${link}`,
        en: `${hello('en', name)}\n\nThis is a reminder of your teleconsultation with ${physio} on ${when}. Find a quiet place with room to move.\n\nAt the agreed time, open the app and tap “Join”:\n\n${link}`,
      },
    );
  },

  /** Missatge del xat sense resposta més enllà del SLA (ADR-039). */
  slaBreach(
    to: string,
    name: string,
    patient: string,
    hours: number,
    link: string,
    locale: Locale = 'ca',
  ): MailMessage {
    return mail(
      to,
      locale,
      {
        ca: `Missatge de ${patient} sense resposta`,
        es: `Mensaje de ${patient} sin respuesta`,
        en: `Unanswered message from ${patient}`,
      },
      {
        ca: `${hello('ca', name)}\n\n${patient} fa ${hours} hores que espera resposta al xat, més del temps màxim de resposta acordat.\n\nPots respondre des del backoffice:\n\n${link}`,
        es: `${hello('es', name)}\n\n${patient} lleva ${hours} horas esperando respuesta en el chat, más del tiempo máximo de respuesta acordado.\n\nPuedes responder desde el backoffice:\n\n${link}`,
        en: `${hello('en', name)}\n\n${patient} has been waiting ${hours} hours for a reply in the chat, longer than the agreed maximum response time.\n\nYou can reply from the back office:\n\n${link}`,
      },
    );
  },

  /** Final del pla: qüestionari final (RF-15). */
  finalQuestionnaire(
    to: string,
    name: string,
    treatment: string,
    link: string,
    locale: Locale = 'ca',
  ): MailMessage {
    return mail(
      to,
      locale,
      {
        ca: 'Com ha anat el tractament?',
        es: '¿Cómo ha ido el tratamiento?',
        en: 'How did the treatment go?',
      },
      {
        ca: `${hello('ca', name)}\n\nHas arribat al final del pla «${treatment}». Ens ajudes amb unes preguntes sobre com estàs? El teu fisioterapeuta les farà servir per decidir els passos següents.\n\n${link}`,
        es: `${hello('es', name)}\n\nHas llegado al final del plan «${treatment}». ¿Nos ayudas con unas preguntas sobre cómo estás? Tu fisioterapeuta las usará para decidir los siguientes pasos.\n\n${link}`,
        en: `${hello('en', name)}\n\nYou have reached the end of the “${treatment}” plan. Would you answer a few questions about how you are? Your physiotherapist will use them to decide the next steps.\n\n${link}`,
      },
    );
  },

  guardianInvitation(
    to: string,
    minorName: string,
    link: string,
    locale: Locale = 'ca',
  ): MailMessage {
    return mail(
      to,
      locale,
      {
        ca: `${minorName} necessita la teva autorització`,
        es: `${minorName} necesita tu autorización`,
        en: `${minorName} needs your authorisation`,
      },
      {
        ca: `${hello('ca')}\n\n${minorName} s'ha registrat a ${APP_NAME}, una aplicació de seguiment de la rehabilitació amb fisioterapeutes, i ha indicat que ets la seva mare, el seu pare o el seu tutor legal.\n\nCom que és menor de 16 anys, el compte no es pot fer servir fins que el vinculis al teu i n'acceptis els consentiments. Podràs veure'n l'activitat i el xat.\n\nRevisa-ho aquí (l'enllaç caduca d'aquí a 7 dies):\n\n${link}\n\nSi no coneixes aquesta persona, ignora aquest missatge i el compte no s'activarà.`,
        es: `${hello('es')}\n\n${minorName} se ha registrado en ${APP_NAME}, una aplicación de seguimiento de la rehabilitación con fisioterapeutas, y ha indicado que eres su madre, su padre o su tutor legal.\n\nComo es menor de 16 años, la cuenta no se puede usar hasta que la vincules a la tuya y aceptes sus consentimientos. Podrás ver su actividad y el chat.\n\nRevísalo aquí (el enlace caduca dentro de 7 días):\n\n${link}\n\nSi no conoces a esta persona, ignora este mensaje y la cuenta no se activará.`,
        en: `${hello('en')}\n\n${minorName} has signed up for ${APP_NAME}, a rehabilitation follow-up app with physiotherapists, and has said that you are their mother, father or legal guardian.\n\nAs they are under 16, the account can't be used until you link it to yours and accept its consents. You will be able to see their activity and chat.\n\nReview it here (the link expires in 7 days):\n\n${link}\n\nIf you don't know this person, ignore this message and the account won't be activated.`,
      },
    );
  },

  /** Confirmació d'un email nou (RF-12, ADR-053): s'envia a l'adreça nova. */
  emailChange(to: string, name: string, link: string, locale: Locale = 'ca'): MailMessage {
    return mail(
      to,
      locale,
      {
        ca: 'Confirma el teu email nou',
        es: 'Confirma tu email nuevo',
        en: 'Confirm your new email',
      },
      {
        ca: `${hello('ca', name)}\n\nHas demanat fer servir aquesta adreça al teu compte. Confirma-ho amb aquest enllaç (caduca d'aquí a 24 hores):\n\n${link}\n\nFins que no ho confirmis, continuarem fent servir l'adreça anterior. Si no ho has demanat tu, ignora aquest missatge.`,
        es: `${hello('es', name)}\n\nHas pedido usar esta dirección en tu cuenta. Confírmalo con este enlace (caduca dentro de 24 horas):\n\n${link}\n\nHasta que lo confirmes, seguiremos usando la dirección anterior. Si no lo has pedido tú, ignora este mensaje.`,
        en: `${hello('en', name)}\n\nYou asked to use this address for your account. Confirm it with this link (it expires in 24 hours):\n\n${link}\n\nUntil you confirm it, we will keep using your previous address. If you didn't ask for this, ignore this message.`,
      },
    );
  },

  /** Compte suprimit (ADR-055): a l'adreça que tenia abans d'anonimitzar-lo. */
  accountDeleted(to: string, name: string, locale: Locale = 'ca'): MailMessage {
    return mail(
      to,
      locale,
      {
        ca: "S'ha suprimit el teu compte",
        es: 'Se ha suprimido tu cuenta',
        en: 'Your account has been deleted',
      },
      {
        ca: `${hello('ca', name)}\n\nHem suprimit el teu compte de ${APP_NAME}: ja no hi pots entrar i hem esborrat les teves dades identificatives i els fitxers que havies enviat. Només conservem, sense el teu nom ni el teu email, la informació clínica que la llei ens obliga a guardar.\n\nSi no ho has demanat tu, escriu-nos de seguida.`,
        es: `${hello('es', name)}\n\nHemos suprimido tu cuenta de ${APP_NAME}: ya no puedes entrar y hemos borrado tus datos identificativos y los archivos que habías enviado. Solo conservamos, sin tu nombre ni tu email, la información clínica que la ley nos obliga a guardar.\n\nSi no lo has pedido tú, escríbenos enseguida.`,
        en: `${hello('en', name)}\n\nWe have deleted your ${APP_NAME} account: you can no longer sign in, and we have erased your identifying data and the files you had sent. We only keep, without your name or email, the clinical information that the law requires us to retain.\n\nIf you didn't ask for this, please write to us straight away.`,
      },
    );
  },

  /** Sol·licitud d'exercici d'un dret (ADR-056): al delegat de protecció de dades, sempre en català. */
  rightsRequest(to: string, type: string, requestId: string, link: string): MailMessage {
    return mail(
      to,
      'ca',
      {
        ca: `Sol·licitud de dret: ${type}`,
        es: `Sol·licitud de dret: ${type}`,
        en: `Sol·licitud de dret: ${type}`,
      },
      {
        ca: `${hello('ca')}\n\nUna persona usuària ha exercit el dret «${type}» des de l'app (sol·licitud ${requestId}). El termini de resposta és d'un mes (art. 12.3 RGPD).\n\nEls detalls són al backoffice:\n\n${link}`,
        es: '',
        en: '',
      },
    );
  },
  /** Alta d'un professional des del backoffice (ADR-062): enllaç per triar la contrasenya (72 h). */
  professionalWelcome(to: string, name: string, link: string, locale: Locale = 'ca'): MailMessage {
    return mail(
      to,
      locale,
      {
        ca: 'Benvinguda al backoffice',
        es: 'Bienvenida al backoffice',
        en: 'Welcome to the back office',
      },
      {
        ca: `${hello('ca', name)}\n\nT'hem donat d'alta al backoffice de ${APP_NAME}. Per començar, tria la teva contrasenya amb aquest enllaç (caduca d'aquí a 72 hores):\n\n${link}\n\nEn el primer inici de sessió hauràs d'activar el segon factor (TOTP) amb una app d'autenticació.`,
        es: `${hello('es', name)}\n\nTe hemos dado de alta en el backoffice de ${APP_NAME}. Para empezar, elige tu contraseña con este enlace (caduca dentro de 72 horas):\n\n${link}\n\nEn el primer inicio de sesión tendrás que activar el segundo factor (TOTP) con una app de autenticación.`,
        en: `${hello('en', name)}\n\nYou now have an account in the ${APP_NAME} back office. To get started, choose your password with this link (it expires in 72 hours):\n\n${link}\n\nThe first time you sign in you'll need to set up the second factor (TOTP) with an authenticator app.`,
      },
    );
  },

  /** Resposta del DPD a una sol·licitud de dret (ADR-062). */
  rightsResolved(
    to: string,
    name: string,
    type: Texts,
    resolution: string,
    locale: Locale = 'ca',
  ): MailMessage {
    return mail(
      to,
      locale,
      {
        ca: 'Resposta a la teva sol·licitud',
        es: 'Respuesta a tu solicitud',
        en: 'Reply to your request',
      },
      {
        ca: `${hello('ca', name)}\n\nHem resolt la teva sol·licitud («${type.ca}»). Aquesta és la resposta del delegat de protecció de dades:\n\n${resolution}\n\nSi no hi estàs d'acord, pots presentar una reclamació a l'autoritat de control (l'Autoritat Catalana de Protecció de Dades o l'Agència Espanyola de Protecció de Dades).`,
        es: `${hello('es', name)}\n\nHemos resuelto tu solicitud («${type.es}»). Esta es la respuesta del delegado de protección de datos:\n\n${resolution}\n\nSi no estás de acuerdo, puedes presentar una reclamación ante la autoridad de control (la Autoritat Catalana de Protecció de Dades o la Agencia Española de Protección de Datos).`,
        en: `${hello('en', name)}\n\nWe have resolved your request ("${type.en}"). This is the reply from the data protection officer:\n\n${resolution}\n\nIf you disagree, you can lodge a complaint with the supervisory authority (the Catalan Data Protection Authority or the Spanish Data Protection Agency).`,
      },
    );
  },
};
