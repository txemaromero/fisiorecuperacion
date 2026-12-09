# Seguridad de Fisiorecuperación

Modelo de amenazas, controles implantados, datos en el dispositivo, riesgos residuales y respuesta a incidentes. La protección de datos (base jurídica, registro de tratamientos y derechos) está en [RGPD.md](RGPD.md); el despliegue seguro, en [DEPLOY.md](DEPLOY.md). Las decisiones de diseño, en [DECISIONS.md](DECISIONS.md) (ADR).

## Informar de una vulnerabilidad

No abras un issue público. Escribe al responsable de seguridad del despliegue (en la demo, el email del DPD, `LEGAL_DPO_EMAIL`) con:

- la descripción;
- los pasos para reproducirla;
- el impacto que crees que tiene.

Respondemos en 5 días laborables y te informamos de la corrección. No pruebes con datos reales de pacientes ni degrades el servicio.

## Componentes y fronteras de confianza

```text
 App de paciente (web / Capacitor iOS-Android) ──TLS──┐
 Backoffice (nginx, mismo origen /api) ───────TLS──┼──► API NestJS ──► PostgreSQL
                                                     │        │──► S3 (adjuntos, SSE)
                                                     │        │──► SMTP (correos sin datos de salud)
                                                     │        └──► FCM / APNs (avisos sin datos de salud)
 Navegador ──► S3 (subida prefirmada, URLs firmadas)─┘
 Zoom / Meet: solo un enlace que valida la API (MeetingProviders)
 GitHub Actions: CI (lint, tests, audit, gitleaks, contenedores, Android, iOS)
```

**Activos**:

- datos de salud (planes, sesiones, valoraciones, chat, tele-consultas, valoraciones clínicas y adjuntos);
- credenciales (hash de las contraseñas, secretos TOTP, refresh tokens);
- claves: `JWT_ACCESS_SECRET`, `DATA_ENCRYPTION_KEY`, credenciales de S3, SMTP y FCM;
- el registro de auditoría.

## Modelo de amenazas (STRIDE)

| Componente           | Amenaza                                                       | Mitigación                                                                                                                                                                                                                                  | ADR                     |
| -------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| Autenticación        | **S**uplantación por fuerza bruta o relleno de credenciales   | argon2id; bloqueo progresivo (5 fallos → 1, 2, 4… min, máximo 60); límite estricto por IP; registro sin enumerar emails; TOTP obligatorio para los profesionales                                                                            | 016, 017, 018, 020, 067 |
| Sesiones             | Robo o reutilización del refresh token                        | Refresh opaco rotatorio con familia y detección de reutilización; cookie `httpOnly` + `SameSite=Strict` + cabecera anti-CSRF; en nativo, en Keychain/Keystore; access JWT de 15 min                                                         | 016, 071                |
| Sesiones             | Cuenta bloqueada o con un rol nuevo que sigue usando el token | Revocación inmediata compartida entre instancias (`AccessRevocation`), también en el socket del chat                                                                                                                                        | 055, 062, 066           |
| Autorización         | **E**levación: un fisioterapeuta ve pacientes de otro         | `PatientAccessService` (404 si no está asignado) en todas las rutas del backoffice; tests e2e específicos                                                                                                                                   | 021                     |
| Autorización         | Un paciente usa rutas de profesional                          | `RolesGuard` global; el backoffice solo admite profesionales con TOTP                                                                                                                                                                       | 018                     |
| Datos de salud       | **I**nformación revelada en la BD o en las copias             | Cifrado de aplicación AES-256-GCM (TOTP, notas clínicas, mensajes, tele-consultas, derechos); SSE en S3                                                                                                                                     | 038, 041, 061, 068      |
| Datos de salud       | Revelada por los avisos o los correos                         | Push y correos genéricos, sin datos de salud                                                                                                                                                                                                | 049, 072                |
| Datos de salud       | Revelada en la exportación del estudio                        | Seudónimo HMAC con subclave HKDF, edad por franjas y días relativos; test sin identificadores                                                                                                                                               | 065                     |
| Ficheros             | Subida de contenido malicioso o enorme                        | Tipo real por los primeros bytes; tamaño limitado en la política de S3; límites configurables                                                                                                                                               | 027, 062                |
| Ficheros             | Acceso a los adjuntos de otra persona                         | Bucket privado; URLs firmadas de corta duración; claves no adivinables                                                                                                                                                                      | 027                     |
| API                  | **D**enegación de servicio                                    | Límite global y estricto por IP; límite de cuerpo; Socket.IO con mensajes de 64 KB                                                                                                                                                          | 067                     |
| API                  | Inyección y manipulación                                      | `ValidationPipe` con `whitelist` y `forbidNonWhitelisted`; Prisma con consultas parametrizadas; `class-validator` en cada DTO                                                                                                               | —                       |
| Backoffice           | XSS y clickjacking                                            | Angular escapa por defecto; Markdown con `marked` y el sanitizador de Angular; CSP sin scripts en línea; `frame-ancestors 'none'`; nosniff                                                                                                  | 069                     |
| Chat                 | Acceso a conversaciones ajenas                                | `ChatAccessService` en REST y en el socket (mismas reglas); tutor solo de lectura                                                                                                                                                           | 037                     |
| Tele-consulta        | Enlace de reunión malicioso                                   | Solo los proveedores admitidos (`meetingUrlMatches`, compartido entre la app y la API)                                                                                                                                                      | 042                     |
| Auditoría            | **R**epudio                                                   | `AuditLog` de solo inserción (trigger en la BD) en cada lectura y escritura de datos de salud                                                                                                                                               | 021                     |
| Contenido            | Manipulación del contenido clínico                            | Flujo editorial: lo valida un profesional distinto del autor e historial de solo inserción                                                                                                                                                  | 026                     |
| Dispositivo          | Pérdida del móvil con datos sin conexión                      | En nativo, AES-256-GCM con una clave del dispositivo en Keychain/Keystore que se destruye al cerrar sesión, y sin copias de seguridad en Android; se borran al cerrar sesión o si cambia el usuario. En la web, solo el cifrado del sistema | 045, 071, 076           |
| Cadena de suministro | Dependencias vulnerables o secretos en el repositorio         | `pnpm audit` y gitleaks en la CI y cada semana; `minimumReleaseAge`; scripts de instalación denegados por defecto                                                                                                                           | 069, 081                |
| Contenedores         | Escalada desde el contenedor                                  | API con el usuario `node`; nginx sin privilegios (101)                                                                                                                                                                                      | 069                     |

## Controles implantados

- **Transporte**:
  - TLS en todo (lo termina el proxy, `DEPLOY.md`);
  - HSTS en el backoffice;
  - `COOKIE_SECURE` en producción.
- **Cabeceras**:
  - **API**: helmet.
  - **Backoffice**: CSP (`default-src 'self'`; scripts solo del mismo origen; el origen de los ficheros con `MEDIA_ORIGIN`), `X-Frame-Options: DENY`, nosniff, Referrer-Policy, Permissions-Policy y COOP.
- **CORS**: lista blanca (`CORS_ORIGINS`) en la API, en Socket.IO y en el bucket.
- **Entorno validado** con zod al arrancar. En producción se rechazan los secretos por defecto y el correo `memory`.
- **Swagger**: no se publica en producción salvo con `API_DOCS_ENABLED`.
- **Jobs**: se ejecutan una sola vez aunque haya varias instancias (`JobRun`). La limpieza nocturna borra los ficheros que no usa nada: los del paciente a los 7 días (ADR-090).

## Datos en el dispositivo (app de paciente)

| Dónde                               | Qué                                                                                                                                                                | Cuándo se borra                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| IndexedDB `kv`, `responses`         | Paquete sin conexión: plan activo, sesiones, calendario, perfil (lectura) y respuestas de la API en caché. En nativo, cifrado (ADR-076)                            | Al cerrar sesión o si entra otra persona (`LocalDb`, ADR-045)       |
| IndexedDB `outbox`, `chat`          | Cola de sesiones, valoraciones y mensajes pendientes de enviar. En nativo, cifrada (ADR-076)                                                                       | Al sincronizar; al cerrar sesión                                    |
| IndexedDB `media`                   | Vídeos de los ejercicios descargados (contenido del catálogo, no datos de salud; sin cifrar)                                                                       | Desde la app (Descàrregues) o al cerrar sesión                      |
| IndexedDB `attachments`             | Fotos y vídeos de la valoración pendientes de subir. En nativo, cifrados (ADR-087)                                                                                 | Al subirlos, al quitarlos de la valoración o al cerrar sesión       |
| Keychain (iOS) / Keystore (Android) | Refresh token de la sesión nativa y clave de cifrado de IndexedDB (`er.localdb.key`), solo de este dispositivo                                                     | Al cerrar sesión; el token, también al revocarlo el servidor        |
| Caché nativa `exports/`             | Ficheros compartidos desde la app: exportación de los datos (JSON y PDF) y calendario `.ics`                                                                       | Al arrancar la app y al cerrar sesión (ADR-076)                     |
| Cookie `httpOnly` (web)             | Refresh token                                                                                                                                                      | Al cerrar sesión; caduca                                            |
| `localStorage`                      | Idioma (`er.locale`), id del dispositivo (`er.device.id`), onboarding hecho, lote pendiente de la analítica (`er.analytics.pending`, solo plantillas de pantallas) | El lote de la analítica, al enviarlo o al revocar el consentimiento |
| Notificaciones locales              | Recordatorios de las sesiones y las tele-consultas, con textos genéricos                                                                                           | Al cerrar sesión o al desactivarlas                                 |

En la web, el service worker guarda el código de la app y los ficheros estáticos, nunca respuestas de la API con datos de salud.

## Riesgos residuales y decisiones conscientes

- **Datos sin conexión**:
  - **En la web**, IndexedDB no tiene cifrado propio y depende del sistema: una clave en el mismo origen no protegería más.
  - **En nativo** se cifran (ADR-076), pero quedan sin cifrar los vídeos del catálogo y las claves de los registros (ids y rutas).
  - Con el dispositivo desbloqueado y comprometido, quien controle el proceso de la app puede usar la clave.
  - Si no se puede cifrar (falla el Keychain/Keystore o no hay WebCrypto), la app trabaja solo en memoria y pierde la cola si se cierra antes de sincronizar.
- **Varias instancias de la API** (ADR-085): el límite de peticiones por IP se cuenta en PostgreSQL, así que es el mismo con una instancia o con varias (también el estricto de la autenticación). La presencia y las salas del chat se comparten con el adaptador de Socket.IO, y la revocación también es compartida (ADR-066). Detrás de un balanceador y de nginx, `TRUST_PROXY=2`: si no, todas las peticiones parecerían de la misma IP.
- **CSP con `style-src 'unsafe-inline'`**: Angular y Material insertan estilos en tiempo de ejecución. Los scripts sí quedan restringidos.
- **Google Sign-In** no está disponible en la app nativa: Google no lo permite en WebViews.
- **CodeQL y dependency-review** requieren GitHub Advanced Security en un repositorio privado. Si el repositorio pasa a público o se contrata, se activan en la CI.
- **Push**: FCM y APNs son terceros fuera de la UE. Por eso los avisos no llevan datos de salud.

## Secretos y rotación de claves

- **Ubicación**: los secretos nunca van en el repositorio. `.env.example` solo tiene valores ficticios y gitleaks lo vigila. En producción van en el gestor de secretos del proveedor o en variables cifradas.
- **`JWT_ACCESS_SECRET`**:
  - **Rotación**: al cambiarlo, los access tokens dejan de valer (15 min) y las apps los renuevan con el refresh token, que es opaco y está en la BD.
  - **Uso**: también deriva la clave de las URLs locales de los ficheros.
- **`DATA_ENCRYPTION_KEY`**: los valores cifrados llevan un prefijo de versión (`v1`). Para rotarla hay que añadir la clave nueva, volver a cifrar (un script de migración) y retirar la antigua. **No se puede perder**: sin ella, los campos cifrados y los seudónimos del estudio no se recuperan. Guarda una copia fuera de línea.
- **Credenciales de S3, SMTP y FCM**: de mínimo privilegio. El usuario de S3 solo necesita acceso al bucket de la app, y la cuenta de servicio de FCM, el rol _Firebase Cloud Messaging API Admin_.

## Dependencias y CI

- `pnpm audit --prod --audit-level high` en cada push y **cada lunes**, aunque no haya cambios (workflow `Seguretat`, ADR-081). Si falla, GitHub avisa por correo. Las vulnerabilidades transitivas se corrigen con `overrides` documentados en `pnpm-workspace.yaml`.
- `minimumReleaseAge`: ninguna versión publicada hace menos del plazo mínimo, sin excepciones.
- Los scripts de instalación de los paquetes están denegados salvo los de `allowBuilds`.
- gitleaks revisa todo el historial (`.gitleaks.toml` lista los valores ficticios permitidos).
- compose-smoke comprueba que los contenedores no corren como root, que hay cabeceras de seguridad y que no hay Swagger en producción.

## Respuesta a incidentes

1. **Contener**:
   - bloquear las cuentas afectadas desde el backoffice, lo que revoca sus sesiones al momento;
   - rotar el secreto comprometido;
   - si hace falta, parar el servicio.
2. **Evaluar**: qué datos, de cuántas personas y desde cuándo. El registro de auditoría dice quién ha accedido a qué.
3. **Notificar**:
   - a la autoridad de control (APDCAT o AEPD) **en 72 horas** si hay riesgo para las personas (art. 33 RGPD);
   - a las personas afectadas sin dilación si el riesgo es alto (art. 34), con un lenguaje claro y lo que pueden hacer.
4. **Recuperar**: restaurar desde las copias de seguridad (`DEPLOY.md`), corregir y desplegar.
5. **Aprender**: registrar el incidente (también los que no se notifican, art. 33.5), añadir un test que lo cubra y actualizar este documento.
