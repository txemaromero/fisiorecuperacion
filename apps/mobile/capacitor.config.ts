import type { CapacitorConfig } from '@capacitor/cli';

// Desenvolupament amb l'API local per http (ER_API_URL=http://10.0.2.2:3000): el WebView, servit per
// https, ha d'admetre contingut mixt. Amb una API https (producció), mai.
const devHttpApi = process.env['ER_API_URL']?.startsWith('http://') ?? false;

/**
 * Projectes nadius de Fisiorecuperación (ADR-070). Els projectes `android/` i `ios/` són al repositori; el build
 * web s'hi copia amb `pnpm --filter @e-rehab/mobile build:native <android|ios>` (DEPLOY.md).
 *
 * L'appId (Android applicationId / iOS bundle ID) no es pot canviar un cop publicada l'app a les
 * botigues: `cat.erehab.app` fins que l'entitat responsable en decideixi un de definitiu.
 */
const config: CapacitorConfig = {
  appId: 'cat.erehab.app',
  appName: 'Fisiorecuperación',
  webDir: 'dist/mobile/browser',
  // L'app es carrega des de https://localhost (Android) i capacitor://localhost (iOS): aquests orígens
  // han de ser a CORS_ORIGINS de l'API, que és en un altre domini (ER_API_URL).
  android: { allowMixedContent: devHttpApi },
  ios: { contentInset: 'never' },
  plugins: {
    // La pantalla nativa s'amaga quan Angular ha pintat la primera vista; després hi ha el splash
    // propi de RF-01 (amb els patrocinadors).
    SplashScreen: {
      launchAutoHide: false,
      backgroundColor: '#0D47A1',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
    LocalNotifications: {
      iconColor: '#0B5ED7',
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
};

export default config;
