/** Pestanyes de la barra inferior, en l'ordre dels wireframes. */
export interface TabDefinition {
  path: string;
  /** Clau del text de la pestanya (`common.tabs.…`, ADR-051). */
  labelKey: string;
  icon: string;
  /** Pestanyes amb dades personals: cal sessió i tenir els consentiments al dia. */
  requiresAuth: boolean;
}

export const TABS: readonly TabDefinition[] = [
  {
    path: 'exercicis',
    labelKey: 'common.tabs.exercicis',
    icon: 'barbell-outline',
    requiresAuth: false,
  },
  { path: 'xat', labelKey: 'common.tabs.xat', icon: 'chatbubble-outline', requiresAuth: true },
  {
    path: 'tele-fisio',
    labelKey: 'common.tabs.teleFisio',
    icon: 'videocam-outline',
    requiresAuth: true,
  },
  {
    path: 'calendari',
    labelKey: 'common.tabs.calendari',
    icon: 'calendar-outline',
    requiresAuth: true,
  },
  {
    path: 'configuracio',
    labelKey: 'common.tabs.configuracio',
    icon: 'settings-outline',
    requiresAuth: false,
  },
];
