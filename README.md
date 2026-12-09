# Fisioterapia online

Plataforma de tele-fisioterapia para el seguimiento de recuperaciones de lesiones musculoesqueléticas.

| Proyecto                                                       | Tecnología                         | Puerto en desarrollo                           |
| -------------------------------------------------------------- | ---------------------------------- | ---------------------------------------------- |
| `apps/mobile` — app del paciente                               | Ionic 9 + Angular 22 + Capacitor 8 | http://localhost:8100                          |
| `apps/backoffice` — fisioterapeutas, editores y administración | Angular 22 + Angular Material      | http://localhost:4200                          |
| `apps/api` — API REST + WebSocket                              | NestJS 12                          | http://localhost:3000 (OpenAPI en `/api/docs`) |
| `libs/shared` — tipos, enums y constantes compartidos          | TypeScript                         | —                                              |

> Estado: **fases 0 a 18 completadas** (la última, la limpieza de los ficheros sin enlazar). Consulta [PROGRESS.md](PROGRESS.md) para el avance.

## Tour en vídeo

![Tour guiado por Fisiorecuperación: la app del paciente y el backoffice](demo.webp)

Recorrido de 13 minutos, con subtítulos y sin sonido.

- **App del paciente**:
  - el catálogo de ejercicios;
  - el registro;
  - el plan, con sus sesiones y valoraciones;
  - el chat y las teleconsultas con la fisioterapeuta;
  - el uso sin conexión;
  - la configuración y los derechos sobre los datos.
- **Backoffice**:
  - la bandeja, los planes y las alertas;
  - las valoraciones clínicas y las métricas;
  - el catálogo, la administración y el estudio.

## Requisitos

- **Node.js ≥ 24.15** (ver `.nvmrc`).
- **pnpm 12** — `npm install -g pnpm@12` (el `packageManager` del `package.json` fija la versión exacta).
- **Docker** (opcional): no hace falta para desarrollar. Sin Docker, `pnpm dev` arranca un PostgreSQL 18 embebido ([ADR-015](docs/DECISIONS.md)) y los correos salen en el log de la API; lo que necesita contenedores (compose, MinIO, Mailpit) se valida en GitHub Actions ([ADR-013](docs/DECISIONS.md)).

## Puesta en marcha

```bash
cp .env.example .env          # valores de desarrollo ficticios
pnpm install
pnpm db:start                 # PostgreSQL embebido en segundo plano + migraciones (pnpm dev también lo hace)
pnpm db:seed                  # usuarios, textos legales, catálogo y planes de demostración
pnpm dev                      # shared + api + mobile + backoffice
```

Con Docker, `docker compose up -d` levanta PostgreSQL, MinIO y Mailpit; `pnpm db:start` detecta que el puerto 5432 ya está ocupado y usa ese servidor. Para los correos con Mailpit, pon `MAIL_TRANSPORT=smtp` en el `.env`, y para los ficheros en MinIO, `STORAGE_DRIVER=s3`. Sin Docker, los vídeos e imágenes se guardan en `apps/api/.data/storage` y los sirve la API con URLs firmadas ([ADR-027](docs/DECISIONS.md)). `pnpm db:stop` para el PostgreSQL embebido (sus datos están en `.data/`, fuera de git).

| Servicio             | URL                            | Credenciales (desarrollo)                      |
| -------------------- | ------------------------------ | ---------------------------------------------- |
| API · health         | http://localhost:3000/health   | —                                              |
| API · OpenAPI        | http://localhost:3000/api/docs | —                                              |
| App del paciente     | http://localhost:8100          | —                                              |
| Backoffice           | http://localhost:4200          | —                                              |
| PostgreSQL           | `localhost:5432`               | `erehab` / `erehab_dev_password` (BD `erehab`) |
| Correo (sin Docker)  | log de la API                  | `MAIL_TRANSPORT=console`                       |
| MinIO (S3) · consola | http://localhost:9001          | `erehab` / `erehab_dev_secret`                 |
| Mailpit (correo)     | http://localhost:8025          | —                                              |

### Usuarios de demostración (`pnpm db:seed`)

Todos tienen la contraseña de desarrollo **`erehab-dev-2026`** (solo para desarrollo; el seed nunca se ejecuta en producción).

| Email                  | Rol            | Dónde entra | Notas                                              |
| ---------------------- | -------------- | ----------- | -------------------------------------------------- |
| `admin@erehab.test`    | ADMIN          | Backoffice  | Ve a todos los pacientes                           |
| `admin2@erehab.test`   | ADMIN          | Backoffice  | Gestión (la usa el e2e del backoffice)             |
| `fisio1@erehab.test`   | PHYSIO         | Backoffice  | Marta Riera · pacientes: Anna Puig y Pau Vila      |
| `fisio2@erehab.test`   | PHYSIO         | Backoffice  | Jordi Pons · paciente: Nil Soler                   |
| `fisio3@erehab.test`   | PHYSIO         | Backoffice  | Laia Ferrer · paciente: Joan Mas                   |
| `fisio4@erehab.test`   | PHYSIO         | Backoffice  | Pere Camps · paciente: Clara Vidal                 |
| `fisio5@erehab.test`   | PHYSIO         | Backoffice  | Sergi Roca · sin pacientes (e2e del flujo crítico) |
| `admin3@erehab.test`   | ADMIN          | Backoffice  | Coordinación (e2e del flujo crítico)               |
| `admin4@erehab.test`   | ADMIN          | Backoffice  | Calidad (e2e de accesibilidad)                     |
| `editor@erehab.test`   | CONTENT_EDITOR | Backoffice  | Solo el catálogo, sin acceso a pacientes           |
| `pacient1@erehab.test` | PATIENT        | App         | Anna Puig · plan de prótesis de rodilla            |
| `pacient2@erehab.test` | PATIENT        | App         | Pau Vila · cuestionario final pendiente            |
| `pacient3@erehab.test` | PATIENT        | App         | Nil Soler, 14 años, vinculado a su tutora          |
| `tutor@erehab.test`    | GUARDIAN       | App         | Laura Soler, tutora de Nil                         |
| `pacient4@erehab.test` | PATIENT        | App         | Joan Mas · sin plan ni tele-consultas              |
| `pacient5@erehab.test` | PATIENT        | App         | Clara Vidal · plan de hombro (sin conexión)        |

El seed también carga el **catálogo de demostración**: 9 zonas, 16 tratamientos publicados (más uno en borrador y otro en revisión, que no se ven en la app) y 42 ejercicios genéricos con un vídeo de marcador de posición. Todo está marcado como _contenido de demostración pendiente de validación profesional_.

Y **planes de demostración** con fechas relativas al día del seed (volver a ejecutarlo los regenera):

- **Anna** (fisio1): prótesis de rodilla, fase 1 cada día a las 18:00 y fase 2 lunes, miércoles y viernes. Tiene sesiones hechas y perdidas, valoraciones, una alerta de **valoración baja abierta** y otra de duda resuelta, y la sesión de hoy pendiente.
- **Nil** (fisio2): esguince de tobillo cada día a las 17:30, con la sesión de hoy pendiente.
- **Pau** (fisio1): lumbalgia que terminó ayer, con el **cuestionario final pendiente** para que el fisioterapeuta decida.
- **Clara** (fisio4): tendinopatía del manguito de los rotadores cada día a las 19:00, con la sesión de hoy pendiente. Es la pareja que usa el test de Playwright sin conexión.

Y el **chat de demostración**: respuestas rápidas compartidas en catalán, castellano e inglés (la administración las edita en «Administración → Respuestas rápidas»), la conversación de Anna con Marta (con una tarjeta de ejercicio y una pregunta de hace unas 26 h sin responder: semáforo ámbar en el backoffice) y la de Nil con Jordi, que su tutora puede leer. El horario del chat (de lunes a viernes, de 8:00 a 20:00) lo cambia la administración en la página «Chat» del backoffice.

Y las **tele-consultas de demostración**: Anna tiene una **programada mañana a las 17:00** con Google Meet (enlace de ejemplo; «Unirse» se activa 10 minutos antes) y una hecha hace 12 días con notas; Pau tiene una **petición pendiente** que Marta puede confirmar en la página «Teleconsultas» del backoffice. Laia y Joan (sin datos) son la pareja que usa el test de Playwright de la tele-consulta.

### Sin conexión y notificaciones (Fase 6)

- **Sin conexión**: la app guarda en el dispositivo (IndexedDB) el plan, el calendario y las sesiones. Sin red, las sesiones y las valoraciones se guardan en una cola y se envían solas al recuperarla, sin duplicados. Una franja en la cabecera indica que no hay conexión y cuántos cambios faltan por enviar. Los vídeos del plan se pueden descargar desde Inicio («Hacer el plan sin conexión»).
  - Para probarlo en el navegador: DevTools → _Network_ → _Offline_.
  - Para recargar la app sin red hace falta el build de producción, que lleva el service worker: `pnpm --filter @e-rehab/mobile build` y servir `apps/mobile/dist/mobile/browser`.
- **Recordatorios**: la campanita del Calendario pide permiso y programa notificaciones locales de las sesiones y las tele-consultas. En el mismo Calendario se eligen la antelación, el sonido y el tono.
- **Push**: detrás de un adaptador (`PUSH_DRIVER=none | console | memory | fcm`). Con `console`, los avisos salen en el log de la API; con `fcm`, se envían por Firebase a Android e iOS (configuración en docs/DEPLOY.md).

### Perfil, configuración e idiomas (Fase 7)

- **Idioma**: la app está en catalán, castellano e inglés. Se cambia en Configuración y se aplica al instante, sin recargar. Sin elección previa, usa el idioma del dispositivo si es castellano o inglés, y si no, el catalán. Los correos y los avisos llegan en el idioma de la cuenta.
- **Perfil**: foto, datos de salud básicos (estatura, peso, deporte) y cambio de email confirmado desde la dirección nueva (en desarrollo, el enlace sale en el log de la API o en `/dev/mailbox`).
- **Mis derechos**:
  - descargar todos los datos en JSON o PDF;
  - revocar consentimientos;
  - pedir la oposición o la limitación (aviso al DPD);
  - suprimir la cuenta: se anonimiza al momento y se borran los ficheros.
- **Tutor** (`tutor@erehab.test`): en Configuración → «Mis menores» ve la actividad y las tele-consultas de Nil y acepta en su nombre los textos nuevos.

### Backoffice completo (Fase 8)

- **Idioma**: catalán, castellano o inglés con el selector de la barra (también en el login); se guarda en la cuenta.
- **Inicio**: la bandeja de trabajo con las conversaciones sin responder (semáforo del SLA), las alertas abiertas, las tele-consultas por confirmar y los cuestionarios finales pendientes de decisión. La administración ve además un resumen de las métricas. El editor de contenido entra directamente en el catálogo.
- **Ficha del paciente**: perfil, historial de lesiones, planes con adherencia y racha, tele-consultas y **valoraciones clínicas** (balance articular y muscular con Daniels, dolor, escalas, adherencia y saturación) con la comparativa de la inicial y la última. Anna tiene una inicial y una de seguimiento; Pau, una inicial y una final.
- **Plan**: se pueden editar las fases (duración, días, hora, paso automático) y la carga de cada ejercicio; solo cambian las sesiones futuras pendientes.
- **Métricas**: adherencia, valoración media, tiempo de primera respuesta del chat y % dentro del SLA, tele-consultas, alertas y escalados, por periodo.
- **Catálogo**: zonas, tratamientos y ejercicios con subida de vídeos y miniaturas y el flujo editorial (borrador → revisión → validado → publicado).
- **Administración** (solo `ADMIN`): usuarios (alta de profesionales con correo, rol, bloqueo, restablecer el TOTP), textos legales con vista previa y fecha de entrada en vigor, ajustes (enlaces de la app, patrocinadores del splash —hay uno de ejemplo oculto— y límites de los ficheros), auditoría, solicitudes de derechos y el cuestionario final.
- **Estudio**: modo estudio (desactivado en el seed) con asignación aleatoria reproducible a los grupos intervención y control, y **exportación seudonimizada** en CSV o JSON, sin nombres, emails, fechas de nacimiento ni texto libre.

Los profesionales activan el **segundo factor (TOTP)** la primera vez que entran: el backoffice muestra un QR para cualquier app autenticadora (Google Authenticator, Microsoft Authenticator, FreeOTP…) y 10 códigos de recuperación de un solo uso.

### Calidad y entrega (Fase 9)

- **Seguridad**: revocación inmediata de las sesiones (también en el chat), límites de peticiones, cifrado de los ficheros en S3, cabeceras de seguridad en el backoffice y análisis de dependencias y secretos en la CI ([docs/SECURITY.md](docs/SECURITY.md)).
- **Asignación**: la administración asigna el fisioterapeuta desde la ficha del paciente.
- **Analítica propia**: solo con el consentimiento de la persona, pantallas visitadas y frecuencia, sin datos de salud; agregados en Métricas.
- **Ayuda**: mini-tutoriales en Configuración → Ayuda.
- **Puesta en marcha de producción** (Fase 11): la CLI de la API crea el primer ADMIN, importa el contenido validado (catálogo con vídeos, textos legales, cuestionario y respuestas rápidas) y comprueba qué falta para abrir: `docker compose exec api node dist/cli/main.js help`. Los pasos están en [docs/DEPLOY.md](docs/DEPLOY.md).
- **Apps nativas**: proyectos Android e iOS en `apps/mobile` (Capacitor). Los datos sin conexión van cifrados con una clave del dispositivo (Fase 10, ADR-076). Se compilan con `ER_API_URL=https://… pnpm --filter @e-rehab/mobile build:native android|ios` y se abren con `cap:open:android|ios`. La guía completa (Android Studio, Xcode, firma, push y tiendas) está en [docs/DEPLOY.md](docs/DEPLOY.md).

### Todo en contenedores

```bash
docker compose --profile app up -d --build
```

Además de la infraestructura, levanta la API (http://localhost:3000) y el backoffice servido por nginx (http://localhost:8080), que reenvía `/api/*` a la API.

## Scripts

| Comando                             | Qué hace                                                                                                                                                                                                |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                          | Arranca `shared` (watch), API, app y backoffice                                                                                                                                                         |
| `pnpm build`                        | Compila los cuatro proyectos                                                                                                                                                                            |
| `pnpm lint` / `pnpm lint:fix`       | ESLint (TypeScript, Angular y plantillas, incluida la accesibilidad)                                                                                                                                    |
| `pnpm format` / `pnpm format:check` | Prettier                                                                                                                                                                                                |
| `pnpm typecheck`                    | `tsc --noEmit` en todos los proyectos                                                                                                                                                                   |
| `pnpm test` / `pnpm test:cov`       | Tests unitarios y e2e de la API con BD real (Vitest; en local, PostgreSQL embebido efímero)                                                                                                             |
| `pnpm e2e`                          | Tests end-to-end con Playwright (la primera vez: `pnpm --filter @e-rehab/e2e exec playwright install chromium`). Arranca su propia API con BD nueva y el seed: hay que parar antes la API de `pnpm dev` |
| `pnpm db:start` / `pnpm db:stop`    | PostgreSQL embebido de desarrollo (sin Docker)                                                                                                                                                          |
| `pnpm db:migrate`                   | Crea y aplica una migración nueva (`prisma migrate dev`)                                                                                                                                                |
| `pnpm db:seed` / `pnpm db:studio`   | Datos de demostración / Prisma Studio                                                                                                                                                                   |

## Estructura

```
apps/
  api/          NestJS (src/, prisma/, scripts/, test/, Dockerfile)
  mobile/       Ionic + Angular + Capacitor (android/, ios/, resources/)
  backoffice/   Angular + Material (Dockerfile + nginx/)
libs/shared/    @e-rehab/shared
e2e/            Playwright
docs/           DECISIONS.md, API, SECURITY, RGPD, DEPLOY, legal/
```

## Documentación

- [docs/DECISIONS.md](docs/DECISIONS.md) — decisiones de arquitectura (ADR).
- [docs/API.md](docs/API.md) — convenciones y rutas de la API (referencia completa en `/api/docs`).
- [docs/SECURITY.md](docs/SECURITY.md) — modelo de amenazas, controles y respuesta a incidentes.
- [docs/RGPD.md](docs/RGPD.md) — registro de actividades de tratamiento y derechos (borrador).
- [docs/DEPLOY.md](docs/DEPLOY.md) — despliegue, apps nativas (Xcode y Android Studio), tiendas y AppSalut.
- [docs/VALIDACION-CLINICA.md](docs/VALIDACION-CLINICA.md) — dosier para que el equipo de fisioterapia valide el contenido de demostración (generado desde el seed).
- [PROGRESS.md](PROGRESS.md) — avance por fases.
