const KEY = 'er.onboarding.done';

/**
 * Preferència local: l'onboarding només es mostra el primer cop. Si l'emmagatzematge no està
 * disponible (navegació privada), simplement es torna a mostrar.
 */
export function onboardingDone(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function markOnboardingDone(): void {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    // Sense emmagatzematge no es pot recordar; no és greu.
  }
}
