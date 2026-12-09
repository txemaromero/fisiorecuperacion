# API de Fisiorecuperación

API REST + WebSocket (NestJS 12) para la app de paciente y el backoffice.

- **Referencia completa** (cada ruta con sus DTO, validaciones y respuestas): OpenAPI en **`/api/docs`**. Está activa por defecto fuera de producción (`API_DOCS_ENABLED`, ADR-067).
- **Fichero OpenAPI**: `pnpm --filter @e-rehab/api openapi` lo exporta a `apps/api/openapi.json` (no se versiona).
- **Tipos**: todos los de las peticiones y respuestas están en `@e-rehab/shared` (`libs/shared/src`), que comparten la API y las dos apps.

Este documento resume las convenciones y las rutas por área.

## Convenciones

### URL y versiones

- **Rutas sin prefijo global**: `/health`, `/auth/login`, `/bo/patients`…
- **Frontends web**: llaman por `/api`, que el proxy (dev-server o nginx) quita.
- **App nativa**: llama a la URL absoluta de la compilación (`ER_API_URL`, ADR-070).
- **Versiones**: no hay versión en la URL. Los cambios incompatibles se coordinan con `@e-rehab/shared`, porque las tres partes se despliegan juntas.

### Autenticación

| Pieza          | Detalle                                                                                                                                                                                                                                                                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Access token   | JWT HS256 de 15 min en `Authorization: Bearer …`. Todas las rutas lo exigen salvo las públicas (`@Public()`).                                                                                                                                                                                                                                     |
| Refresh token  | Opaco, rotatorio, con familia y detección de reutilización (ADR-016). **Web**: cookie `httpOnly`, `SameSite=Strict`, en `/api/auth`, y la petición necesita la cabecera anti-CSRF `X-Requested-With: e-rehab`. **Nativo**: con `X-Client: native` el token viaja en el cuerpo (`refreshToken`) y la app lo guarda en Keychain/Keystore (ADR-071). |
| Profesionales  | El login devuelve `{ kind: 'mfa', mfaToken }`: `/auth/totp/setup` + `/auth/totp/enable` (alta, con códigos de recuperación) o `/auth/totp/verify` (ADR-018).                                                                                                                                                                                      |
| Revocación     | Bloqueo, cambio de rol, restablecer el TOTP o supresión: los tokens emitidos antes dejan de valer al momento, en todas las instancias y en el socket (ADR-066).                                                                                                                                                                                   |
| Roles          | `PATIENT`, `GUARDIAN`, `PHYSIO`, `CONTENT_EDITOR`, `ADMIN` (`@Roles()`). Un fisioterapeuta solo ve a sus pacientes asignados: si no lo tiene asignado, la respuesta es 404 (ADR-021).                                                                                                                                                             |
| Consentimiento | Las rutas de datos de salud del paciente necesitan el consentimiento `HEALTH_DATA` vigente; si no, responden 403 `CONSENT_REQUIRED` (ADR-056).                                                                                                                                                                                                    |

### Errores

Todas las respuestas de error tienen el mismo formato (`ApiErrorBody`):

```json
{ "statusCode": 409, "code": "PLAN_CONFLICT", "message": "Ja hi ha un pla actiu…", "details": {} }
```

- **`code`**: estable (`ApiErrorCode` en `libs/shared/src/auth.ts`). Los clientes deciden qué mostrar con `apiErrorMessage(body, locale)`.
- **`message`**: concreto y en el idioma de la petición (`?locale=` o `Accept-Language`; si no, en catalán). Ver ADR-089.
- **`details`**: opcional, por ejemplo los campos no válidos (`{ fields: { email: ['isEmail'] } }`) o los segundos de bloqueo (`retryAfterSeconds`).

| Estado | Códigos habituales                                                                                                                                              |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `VALIDATION_FAILED` (DTO con `whitelist` y `forbidNonWhitelisted`; JSON mal formado)                                                                            |
| 401    | `INVALID_CREDENTIALS`, `SESSION_EXPIRED`, `INVALID_MFA_CODE`, `MFA_REQUIRED`                                                                                    |
| 403    | `FORBIDDEN`, `CONSENT_REQUIRED`, `ACCOUNT_BLOCKED`, `EMAIL_NOT_VERIFIED`, `GUARDIAN_REQUIRED`, `CSRF_HEADER_MISSING`, `CHAT_READ_ONLY`                          |
| 404    | `NOT_FOUND`: también cuando no se tiene acceso por relación, para no revelar que existe                                                                         |
| 409    | `CONFLICT`, `INVALID_TRANSITION`, `PLAN_CONFLICT`, `SESSION_NOT_AVAILABLE`, `SELF_VALIDATION`, `CONTENT_NOT_EDITABLE`, `CONTENT_INCOMPLETE`, `CONSENT_OUTDATED` |
| 413    | `PAYLOAD_TOO_LARGE` (por encima de `JSON_BODY_LIMIT`, 1 MB por defecto)                                                                                         |
| 422    | `MEDIA_REJECTED` (el tipo real del fichero no es el declarado)                                                                                                  |
| 423    | `ACCOUNT_LOCKED` (con `retryAfterSeconds`)                                                                                                                      |
| 429    | `RATE_LIMITED`                                                                                                                                                  |

### Límites de peticiones (ADR-067)

- **`global`**: `RATE_LIMIT_PER_MINUTE` por IP y ruta (600 por defecto).
- **`auth`**, el estricto: `AUTH_RATE_LIMIT_PER_MINUTE` (20 por defecto). Se aplica en `/auth/*`, `/guardian/invitations/*` y `/auth/email-change/confirm`; `refresh` y `logout` no cuentan.
- `/health` no tiene límite.

### Idioma

- **Respuestas**: `?locale=ca|es|en` o la cabecera `Accept-Language` deciden el idioma de las que tienen texto, como los textos legales y el catálogo (ADR-052).
- **Correos y push**: salen en el idioma de la cuenta (`PATCH /me` `{ locale }`).
- **Contenido traducible**: se guarda como `{ ca, es?, en? }` (ADR-024).

### Fechas

- **Instantes**: ISO 8601 en UTC (`2026-11-29T17:00:00.000Z`).
- **Días**: `AAAA-MM-DD` en hora local de **Europe/Madrid** (sesiones, calendario, métricas).

### Idempotencia y sin conexión

- **Ids del cliente**: los mensajes del chat, las operaciones de `/sync` y el feedback de las sesiones los llevan (UUID). Repetir una petición no duplica nada; `/sync` responde `DUPLICATE` (ADR-032, ADR-036 y ADR-046).
- **`GET /me/offline`**: devuelve el paquete sin conexión (plan activo, sesiones y catálogo del plan).

### Ficheros (ADR-027)

La subida tiene tres pasos:

1. `POST …/uploads` (o `…/attachments`) con `{ kind, mimeType, sizeBytes }` devuelve el destino: un POST prefirmado de S3 con `fields`, o un `PUT` al adaptador local.
2. El cliente sube el fichero directamente.
3. `POST …/:assetId/complete`: la API comprueba el tipo real por los primeros bytes y el tamaño.

Las lecturas son URLs firmadas de corta duración (`MEDIA_URL_TTL_SECONDS`) y admiten `Range`. En S3, los objetos se cifran con SSE (`S3_SSE`, ADR-068).

### Tiempo real (chat)

- **Conexión**: Socket.IO, namespace **`/chat`**, ruta `/socket.io` (en los frontends web, `/api/socket.io`). La autenticación va en el handshake: `auth: { token: '<access token>' }`. Cuando el token caduca o se revoca, la conexión se cierra y el cliente se vuelve a conectar con un token nuevo.
- **Envíos**: los mensajes se envían por REST. El socket solo empuja cambios.

| Evento                                     | Sentido            | Contenido                                                               |
| ------------------------------------------ | ------------------ | ----------------------------------------------------------------------- |
| `message:new`                              | servidor → cliente | Mensaje nuevo de una conversa abierta                                   |
| `message:status`                           | servidor → cliente | Entregado o leído                                                       |
| `typing`                                   | los dos            | Alguien está escribiendo                                                |
| `conversation:updated`                     | servidor → cliente | No leídos y último mensaje (lista)                                      |
| `conversation:join` / `conversation:leave` | cliente → servidor | Abrir o cerrar una conversación (con la misma regla de acceso que REST) |

## Rutas por área

En la tabla, «auth» quiere decir cualquier persona con sesión.

### Sistema y público

| Método y ruta                                                                                                                   | Acceso                           | Qué hace                                                  |
| ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | --------------------------------------------------------- |
| `GET /health`, `GET /health/ready`                                                                                              | público                          | Liveness, y readiness con la BD y el almacenamiento       |
| `GET /config`                                                                                                                   | público                          | Configuración de la app: enlaces, patrocinadores y Google |
| `GET /legal`, `GET /legal/:type/latest`                                                                                         | público                          | Textos legales vigentes                                   |
| `GET /catalog/zones`, `/catalog/zones/:slug/treatments`, `/catalog/treatments/:id`, `/catalog/exercises/:id`, `/catalog/search` | público                          | Catálogo publicado (`PUBLISHED`)                          |
| `GET /calendar/feed/:file`                                                                                                      | público (token de 256 bits)      | Suscripción ICS al calendario                             |
| `GET /dev/mailbox`                                                                                                              | solo con `MAIL_TRANSPORT=memory` | Buzón de los tests e2e                                    |

### Autenticación y tutor

`POST /auth/register`, `/auth/verify-email`, `/auth/verify-email/resend`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/password/forgot`, `/auth/password/reset`, `/auth/google`, `/auth/google/complete`, `/auth/totp/setup`, `/auth/totp/enable`, `/auth/totp/verify`, `/auth/email-change/confirm`; `GET /guardian/invitations/:token` y `POST /guardian/invitations/:token/accept`.

### Cuenta y derechos (`/me`)

| Ruta                                                                     | Qué hace                                                                          |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `GET` · `PATCH` · `DELETE /me`                                           | Perfil, cambios del perfil y supresión de la cuenta (con la contraseña)           |
| `POST` · `DELETE /me/email`                                              | Cambiar el email (confirmación por correo)                                        |
| `POST /me/photo`, `POST /me/photo/:assetId/complete`, `DELETE /me/photo` | Foto del perfil                                                                   |
| `GET` · `POST /me/consents`                                              | Estado y decisiones de los consentimientos                                        |
| `GET /me/export?format=json\|pdf`                                        | Exportación de todos los datos (art. 15 y 20)                                     |
| `GET` · `POST /me/rights-requests`                                       | Solicitudes de oposición, limitación y rectificación                              |
| `GET /me/history`                                                        | Historial de lesiones                                                             |
| `GET` · `PUT /me/preferences`                                            | Notificaciones (sonido y antelación)                                              |
| `PUT` · `DELETE /me/devices/:deviceId`                                   | Token push del dispositivo                                                        |
| `GET` · `POST` · `DELETE /me/calendar-feed`                              | Enlace de suscripción al calendario                                               |
| `POST /me/analytics`                                                     | Lote de la analítica propia (solo con el consentimiento `ANALYTICS`, ADR-073)     |
| `GET /me/wards`, `/me/wards/:id/…`                                       | Tutor: menores, consentimientos, resumen, tele-consultas, exportación y supresión |

### Plan del paciente

- `GET /me/summary`, `GET /me/offline`, `GET /plans/active`, `GET /plans/:id`
- `GET /sessions?from&to`, `GET /sessions/:id`
- `POST /sessions/:id/start`, `/complete` y `/feedback` (también `/feedback/attachments`)
- `GET /questionnaires/pending` y `POST /questionnaires/:id/responses`
- `GET /calendar/export.ics`
- `POST /sync`: la cola sin conexión (ADR-046).

### Chat y Tele Fisio (paciente y tutor)

- `GET /conversations/mine`, `/conversations/wards`, `/conversations/:id` y `/conversations/:id/messages`
- `POST /conversations/:id/messages`, `/read` y `/attachments`
- `GET` · `POST /teleconsultations` y `POST /teleconsultations/:id/cancel`

### Backoffice (`/bo`, profesionales con TOTP)

| Área                  | Rutas                                                                                                                                             | Roles                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Bandeja y métricas    | `GET /bo/inbox`, `GET /bo/metrics?from&to`                                                                                                        | PHYSIO, ADMIN                                           |
| Pacientes             | `GET /bo/patients`, `/bo/patients/:id` (`/history`, `/plans`, `/conversation`, `/teleconsultations`); `PUT /bo/patients/:id/physio` (solo ADMIN)  | PHYSIO, ADMIN                                           |
| Valoraciones clínicas | `GET` · `POST /bo/patients/:patientId/assessments`, `PUT` · `DELETE …/:id`, `GET …/compare`                                                       | PHYSIO, ADMIN                                           |
| Planes                | `POST /bo/plans`, `GET` · `PATCH /bo/plans/:id`, `PATCH /bo/plans/:id/phases/:phaseId`, `POST /bo/plans/:id/advance` y `/decision`                | PHYSIO, ADMIN                                           |
| Alertas               | `GET /bo/alerts`, `POST /bo/alerts/:id/resolve`                                                                                                   | PHYSIO, ADMIN                                           |
| Chat                  | `GET /bo/conversations`, respuestas rápidas `/bo/quick-replies` (`…/shared`: solo ADMIN), horario `/bo/settings/chat`                             | PHYSIO, ADMIN                                           |
| Tele-consultas        | `GET` · `POST /bo/teleconsultations`, `POST …/:id/schedule`, `/cancel` y `/outcome`                                                               | PHYSIO, ADMIN                                           |
| Catálogo (CMS)        | `/bo/catalog/zones`, `/treatments`, `/exercises` (CRUD), `POST /bo/catalog/:entity/:id/transition`, `GET …/history`, ficheros `/bo/media/uploads` | CONTENT_EDITOR, ADMIN (y PHYSIO para revisar y validar) |
| Administración        | `/bo/users` (alta, rol, bloqueo, TOTP), `/bo/settings/app`, `/bo/legal`, `/bo/audit`, `/bo/rights-requests`, `/bo/questionnaires`                 | ADMIN                                                   |
| Estudio               | `GET /bo/study`, `PUT /bo/study/settings`, `POST` · `DELETE /bo/study/participants`, `GET /bo/exports/study?format=csv\|json`                     | ADMIN                                                   |

## Puntos de extensión

- **`HealthRecordConnector`** (`apps/api/src/integrations/`, ADR-075): contrato para La Meva Salut, el CIP y HL7 FHIR R4.
  - **Operaciones**: buscar a la persona por el CIP, leer los `Condition` y publicar el `CarePlan` y las `Observation`.
  - **Inyección**: token `HEALTH_RECORD_CONNECTOR`. Hoy es `NoopHealthRecordConnector` (`enabled: false`).
  - **Requisitos**: una implementación tiene que auditar cada intercambio y pedir el consentimiento explícito.
- **`MeetingProvider`** (`apps/api/src/teleconsultations/meeting-provider.ts`, ADR-042): hoy solo valida los enlaces de Zoom y Meet. Crear la reunión con la API del proveedor sería otra implementación de `createLink()`.
- **`PushSender`** (`apps/api/src/push/`): `none`, `console`, `memory` y `fcm` (ADR-072).
- **`ObjectStorage`** (`apps/api/src/storage/`): `local` y `s3` (ADR-027).
