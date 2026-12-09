import { defineTexts } from '../define';

/**
 * Textos de l'àrea «auth» (ADR-051): presentació, entrada, registre, contrasenya, confirmació del
 * correu, autorització del tutor, perfil i pantalla en construcció.
 */
export const auth = defineTexts({
  ca: {
    signIn: 'Iniciar sessió',
    signInWithGmail: 'Iniciar sessió amb Gmail',
    createAccount: 'Crear un compte',
    professionalAccount: 'Els comptes professionals entren pel backoffice.',
    passwordHint: 'Mínim {{min}} caràcters.',
    passwordTooShort: 'La contrasenya ha de tenir com a mínim {{min}} caràcters.',
    fields: {
      email: 'Email',
      password: 'Contrasenya',
      fullName: 'Nom i cognoms',
      birthDate: 'Data de naixement',
    },
    google: {
      continue: 'Continuar amb Google',
      hint: 'Prem el botó de Google per continuar.',
      connectError: "No s'ha pogut connectar amb Google.",
    },
    login: {
      missing: "Escriu l'email i la contrasenya.",
      resend: 'Tornar a enviar el correu de confirmació',
      resent: "T'hem tornat a enviar el correu.",
      forgot: 'Has oblidat la contrasenya?',
    },
    onboarding: {
      counter: 'Pas {{current}} de {{total}}',
      exercisesTitle: 'Exercicis guiats',
      exercisesText:
        'Vídeos i explicacions dels exercicis de la teva recuperació, organitzats per zona del cos.',
      followUpTitle: 'Seguiment personal',
      followUpText:
        'El teu fisioterapeuta et prepara un pla, el revisa amb tu i et respon pel xat o per videotrucada.',
      beforeStartTitle: 'Abans de començar',
      /** Seguit de «112.» en negreta. */
      emergency: "Davant d'una urgència, truca al",
      next: 'Següent',
      skip: 'Ometre',
      haveAccount: 'Ja tinc compte',
      notNow: 'Ara no',
    },
    forgot: {
      title: 'Contrasenya oblidada',
      intro: "Escriu l'email del teu compte i t'enviarem un enllaç per triar una contrasenya nova.",
      submit: "Enviar l'enllaç",
      sent: "Si hi ha un compte amb aquesta adreça, rebràs un correu amb l'enllaç (caduca d'aquí a 1 hora).",
    },
    reset: {
      newPassword: 'Contrasenya nova',
      repeat: 'Repeteix-la',
      submit: 'Desar la contrasenya',
      done: "Contrasenya canviada. Per seguretat, s'han tancat totes les sessions.",
      mismatch: 'Les contrasenyes no coincideixen.',
    },
    verify: {
      title: 'Confirmar el correu',
      verifying: 'Confirmant el correu',
      okTitle: 'Correu confirmat',
      okText: 'Ja pots iniciar sessió.',
      errorTitle: "No s'ha pogut confirmar",
      errorText: "Escriu el teu email i t'enviarem un enllaç nou.",
      resend: 'Enviar un enllaç nou',
      resent: 'Si hi ha un compte pendent amb aquesta adreça, rebràs un correu nou.',
    },
    register: {
      title: 'Crear compte',
      stepData: 'Pas 1 de 2 · Les teves dades',
      /** Seguit de l'email en negreta i un punt. */
      googleAccount: 'Has entrat amb el compte de Google',
      passwordHint: 'Mínim {{min}} caràcters. Millor una frase fàcil de recordar.',
      minorNotice:
        "Tens menys de 16 anys: per fer servir Fisiorecuperación, la teva mare, el teu pare o el teu tutor legal ha d'autoritzar-ho. Li enviarem un correu perquè ho faci.",
      guardianEmail: 'Email de la mare, el pare o el tutor',
      continue: 'Continuar',
      stepConsents: 'Pas 2 de 2 · Consentiments',
      /** Seguit de l'email del tutor en negreta, un punt i `minorEmailNext`. */
      minorEmailTo: 'Enviarem un correu a',
      minorEmailNext:
        "Quan el teu tutor l'obri, podrà crear el seu compte, llegir els textos legals i acceptar-los en el teu nom. Fins aleshores no podràs iniciar sessió.",
      consentsIntro:
        "Llegeix els textos i marca els que acceptes. Els quatre primers són necessaris per fer servir l'app.",
      submit: 'Crear el compte',
      doneTitle: 'Revisa el teu correu',
      doneText:
        "Si l'adreça és correcta, t'hem enviat un enllaç per confirmar-la. Obre'l per activar el compte (mira també el correu brossa).",
      doneGuardian: 'El teu tutor també rebrà un correu per autoritzar el compte.',
      goToLogin: 'Anar a iniciar sessió',
      pendingTitle: 'Gairebé fet',
      pendingText:
        "Hem enviat un correu al teu tutor. Quan l'autoritzi, ja podràs entrar amb Google.",
      ok: "D'acord",
      invalidData: 'Revisa el nom, l’email i la data de naixement.',
      invalidGuardian:
        "Escriu l'email de la teva mare, el teu pare o el teu tutor (diferent del teu).",
    },
    guardian: {
      title: 'Autorització del tutor',
      loading: 'Carregant la invitació',
      thanks: 'Gràcies',
      minorActive: '{{name}} ja pot iniciar sessió a Fisiorecuperación.',
      minorPending:
        '{{name}} podrà iniciar sessió quan confirmi el seu correu (li hem enviat un enllaç).',
      goHome: "Anar a l'inici",
      /** Després del nom del menor en negreta. */
      intro:
        "s'ha registrat a Fisiorecuperación i ha indicat que ets la seva mare, el seu pare o el seu tutor legal. Com que té menys de 16 anys, cal la teva autorització.",
      /** Seguit de l'email en negreta, un punt i `signInToContinue`. */
      hasAccount: 'Ja tens un compte amb',
      signInToContinue: 'Inicia sessió per continuar.',
      /** Seguit de l'email en negreta i un punt. */
      createAccount: "Crea el teu compte de tutor amb l'email",
      fullName: 'El teu nom i cognoms',
      consentsFor: 'Consentiments en nom de {{name}}',
      submit: 'Autoritzar i acceptar',
      invalid: 'Escriu el teu nom i una contrasenya de {{min}} caràcters o més.',
    },
  },
  es: {
    signIn: 'Iniciar sesión',
    signInWithGmail: 'Iniciar sesión con Gmail',
    createAccount: 'Crear una cuenta',
    professionalAccount: 'Las cuentas profesionales acceden por el backoffice.',
    passwordHint: 'Mínimo {{min}} caracteres.',
    passwordTooShort: 'La contraseña debe tener como mínimo {{min}} caracteres.',
    fields: {
      email: 'Email',
      password: 'Contraseña',
      fullName: 'Nombre y apellidos',
      birthDate: 'Fecha de nacimiento',
    },
    google: {
      continue: 'Continuar con Google',
      hint: 'Pulsa el botón de Google para continuar.',
      connectError: 'No se ha podido conectar con Google.',
    },
    login: {
      missing: 'Escribe el email y la contraseña.',
      resend: 'Volver a enviar el correo de confirmación',
      resent: 'Te hemos vuelto a enviar el correo.',
      forgot: '¿Has olvidado la contraseña?',
    },
    onboarding: {
      counter: 'Paso {{current}} de {{total}}',
      exercisesTitle: 'Ejercicios guiados',
      exercisesText:
        'Vídeos y explicaciones de los ejercicios de tu recuperación, organizados por zona del cuerpo.',
      followUpTitle: 'Seguimiento personal',
      followUpText:
        'Tu fisioterapeuta te prepara un plan, lo revisa contigo y te responde por el chat o por videollamada.',
      beforeStartTitle: 'Antes de empezar',
      emergency: 'Ante una urgencia, llama al',
      next: 'Siguiente',
      skip: 'Omitir',
      haveAccount: 'Ya tengo cuenta',
      notNow: 'Ahora no',
    },
    forgot: {
      title: 'Contraseña olvidada',
      intro:
        'Escribe el email de tu cuenta y te enviaremos un enlace para elegir una contraseña nueva.',
      submit: 'Enviar el enlace',
      sent: 'Si hay una cuenta con esta dirección, recibirás un correo con el enlace (caduca dentro de 1 hora).',
    },
    reset: {
      newPassword: 'Contraseña nueva',
      repeat: 'Repítela',
      submit: 'Guardar la contraseña',
      done: 'Contraseña cambiada. Por seguridad, se han cerrado todas las sesiones.',
      mismatch: 'Las contraseñas no coinciden.',
    },
    verify: {
      title: 'Confirmar el correo',
      verifying: 'Confirmando el correo',
      okTitle: 'Correo confirmado',
      okText: 'Ya puedes iniciar sesión.',
      errorTitle: 'No se ha podido confirmar',
      errorText: 'Escribe tu email y te enviaremos un enlace nuevo.',
      resend: 'Enviar un enlace nuevo',
      resent: 'Si hay una cuenta pendiente con esta dirección, recibirás un correo nuevo.',
    },
    register: {
      title: 'Crear cuenta',
      stepData: 'Paso 1 de 2 · Tus datos',
      googleAccount: 'Has entrado con la cuenta de Google',
      passwordHint: 'Mínimo {{min}} caracteres. Mejor una frase fácil de recordar.',
      minorNotice:
        'Tienes menos de 16 años: para usar Fisiorecuperación, tu madre, tu padre o tu tutor legal tiene que autorizarlo. Le enviaremos un correo para que lo haga.',
      guardianEmail: 'Email de la madre, el padre o el tutor',
      continue: 'Continuar',
      stepConsents: 'Paso 2 de 2 · Consentimientos',
      minorEmailTo: 'Enviaremos un correo a',
      minorEmailNext:
        'Cuando tu tutor lo abra, podrá crear su cuenta, leer los textos legales y aceptarlos en tu nombre. Hasta entonces no podrás iniciar sesión.',
      consentsIntro:
        'Lee los textos y marca los que aceptas. Los cuatro primeros son necesarios para usar la app.',
      submit: 'Crear la cuenta',
      doneTitle: 'Revisa tu correo',
      doneText:
        'Si la dirección es correcta, te hemos enviado un enlace para confirmarla. Ábrelo para activar la cuenta (mira también el correo no deseado).',
      doneGuardian: 'Tu tutor también recibirá un correo para autorizar la cuenta.',
      goToLogin: 'Ir a iniciar sesión',
      pendingTitle: 'Casi listo',
      pendingText:
        'Hemos enviado un correo a tu tutor. Cuando lo autorice, ya podrás entrar con Google.',
      ok: 'De acuerdo',
      invalidData: 'Revisa el nombre, el email y la fecha de nacimiento.',
      invalidGuardian: 'Escribe el email de tu madre, tu padre o tu tutor (distinto del tuyo).',
    },
    guardian: {
      title: 'Autorización del tutor',
      loading: 'Cargando la invitación',
      thanks: 'Gracias',
      minorActive: '{{name}} ya puede iniciar sesión en Fisiorecuperación.',
      minorPending:
        '{{name}} podrá iniciar sesión cuando confirme su correo (le hemos enviado un enlace).',
      goHome: 'Ir al inicio',
      intro:
        'se ha registrado en Fisiorecuperación y ha indicado que eres su madre, su padre o su tutor legal. Como tiene menos de 16 años, hace falta tu autorización.',
      hasAccount: 'Ya tienes una cuenta con',
      signInToContinue: 'Inicia sesión para continuar.',
      createAccount: 'Crea tu cuenta de tutor con el email',
      fullName: 'Tu nombre y apellidos',
      consentsFor: 'Consentimientos en nombre de {{name}}',
      submit: 'Autorizar y aceptar',
      invalid: 'Escribe tu nombre y una contraseña de {{min}} caracteres o más.',
    },
  },
  en: {
    signIn: 'Sign in',
    signInWithGmail: 'Sign in with Gmail',
    createAccount: 'Create an account',
    professionalAccount: 'Professional accounts sign in through the back office.',
    passwordHint: 'At least {{min}} characters.',
    passwordTooShort: 'The password must be at least {{min}} characters long.',
    fields: {
      email: 'Email',
      password: 'Password',
      fullName: 'Full name',
      birthDate: 'Date of birth',
    },
    google: {
      continue: 'Continue with Google',
      hint: 'Press the Google button to continue.',
      connectError: 'Couldn’t connect to Google.',
    },
    login: {
      missing: 'Enter your email and password.',
      resend: 'Resend the confirmation email',
      resent: 'We’ve sent you the email again.',
      forgot: 'Forgotten your password?',
    },
    onboarding: {
      counter: 'Step {{current}} of {{total}}',
      exercisesTitle: 'Guided exercises',
      exercisesText:
        'Videos and explanations of the exercises for your recovery, organised by body area.',
      followUpTitle: 'Personal follow-up',
      followUpText:
        'Your physiotherapist prepares a plan for you, reviews it with you and answers you by chat or video call.',
      beforeStartTitle: 'Before you start',
      emergency: 'In an emergency, call',
      next: 'Next',
      skip: 'Skip',
      haveAccount: 'I already have an account',
      notNow: 'Not now',
    },
    forgot: {
      title: 'Forgotten password',
      intro: 'Enter your account’s email and we’ll send you a link to choose a new password.',
      submit: 'Send the link',
      sent: 'If there’s an account with this address, you’ll receive an email with the link (it expires in 1 hour).',
    },
    reset: {
      newPassword: 'New password',
      repeat: 'Repeat it',
      submit: 'Save the password',
      done: 'Password changed. For security, all sessions have been closed.',
      mismatch: 'The passwords don’t match.',
    },
    verify: {
      title: 'Confirm your email',
      verifying: 'Confirming your email',
      okTitle: 'Email confirmed',
      okText: 'You can now sign in.',
      errorTitle: 'It couldn’t be confirmed',
      errorText: 'Enter your email and we’ll send you a new link.',
      resend: 'Send a new link',
      resent: 'If there’s a pending account with this address, you’ll receive a new email.',
    },
    register: {
      title: 'Create account',
      stepData: 'Step 1 of 2 · Your details',
      googleAccount: 'You’ve signed in with the Google account',
      passwordHint: 'At least {{min}} characters. A phrase that’s easy to remember is best.',
      minorNotice:
        'You’re under 16: to use Fisiorecuperación, your mother, father or legal guardian has to authorise it. We’ll send them an email so they can do it.',
      guardianEmail: 'Email of your mother, father or guardian',
      continue: 'Continue',
      stepConsents: 'Step 2 of 2 · Consents',
      minorEmailTo: 'We’ll send an email to',
      minorEmailNext:
        'When your guardian opens it, they can create their account, read the legal texts and accept them on your behalf. Until then you won’t be able to sign in.',
      consentsIntro:
        'Read the texts and tick the ones you accept. The first four are required to use the app.',
      submit: 'Create the account',
      doneTitle: 'Check your email',
      doneText:
        'If the address is correct, we’ve sent you a link to confirm it. Open it to activate your account (check your spam folder too).',
      doneGuardian: 'Your guardian will also receive an email to authorise the account.',
      goToLogin: 'Go to sign in',
      pendingTitle: 'Almost done',
      pendingText:
        'We’ve emailed your guardian. Once they authorise it, you’ll be able to sign in with Google.',
      ok: 'OK',
      invalidData: 'Check your name, email and date of birth.',
      invalidGuardian: 'Enter the email of your mother, father or guardian (different from yours).',
    },
    guardian: {
      title: 'Guardian authorisation',
      loading: 'Loading the invitation',
      thanks: 'Thank you',
      minorActive: '{{name}} can now sign in to Fisiorecuperación.',
      minorPending:
        '{{name}} will be able to sign in once they confirm their email (we’ve sent them a link).',
      goHome: 'Go to the home screen',
      intro:
        'has signed up to Fisiorecuperación and said that you’re their mother, father or legal guardian. As they’re under 16, your authorisation is needed.',
      hasAccount: 'You already have an account with',
      signInToContinue: 'Sign in to continue.',
      createAccount: 'Create your guardian account with the email',
      fullName: 'Your full name',
      consentsFor: 'Consents on behalf of {{name}}',
      submit: 'Authorise and accept',
      invalid: 'Enter your name and a password of {{min}} characters or more.',
    },
  },
});
