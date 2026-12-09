/**
 * Entorn de la CLI: s'importa abans que l'AppModule, perquè la configuració es valida en carregar-lo.
 * Les tasques programades són del procés de l'API, no d'una ordre puntual.
 */
process.env['JOBS_ENABLED'] = 'false';
