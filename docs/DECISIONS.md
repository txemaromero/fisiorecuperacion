# Registro de decisiones (ADR)

Formato breve: contexto → decisión → consecuencias. Las decisiones se numeran en orden y no se borran: si una cambia, se añade otra que la sustituye.

---

## ADR-001 · Monorepo con pnpm workspaces (sin Nx)

- **Contexto**: la especificación pide pnpm workspaces, o Nx si se justifica.
- **Decisión**: pnpm workspaces con catálogo de versiones (`catalog:` en `pnpm-workspace.yaml`). Paquetes: `@e-rehab/api`, `@e-rehab/mobile`, `@e-rehab/backoffice`, `@e-rehab/shared` y `@e-rehab/e2e`. Cada app Angular mantiene su propio `angular.json`.
- **Consecuencias**: menos herramientas y menos configuración. No hay caché de tareas ni grafo de dependencias: los scripts raíz compilan `shared` primero de forma explícita.

## ADR-002 · TypeScript 6.0.x en todo el workspace

- **Contexto**: la versión `latest` de TypeScript es la 7.0, pero `@angular/compiler-cli` 22 exige `>=6.0 <6.1` y `typescript-eslint` exige `<6.1`.
- **Decisión**: fijar `typescript ~6.0.3` en el catálogo.
- **Consecuencias**: hay que revisarlo cuando Angular admita TS 7. TS 6 ya activa `strict` y `types: []` por defecto, por eso cada `tsconfig` declara sus `types`.

## ADR-003 · Vitest como único runner de tests unitarios

- **Contexto**: Angular 22 integra Vitest (`@angular/build:unit-test`) y NestJS suele usar Jest.
- **Decisión**: Vitest en todo el monorepo. En la API, con `unplugin-swc` para conservar la metadata de los decoradores (inyección de dependencias), y Supertest para los e2e de la API. Playwright para los e2e de navegador.
- **Consecuencias**: una sola sintaxis y una sola herramienta de cobertura (v8). Si SWC diera problemas con alguna funcionalidad de Nest, se volvería a Jest.

## ADR-004 · `libs/shared` en ESM compilado con `tsc`

- **Contexto**: la librería la consumen Angular (ESM) y la API (NestJS en CommonJS).
- **Decisión**: compilar a ESM con `.d.ts` en `dist/`. La API lo carga con `require(esm)`, disponible sin flag desde Node 22.12 (el proyecto exige Node 24; verificado con `node dist/main.js` y con la salida de `pnpm deploy`).
- **Consecuencias**: `shared` no puede usar _top-level await_. Hay que compilarlo antes que el resto (`pnpm dev` lo deja en modo watch).

## ADR-005 · docker-compose con perfiles

- **Contexto**: la Fase 0 pide `docker compose up` + `pnpm dev`, y el compose debe incluir la API y el backoffice.
- **Decisión**: por defecto solo se levanta la infraestructura (postgres, minio, mailpit). El perfil `app` añade `api` y `backoffice` (nginx en el puerto 8080).
- **Consecuencias**: no hay conflicto de puertos con `pnpm dev`. La CI valida los dos modos (job `compose-smoke`).

## ADR-006 · Rutas de la API sin prefijo y frontends en el mismo origen

- **Contexto**: el §11 define rutas sin prefijo (`/auth/...`) y Swagger en `/api/docs`.
- **Decisión**: la API no tiene prefijo global. Los frontends llaman a `/api/*`: en desarrollo, el proxy de `ng serve` (`proxy.conf.json`) lo reescribe hacia `http://localhost:3000/*`, y en Docker lo hace nginx. CORS queda restringido a una lista blanca (`CORS_ORIGINS`) para los clientes nativos.
- **Consecuencias**: el backoffice funciona sin CORS y podrá usar cookies `SameSite=Strict`. La app nativa (Capacitor) necesitará una URL absoluta en la Fase 9.

## ADR-007 · MinIO en local con la imagen comunitaria `pgsty/minio`

- **Contexto**: la especificación pide MinIO en local, pero las imágenes oficiales `minio/minio` y `minio/mc` ya no se publican en Docker Hub (404, noviembre de 2026).
- **Decisión**: usar `pgsty/minio`, una compilación comunitaria de MinIO mantenida por el proyecto Pigsty, fijada a `RELEASE.2026-08-04T00-00-00Z`. El bucket lo creará la API al arrancar (S3 `CreateBucket`, Fase 2), sin depender de `mc`.
- **Consecuencias**: solo afecta al desarrollo local: la API usa el SDK S3 genérico y en producción se usará cualquier S3 compatible. Alternativa si la imagen deja de mantenerse: RustFS (`rustfs/rustfs`, compatible con S3, Apache-2.0).

## ADR-008 · Ajuste de la paleta para cumplir WCAG AA

- **Contexto**: con texto blanco, el inicio del degradado de la marca (`#1E88E5`) da un contraste de 3,7:1, por debajo del 4,5:1 que exige la AA para texto normal.
- **Decisión**: el degradado pasa a ser `#1565C0 → #0D47A1` (5,7:1 y 8,6:1). El azul primario `#0B5ED7` se mantiene (5,8:1).
- **Consecuencias**: los botones translúcidos (blanco al 15–25 %) rebajan el contraste. Se revisarán en el sistema de diseño (Fase 2) con texto grande o semibold y una verificación con axe.

## ADR-009 · Ionic 9 standalone y zoneless

- **Contexto**: en Ionic 9 la entrada principal `@ionic/angular` es la standalone (la de NgModules pasa a `@ionic/angular/lazy` y queda obsoleta). Angular 22 es zoneless por defecto.
- **Decisión**: importar siempre de `@ionic/angular` y no cargar `zone.js`. La navegación por pestañas zoneless está verificada con Playwright.
- **Consecuencias**: hay que vigilar los componentes de Ionic que dependan de la detección de cambios automática. Si fallara alguno, se usaría `provideZoneChangeDetection` solo en la app móvil.

## ADR-010 · Política de cadena de suministro de pnpm

- **Contexto**: pnpm 12 bloquea los scripts de instalación y las versiones publicadas hace menos de 24 h (`minimumReleaseAge`).
- **Decisión**: no añadir excepciones a `minimumReleaseAge`; si una versión es demasiado reciente, se usa la anterior (p. ej., Ionic 9.0.11 en lugar de 9.0.12). Los scripts de instalación se deniegan explícitamente en `allowBuilds`, incluido `@scarf/scarf` (telemetría que llega a través de `swagger-ui-dist`).
- **Consecuencias**: puede haber un día de retraso respecto a la última versión. Ninguna dependencia envía telemetría al instalarse.

## ADR-011 · `/health` de liveness sin `@nestjs/terminus` (por ahora)

- **Contexto**: en la Fase 0 la API no tiene dependencias externas que comprobar.
- **Decisión**: `GET /health` es un controlador propio que devuelve `HealthResponse` (de `@e-rehab/shared`). En la Fase 1 se añadirá `GET /health/ready` con terminus (Prisma, S3, SMTP).
- **Consecuencias**: el healthcheck de Docker solo mide si el proceso está vivo hasta la Fase 1. **Actualización (Fase 1)**: `GET /health/ready` ya existe (terminus + ping a la BD); S3 y SMTP se añadirán cuando se usen.

## ADR-012 · Tipografía del sistema, sin Google Fonts

- **Contexto**: la especificación sugiere Montserrat o Nunito Sans. Cargarlas desde Google Fonts enviaría la IP del usuario a un tercero sin consentimiento (RGPD).
- **Decisión**: en la Fase 0, pila tipográfica del sistema. En la Fase 2 se autoalojará la tipografía de marca (paquete `@fontsource`), servida desde el propio dominio.
- **Consecuencias**: ninguna petición a terceros para cargar fuentes.

## ADR-013 · Docker solo en GitHub Actions

- **Contexto**: en la máquina de desarrollo no hay Docker ni WSL, y no se instalarán (decisión del usuario, 2026-11-18).
- **Decisión**: GitHub Actions es el único entorno con contenedores. El job `compose-smoke` valida `docker-compose.yml` y las imágenes; a partir de la Fase 1, un job de integración con PostgreSQL (y Mailpit/MinIO cuando hagan falta) como contenedores de servicio ejecutará las migraciones y los tests e2e de la API. En local se ejecuta todo lo que no necesita contenedores.
- **Consecuencias**: los criterios de aceptación que dependen de infraestructura se dan por buenos cuando la CI está en verde. El ciclo de feedback con la base de datos es más lento si solo se usa la CI; la alternativa local sin Docker se decide en el plan de la Fase 1. Cada push consume minutos de GitHub Actions (repositorio privado).

## ADR-014 · Prisma 7 con el driver adapter de `pg`

- **Contexto**: la Fase 1 necesita ORM y migraciones. En npm, la etiqueta `latest` de `prisma` apunta a una RC de la 8 (`8.0.0-rc.34`, noviembre de 2026), mientras que `@prisma/client` está en la 7.10.1. pnpm 12 deniega el `postinstall` de `@prisma/engines`, que es el que descarga el _schema engine_.
- **Decisión**: Prisma **7.10.1** (la última estable) con el generador `prisma-client` (salida CommonJS en `apps/api/src/generated/prisma`, fuera de git y regenerada en `build`, `dev`, `typecheck` y `test`) y `@prisma/adapter-pg`. La URL de la BD está en `apps/api/prisma.config.ts`, que carga el `.env` de la raíz. Los scripts de `prisma` y `@prisma/engines` se deniegan en `allowBuilds`: la CLI descarga el _schema engine_ la primera vez que se usa (comprobado con `prisma generate` y `prisma version`), y en la imagen Docker eso se hace en la etapa de build. El contenedor aplica `prisma migrate deploy` antes de arrancar. Los _triggers_ de solo inserción de `AuditLog` y `Consent` se añaden a mano en la migración (Prisma no los gestiona ni los detecta como deriva; comprobado).
- **Consecuencias**: no hay motor de consultas nativo (Prisma 7 usa el compilador WASM). Prisma 7 detecta los agentes de IA y bloquea `migrate reset` sin el consentimiento explícito del usuario; por eso los tests nunca hacen _reset_: siempre parten de una BD nueva.

## ADR-015 · PostgreSQL local sin Docker con `embedded-postgres`

- **Contexto**: no hay Docker en la máquina de desarrollo (ADR-013), pero la API y sus tests necesitan PostgreSQL.
- **Decisión**: `embedded-postgres` aporta los binarios oficiales de PostgreSQL 18.6 (con `citext`, `unaccent`, `pg_trgm` y `pgcrypto`). Solo se usa para crear el clúster (`initdb`); los servidores se arrancan y paran con `pg_ctl`, que los deja en segundo plano sin tuberías hacia Node (con tuberías, `spawnSync` se queda esperando para siempre). Hay tres clústeres en `.data/` (fuera de git): `postgres` para el desarrollo (`pnpm db:start` / `pnpm db:stop`, puerto 5432; `pnpm dev` lo arranca solo), `postgres-test` para los tests e2e de la API y `postgres-e2e` para Playwright, estos dos en puertos libres. En los de tests, las migraciones se aplican a una BD plantilla identificada por el hash de `prisma/migrations` y cada ejecución clona una copia nueva (de ~100 s a ~9 s por ejecución en Windows). En la CI no se usa: `TEST_DATABASE_URL` y `DATABASE_URL` apuntan a un contenedor de servicio `postgres:18-alpine`. Los scripts de instalación de los paquetes de binarios se deniegan: en Windows no hacen nada y en Linux `autoRehydrateSymlinks` crea los enlaces al inicializar.
- **Consecuencias**: el primer `pnpm test` tarda unos 20 s más (crear el clúster y la plantilla). Si el puerto 5432 ya está ocupado (p. ej., por docker compose), `db:start` usa ese servidor. Alternativa si fallara: `prisma dev` (PGlite).

## ADR-016 · Sesiones: access JWT corto y refresh opaco rotatorio

- **Contexto**: la especificación pide JWT con refresh rotatorio y revocable. Los frontends son SPA del mismo origen que la API (ADR-006) y, más adelante, una app nativa.
- **Decisión**: access token JWT HS256 de 15 min (solo en memoria del cliente) y refresh token **opaco** de 256 bits, guardado como hash SHA-256 con una **familia** por sesión. Cada refresh lo rota; si reaparece un token ya rotado fuera de un margen de 15 s, se revoca toda la familia y se audita (`auth.refresh_reuse`). El margen evita cerrar la sesión cuando dos pestañas refrescan a la vez. Duración: 30 días para pacientes y tutores, 12 h para profesionales. En web viaja en una cookie `httpOnly`, `SameSite=Strict`, con `Path=/api/auth` (la ruta que ve el navegador a través del proxy), y `/auth/refresh` y `/auth/logout` exigen la cabecera `X-Requested-With: e-rehab`. La app nativa (cabecera `X-Client: native`, Fase 9) lo recibe y lo envía en el cuerpo. El cambio de contraseña y el bloqueo de la cuenta cierran todas las sesiones.
- **Consecuencias**: un access token sigue siendo válido hasta 15 min después de bloquear una cuenta. Sin `passport`: un guard global (`JwtAuthGuard`) con `@Public()` para las excepciones y otro de roles (`@Roles()`). El límite por IP de `/auth/*` (`AUTH_RATE_LIMIT_PER_MINUTE`, 20/min) **no** se aplica a `/auth/refresh` ni a `/auth/logout`: exigen un token de 256 bits (no se pueden atacar por fuerza bruta) y cada carga de la app hace un refresh; con el límite, varias pestañas o una IP compartida se quedaban sin sesión (lo detectó Playwright). Dentro del margen de 15 s, el 401 lleva `details.retry: true` y solo entonces el cliente reintenta.

## ADR-017 · argon2id con `@node-rs/argon2`

- **Contexto**: la especificación pide argon2id. El paquete `argon2` compila o descarga binarios en un script de instalación, que pnpm 12 deniega (ADR-010).
- **Decisión**: `@node-rs/argon2`, que publica binarios precompilados por plataforma como dependencias opcionales. Parámetros mínimos de la OWASP: 19 MiB, 2 iteraciones, 1 hilo. Si el usuario no existe se verifica contra un hash ficticio para igualar el tiempo de respuesta.
- **Consecuencias**: ~50 ms por hash. Sin scripts de instalación.

## ADR-019 · Correo detrás de un adaptador y buzón de desarrollo

- **Contexto**: en local no hay Mailpit (ADR-013) y los tests necesitan leer los enlaces de los correos.
- **Decisión**: clase abstracta `Mailer` con tres implementaciones según `MAIL_TRANSPORT`: `smtp` (Mailpit en compose, servidor real en producción), `console` (por defecto en desarrollo: el correo sale en el log de la API) y `memory` (tests y Playwright). Solo con `memory` y fuera de producción se registra `GET /dev/mailbox?to=` (`ConditionalModule`); la validación del entorno rechaza `memory` en producción. Si el envío falla, la operación no se deshace y el usuario puede pedir que se reenvíe.
- **Consecuencias**: los textos de los correos están en catalán y en código (`mail-templates.ts`) hasta la i18n de la Fase 7.

## ADR-020 · Registro sin enumeración y flujo de tutor iniciado por el menor

- **Contexto**: saber que alguien usa una app de fisioterapia ya es información sensible. RF-LEG-2 pide que la cuenta de un menor de 16 años esté vinculada a un tutor verificado que acepte los consentimientos en su nombre.
- **Decisión**: `POST /auth/register`, `/auth/verify-email/resend` y `/auth/password/forgot` responden siempre 202; si el email ya tiene cuenta, se avisa por correo a su titular. No se puede iniciar sesión sin verificar el email. Si la fecha de nacimiento da menos de 16 años, el registro pide el email del tutor (distinto del del menor), crea la cuenta en `PENDING_GUARDIAN` sin consentimientos y envía al tutor una invitación de 7 días. Desde el enlace, el tutor crea una cuenta `GUARDIAN` (la posesión del enlace verifica su email) o, si ya tiene cuenta, inicia sesión con ella; acepta los cuatro consentimientos obligatorios en nombre del menor (quedan con `grantedById` = tutor) y la cuenta del menor se activa. Hasta entonces, el login del menor responde 403 `GUARDIAN_REQUIRED`. Los consentimientos del menor no los puede cambiar el propio menor.
- **Consecuencias**: la reaceptación de una versión nueva de un texto para un menor la tendrá que hacer el tutor (pantalla pendiente, Fase 7). Un profesional no puede ser tutor.

## ADR-018 · TOTP obligatorio para los profesionales con `otpauth`

- **Contexto**: la especificación exige TOTP para PHYSIO, CONTENT_EDITOR y ADMIN.
- **Decisión**: el login con contraseña de un profesional no abre sesión: devuelve un `mfaToken` (JWT de 5 min que no sirve como access token). Con él se da de alta el TOTP (`/auth/totp/setup` devuelve el secreto, la URI `otpauth://` y un QR generado en el servidor; `/auth/totp/enable` lo activa con un primer código y devuelve 10 códigos de recuperación de un solo uso) o se verifica (`/auth/totp/verify`, con el código o un código de recuperación). RFC 6238 con SHA-1, 6 dígitos y 30 s (compatible con cualquier app autenticadora), ventana de ±1 paso y rechazo de los códigos de un paso ya usado (`afterCounter`). El secreto se guarda cifrado con AES-256-GCM (`DataCipher`, clave `DATA_ENCRYPTION_KEY`) y los códigos de recuperación como hash. Los códigos incorrectos cuentan para el bloqueo progresivo. Librería `otpauth` (sin dependencias, mantenida).
- **Consecuencias**: el seed crea los profesionales sin TOTP: lo dan de alta en el primer login. Restablecer el TOTP de un profesional que pierde el móvil y los códigos será una acción de administración (Fase 8).

## ADR-021 · Autorización por relación con `PhysioAssignment`

- **Contexto**: un fisioterapeuta solo puede ver a sus pacientes asignados (salvo ADMIN), y cada acceso a datos de salud se audita.
- **Decisión**: tabla `PhysioAssignment` con historial (`endedAt`); un paciente tiene como mucho una asignación activa. `PatientAccessService` centraliza el filtro (`visiblePatients`) y la comprobación (`assertCanAccess`), que responde **404** para un paciente ajeno (no revela si existe). Cada lectura de la ficha registra `patient.read` en `AuditLog` con el actor, su rol, el paciente y la IP; la lista registra `patient.list`. `AuditLog` y `Consent` son de solo inserción (trigger en PostgreSQL).
- **Consecuencias**: las fases siguientes (planes, chat, valoraciones) deben pasar por `PatientAccessService`. CONTENT_EDITOR no ve pacientes.

## ADR-022 · Google Sign-In verificado en el backend

- **Contexto**: la especificación pide registro e inicio de sesión con Google verificando el ID token en el backend.
- **Decisión**: `POST /auth/google` verifica el ID token con `google-auth-library` contra las audiencias de `GOOGLE_CLIENT_IDS` y exige `email_verified`. Si hay una cuenta con ese `sub` o con ese email, entra (y, si era manual, se vincula y se da el email por verificado); los profesionales pasan igualmente por el TOTP. Si no hay cuenta, devuelve un `signupToken` de 15 min y el cliente completa fecha de nacimiento, consentimientos y, si es menor, el email del tutor (`/auth/google/complete`); el token solo se consume cuando la cuenta se ha creado. El verificador es un adaptador (`GoogleVerifier`) que los tests sustituyen. Sin `GOOGLE_CLIENT_IDS`, los endpoints responden 404 `GOOGLE_DISABLED` y los frontends no muestran el botón. En la web, el script de Google Identity Services solo se carga al pulsar el botón.
- **Consecuencias**: hace falta un client ID de OAuth de Google para probarlo de verdad; en la app nativa se usará un plugin de Capacitor (Fase 9).

## ADR-023 · Presupuesto del bundle inicial de la app de paciente

- **Contexto**: con las pantallas de la Fase 1, el bundle inicial de la app pasa de 600 kB (límite de aviso de la Fase 0) a 817 kB sin comprimir. La causa es estructural: esbuild divide el código por módulos y `@ionic/angular` se publica como un único módulo FESM, de modo que todos los componentes de Ionic que usa cualquier pantalla diferida acaban en el trozo compartido que carga `main`.
- **Decisión**: subir el presupuesto `initial` a 1 MB (aviso) y 1,5 MB (error). Comprimido son ~185 kB, compatible con el objetivo de arrancar en menos de 3 s.
- **Consecuencias**: hay que revisarlo cuando crezca el número de componentes de Ionic; si se acerca al límite, se medirá el arranque en un dispositivo medio (Fase 9) antes de subirlo otra vez.

## ADR-024 · Textos traducibles en columnas JSON

- **Contexto**: el catálogo necesita textos en ca/es/en (RF-BO-6) y la i18n completa llega en la Fase 7.
- **Decisión**: los textos traducibles (nombres, patologías, descripciones, precauciones) son columnas `Json` `{ ca, es?, en? }`, con el catalán obligatorio. La API pública devuelve el texto ya resuelto para `?locale=` (con alternativa en catalán); la de gestión devuelve el objeto completo. El seed solo trae catalán.
- **Consecuencias**: sin tablas de traducción ni joins; validar la forma en los DTO (`I18nShortTextDto`, `I18nLongTextDto`). Si un día hiciera falta buscar por idioma, ya está todo en `searchText`.

## ADR-025 · Búsqueda tolerante a acentos con `searchText` y `pg_trgm`

- **Contexto**: RF-04 pide buscar por palabra clave en zonas, tratamientos y ejercicios sin depender de los acentos.
- **Decisión**: cada entidad guarda `searchText`, generado en la aplicación con `normalizeForSearch` (de `@e-rehab/shared`): minúsculas, sin diacríticos, la ela geminada unificada (`col·lateral` = `col.lateral` = `collateral`), todos los idiomas y las etiquetas; los tratamientos incluyen también el nombre de su zona. La consulta normaliza el término (mínimo 2 caracteres) y usa `LIKE`, con índices GIN `gin_trgm_ops` declarados en el esquema de Prisma; la extensión `pg_trgm` (de confianza: la crea el propietario de la BD) se crea en la migración. No hace falta `unaccent`.
- **Consecuencias**: hay que recalcular `searchText` al editar (lo hace `CatalogAdminService`, incluido al renombrar una zona). Sin ranking por relevancia, de momento.

## ADR-026 · Flujo editorial de cocreación

- **Contexto**: RF-BO-6 pide `DRAFT → IN_REVIEW → VALIDATED → PUBLISHED → ARCHIVED` y que publicar exija la validación de un profesional distinto del autor (proceso cocreativo, memoria 3.2).
- **Decisión**: el flujo se aplica a tratamientos y ejercicios, con las transiciones de `EDITORIAL_TRANSITIONS` (`@e-rehab/shared`) más `IN_REVIEW → DRAFT` (pedir cambios), `VALIDATED/PUBLISHED → DRAFT` (retirar para editar; borra la validación) y `ARCHIVED → DRAFT`. Solo se edita en `DRAFT`. Crean, editan y publican CONTENT_EDITOR y ADMIN; revisan (validar o pedir cambios) PHYSIO, CONTENT_EDITOR y ADMIN, pero nunca el autor; publicar exige que lo haya validado alguien distinto del autor y, en un tratamiento, que tenga algún ejercicio publicado. Cada transición queda en `EditorialEvent` (solo inserción, trigger) y en la auditoría. Las zonas son estructura (sin flujo) y solo se ven si tienen algún tratamiento visible. La política es una función pura (`assertTransition`) con tests unitarios.
- **Consecuencias**: no hay versiones simultáneas de un contenido (retirar un tratamiento para editarlo lo oculta mientras tanto); si hiciera falta, se añadirían revisiones en la Fase 8 junto con la interfaz del CMS.

## ADR-027 · Almacenamiento de ficheros detrás de un adaptador

- **Contexto**: vídeos e imágenes del catálogo en S3/MinIO con URLs firmadas, pero sin Docker en local no hay MinIO (ADR-013).
- **Decisión**: clase abstracta `ObjectStorage` con dos implementaciones según `STORAGE_DRIVER`: `s3` (SDK de AWS; MinIO en compose y CI, cualquier S3 en producción; la API crea el bucket si no existe, como pedía ADR-007) y `local` (disco en `.data/storage`, por defecto en desarrollo y en los tests). Subida en tres pasos (`/bo/media/uploads` → subida directa → `/bo/media/:id/complete`): con S3, POST prefirmado con `content-length-range` y `Content-Type` fijados por la política; con `local`, PUT a la API con un token HMAC que limita la mida en streaming. Al confirmar, la API comprueba el **tipo real por los primeros bytes** (MP4, WebM, JPEG, PNG, WebP; nunca SVG) y el tamaño; si no cuadra, borra el objeto y lo marca `REJECTED`. Las lecturas son URLs firmadas de 1 h (prefirmadas de S3 o HMAC de la API, con la clave en base64url) que admiten `Range` para el streaming progresivo. `/health/ready` comprueba el almacenamiento. El test del adaptador S3 se ejecuta en la CI contra MinIO.
- **Consecuencias**: con `local`, los ficheros pasan por la API (suficiente para desarrollo). El cifrado en reposo (SSE) de los adjuntos de pacientes se configurará con ellos (Fase 4). Dos problemas detectados por los tests: el módulo `send` de Express rechaza rutas con segmentos que empiezan por punto (`.data`), por eso se sirve relativo a la raíz; y la clave viaja en base64url para que ningún proxy la decodifique. Los ficheros que no llegan a enlazarse se borran cada noche desde la Fase 18 (ADR-090).

## ADR-028 · Sistema de diseño de la app de paciente

- **Contexto**: la especificación pide un pequeño sistema de diseño (`ErButton`, `ErScreenHeader`, `ErBodyMap`, `ErVideoPlayer`…) y ADR-008/ADR-012 dejaron pendientes el contraste de los botones translúcidos y la tipografía de marca.
- **Decisión**: componentes en `apps/mobile/src/app/ui/` (no en `libs/`, porque solo los usa la app): `ErScreenHeader`, `ErButton` (directiva sobre `ion-button`, para conservar su semántica), `ErLogo` (curva en S con bolas de tamaño creciente, SVG generado por código), splash de RF-01, `ErBodyMap` y `ErVideoPlayer`. Los botones translúcidos (blanco al 18 %) usan texto de 19,2 px en negrita: es «texto grande» y el contraste sobre el degradado supera el 3:1 del AA; el estado seleccionado es opaco. Tipografía Nunito Sans autoalojada con `@fontsource-variable/nunito-sans`. El mapa corporal es un dibujo propio estilizado (vistas anterior y posterior) con una parada de tabulación por zona. axe se ejecuta ya en las pantallas del catálogo y encontró dos problemas que se han corregido: el nombre del campo de búsqueda de Ionic («search text») y un `aria-controls` que Ionic trasladaba al botón del shadow DOM.
- **Consecuencias**: los componentes de Ionic que se usan en cualquier pantalla van al bundle inicial (ADR-023). El mapa se puede redibujar más adelante sin cambiar los identificadores de las regiones.

## ADR-029 · Medios de demostración propios

- **Contexto**: el seed necesita vídeo o miniatura de marcador de posición sin descargar contenido de terceros y en la máquina no hay `ffmpeg`.
- **Decisión**: las miniaturas se generan en el cliente (número del ejercicio). Un único vídeo de marcador de posición (`apps/api/prisma/seed-assets/demo-exercise.webm`, 54 kB, VP8, 4 s, degradado azul con «Contingut de demostració» y una bola que sube y baja) se generó una vez con el `MediaRecorder` de Chromium (Playwright) y el seed lo sube a través del adaptador de almacenamiento. Todo el texto del catálogo es genérico y lleva la marca de contenido de demostración pendiente de validación profesional.
- **Consecuencias**: el WebM no se reproduce en Safari anterior a iOS 17.4. Se avisa en el CMS, en `check` y en la app (ADR-083).

## ADR-030 · Planes con fases y generación de sesiones

- **Contexto**: el fisioterapeuta asigna un plan con varias fases (p. ej., Pròtesi de genoll Fase 1 → Fase 2) y el calendario del paciente tiene que reflejarlo en su hora local, también en los cambios de horario (RF-BO-2, RF-10).
- **Decisión**: un plan es una lista ordenada de fases; cada fase es un tratamiento publicado del catálogo con duración en días, días de la semana (ISO), hora sugerida, máximo de sesiones opcional y paso de fase automático opcional («al hacer N sesiones»). Las sesiones (`ScheduledSession`) se generan en hora local **Europe/Madrid** con `date-fns` + `@date-fns/tz` y se guardan en UTC; las fechas del plan y de las fases son columnas `date`. Todo cambio (editar una fase, pausar, reanudar, pasar de fase) llama a `reschedule`, que recalcula las fechas de las fases y **solo borra y regenera las sesiones futuras pendientes**: lo hecho, perdido o descartado no se toca. Al pasar de fase, las pendientes de la fase actual pasan a `SKIPPED` y la siguiente empieza al día siguiente. Un solo plan activo o pausado por tratamiento y paciente (409 `PLAN_CONFLICT`). La carga de cada ejercicio se puede ajustar por paciente (`PlanExerciseOverride`, se fusiona con la carga por defecto).
- **Consecuencias**: la app y el servidor comparten la definición de «día» (fecha local de Madrid); los tests cubren marzo y octubre. Un paciente de otra zona horaria vería las horas de Madrid (se revisará con la i18n de la Fase 7 si hace falta).

## ADR-031 · Tareas programadas con reloj inyectable

- **Contexto**: hay que marcar las sesiones perdidas, avisar tras tres seguidas y pedir el cuestionario final al llegar al final del plan, sin depender de que el paciente abra la app.
- **Decisión**: `@nestjs/schedule` ejecuta cada día a las 00:15 (Europe/Madrid) la tarea `plans-nightly`. Cada paso es una función que recibe el instante actual (`Clock` inyectable), de modo que los tests la ejecutan con un reloj simulado. Para que con varias instancias de la API solo se ejecute una vez, se inserta antes una fila en `JobRun` con clave única (`nombre`, `día local`); si ya existe, no se hace nada, y si la tarea falla, se borra la fila para poder reintentarla. Las sesiones pendientes de días anteriores pasan a `MISSED`; cuando la racha de perdidas seguidas llega a 3 con las de esa noche se crea **una** alerta `MISSED_SESSIONS` y se envía un correo amable al paciente; los planes activos cuya fecha final ya ha pasado piden el cuestionario final. `JOBS_ENABLED=false` las desactiva (tests).
- **Consecuencias**: se ha preferido la tabla a un _advisory lock_ porque además deja constancia de cada ejecución. Las tareas del chat (SLA, Fase 4) seguirán el mismo patrón.

## ADR-032 · Feedback idempotente y alertas para el fisioterapeuta

- **Contexto**: la valoración tras la sesión (RF-08) tiene que llegar al fisioterapeuta cuando algo va mal y, en la Fase 6, podrá enviarse desde una cola sin conexión.
- **Decisión**: el feedback lleva un **id generado en el cliente**: reenviarlo con el mismo id devuelve el resultado anterior sin duplicar nada; otro id para la misma sesión es un 409. Regla de escalado compartida en `@e-rehab/shared` (`alertTypeForFeedback`): valoración ≤ 4 → `LOW_RATING`; si no, «dubte o problema» → `DOUBT` (una sola alerta por feedback, con la valoración, el comentario, el tratamiento y la fecha). La alerta se asigna al fisioterapeuta asignado en ese momento, pero se ve con la misma regla que el resto de datos del paciente (`PatientAccessService`): quien lo tiene asignado ahora, o la administración. Se resuelve registrando la acción (xat, llamada, visita virtual, derivación presencial o ninguna) y una nota; listar y resolver queda auditado.
- **Consecuencias**: el botón «Observacions» (abrir el chat con el contexto) llega en la Fase 4 y los adjuntos en la Fase 5.

## ADR-033 · Calendario externo con ICS

- **Contexto**: RF-10 pide sincronizar las sesiones con el calendario del móvil.
- **Decisión**: iCalendar (RFC 5545) generado a mano: horas en UTC (sin `VTIMEZONE`), `UID` estable por sesión, líneas plegadas a 75 octetos sin partir caracteres UTF-8, texto escapado y `STATUS:CANCELLED` para las descartadas. Dos vías: **descargar** `GET /calendar/export.ics` (con sesión) y **suscribirse** a `GET /calendar/feed/{token}.ics`, con un token aleatorio de 256 bits del que solo se guarda el hash; crear uno nuevo revoca el anterior y se puede desactivar. Se valida con el parser `ical.js` en los tests de la API y en Playwright. El plugin nativo de calendario de Capacitor se descarta por ahora: el ICS funciona en iOS, Android y escritorio sin permisos extra.
- **Consecuencias**: en la app nativa, la descarga del `.ics` necesitará compartir el fichero (Fase 9); la suscripción ya funciona porque es una URL. La URL pública del feed sale de `API_PUBLIC_URL`.

## ADR-034 · Cuestionarios como plantillas versionadas

- **Contexto**: RF-15 pide un cuestionario final configurable (escala, sí/no, texto, opción única) y la decisión del fisioterapeuta con las respuestas.
- **Decisión**: `Questionnaire` (tipo, versión, título y preguntas en JSON traducible) y `QuestionnaireResponse` (respuestas por id de pregunta, ligadas al plan). Las respuestas se validan contra la plantilla con la misma función en la API y en la app (`validateAnswers`, `@e-rehab/shared`). El seed carga la plantilla final v1 (dolor, afectación en la vida diaria, mejora percibida, satisfacción, visitas presenciales, otras fuentes de información y qué mejoraría de la app). El plan no se cierra hasta que el fisioterapeuta decide: finalizado, continuar (se volverá a preguntar al llegar otra vez al final) o cambiar.
- **Consecuencias**: el constructor de plantillas del backoffice es de la Fase 8; las respuestas guardan el id de la plantilla, así que cambiar las preguntas crea una versión nueva sin romper las anteriores.

## ADR-035 · Backoffice mínimo de planes en la Fase 3

- **Contexto**: sin backoffice no se puede cerrar el ciclo pedido (asignar plan → sesión → feedback → alerta → decisión), pero la versión completa es de la Fase 8.
- **Decisión**: en esta fase, la ficha del paciente muestra sus planes con la fase actual y la adherencia; un formulario «Nou pla» (fases con tratamientos publicados, fecha de inicio, duración, días, hora y paso de fase automático); la página del plan con progreso, gráfica de valoraciones (columnas, una sola serie, con el umbral de alerta y la tabla de feedback como alternativa accesible), feedback, respuestas del cuestionario final y botones de decisión, pausa y paso de fase; y la página «Alertes» de mis pacientes para resolverlas. Todo pasa por las mismas comprobaciones de acceso y auditoría.
- **Consecuencias**: el ajuste de carga por ejercicio y la edición detallada de fases ya están en la API pero sin interfaz hasta la Fase 8. Al pasar axe por primera vez por el backoffice se corrigió el contraste de la barra superior.

## ADR-036 · Chat en tiempo real con Socket.IO

- **Contexto**: RF-09 pide mensajes en tiempo real, estados enviado/entregado/leído, contador de no leídos y una cola cuando no hay conexión.
- **Decisión**: `@nestjs/websockets` + Socket.IO en el namespace `/chat` (ruta `/socket.io`; los clientes llegan por `/api/socket.io` a través del proxy, y nginx ya reenviaba `Upgrade`). Los mensajes **se envían por REST** con un id generado en el cliente: reenviarlo no lo duplica y el mismo id de otro remitente es un 409. El socket solo **empuja**: `message:new`, `message:status`, `typing` y `conversation:updated`. Autenticación en el _handshake_ con el access token; cuando caduca, el servidor desconecta y el cliente se reconecta tras renovarlo. Salas `user:<id>`, `staff:admins` y `conversation:<id>` (unirse a una conversación pasa por el mismo control de acceso que la API REST). «Entregado» = el destinatario está conectado o abre la conversación; «leído» = la abre. Los guards globales HTTP no actúan en el contexto WebSocket.
- **Consecuencias**: con una sola instancia de la API bastaba la memoria; para varias, el adaptador de Socket.IO para PostgreSQL llegó en la Fase 15 (ADR-085). La cola sin conexión de la app vive en memoria mientras está abierta; la persistente llega con la Fase 6. Si dos peticiones crean a la vez la conversación de un paciente, la segunda lee la de la primera (lo detectó Playwright: el socket y la pantalla la pedían a la vez).

## ADR-037 · Quién ve una conversación

- **Contexto**: el chat es 1:1 entre el paciente y «su fisioterapeuta asignado (o el equipo e-Rehab)», y el tutor de un menor tiene que poder ver la actividad y el chat (RF-LEG-2).
- **Decisión**: una conversación por paciente, que se conserva aunque cambie el fisioterapeuta. La ven el paciente, su **tutor en solo lectura** (no escribe ni adjunta: 403 `CHAT_READ_ONLY`), el fisioterapeuta asignado ahora y la administración, que atiende como «equip e-Rehab» a quien no tiene fisioterapeuta. Para los profesionales se aplica `PatientAccessService` (404 si no tienen acceso) y se auditan las lecturas y los envíos (`chat.list`, `chat.read`, `chat.send`).
- **Consecuencias**: un solo `readAt` por mensaje: si la administración lee una conversación, también cuenta como leída para el fisioterapeuta.

## ADR-038 · Mensajes cifrados en la base de datos

- **Contexto**: los mensajes del chat son datos de salud (cifrado a nivel de aplicación de los campos que lo justifiquen).
- **Decisión**: el texto de cada mensaje (también el de la respuesta automática) se guarda cifrado con el `DataCipher` existente (AES-256-GCM, `DATA_ENCRYPTION_KEY`). Los metadatos (tipo, fechas, estados) quedan en claro para poder consultarlos.
- **Consecuencias**: no hay búsqueda por texto en los mensajes; rotar la clave obliga a volver a cifrar (el prefijo de versión `v1` lo prevé).

## ADR-039 · Horario de atención, respuesta automática y SLA

- **Contexto**: la especificación pide un horario de 8:00 a 20:00 de lunes a viernes (configurable), respuesta automática fuera de horario y SLA de 48 h con un job que avisa.
- **Decisión**: los ajustes viven en `AppSetting` (clave `chat`: días ISO, apertura, cierre —`24:00` es medianoche— y horas de SLA) con los valores de la especificación por defecto; los cambia la administración (`PUT /bo/settings/chat`, tarjeta «Horari del xat»; la pantalla completa de ajustes es de la Fase 8). Las horas son de Europe/Madrid, también en los cambios de hora. Fuera de horario, el primer mensaje del paciente **en cada periodo cerrado** recibe una respuesta automática con el horario, el tiempo máximo de respuesta y el 112; no cuenta como respuesta. `Conversation.waitingSince` guarda el primer mensaje del paciente sin respuesta de un profesional. Un job cada 15 minutos (`Clock` + `JobRunner`, como ADR-031) crea una alerta `SLA_BREACH` por cada espera que supera el SLA y envía un correo al fisioterapeuta (o a la administración si no tiene); cuando responde un profesional, la alerta se resuelve sola (acción `CHAT`). El SLA se cuenta en horas de reloj.
- **Consecuencias**: el semáforo del backoffice usa la misma regla (verde < mitad del SLA, ámbar < SLA, rojo ≥ SLA). El horario se prueba con reloj simulado en la API y cambiándolo desde el backoffice en Playwright.

## ADR-040 · Adjuntos y tarjetas del chat

- **Contexto**: RF-09 pide fotos y vídeos y que el profesional pueda enviar ejercicios del catálogo, tests o enlaces como tarjetas.
- **Decisión**: los adjuntos siguen los tres pasos de ADR-027 con un ámbito `CHAT` en `MediaAsset` (carpeta `chat/<conversación>`), comprobación del tipo real y límites propios (`CHAT_MAX_IMAGE_MB`, `CHAT_MAX_VIDEO_MB`). Solo puede adjuntar el fichero quien lo subió a esa conversación, y las URLs firmadas solo se dan a quien puede leerla. El equipo envía tarjetas de **ejercicio publicado** (abren `/exercici/:id` con el reproductor de la Fase 2) y de **enlace https** (se abre fuera de la app); los «tests» se envían como enlace hasta las valoraciones de la Fase 8. «Observacions» (RF-08) guarda la valoración, si la hay, y abre el chat con el contexto de la sesión enlazada.
- **Consecuencias**: el cifrado en reposo de los adjuntos (SSE del bucket) se activa al desplegar (Fase 9; el MinIO de la CI no tiene KMS). La supresión de cuenta de la Fase 7 tendrá que purgar también estos ficheros.

## ADR-041 · Tele-consulta y máquina de estados

- **Contexto**: RF-11 y RF-BO-4 piden tele-consultas que pide el paciente (motivo y franjas preferidas) o propone el fisioterapeuta, con los estados `REQUESTED → SCHEDULED → COMPLETED | CANCELLED | NO_SHOW`.
- **Decisión**: modelo `Teleconsultation` con origen (`PATIENT` | `STAFF`), motivo, hasta 3 franjas (`Json`: día de hoy a +14 y Matí / Migdia / Tarda), fecha en UTC (el profesional la escribe en hora de Madrid con `local-time.ts`), duración (15–60 min), proveedor, enlace, cancelación (quién y motivo) y notas del resultado. Las transiciones están en una tabla compartida (`TELECONSULTATION_TRANSITIONS` en `@e-rehab/shared`, como el flujo editorial de ADR-026): REQUESTED → SCHEDULED (confirmar) o CANCELLED; SCHEDULED → SCHEDULED (reprogramar), CANCELLED (antes de empezar) o COMPLETED / NO_SHOW (desde que se abre la ventana de conexión). Acciones explícitas (`/schedule`, `/cancel`, `/outcome`) en lugar de un `PATCH` genérico; una transición no válida es un 409. Motivo, enlace, motivo de cancelación y notas se guardan cifrados con `DataCipher` (ADR-038). El paciente tiene como mucho 3 abiertas a la vez. Acceso de los profesionales con `PatientAccessService` y auditoría de cada lectura y cambio.
- **Consecuencias**: las notas del resultado son solo para el equipo (la vista del paciente no las incluye). La vista del tutor llega con la Fase 7 y la bandeja completa con la Fase 8.

## ADR-042 · Proveedores de reunión y ventana para unirse

- **Contexto**: no se integra ningún SDK de vídeo: la reunión es de Zoom o Google Meet y la app solo tiene que abrir el enlace a la hora acordada.
- **Decisión**: un adaptador `MeetingProvider` por proveedor (`ZOOM`, `MEET`, `OTHER`) con `accepts(url)` —Zoom: `https://zoom.us` o un subdominio; Meet: `https://meet.google.com/xxx-xxxx-xxx`; Otro: cualquier `https`— y `createLink()`, que hoy devuelve `null` (el profesional pega el enlace). La validación es la misma en la API y en el formulario del backoffice (`meetingUrlMatches`, sin `URL` porque la librería compartida no tiene tipos del DOM ni de Node). **Ventana de conexión** compartida (`joinWindow`): «Unir-se» se activa 10 minutos antes y hasta 15 minutos después del final, y desde la apertura de esa ventana se puede registrar el resultado. «Unir-se» es un enlace `target="_blank"` con `rel="noopener noreferrer"`.
- **Consecuencias**: crear la reunión con la API de Zoom o de Google será otra implementación de `createLink()` sin tocar el resto. En la app nativa, el enlace se abrirá con el plugin Browser de Capacitor (Fase 9).

## ADR-043 · Correos, recordatorio y calendario de las tele-consultas

- **Contexto**: el paciente tiene que enterarse de la confirmación y de los cambios, y recibir un recordatorio; la tele-consulta tiene que aparecer en su calendario.
- **Decisión**: correo al paciente cuando el profesional la confirma, la reprograma o la cancela (con el motivo), y al fisioterapeuta asignado (o a la administración si no hay) cuando llega una petición o el paciente la cancela. Un job cada 15 minutos (`Clock` + `JobRunner`, clave por cuarto de hora) envía **una vez** el recordatorio 24 h antes (`reminderSentAt`; al reprogramar se pone a `null` y se vuelve a enviar). La tele-consulta aparece en el Calendari de la app (marcador propio con forma distinta, no solo color, y texto en la etiqueta del día) y en el ICS y el feed (ADR-033) como evento `tele-<id>@e-rehab` con el enlace a la pestaña Tele Fisio, nunca el de la reunión (el feed es una URL secreta pero compartible).
- **Consecuencias**: las notificaciones locales y push del recordatorio son de la Fase 6; el correo ya da el aviso mínimo.

## ADR-044 · Adjuntos del feedback (tele-fisioterapia asíncrona)

- **Contexto**: además de la videollamada, el paciente puede enseñar al fisioterapeuta cómo hace un ejercicio o cómo está la zona tratada.
- **Decisión**: hasta 3 fotos o vídeos por valoración (RF-08) con el flujo de tres pasos de ADR-027, un ámbito `FEEDBACK` en `MediaAsset` (carpeta `feedback/<sesión>`, límites del chat) y `MediaAsset.feedbackId`. Solo se pueden adjuntar a una sesión hecha y todavía sin valorar, y el feedback solo acepta ficheros listos, subidos por el mismo paciente para esa sesión y sin usar. El fisioterapeuta los ve en el detalle del plan (miniatura o icono, con URL firmada) y la alerta indica cuántos hay; responde con «Respondre pel xat», que abre la conversación del paciente. En el chat ya se podían enviar fotos y vídeos (ADR-040).
- **Consecuencias**: la supresión de cuenta de la Fase 7 tendrá que purgar también estos ficheros.

## ADR-045 · Datos en el dispositivo y lectura sin conexión

- **Contexto**: sin conexión tienen que estar disponibles el plan activo, el calendario, el perfil (lectura) y las sesiones. La especificación sugiere IndexedDB con `@ionic/storage` o Dexie.
- **Decisión**:
  - **Almacenamiento**: IndexedDB con **`idb`** (≈1 kB). Basta con un almacén clave-valor, las respuestas guardadas, dos colas y los ficheros; Dexie y `@ionic/storage` aportan más de lo que hace falta. Si el navegador no permite IndexedDB, los datos se guardan en memoria.
  - **Interceptor _network-first_** (`offlineInterceptor`, antes del de autenticación): guarda cada respuesta GET de una lista de rutas del paciente. Si no hay red (el dispositivo dice que no tiene o la petición falla con estado 0), responde desde el dispositivo con la cabecera `X-Er-Offline`.
  - **Paquete sin conexión** (`GET /me/offline`): planes, sesiones del mes anterior a los dos siguientes y los ejercicios de cada fase con la carga del paciente. Permite responder a `/me/summary`, `/plans/active`, `/sessions?from&to` y `/sessions/:id` aunque no se hayan visitado. El paquete se renueva al iniciar sesión, al recuperar la red, al volver a la app y después de cada cambio del plan.
  - **Qué copia se usa**: entre la copia guardada y la que sale del paquete gana la más reciente. El inicio se rehace siempre con el paquete, porque «hoy» cambia cada día.
  - **Cambios pendientes**: sobre todas estas respuestas, con red o sin ella, se aplican los cambios de la cola que el servidor aún no tiene; la sesión sale «Feta · pendent d'enviar».
  - **Borrado**: todo es del usuario que ha iniciado sesión. Se borra al cerrar sesión (antes se avisa si hay cambios sin enviar) o si entra otro usuario en el mismo dispositivo.
- **Consecuencias**: en la web, los datos de salud quedan en el dispositivo sin más cifrado que el del propio sistema (`docs/SECURITY.md`); en la app nativa se cifran (ADR-076). El catálogo libre no se guarda (requiere conexión).

## ADR-046 · Cola de sincronización y `POST /sync`

- **Contexto**: una sesión y su valoración hechas sin conexión tienen que llegar al servidor al recuperarla, una sola vez aunque la respuesta se pierda (criterio de aceptación de la Fase 6).
- **Decisión**:
  - **Un solo camino**: las sesiones hechas y las valoraciones **siempre** pasan por una cola persistente (`SyncQueue`), con red o sin ella; es el mismo camino que prueban los tests en línea. Desde la Fase 16, también el cuestionario final (ADR-086).
  - **Operaciones**: `SESSION_COMPLETE` (ejercicios, `startedAt` y `occurredAt`) y `SESSION_FEEDBACK` (id del feedback de ADR-032). Cada una lleva un **id generado en el cliente** y se envía en lotes de hasta 50 a `POST /sync`, un envío a la vez y en orden.
  - **Idempotencia en el servidor**: las aplica con las mismas reglas que las peticiones en línea y guarda el resultado en `SyncOperation`. Si el mismo id vuelve a llegar, responde `DUPLICATE` con el resultado anterior (o el mismo rechazo) sin aplicarla otra vez. Si llegan dos lotes a la vez, el segundo lee lo que ha guardado el primero.
  - **Hora y sesiones perdidas**: la hora del dispositivo se acepta como mucho hasta la del servidor. Una sesión que el job de la noche ya ha marcado `MISSED` pasa a `DONE` si se hizo el mismo día local; esto solo vale desde la cola (en línea sigue siendo un 409).
  - **Rechazos y reintentos**: los errores de negocio (4xx) se devuelven como `REJECTED` con el código; la app quita la operación de la cola y avisa al paciente. Los demás errores hacen fallar el lote y se reintenta: con red, cada vez más tarde (de 5 s a 5 min); sin red, al volver.
  - **Chat**: su cola pasa a guardarse también en el dispositivo (los mensajes ya eran idempotentes por id, ADR-036).
- **Consecuencias**:
  - Si el fisioterapeuta cambia el plan mientras el paciente está sin conexión, las sesiones futuras pendientes se regeneran con otros ids (ADR-030). La operación se rechaza con un aviso que pide escribir por el chat.
  - El cuestionario final sigue requiriendo conexión (no tiene id del cliente).
  - Los adjuntos del feedback también requerían conexión: desde la Fase 17 se guardan en el dispositivo y se suben después de la valoración (ADR-087).

## ADR-047 · Vídeos del plan sin conexión

- **Contexto**: los ejercicios del plan activo se pueden descargar «si el usuario lo acepta y hay espacio» (RF-07).
- **Decisión**:
  - **Descarga**: en Inici, la tarjeta «Fer el pla sense connexió» indica cuántos vídeos hay y cuánto ocupan, y los descarga solo si el paciente lo pide. Antes comprueba el espacio (`navigator.storage.estimate()`) y pide almacenamiento persistente.
  - **Almacenamiento**: los ficheros se guardan en IndexedDB por **id del fichero** (`CatalogMedia.assetId`, con `sizeBytes`), porque las URLs firmadas caducan en una hora.
  - **Reproducción**: el reproductor y las miniaturas usan la copia del dispositivo si la hay, con red o sin ella. Sin copia y sin red, avisan de que el vídeo no está descargado; la descripción y la carga siguen ahí.
  - **Mantenimiento**: con el consentimiento dado, los vídeos nuevos del plan se descargan solos (no con datos móviles, si el dispositivo lo sabe). El paciente los puede borrar, y los que dejan de estar en el plan se borran solos.
- **Consecuencias**: con S3/MinIO, descargarlos con `fetch` necesita CORS en el bucket (se configurará al desplegar, Fase 9); con el adaptador local las URLs son del mismo origen.

## ADR-048 · Recordatorios locales y preferencias

- **Contexto**: la campanita «Activa les notificacions» del Calendari pide permiso y programa notificaciones locales de las sesiones, con sonido (lista de tonos) y antelación de 5, 15, 30 o 60 minutos o 1 día (RF-10, RF-13).
- **Decisión**:
  - **Plugin**: `@capacitor/local-notifications` detrás de un adaptador (`LocalNotifier`); en la web usa la API Notification del navegador.
  - **Qué se programa**: los recordatorios se calculan con los datos del dispositivo (el paquete sin conexión con los cambios pendientes y las tele-consultas guardadas), de modo que funcionan sin conexión. Son las sesiones pendientes y las tele-consultas programadas de los próximos 14 días, como mucho 50 (iOS admite 64).
  - **Cuándo se reprograman**: al arrancar, al cambiar el plan, las tele-consultas o las preferencias y al volver a la app.
  - **Preferencias**: `notificationsEnabled`, `soundEnabled`, `soundName` y `advanceMinutes` se guardan en `NotificationPreference` a través de `/me/preferences` (la ruta que ya tenía el calendario, en lugar de una nueva), para que sean las mismas en todos los dispositivos.
  - **Privacidad**: los textos **no llevan datos de salud** porque se ven en la pantalla bloqueada: «Sessió d'exercicis a les 18:00», sin el tratamiento.
  - **Tonos**: en Android, cada tono es un canal (y hay uno sin sonido).
- **Consecuencias**: los ficheros de los tonos se añadirán con los proyectos nativos (Fase 9); hasta entonces suena el tono por defecto. El formulario de notificaciones se reutilizará en la Configuración de la Fase 7.

## ADR-049 · Adaptador de push

- **Contexto**: el stack pide push (FCM/APNs) detrás de un adaptador, con una implementación _no-op_ en desarrollo.
- **Decisión**:
  - **Adaptador**: `PushSender` con `PUSH_DRIVER` = `none` (por defecto), `console` (al log) o `memory` (tests), como `Mailer`.
  - **Dispositivos**: modelo `DeviceToken` con el id del dispositivo generado por la app, la plataforma y un token único (si el token pasa a otra cuenta en el mismo móvil, se mueve). Rutas `PUT`/`DELETE /me/devices/:deviceId`.
  - **Envío**: `PushService.notify` nunca falla y solo envía si el usuario tiene las notificaciones activadas. Avisa del mensaje nuevo del equipo (si el paciente no tiene la app abierta), de la tele-consulta confirmada, cambiada o cancelada, del recordatorio de 24 h, de las sesiones perdidas y del cuestionario final.
  - **Privacidad**: los avisos son **genéricos** (sin el contenido del mensaje, el tratamiento ni la valoración) porque pasan por Google o Apple y se ven en la pantalla bloqueada.
  - **App**: `PushRegistrar` solo registra el token en nativo y con `PUSH_ENABLED`.
- **Consecuencias**: la implementación FCM/APNs y las credenciales llegan con los proyectos nativos (Fase 9). Hasta entonces, `PUSH_ENABLED` es falso y el servidor no envía nada a ningún proveedor.

## ADR-050 · Arranque sin conexión y service worker

- **Contexto**: si la app se abre sin red, el refresco de la sesión falla y hasta ahora mandaba al inicio de sesión. En la web, además, sin red no se puede cargar la app.
- **Decisión**:
  - **Sesión sin conexión**: si el refresco falla por la red y hay un perfil guardado (se guarda con cada `/me`), el usuario es el guardado, no hay token y las lecturas salen del dispositivo. Al volver la red la sesión se renueva sola; si ha caducado, se pide iniciarla de nuevo sin perder la cola (es del mismo usuario).
  - **Precarga**: las rutas se precargan (`PreloadAllModules`) para poder navegar sin red una vez abierta la app.
  - **Service worker**: solo en el build de producción web (no en nativo, donde la app ya es local, ni en `ng serve`). `@angular/service-worker` guarda el _app shell_ (JS, CSS, fuentes e iconos) y hay un `manifest.webmanifest`. Los datos no pasan por el service worker, sino por IndexedDB (ADR-045).
- **Consecuencias**: el e2e usa `ng serve`, así que no puede recargar la app sin red; la recarga sin conexión se comprueba a mano con el build de producción. La app del e2e se sirve sin recarga en vivo, para que el cliente de Vite no recargue la página al volver la red.

## ADR-051 · i18n de la app de paciente

- **Contexto**: la app tiene que estar en catalán (por defecto), castellano e inglés, y el cambio de idioma se tiene que aplicar en caliente (criterio de aceptación de la Fase 7). El stack pide `@ngx-translate` o la i18n de Angular en tiempo de ejecución.
- **Decisión**:
  - **Librería**: `@ngx-translate/core`. La i18n de Angular en tiempo de ejecución carga las traducciones antes de arrancar y no permite cambiar en caliente.
  - **Diccionarios**: objetos TS por área (`i18n/texts/*.ts`) con los tres idiomas juntos (`defineTexts`). El catalán es la fuente; si al castellano o al inglés les falta o les sobra una clave, no compila, y un test lo vuelve a comprobar. Todos van en el bundle, así que funcionan sin conexión y sin descargas.
  - **Servicio `I18n`**:
    - Señal `lang`; `t()` y `plural()` para el código, reactivos dentro de los `computed`.
    - La pipe `translate` para las plantillas: se actualiza al cambiar el idioma, incluso en las páginas que Ionic mantiene en memoria.
    - Fechas con `longDate(fecha, idioma)` e `Intl` (`ca-ES`, `es-ES`, `en-GB`).
  - **Idioma inicial**: el elegido en el dispositivo (`localStorage`, se conserva al cerrar la sesión); si no hay, el del dispositivo si es castellano o inglés; si no, el catalán. Con sesión iniciada, si no se ha elegido ninguno, se toma el de la cuenta; si se ha elegido, se guarda en la cuenta (`PATCH /me`).
  - **API**: cada petición lleva `Accept-Language` con el idioma de la app.
- **Consecuencias**:
  - El backoffice sigue en catalán hasta la Fase 8.
  - Los diccionarios en el bundle suman unos 60 kB sin comprimir.
  - Los textos clínicos de ejemplo del catálogo estaban solo en catalán. Ahora el seed los trae también en castellano e inglés (`prisma/seed-catalog-i18n.ts`, traducciones de demostración que se revisan con el catalán validado); si falta un idioma, se muestra el catalán.

## ADR-052 · i18n de la API

- **Contexto**: los correos, los avisos push y algunos textos que genera la API (horario del chat, respuesta automática, nombres de los tratamientos) tienen que llegar en el idioma de cada persona.
- **Decisión**:
  - **Correos y push**: en el idioma de la cuenta (`User.locale`). Las plantillas tienen los tres idiomas y el idioma es el último parámetro (por defecto, catalán).
  - **Respuesta automática del chat**: en el idioma del paciente.
  - **Contenido**: catálogo, planes, sesiones, paquete sin conexión, horario del chat y textos legales según `?locale=` o `Accept-Language` (`@ReqLocale()`), con el catalán como alternativa.
  - **Errores**: se traducen en el cliente por código (`apiErrorMessage(body, locale)` en `@e-rehab/shared`). En catalán se muestra el texto concreto del servidor; en castellano e inglés, el genérico del código. Así no hay que reescribir los cientos de `ApiException`. _Sustituido por ADR-089: el servidor ya responde en el idioma de la petición._
  - **Textos legales**: en castellano e inglés se sirve la versión catalana, y la app avisa de que solo está en catalán (decisión de la Fase 7). Las traducciones revisadas se publicarán como versiones de cada idioma.
- **Consecuencias**:
  - Los correos al equipo siguen en catalán, porque el backoffice todavía no está traducido.
  - Los mensajes de error concretos del servidor (p. ej., por qué no se puede hacer una sesión) solo están en catalán. _Resuelto en ADR-089._

## ADR-053 · Perfil, cambio de email y foto

- **Contexto**: RF-12 pide editar el nombre, el email, la fecha de nacimiento, la estatura, el peso y el deporte habitual, con una foto, y que el fisioterapeuta vea estos datos.
- **Decisión**:
  - **`PATCH /me`**: solo cambia lo que llega; `null` borra los campos opcionales. Estatura de 50 a 250 cm y peso de 20 a 300 kg.
  - **Fecha de nacimiento**: si deja a la persona por debajo de 16 años y no tiene tutor, la API responde 409 y pide escribir al equipo, porque el flujo del tutor se hace en el registro.
  - **Email**: el nuevo se confirma con un enlace que llega a la dirección nueva (`pendingEmail` y token `EMAIL_CHANGE` de 24 h); hasta entonces sigue valiendo el anterior.
  - **Foto**: ámbito `PROFILE` con los tres pasos de ADR-027, solo imagen y con comprobación del tipo real. La foto anterior se borra. La URL firmada viaja en `/me` y en la ficha del backoffice.
  - **Tutores**: solo tienen pendientes los términos y la privacidad, no los textos de paciente.
- **Consecuencias**: en nativo, la cámara y la galería llegarán con el plugin de la Fase 9; ahora es un `input type=file`.

## ADR-054 · Exportar mis datos

- **Contexto**: derechos de acceso y de portabilidad (art. 15 y 20 RGPD); el criterio de aceptación pide JSON y PDF con todos los datos del usuario.
- **Decisión**:
  - **Endpoint**: `GET /me/export?format=json|pdf`, auditado. El tutor puede exportar los datos de su menor.
  - **Qué incluye**: cuenta, perfil, consentimientos (versión, fecha, IP y dispositivo), preferencias, dispositivos, suscripciones al calendario, planes con fases y sesiones (ejercicios hechos, valoraciones y lista de adjuntos), cuestionarios, alertas, mensajes del chat descifrados, tele-consultas (vista del paciente), solicitudes de derechos, menores a cargo y **quién ha accedido a los datos**, según el registro de auditoría.
  - **Qué no incluye**: las anotaciones del equipo (notas del resultado de las tele-consultas, notas de las decisiones y de las alertas), que son anotaciones subjetivas del profesional (Ley 41/2002, art. 18.3), ni datos de otras personas, salvo el nombre de los profesionales.
  - **PDF**: se genera en el servidor con `pdfkit`, con Helvetica y los caracteres que no caben en WinAnsi sustituidos por «?». Va en el idioma de la cuenta.
- **Consecuencias**: los ficheros adjuntos no se incluyen, solo su lista; se pueden ver en la app mientras exista la cuenta.

## ADR-055 · Supresión de la cuenta

- **Contexto**: la especificación pide borrado lógico inmediato, anonimizar los datos identificativos, conservar seudonimizado solo lo necesario por ley o para la investigación consentida y purgar físicamente los adjuntos. Además, la base de datos no deja borrar al usuario (relaciones `Restrict` y consentimientos y auditoría inmutables).
- **Decisión**:
  - **Confirmación**: `DELETE /me` se confirma con la contraseña o, en una cuenta de Google, escribiendo «ELIMINAR». Es inmediata.
  - **Anonimización**: el usuario pasa a `DELETED`, con el nombre «Usuari suprimit» y el email `deleted-<id>@deleted.invalid`. Se borran la contraseña, Google y el TOTP; del perfil, la foto, la estatura, el peso y el deporte; la fecha de nacimiento queda solo en el año.
  - **Sesiones y datos del dispositivo**: se borran los refresh tokens, los tokens de un solo uso, los códigos de recuperación, los dispositivos, los feeds ICS, la cola de sincronización, las preferencias y las invitaciones. El access token deja de valer al instante (`RevokedAccessService`, en memoria).
  - **Ficheros**: purga física de los que había subido (chat, feedback y foto).
  - **Seguimiento**: se cierran la asignación, los planes y las sesiones pendientes, se cancelan las tele-consultas y se detiene el SLA del chat.
  - **Qué se conserva, seudonimizado**: el historial clínico (planes, sesiones, valoraciones, cuestionarios, mensajes y tele-consultas) y los consentimientos como prueba.
  - **Aviso**: correo de confirmación a la dirección anterior.
  - **Tutor**: con menores a cargo recibe un 409 (primero tiene que suprimir sus cuentas, cosa que puede hacer él mismo). Los profesionales se gestionan desde el backoffice.
- **Consecuencias**: con varias instancias de la API, la revocación del access token necesitará un almacén compartido; mientras tanto, caduca igualmente en 15 minutos.

## ADR-056 · Consentimientos y otros derechos

- **Contexto**: RF-13 pide revocar consentimientos, oponerse al tratamiento o limitarlo; hasta ahora la API no comprobaba los consentimientos (solo lo hacía el `consentGuard` de la app).
- **Decisión**:
  - **Consentimientos opcionales**: se activan y desactivan desde «Els meus drets».
  - **Consentimientos obligatorios**: revocarlos se permite después de avisar de que sin ellos no se puede usar la app, y se ofrece suprimir la cuenta. Si se revoca `HEALTH_DATA`, la API deja de aceptar y de dar datos de salud del paciente (`HealthConsentGuard` en planes, sincronización, chat y tele-consultas) hasta que se vuelva a dar.
  - **Oposición, limitación y otras rectificaciones**: `DataRightsRequest` con el mensaje cifrado y un correo al DPD (`LEGAL_DPO_EMAIL`) sin el mensaje. La persona ve sus solicitudes en la app.
- **Consecuencias**: la gestión de las solicitudes desde el backoffice (resolverlas y responder) llega con la Fase 8.

## ADR-057 · Pantalla Configuració

- **Contexto**: RF-13 lista xarxes de confiança, notificaciones, historial de lesiones, reseña, ayuda, privacidad y derechos, e idioma, con contenidos configurables desde el backoffice.
- **Decisión**:
  - **Navegación**: la pestaña es una lista de opciones; cada una abre su pantalla.
  - **Idioma**: está en la misma pestaña y se aplica al instante, sin «Guardar».
  - **Enlaces**: redes, App Store, Google Play, email de soporte y web en `AppSetting` (`app.links`, con valores de ejemplo en el seed), servidos por `/config`.
  - **Reseña**: en nativo, la tienda del dispositivo; en la web, las dos.
  - **Ayuda**: preguntas frecuentes, contacto (`mailto:`), «Sobre e-Rehab» con la financiación y la ausencia de costes ocultos (RF-LEG-3) y el aviso de RF-LEG-1.
  - **Historial de lesiones**: `GET /me/history` con los planes activos y cerrados, las zonas, los tratamientos, las sesiones hechas, la decisión final y si se respondió el cuestionario.
  - **Sin sesión**: solo se ven el idioma, las redes, la reseña, la ayuda y los textos legales.
- **Consecuencias**: el editor de los enlaces es de la Fase 8 (RF-BO-7).

## ADR-058 · Pantalla del tutor

- **Contexto**: RF-LEG-2 dice que el tutor acepta los consentimientos en nombre del menor y puede ver su actividad y el chat; la reaceptación de textos nuevos y la vista de tele-consultas estaban pendientes.
- **Decisión**: en «Els meus menors», por cada menor, el tutor puede:
  - aceptar en su nombre los textos que tiene pendientes (`POST /me/wards/:id/consents`; el consentimiento queda a nombre del menor y otorgado por el tutor);
  - ver su actividad (el inicio, de solo lectura) y sus tele-consultas (solo lectura);
  - leer el chat (ya existía);
  - exportar sus datos y suprimir su cuenta.

  Cada lectura queda auditada. Otro tutor recibe un 404.

- **Consecuencias**: el tutor ve lo mismo que el menor, salvo las notas del equipo.

## ADR-059 · i18n del backoffice

- **Contexto**: la Fase 7 dejó el backoffice en catalán; el equipo puede trabajar en castellano o en inglés y los correos que recibe deben salir en su idioma.
- **Decisión**: el mismo enfoque que la app (ADR-051).
  - `@ngx-translate/core` con diccionarios por área en `src/app/i18n/texts/` (`defineTexts`: si falta una clave en castellano o inglés, no compila) y un servicio `I18n` con señal (`t`, `plural`, `longDate`, `intl`).
  - Idioma inicial: el elegido en el navegador, si no el del navegador y si no el catalán; se sincroniza con el `locale` de la cuenta (`PATCH /me`) y se envía como `Accept-Language`.
  - Selector de idioma en la barra (también en el login) y títulos de página traducidos (`I18nTitleStrategy`: el `title` de cada ruta es una clave).
  - Los errores de la API se traducen por código; las etiquetas que antes eran mapas en catalán pasan a funciones que leen el idioma activo. Desde ADR-089, el backoffice muestra el mensaje concreto del servidor, que ya llega en su idioma.
- **Consecuencias**: los textos de contenido (`I18nText` del catálogo) se muestran en el idioma activo con el catalán como alternativa; el contenido que escribe el equipo (respuestas rápidas, notas) no se traduce (las respuestas rápidas compartidas sí, desde ADR-084). Los diccionarios de los tres idiomas van en el paquete inicial (unos 180 kB comprimidos en total con el resto): el aviso de presupuesto del build pasa de 600 a 800 kB. Si crece más, se podrán cargar por idioma.

## ADR-060 · Bandeja de trabajo

- **Contexto**: RF-BO-1 pide que el fisioterapeuta vea de un vistazo lo que espera una acción suya.
- **Decisión**: `GET /bo/inbox` es la página de inicio de fisioterapeutas y administración, con:
  - conversaciones sin responder, de la más antigua a la más nueva, con el semáforo del SLA (`slaLevel`: verde por debajo de la mitad del SLA, ámbar hasta el SLA y rojo a partir de él; con el SLA de 48 h, <24 h, 24–48 h y >48 h);
  - alertas abiertas y tele-consultas por confirmar;
  - planes con el cuestionario final respondido y sin una decisión posterior.

  Solo los pacientes asignados (la administración, todos). El editor de contenido entra directamente en el catálogo.

- **Consecuencias**: la bandeja no guarda estado propio: se calcula con lo que ya existe.

## ADR-061 · Valoraciones clínicas

- **Contexto**: RF-BO-5 define las valoraciones del fisioterapeuta (inicial, de seguimiento y final), que el estudio necesita comparar.
- **Decisión**:
  - **Modelo** `ClinicalAssessment`: paciente, profesional, plan opcional, tipo `INITIAL`/`FOLLOW_UP`/`FINAL`, día y `data` JSON, con las observaciones cifradas.
  - **Esquema compartido** (`validateAssessment` en `@e-rehab/shared`, lo usan la API y el formulario):
    - balance articular (articulación, movimiento, lado y grados 0–360) y balance muscular con Daniels 0–5;
    - dolor y afectación en la vida diaria (1–10) y escala específica (nombre, puntuación, máximo y sentido);
    - adherencia (días por semana y dudas 1–10) y saturación (necesidad de cita presencial e información externa, 1–10);
    - solo en la final, satisfacción y mejora percibida (1–10).

    Las escalas son opcionales.

  - **Comparativa** (`compareAssessments`): la inicial con la última final o, si no hay, de seguimiento. Los balances se emparejan por articulación + movimiento + lado (o músculo + lado), y cada métrica sabe si mejorar es subir o bajar.
  - **Acceso** por relación y auditoría de cada lectura y escritura; borra el autor o la administración.
- **Consecuencias**: el paciente las recibe en su exportación de datos (sin las observaciones del equipo); al suprimir la cuenta se borran las observaciones.

## ADR-062 · Administración

- **Contexto**: RF-BO-7 (usuarios, textos legales, ajustes y auditoría) y las solicitudes de derechos de la Fase 7.
- **Decisión**:
  - **Usuarios**:
    - lista con filtros;
    - alta de profesionales con un correo para elegir la contraseña (token de restablecimiento de 72 h; el TOTP se da de alta en el primer inicio de sesión);
    - cambio de rol entre roles profesionales, bloqueo y desbloqueo, y restablecer el TOTP.

    Nadie puede cambiar su propio acceso.

  - **Revocación inmediata**: bloquear, cambiar el rol o restablecer el TOTP cierra las sesiones e invalida los access tokens emitidos antes (`RevokedAccessService` compara el `iat`; los emitidos después del desbloqueo sí valen).
  - **Textos legales**: editor sobre `/bo/legal` con el Markdown original (`GET /bo/legal/:id`), vista previa y fecha de entrada en vigor opcional (nunca pasada).
  - **Ajustes** (`/bo/settings/app`):
    - enlaces de la app;
    - patrocinadores con logotipo (ámbito `BRANDING`, solo los sube la administración): los visibles salen en `/config` y en el splash de la app (RF-01);
    - límites de los ficheros, que ganan a las variables de entorno (`UploadLimitsService`, con caché de 30 s y vuelta a los del entorno).
  - **Auditoría**: filtros por actor, paciente, prefijo de acción y fechas.
  - **Solicitudes de derechos**: se resuelven con una respuesta cifrada que se envía por correo a la persona y que ella ve en la app.
- **Consecuencias**: la revocación sigue en memoria (como en ADR-055); con varias instancias hará falta un almacén compartido.

## ADR-063 · CMS y constructor de cuestionarios

- **Contexto**: la API del catálogo y su flujo editorial existen desde la Fase 2 (ADR-026); faltaba la interfaz, y la plantilla del cuestionario final solo se cambiaba con el seed.
- **Decisión**:
  - **CMS**: zonas, tratamientos (fase, patología, fuentes y ejercicios en orden) y ejercicios (carga, vídeo y miniatura subidos o URL externa con licencia, y etiquetas), con los textos ca/es/en en pestañas. Las acciones del flujo se muestran según el rol y el estado (el servidor lo vuelve a comprobar), junto con el historial.
  - **Cuestionarios**: `POST /bo/questionnaires/final` publica una versión nueva (preguntas de escala, sí/no, texto u opción única, validadas con `validateQuestions`) y desactiva la anterior; las respuestas antiguas siguen ligadas a su versión.
- **Consecuencias**: los fisioterapeutas ven el catálogo para revisar y validar; crear y publicar es de los editores y la administración.

## ADR-064 · Métricas

- **Contexto**: RF-BO-8 pide un dashboard con la adherencia y el cumplimiento del SLA.
- **Decisión**: `GET /bo/metrics?from&to` (días locales; por defecto, los últimos 30, y como máximo un año). El fisioterapeuta ve sus pacientes; la administración, todos.
  - **Pacientes activos**: con una sesión hecha o un mensaje en el periodo.
  - **Sesiones**: programadas, hechas y perdidas; **adherencia** = hechas / (hechas + perdidas). Las descartadas no cuentan.
  - **Valoración media** de las sesiones.
  - **Chat**: cada espera empieza con el primer mensaje del paciente sin respuesta y acaba con el primer mensaje de un profesional (la respuesta automática no cuenta). Se dan el tiempo medio de primera respuesta y el % dentro del SLA (en horas de reloj, como el job del SLA) de las respuestas del periodo.
  - **Otros**: tele-consultas por estado, alertas por tipo y escalados a visita presencial (alertas resueltas con `IN_PERSON_REFERRAL`).
  - **Serie diaria** de sesiones hechas y perdidas para la gráfica, con tabla alternativa.
- **Consecuencias**: se calcula al vuelo; si el volumen crece, se podrá precalcular con un job.

## ADR-065 · Modo estudio y exportación seudonimizada

- **Contexto**: el piloto compara un grupo que usa e-Rehab con un grupo control y necesita exportar los datos sin identificar a nadie.
- **Decisión**:
  - **Estudio**: `AppSetting` `study` (activado, semilla y días hasta la valoración final, 90 por defecto) y `StudyEnrollment` (grupo y semilla). La semilla no se puede cambiar con participantes.
  - **Asignación reproducible**: cada lote de inscripción se ordena por id, se baraja con un PRNG con la semilla (mulberry32 sobre SHA-256, con Fisher-Yates) y se alternan los grupos empezando por el que tiene menos. La misma semilla con los mismos participantes da los mismos grupos, y la diferencia entre grupos es como mucho de uno.
  - **Seguimiento**: sesiones hechas, días activos y mensajes desde la inscripción, y valoraciones inicial y final (hecha, pendiente o aún no toca).
  - **Exportación** (`GET /bo/exports/study?format=csv|json`, solo `ADMIN`, auditada). Una fila por paciente con:
    - un **seudónimo estable** (`P-` y 12 caracteres hexadecimales de un HMAC-SHA256 del id con una subclave HKDF de la clave de datos);
    - la edad por franjas, el grupo y las zonas (slug);
    - sesiones y adherencia, y valoraciones de las sesiones;
    - puntuaciones de las valoraciones clínicas y del cuestionario;
    - contadores de chat, tele-consultas, alertas y escalados.

    **Sin** nombre, email, fecha de nacimiento, ids internos, texto libre ni fechas exactas: los días son relativos al día 0 de cada participante (inscripción, primer plan o alta). Un test comprueba que no aparece ningún identificador directo.

- **Consecuencias**: la exportación es seudonimizada, no anónima (con la clave se podría recalcular el seudónimo): sigue siendo un dato personal y se trata como tal.

## ADR-066 · Revocación compartida de los tokens

- **Contexto**: al bloquear una cuenta, cambiarle el rol, restablecer el TOTP o suprimirla, los access tokens ya emitidos dejan de valer al momento (ADR-055, ADR-062). Hasta ahora, la revocación solo estaba en la memoria de una instancia y el socket del chat no la comprobaba.
- **Decisión**:
  - Tabla `AccessRevocation` (`userId`, `revokedAt`). `RevokedAccessService.revoke` escribe en ella y en memoria.
  - Cada instancia lee las revocaciones recientes al arrancar y cada `REVOCATION_SYNC_SECONDS` (5 s por defecto). La comprobación de cada petición sigue sin consultar la BD. Pasado el tiempo de vida de un access token, la fila se borra.
  - **Chat**: el `ChatGateway` rechaza los tokens revocados al conectar, y `ChatRealtime.disconnectUser` cierra al momento los sockets de la persona revocada (también si la revocación llega de otra instancia).
- **Consecuencias**:
  - Entre instancias, la revocación tarda como mucho el intervalo de sincronización.
  - Para **varias instancias** faltaban el adaptador de Socket.IO (ADR-036) y un almacén compartido del limitador de peticiones (ADR-067): llegaron en la Fase 15 (ADR-085). Los jobs ya eran seguros con varias (`JobRun`, ADR-031).

## ADR-067 · Endurecimiento de la API

- **Contexto**: solo `/auth/*` tenía límite de peticiones, Swagger se publicaba también en producción y el tamaño de los cuerpos dependía del valor por defecto de Express.
- **Decisión**:
  - **Límites por IP** (`@nestjs/throttler`, guard global que va antes de la autenticación):
    - `global` para toda la API (`RATE_LIMIT_PER_MINUTE`, 600 por defecto, pensado para una IP compartida por un centro);
    - `auth`, el estricto (`AUTH_RATE_LIMIT_PER_MINUTE`), solo en las rutas con `@StrictRateLimit()`: autenticación, invitaciones de tutor y confirmación del cambio de email.
    - `/health` no tiene límite. El feed del calendario solo tiene el global: lo piden los servidores de los calendarios desde IPs compartidas y su token es de 256 bits.
  - **Swagger**: solo con `API_DOCS_ENABLED` (por defecto, activado fuera de producción).
  - **Cuerpos**: `JSON_BODY_LIMIT` (1 MB). Si un cuerpo es demasiado grande, la respuesta es 413 `PAYLOAD_TOO_LARGE`; si el JSON está mal formado, 400 `VALIDATION_FAILED`, ambos con el formato de error de la API. Los ficheros no pasan por aquí, porque se suben directamente (ADR-027).
  - **Errores**: los textos en castellano e inglés cubren todos los códigos (un test lo comprueba). En catalán se mantiene el texto del servidor, que suele ser más concreto. Desde ADR-089, los tres idiomas cubren todos los códigos y el texto del servidor llega en cada idioma.
  - Las URLs locales de los ficheros ya se firmaban con una clave derivada con un contexto propio (`UrlSigner`), así que no se reutiliza el secreto de los JWT.
- **Consecuencias**: el limitador guarda los contadores en memoria, por lo que con varias instancias cada una cuenta por su lado.

## ADR-068 · Cifrado en reposo y CORS del almacenamiento

- **Contexto**: los adjuntos (fotos, vídeos y documentos de salud) se guardaban en S3 sin cifrado del lado del servidor, y el CORS del bucket se dejaba al proveedor.
- **Decisión**:
  - **SSE**: `S3_SSE` puede ser `none`, `AES256` (SSE-S3) o `aws:kms` (con `S3_SSE_KMS_KEY_ID`). El cifrado va en la política de la subida prefirmada (sin el campo, S3 rechaza la subida) y en `PutObject`.
  - **Contenedores**: docker compose y la CI arrancan MinIO con una clave KMS de desarrollo y la API con `AES256`. El test del adaptador comprueba que los objetos quedan cifrados.
  - **CORS del bucket**: al arrancar, `ensureReady` configura GET, HEAD y POST desde `CORS_ORIGINS`, para la subida directa y la descarga de los vídeos sin conexión (`S3_CONFIGURE_CORS`). Si el proveedor no lo admite, la API avisa en el log.
- **Consecuencias**: en producción conviene además la política de cifrado por defecto del bucket y el bloqueo del acceso público (`DEPLOY.md`).

## ADR-069 · Contenedores y seguridad en la CI

- **Contexto**: el backoffice corría como root, las cabeceras de seguridad de nginx se perdían en las `location` que añadían las suyas y la CI no revisaba ni las dependencias ni los secretos.
- **Decisión**:
  - **Backoffice**:
    - imagen `nginxinc/nginx-unprivileged` (usuario 101, puerto 8080);
    - cabeceras en un fichero común incluido en cada `location`: CSP, nosniff, `X-Frame-Options`, Referrer-Policy, Permissions-Policy, COOP y HSTS;
    - la CSP no admite scripts en línea, así que el build ya no inserta el CSS crítico (`inlineCritical: false`, que generaba un script en línea). El origen de los ficheros (`MEDIA_ORIGIN`) entra por una plantilla de nginx;
    - límites del cuerpo y timeouts del WebSocket en el proxy de `/api`.
  - **CI**: job `security`:
    - `pnpm audit --prod --audit-level high`; las vulnerabilidades transitivas se corrigen con `overrides` (hoy, `effect` por Prisma), sin excepciones a `minimumReleaseAge`;
    - **gitleaks** sobre todo el historial, con el binario verificado por su checksum y una lista de valores ficticios permitidos (`.gitleaks.toml`).
  - **compose-smoke**: comprueba que el backoffice y la API no corren como root, las cabeceras y que no hay Swagger.
- **Consecuencias**: CodeQL y dependency-review necesitan GitHub Advanced Security en un repositorio privado: quedan documentados como opción (`SECURITY.md`).

## ADR-070 · Proyectos nativos con Capacitor

- **Contexto**: la app de paciente se ha de poder compilar en Xcode y Android Studio. En la máquina de desarrollo no hay ni Xcode ni el SDK de Android (ADR-013).
- **Decisión**:
  - **Proyectos**: `apps/mobile/android` y `apps/mobile/ios` (Capacitor 8.6) van **versionados**. iOS usa Swift Package Manager (sin CocoaPods), así que el proyecto se puede generar y sincronizar en Windows. El `appId` sigue siendo `cat.erehab.app`, por decisión del usuario.
  - **Iconos y splash**: se generan desde el logo (`public/icon.svg`). Un script de Playwright renderiza las imágenes de partida (`resources/`) y `@capacitor/assets` crea todas las medidas. El splash nativo se oculta cuando Angular pinta la primera vista y da paso al splash propio de RF-01 (con los patrocinadores).
  - **Configuración de compilación**: `build:native` hace el build web con `--define ER_API_URL` (URL absoluta de la API: en nativo no hay proxy de `/api`) y `ER_PUSH_ENABLED`, y después `cap sync`. El socket del chat usa el origen de esa URL.
  - **Desarrollo con la API local por http**: solo en las compilaciones de depuración de Android (`network_security_config` de `debug`) y con `NSAllowsLocalNetworking` en iOS.
  - **Permisos**: textos de cámara, micrófono y fotos en el `Info.plist` para el selector de ficheros del WebView. Las notificaciones las declaran los plugins.
  - **CI**: el workflow `Native` compila Android (`assembleDebug`) en cada cambio de la app y sube el APK. iOS (`xcodebuild` para el simulador, sin firma) se lanza a mano porque los minutos de macOS cuentan ×10 en un repositorio privado.
- **Consecuencias**: la ejecución en un dispositivo no se puede probar en este entorno: queda una checklist de pruebas manuales en `DEPLOY.md`. `Package.swift` y `capacitor.settings.gradle` llevan las rutas de pnpm y los regenera `cap sync`.

## ADR-071 · Sesión, ficheros y enlaces en la app nativa

- **Contexto**: en el WebView nativo la cookie `httpOnly` de la API (otro dominio, `SameSite=Strict`) no sirve. `<a download>` no descarga nada, y los enlaces con `target="_blank"` o los de Google Sign-In no se comportan como en el navegador.
- **Decisión**:
  - **Sesión**: la app envía `X-Client: native` y la API le devuelve el refresh token en el cuerpo (ya lo admitía, ADR-016). Se guarda en Keychain/Keystore (`@aparajita/capacitor-secure-storage`, `whenUnlockedThisDeviceOnly`) y nunca en memoria ni en IndexedDB.
    - Se borra al cerrar sesión o cuando el servidor lo rechaza (4xx). Un error de red o un 5xx lo conservan para no echar a nadie por una caída.
    - En la web todo sigue igual (cookie).
  - **Descargas**: el ICS y la exportación de datos se escriben en la caché con `Filesystem` y se abren con la hoja de compartir (`Share`). En la web, igual que antes (`saveFile`).
  - **Enlaces externos**: «Unir-se», redes, tiendas, tarjetas de enlace del chat y enlaces de los textos legales se abren con `@capacitor/browser` (`openExternal`, directiva `erExternalLink`).
  - **Cámara**: la foto y los adjuntos siguen con `<input type=file>`. El WebView de Capacitor ya ofrece la cámara y la galería, así que no hace falta el plugin Camera.
  - **Google Sign-In**: no se muestra en nativo, porque Google no lo permite en un WebView. Queda como mejora con un plugin nativo.
  - **Carga**: los plugins se cargan con `import()` dinámico y no engordan el paquete inicial de la web.
- **Consecuencias**: hay que añadir `capacitor://localhost` y `https://localhost` a `CORS_ORIGINS`. Los datos sin conexión (IndexedDB) siguen protegidos solo por el cifrado del sistema (`SECURITY.md`).

## ADR-072 · Push real con Firebase Cloud Messaging

- **Contexto**: el adaptador de push (ADR-049) solo tenía controladores de desarrollo y de tests.
- **Decisión**:
  - **Controlador `fcm`**: API HTTP v1 de FCM, que cubre Android e iOS (la clave APNs de Apple se sube a Firebase).
  - **Autenticación**: un JWT de la cuenta de servicio firmado con RS256 mediante `node:crypto` (sin dependencias nuevas) que se cambia por un token de acceso de una hora; ese token se reutiliza mientras es válido.
  - **Configuración**: `FCM_PROJECT_ID` y `FCM_SERVICE_ACCOUNT` (el JSON de la cuenta de servicio en base64). El entorno se valida al arrancar.
  - **Tokens no válidos**: `PushSender.send` devuelve los tokens que FCM rechaza (`UNREGISTERED`, 404) y `PushService` los borra.
  - **Contenido**: el aviso sigue sin datos de salud (título, texto y la ruta de la app).
- **Consecuencias**:
  - Sin un proyecto de Firebase no se puede probar el envío real: el controlador se prueba con un `fetch` simulado, que comprueba la firma del JWT, el mensaje y la limpieza de los tokens.
  - En la app, el registro solo se activa en compilaciones con `ER_PUSH_ENABLED` y los ficheros `google-services.json` y `GoogleService-Info.plist` (`DEPLOY.md`).
  - En iOS, el plugin de Capacitor entrega el token de APNs, que FCM no acepta: el `AppDelegate` tiene que configurar Firebase Messaging y entregar el token de FCM. Es un paso en Xcode descrito en `DEPLOY.md`; el proyecto ya pasa el token a Capacitor.

## ADR-073 · Analítica propia mínima

- **Contexto**: la política de privacidad y la especificación piden una analítica propia y mínima (pantallas visitadas y frecuencia), sin terceros y solo con el consentimiento `ANALYTICS`.
- **Decisión**:
  - **App**: registra la **plantilla de la ruta** (`/sessio/:id`, nunca la ruta real) por día local y la envía en lotes a `POST /me/analytics` (cada 5 minutos o al pasar a segundo plano).
  - **Servidor**:
    - solo guarda si el último consentimiento `ANALYTICS` está dado;
    - rechaza lo que no sea una plantilla anónima (`isAnonymousScreen`: nada que parezca un UUID o un número largo) y los días fuera de rango;
    - agrega por persona, día y pantalla (`ScreenVisit`).
  - **Borrado**: al revocar el consentimiento y al suprimir la cuenta; un job nocturno borra lo que tiene más de 12 meses. La persona lo ve en su exportación.
  - **Backoffice**: solo agregados (personas activas, días de uso y pantallas más vistas) en Mètriques, con el mismo ámbito que el resto de métricas.
- **Consecuencias**: el dato es seudónimo (va ligado a la cuenta), no anónimo: por eso se trata con consentimiento, plazo y derechos como el resto.

## ADR-074 · Calidad: cobertura, flujo crítico, accesibilidad y arranque

- **Contexto**: la especificación pide:
  - una cobertura ≥ 80 % de los servicios de dominio;
  - un e2e de los flujos críticos;
  - ninguna violación de axe seria ni crítica;
  - que la app arranque en menos de 3 s en un dispositivo medio.
- **Decisión**:
  - **Cobertura**: cada `apps/api/src/**/*.service.ts` tiene que llegar al 80 % de líneas, sentencias y funciones (umbral `perFile` en `vitest.config.mts`). La CI ejecuta `pnpm test:cov`, así que un servicio nuevo sin tests rompe la CI.
  - **Flujo crítico** en un solo spec (`critical-flow`, en serie y sin reintentos). Recorre todo el circuito:
    - registro, consentimientos y asignación del fisioterapeuta;
    - «Nou pla», sesión y valoración baja, con su alerta;
    - respuesta por el chat y tele-consulta;
    - cuestionario final y cierre del plan.

    Usa sus propios profesionales del seed (`admin3`, `fisio5`).

  - **Accesibilidad**: axe (WCAG 2.0/2.1 A y AA, falla con las violaciones serias y críticas) en todas las pantallas de las dos apps, también en modo oscuro y en es/en. Además, con el texto al 200 % no hay desplazamiento horizontal. El backoffice tiene un enlace «Saltar al contingut» y un test de teclado (navegación, `mat-select` y diálogos que retienen el foco). Lo que encontraron los tests y se corrigió:
    - en modo oscuro, el azul de marca no llegaba a 4,5:1 sobre los fondos oscuros: el primario pasa a un azul claro con texto oscuro (8:1), y los tokens también se aplican a `:root.md` y `:root.ios`, donde los pisaba la paleta oscura de Ionic;
    - el conmutador de contraseña de Ionic tenía un nombre fijo en inglés: lo sustituye `er-password-toggle`, traducido y con `aria-pressed`;
    - nombres accesibles de los días de la semana y de la lista de consentimientos;
    - con el texto al 200 %, las cuadrículas, los botones y las tablas se reorganizan o tienen su propia zona de desplazamiento.
  - **Arranque** (`pnpm perf`, decisión del usuario): el build de producción servido con gzip, un móvil medio como el de Lighthouse (CPU ×4, 412×915) y la primera pantalla visible tras el splash (`er:ready`), con la mediana de tres arranques en frío. Hay dos escenarios que tienen que quedar **por debajo de 3 s**:
    - la **app instalada** (el código está en el dispositivo): 1,9 s;
    - la **web con 4G** (9 Mbps, 150 ms): 2,6 s.

    La web con «Slow 4G» (1,6 Mbps) se mide y se informa, pero no falla: 3,8 s, por la descarga (2,3 s) más el splash de RF-01 con los patrocinadores (1,25 s).

  - **Vídeos**: los ejercicios no tienen audio, así que la descripción textual es la alternativa (WCAG 1.2.1). Los subtítulos WebVTT para los vídeos con voz llegan en la Fase 13 (ADR-083).
  - **Reintentos**: los specs que dan de alta el TOTP no se reintentan (un reintento fallaría porque el TOTP ya está activado).
- **Consecuencias**: la CI tarda más (cobertura y medida de rendimiento). En Windows, Node se cierra a veces con 0xC0000409 en algún fichero de tests de la API: hay que repetirlo (no pasa en la CI).

## ADR-075 · Punto de extensión `HealthRecordConnector`

- **Contexto**: la integración con La Meva Salut, el CIP y HL7 FHIR del CatSalut queda fuera de alcance, pero tiene que quedar preparada.
- **Decisión**: la interfaz `HealthRecordConnector` (`apps/api/src/integrations/`) fija el contrato:
  - buscar a la persona por el CIP;
  - leer los diagnósticos (`Condition`);
  - publicar el plan (`CarePlan`) y las valoraciones (`Observation`) como recursos FHIR R4 en JSON.

  Se inyecta con el token `HEALTH_RECORD_CONNECTOR`; mientras no haya una implementación, `NoopHealthRecordConnector` responde `enabled: false`.

- **Consecuencias**: una implementación futura tendrá que auditar cada intercambio y pedir un consentimiento explícito; está documentado en `docs/API.md`.

## ADR-076 · Cifrado de los datos sin conexión en la app nativa

- **Contexto**: en nativo, IndexedDB guardaba los datos de salud sin conexión (paquete del plan, perfil, respuestas de la API, cola de sesiones y valoraciones, mensajes pendientes) sin más cifrado que el del sistema (ADR-045). Con un dispositivo comprometido, una copia de seguridad o páginas del disco sin reutilizar, se podían leer. Además, Android copiaba los datos de la app en la copia de seguridad automática y la exportación de los datos se quedaba en la caché.
- **Decisión**:
  - **Clave**:
    - 32 bytes aleatorios por dispositivo en Keychain/Keystore (`@aparajita/capacitor-secure-storage`, clave `er.localdb.key`, `whenUnlockedThisDeviceOnly`, como el refresh token);
    - en memoria solo existe como un `CryptoKey` de WebCrypto no exportable;
    - sin dependencias nuevas.
  - **Cifrado**:
    - AES-256-GCM, con un IV aleatorio en cada escritura;
    - `additionalData` `"<almacén>/<clave>"`: un registro no se puede mover a otra clave;
    - `LocalDb` cifra el valor de `kv`, `responses`, `outbox` y `chat` sin cambiar su API, de modo que los servicios que la usan no cambian;
    - las colas se leen enteras y se ordenan en memoria, para que `createdAt` no quede en claro.
  - **Sin cifrar**:
    - los vídeos y miniaturas (`media`): son contenido del catálogo, y cifrarlos obligaría a cargarlos enteros en memoria para reproducirlos;
    - las claves de los registros (ids y rutas de la API).
  - **Estados**:
    - en la web, en claro, como antes;
    - sin clave o con la clave dañada, se crea una nueva y se vacía la BD: lo que hubiera ya no se puede leer;
    - si el almacén seguro falla o no hay WebCrypto, **solo en memoria**. Es decisión del usuario: nunca datos de salud en claro en el disco. Se vuelve a intentar en el siguiente arranque.
    - Un registro que no se puede descifrar se descarta.
  - **Al cerrar sesión o cambiar de usuario**: además de vaciar la BD, se borra la clave (_crypto-shredding_), así que lo que pudiera quedar en el disco ya no se puede leer.
  - **Android**: `allowBackup="false"` y `dataExtractionRules`, que excluyen todo de la copia en la nube y de la transferencia a otro dispositivo.
  - **Ficheros compartidos**: `saveFile` los deja en `Cache/exports/` y `purgeSavedFiles` los borra al arrancar la app nativa y al cerrar sesión. No se borran justo después de compartirlos porque en Android la app que los recibe puede leerlos más tarde.
- **Consecuencias**:
  - En el modo de solo memoria, si la app se cierra antes de sincronizar, se pierde la cola: el sistema la cierra sin avisar.
  - No se ha podido comprobar en un dispositivo que el WebView de iOS (`capacitor://localhost`) tenga `crypto.subtle`. Es la primera prueba de la checklist de `DEPLOY.md`.
  - La web sigue sin cifrado propio: la clave tendría que vivir en el mismo origen que los datos.

## ADR-077 · Dosier de validación clínica generado desde el seed

- **Contexto**: todo el contenido clínico es de demostración y lo tiene que validar un fisioterapeuta antes de usar la app con pacientes. Está repartido entre el seed, las reglas compartidas y los textos de la app.
- **Decisión**:
  - `docs/VALIDACION-CLINICA.md` reúne en un solo documento, con casillas para aprobar, cambiar o retirar cada elemento:
    - las reglas del seguimiento y los avisos de seguridad;
    - los textos de la valoración de la sesión;
    - las zonas, los tratamientos y los ejercicios con su carga por defecto;
    - el cuestionario final, la plantilla de la valoración clínica y las respuestas rápidas del chat.
  - Lo genera `apps/api/prisma/clinical-dossier.ts` (`pnpm --filter @e-rehab/api clinical-dossier`) a partir de los mismos datos que usa la app. Los textos de la app de paciente se cargan al ejecutarlo, sin entrar en el proyecto TypeScript de la API.
  - La CI ejecuta `--check` y falla si el documento no coincide con el seed.
- **Consecuencias**:
  - Si se cambia el contenido de demostración, hay que regenerar el dosier.
  - Las correcciones del equipo clínico se aplican después en el backoffice, con el flujo editorial (ADR-026).
  - En producción no se carga el seed: el contenido validado se carga con `content:import` (ADR-079).

## ADR-078 · CLI de la API para poner en marcha una instalación

- **Contexto**: en producción no se carga el seed (`DEPLOY.md`), y una base de datos nueva no tiene ADMIN, textos legales, cuestionario ni catálogo. Sin un ADMIN no se puede entrar al backoffice. Sin los cuatro textos legales, el registro falla (409 `CONSENT_OUTDATED`). La imagen de la API no ejecuta TypeScript.
- **Decisión**:
  - **Dónde vive**: `src/cli/main.ts`, compilado con la API (`node dist/cli/main.js <orden>`). Arranca `AppModule` con `NestFactory.createApplicationContext`, sin servidor HTTP y con `JOBS_ENABLED=false` (`cli-env.ts` se importa primero). Reutiliza los servicios (`AuthService`, almacenamiento, auditoría). Los argumentos se leen con `node:util` `parseArgs`, sin dependencias nuevas.
  - **Órdenes**:
    - `admin:create`: cuenta ADMIN activa y sin contraseña, a la que se envía el enlace de «restablir la contrasenya»;
    - `content:export` y `content:import` (ADR-079);
    - `check`: lo que falta para abrir. Son errores: sin ADMIN, sin fisioterapeuta, los textos legales, el cuestionario, el catálogo publicado y el SMTP en producción. Son avisos: un solo profesional, las cuentas o el contenido de demostración, el push y el almacenamiento local en producción.
  - **Salida**: los errores esperados (`SetupError`, `ContentPackageError`) se muestran sin traza, con el código 1; un uso incorrecto, con el 2. Cada orden que escribe queda en `AuditLog`.
  - **Cuestionario final**: si un plan acaba sin ningún cuestionario activo, no se envían el correo ni el push, porque el enlace daría un 404. El plan queda marcado y el paciente lo verá pendiente cuando se active uno.
- **Consecuencias**: la puesta en marcha está documentada paso a paso en `DEPLOY.md`. La CI la ejecuta con la imagen real en `compose-smoke`.

## ADR-079 · Paquete de contenido validado (exportar e importar)

- **Contexto**: el equipo clínico valida el contenido de demostración con el dosier (ADR-077) y lo corrige en un entorno de preproducción. Ese contenido tiene que llegar a producción sin teclearlo otra vez.
- **Decisión**:
  - **Formato**: una carpeta con `manifest.json` (`format: "e-rehab-content"`, `version: 1`) y `media/<clave>`, con el tamaño y el `sha256` de cada fichero. Contiene:
    - los ejercicios y tratamientos **publicados**; los vínculos a ejercicios no publicados se omiten, con un aviso;
    - sus zonas, vídeos y miniaturas;
    - los textos legales vigentes;
    - el cuestionario final activo;
    - las respuestas rápidas compartidas.
  - **Correspondencia**: zonas por `slug`, ejercicios y tratamientos por `id` (se conserva), ficheros por `key` y respuestas rápidas por título. Se crea o se actualiza; nunca se borra.
  - **Validación antes de escribir**:
    - el manifiesto (zod), con los límites de los DTO del CMS y las regiones del mapa corporal (`BODY_REGION_IDS`, que ahora también valida el DTO de las zonas);
    - las referencias internas y las preguntas (`validateQuestions`);
    - cada fichero: tamaño, `sha256`, tipo real y límite;
    - las personas: `--author` CONTENT_EDITOR o ADMIN, `--validator` PHYSIO y distinto del autor;
    - la marca de demostración, que se rechaza salvo con `--allow-demo`.
  - **Escritura**: primero los ficheros (idempotente por clave), después una sola transacción. Lo importado queda `PUBLISHED`, con `validatedById` = el fisioterapeuta que firmó el dosier. Se conserva la primera fecha de publicación. Cada elemento escrito deja un `EditorialEvent` («validat amb el dosier signat») y el conjunto, una auditoría `content.import`.
  - **Textos legales y cuestionario**: solo se publican si la instalación no tiene ninguno de ese tipo, porque una versión nueva pide a los usuarios que la vuelvan a aceptar.
  - **Comparación**: «igual» si el contenido coincide con independencia del orden de las claves; así, repetir la importación no cambia nada. `--dry-run` muestra el plan sin escribir.
- **Consecuencias**: hacía falta leer objetos enteros del almacenamiento (`ObjectStorage.read`) y escribir flujos con tamaño en S3 (`put(..., length)`). Los identificadores de las preguntas aceptan también camelCase (`dailyImpact`), como la plantilla v1, que el editor del backoffice rechazaba.

## ADR-080 · Autodiagnóstico nativo en la CI

- **Contexto**: la app nativa solo se compilaba en la CI y nunca se había ejecutado. En esta máquina no hay emulador. Quedaban sin comprobar las piezas que dependen del dispositivo:
  - `crypto.subtle` en el WebView de iOS (`capacitor://localhost`), del que depende el cifrado de la Fase 10;
  - Keychain y Keystore;
  - que IndexedDB guarde los datos cifrados;
  - `Filesystem` y que la app llegue a pintar.
- **Decisión**:
  - **Marca de compilación**: `ER_SELFTEST` (como `ER_PUSH_ENABLED`, por `--define` en `build-native.mjs`) y `BUILD_SELFTEST` en `core/build-env.ts`. Solo con ella y en nativo, `app.ts` carga con `import()` `core/native-selftest.ts`; las versiones normales ni lo descargan.
  - **Sin importar nada de la app**: `native-selftest.ts` solo importa tipos. Las piezas reales (`LocalDb`, los plugins, `purgeSavedFiles`, la marca `er:ready`) le llegan en `SelfTestDeps` desde `native-selftest-deps.ts`, que va en el paquete inicial. Medido: si el fragmento perezoso importara módulos de la app, esbuild partiría el paquete inicial y pesaría 3,8 kB más comprimido; así son 0,5 kB.
  - **Qué hace**: comprueba, cada paso con un tiempo máximo y sin excepciones hacia fuera:
    - `crypto.subtle` (AES-GCM);
    - el almacenamiento seguro (guardar, leer y borrar);
    - `LocalDb`, leyendo directamente IndexedDB para ver si el registro está cifrado y no contiene el texto;
    - `Filesystem` y `purgeSavedFiles`;
    - la marca `er:ready`.
      Escribe una sola línea, `ER_SELFTEST {json}`, que Capacitor manda al registro nativo en las versiones de depuración.
  - **CI**:
    - el job `android-selftest` (en cada cambio de la app) arranca un emulador (API 34, `reactivecircus/android-emulator-runner`) con un segundo intento si no arranca, instala el APK y lee logcat;
    - el job manual de iOS firma ad hoc para el simulador, arranca un iPhone disponible y lee la salida del proceso (`simctl launch --console-pty`).
      Los dos fallan si `ok` no es `true`. Los scripts están en `apps/mobile/scripts/native-selftest-*.sh`.
- **Consecuencias**: lo nativo que se añada (un plugin nuevo, otro almacén) conviene comprobarlo también aquí. El push real queda fuera hasta que exista el proyecto de Firebase. La interfaz en el emulador no se prueba; ya la cubren Playwright y axe.

## ADR-081 · Análisis de seguridad semanal

- **Contexto**: `pnpm audit` y gitleaks solo se ejecutaban con cada PR o push (ADR-069). Una vulnerabilidad nueva en una dependencia aparece aunque nadie toque el código: con el desarrollo parado, nadie la vería.
- **Decisión**:
  - el job pasa a un workflow reutilizable, `.github/workflows/security.yml`;
  - la CI lo llama en cada PR y en `main` (`uses:`), sin duplicar los pasos;
  - además se ejecuta solo cada lunes a las 06:17 UTC (`schedule`), y también se puede lanzar a mano (`gh workflow run security.yml`).
- **Consecuencias**: si falla, GitHub avisa por correo a quien modificó la programación por última vez. Se corrige con un `override` o actualizando la dependencia, sin excepciones a `minimumReleaseAge`.

## ADR-082 · Ensayo de instalación nueva en la CI

- **Contexto**: la puesta en marcha (ADR-078 y 079) se probaba por partes. Por un lado, `content-transfer.e2e-spec.ts`, con los servicios dentro del proceso de los tests. Por otro, `compose-smoke`, con la imagen, que solo llegaba a `check` y `admin:create`. Nadie recorría el camino entero con el build real: de la BD vacía a un paciente con su sesión. Ese recorrido se ensayó a mano el 2026-11-30 y salió bien.
- **Decisión**: el script `apps/api/scripts/fresh-install.mts` (`pnpm --filter @e-rehab/api fresh-install`, después del build) repite ese ensayo con la CLI compilada y `dist/main.js`, como el contenedor:
  - **Bases de datos**: crea dos BD nuevas en el mismo servidor:
    - una «preproducción», con migraciones y seed, de donde sale el paquete;
    - la instalación, solo con migraciones, como en producción.

    Con `DATABASE_URL` (en la CI, el PostgreSQL de servicio) las crea en ese servidor, sin tocar la BD de la URL. Sin la variable, usa un clúster embebido propio (`.data/postgres-install`). Al acabar lo borra todo.

  - **Recorrido**: `check` en la instalación vacía (falla) → `admin:create` → API → el ADMIN entra con «He oblidat la contrasenya» y da de alta su TOTP → alta del fisio y de la editora, cada uno con su contraseña y su TOTP → `content:export` → `content:import`, que sin `--allow-demo` se rechaza, después `--dry-run` y después la importación real → `check` sin errores → registro del paciente con los textos importados → catálogo en castellano → asignación → plan → la sesión en Inicio → descarga del vídeo importado, entero.
  - **Comparación**: lo importado se compara con el `manifest.json` del paquete, no con cifras fijas del seed.
  - **CI**: en el job `quality`, después de `pnpm build`.
- **Consecuencias**:
  - Si cambian la CLI, los textos que imprime, el registro o la creación de planes, este script tiene que seguir el cambio.
  - Las sesiones solo se generan después de ahora, así que la hora sugerida del plan es 23:59. Si el ensayo se lanza más tarde, vale la próxima sesión.
  - El correo de `admin:create` sale del proceso de la CLI y se pierde con el transporte en memoria. Por eso el ADMIN usa el camino «He oblidat la contrasenya», que es el que indica `DEPLOY.md` cuando el enlace caduca.

## ADR-083 · Subtítulos WebVTT y aviso de WebM

- **Contexto**: los vídeos reales, con voz, necesitarán subtítulos en catalán, castellano e inglés (WCAG 1.2.2). Además, la app admite iOS 15 o posterior, pero WebKit no reproduce WebM hasta el 17.4: esos iPhone veían un reproductor roto sin ningún mensaje. El vídeo de demostración es WebM (ADR-029).
- **Decisión**:
  - **Ficheros**:
    - un tipo nuevo, `MediaKind.SUBTITLE` (`text/vtt`), solo en el ámbito del catálogo: `MediaService` lo rechaza en el chat, la valoración y los logotipos;
    - límite fijo, `SUBTITLE_MAX_BYTES` (512 kB);
    - un fichero de texto no se reconoce por los primeros bytes: además de la cabecera `WEBVTT`, al confirmar la subida y al importar el paquete se comprueba el fichero entero con `isValidWebVtt` (UTF-8 válido, sin bytes nulos);
    - el adaptador local lo sirve como `text/vtt; charset=utf-8`, con `nosniff`.
  - **Modelo**:
    - `ExerciseSubtitle` (ejercicio, idioma, fichero), uno por idioma;
    - el CMS envía la lista entera, que sustituye a la anterior;
    - la vista pública y el paquete sin conexión llevan los subtítulos de **todos** los idiomas, porque el paquete no se vuelve a pedir al cambiar de idioma;
    - el paquete de contenido los exporta e importa, y `subtitles` vale `[]` por defecto, así que los paquetes anteriores siguen sirviendo.
  - **App**:
    - el `<track>` siempre usa una URL `blob:`: la copia del dispositivo o, con conexión, el fichero bajado, que es pequeño. Así no hace falta `crossorigin` en el `<video>`, que rompería los vídeos externos sin CORS;
    - la pista del idioma de la app se muestra por defecto (decisión del usuario) y las demás quedan en el control nativo;
    - si el vídeo da error, un aviso accesible en lugar del reproductor: «no es pot reproduir» si el navegador no sabe reproducir ese tipo (`canPlayType`), o «no s'ha pogut carregar» en el resto de casos.
  - **WebM**: solo se avisa, no se rechaza ni se convierte (decisión del usuario). El CMS lo avisa al elegir un vídeo WebM o si el guardado lo es, y `check` cuenta los ejercicios publicados con WebM. Convertir en el servidor necesitaría ffmpeg (unos 80 MB más en la imagen, mucha CPU y la licencia y las patentes de H.264).
- **Consecuencias**:
  - Los subtítulos solo existen para los vídeos subidos, no para los enlaces externos.
  - Los vídeos del chat y de la valoración tienen su propio `<video>` y el mismo problema con WebM en iOS antiguos: queda pendiente.
  - Las cadenas que busca el ensayo de instalación (`fresh-install`) incluyen ahora la descarga de los subtítulos.

## ADR-084 · Respuestas rápidas compartidas y traducidas

- **Contexto**:
  - las respuestas rápidas compartidas del chat solo llegaban con el seed o con el paquete de contenido (ADR-079): el backoffice no tenía editor y nadie podía crearlas ni cambiarlas;
  - eran un único texto, aunque cada paciente usa la app en su idioma (ADR-051): las del seed solo estaban en catalán.
- **Decisión**:
  - **Modelo**:
    - `QuickReply.title` y `QuickReply.body` pasan a `Json` `{ ca, es?, en? }`, como el catálogo (ADR-024);
    - las personales guardan solo `ca`, que hace de texto único;
    - la migración se escribe a mano (`USING jsonb_build_object('ca', …)`): la que genera Prisma borra las columnas y se perderían las respuestas que ya había;
    - los límites (80 y 2000 caracteres por idioma) están en `@e-rehab/shared`: los usan el DTO, el paquete y el backoffice.
  - **Quién las gestiona**:
    - las compartidas, solo ADMIN (`POST /bo/quick-replies/shared` y `PUT /bo/quick-replies/shared/:id`), con el catalán obligatorio;
    - cada cambio de una compartida queda auditado (`quickReply.shared.create`, `update` y `delete`), con el título en catalán y los idiomas, sin el texto;
    - cada profesional crea, edita (nuevo) y borra las suyas, sin auditoría.
  - **Backoffice**:
    - una página «Respostes ràpides» en Administración, con las pestañas de idiomas del catálogo (`er-i18n-fields`);
    - en la conversación, el menú muestra el título en el idioma del backoffice y se inserta el texto en el idioma del paciente (`ConversationView.patient.locale`), o en catalán si falta (decisión del usuario).
  - **Paquete de contenido**:
    - exporta el formato nuevo y acepta el anterior, en el que el texto es el catalán, así que `CONTENT_FORMAT_VERSION` no cambia;
    - empareja por el título en catalán y el paquete manda: si una traducción no viene, se quita.
- **Consecuencias**:
  - Si ADMIN cambia el título en catalán de una compartida, una importación posterior con el título antiguo crea otra respuesta.
  - Un paquete exportado con esta versión no se puede importar en una instalación anterior.
  - Las respuestas personales no se traducen.

## ADR-085 · Varias instancias de la API

- **Contexto**:
  - la API solo funcionaba bien con una instancia: las salas y la presencia del chat y el limitador de peticiones vivían en la memoria de cada proceso;
  - con dos instancias (alta disponibilidad, o solo durante un despliegue sin corte), un mensaje no llegaba a quien estaba conectado a la otra, quedaba «no entregado» y cada IP tenía N veces el límite, también el de autenticación;
  - además, si una instancia moría a mitad de una tarea nocturna, nadie la repetía ese día. La API no atendía `SIGTERM`, y `TRUST_PROXY` solo admitía un salto.
- **Decisión**:
  - **Chat**:
    - `@socket.io/postgres-adapter` (`LISTEN/NOTIFY`) en `ChatIoAdapter`, con un pool propio de 3 conexiones;
    - los eventos de más de 8000 bytes pasan por la tabla `socket_io_attachments` (modelo `SocketIoAttachment`), que limpia el propio adaptador;
    - la presencia (`isOnline`, `anyAdminOnline`) pregunta a todas las instancias con `fetchSockets()` y un máximo de 1 s. Si una no responde, cuenta como «no conectado» y el mensaje se entrega al conectarse (`deliverPending`);
    - `socket.data` tiene que ser serializable (msgpack): el temporizador de caducidad del token va en un `WeakMap` del gateway.
  - **Límite de peticiones**:
    - `PgThrottlerStorage` guarda los contadores en la tabla `RateLimitBucket`, que es `UNLOGGED`: son contadores de un minuto y no necesitan WAL;
    - usa una ventana fija desde el primer intento y el bloqueo de `@nestjs/throttler`;
    - cada petición hace un `INSERT … ON CONFLICT` atómico con la hora de la BD;
    - los contadores caducados se borran cada 500 peticiones, sin temporizadores.
  - **Siempre en PostgreSQL** (decisión del usuario): también con una sola instancia, para que desarrollo, tests y producción sigan el mismo camino. Cuesta una escritura pequeña por petición y un `NOTIFY` por evento.
  - **Polling**: el chat mantiene la alternativa a WebSocket (decisión del usuario). Por eso el balanceador tiene que mandar cada cliente a la misma instancia (afinidad por cookie o por IP). El nginx del backoffice lo hace con `hash $binary_remote_addr consistent`.
  - **Tareas**:
    - una ejecución sin acabar y más antigua que el plazo (30 min) se retoma (`JobRunner`, con un `updateMany` condicional);
    - las nocturnas se lanzan cada hora entre las 0 y las 5. Como la clave es el día, solo trabaja la primera, y las demás retoman una ejecución abandonada;
    - las de cada 15 min no lo necesitan: el siguiente cuarto tiene otra clave.
  - **Despliegues**:
    - `enableShutdownHooks()`;
    - `TRUST_PROXY` con el número de saltos (`2` = balanceador + nginx);
    - `DATABASE_POOL_SIZE` para el pool de Prisma.
  - **CI**: el `compose-smoke` levanta dos réplicas desde una BD vacía (`docker-compose.scale.yml`): las migraciones se aplican una sola vez y la API y Socket.IO responden por nginx. El e2e `multi-instance.e2e-spec.ts` arranca dos apps sobre la misma BD.
- **Consecuencias**:
  - La BD tiene que admitir N × (`DATABASE_POOL_SIZE` + 3) conexiones.
  - Con varias instancias hace falta el almacenamiento S3: el `local` está en el disco de cada una.
  - Los límites de subida (caché de 30 s) y la revocación (`REVOCATION_SYNC_SECONDS`) tardan unos segundos en llegar a las demás instancias. La revocación cierra los sockets de todas al instante, a través del adaptador.
  - Sin Redis: si el volumen creciera mucho, el adaptador y el limitador se podrían pasar a Redis sin tocar el resto.

## ADR-086 · Cuestionario final sin conexión

- **Contexto**:
  - el cuestionario final (RF-15, ADR-034) solo se podía enviar con conexión: sin red, el paciente veía un error de red y perdía lo que había respondido;
  - la pantalla tampoco cargaba si nunca se había abierto con red, aunque el paquete sin conexión ya traía las preguntas;
  - las sesiones y las valoraciones ya pasaban por la cola (ADR-046).
- **Decisión**:
  - **El mismo camino que las sesiones**: las respuestas **siempre** van por `SyncQueue` como `QUESTIONNAIRE_RESPONSE`, con el id del cliente y la hora del dispositivo, con red o sin ella. En el servidor, la operación no tiene sesión, así que `SyncOperation.sessionId` admite nulos.
  - **Una sola regla** (`QuestionnairesService.respond`), tanto en el envío directo como desde la cola:
    - **plan**: es del paciente y tiene el cuestionario pedido y sin responder. **No se mira el estado del plan** (decisión del usuario): si el fisio lo cerró mientras el paciente respondía sin conexión, las respuestas se guardan igualmente y salen en el detalle del plan;
    - **plantilla**: es la versión que vio el paciente (cualquiera de tipo `FINAL`, no solo la activa), y las respuestas se validan contra sus preguntas;
    - **ya respondido**: 409 `CONFLICT` (por ejemplo, desde otro dispositivo); sin petición, 404;
    - **hora**: `submittedAt` es la del dispositivo, nunca futura y nunca anterior a la petición.
  - **App**:
    - `/questionnaires/pending` se construye con el paquete sin conexión;
    - una respuesta en la cola quita el cuestionario de la lista y de Inici;
    - la pantalla dice «desades sense connexió» cuando quedan en la cola;
    - un rechazo en segundo plano tiene su propio aviso.
- **Consecuencias**:
  - El endpoint directo (`POST /questionnaires/:id/responses`) se mantiene para las versiones anteriores de la app.
  - Los adjuntos de la valoración siguen necesitando conexión (resuelto en la Fase 17, ADR-087).

## ADR-087 · Adjuntos de la valoración sin conexión

- **Contexto**:
  - las fotos y los vídeos de la valoración (ADR-044) solo se podían adjuntar con conexión: cada fichero se subía al elegirlo y la valoración llevaba sus ids;
  - la valoración valida sus adjuntos todo o nada y, una vez enviada, no admitía más. Esperar a subir un vídeo retrasaría la valoración y la alerta;
  - los almacenes cifrados de `LocalDb` (ADR-076) guardan JSON: no podían guardar ficheros.
- **Decisión**:
  - **Primero la valoración** (decisión del usuario):
    - la valoración se envía sola, con la alerta si es baja, y los ficheros van en otra operación de la cola, `FEEDBACK_ATTACHMENTS` (`{ feedbackId, attachmentIds }`), que los añade a la valoración ya guardada;
    - el servidor admite pedir subidas a una sesión ya valorada mientras la valoración tenga menos de 3 adjuntos;
    - `attachToFeedback` comprueba los mismos requisitos que la valoración (`FEEDBACK`, `READY`, del paciente y de esa sesión), no deja pasar de 3 y actualiza el número de adjuntos de la alerta. Repetir el enlace no da error.
  - **El fichero, cifrado en el dispositivo** (decisión del usuario: fotos y vídeos):
    - `LocalDb` v2 añade el almacén `attachments`, con `putFile`/`getFile`;
    - en nativo, AES-GCM sobre los bytes (`sealBytes`), con la clave del dispositivo; en la web, tal cual; si no se puede cifrar, solo en memoria;
    - antes de guardar se comprueban el tipo, el tamaño (los límites del paquete, `uploadLimits`, o los de por defecto) y el espacio.
  - **Un solo camino**: con red o sin ella, los ficheros se guardan al elegirlos y la cola los sube. Desaparece la subida al elegir.
  - **La cola**:
    - el lote se corta antes de la primera operación con ficheros pendientes;
    - los ficheros se suben aparte (pedir, subir y confirmar), sin hacer esperar a quien envió la valoración, y después se envía el enlace;
    - el `assetId` pedido se guarda: al retomar, primero se confirma;
    - un error de red o del servidor se reintenta; un rechazo (400/409/422 o 4xx del almacenamiento) descarta ese fichero y se avisa al paciente.
  - **Autodiagnóstico nativo** (ADR-080): comprueba también que el almacén de ficheros queda cifrado.
- **Consecuencias**:
  - El fisio ve la valoración antes que sus fotos. La alerta se actualiza cuando llegan.
  - Un vídeo de 50 MB se cifra entero en memoria. Los límites que suba la administración también aumentan esa memoria.
  - Los `MediaAsset` que no llegan a enlazarse (por ejemplo, porque el paciente cierra la sesión a medias) siguen dependiendo de la regla del bucket (`DEPLOY.md`). _Resuelto en ADR-090: la API los borra a los 7 días._

## ADR-088 · Textos legales en castellano e inglés

- **Contexto**:
  - la interfaz y el contenido del seed están en catalán, castellano e inglés, pero los cuatro textos legales (aviso legal, privacidad, consentimiento informado y datos de salud) solo estaban en catalán;
  - quien usaba la app en castellano o en inglés los leía y los aceptaba en catalán, porque la API vuelve al catalán si no hay versión en su idioma.
- **Decisión**:
  - **Traducciones**:
    - `docs/legal/es/` y `docs/legal/en/` tienen la traducción de cada texto de `docs/legal/ca/`, que sigue siendo la fuente;
    - las traducciones van marcadas, como los originales, como pendientes de revisión jurídica.
  - **La misma versión** (`1.0`; desde ADR-091, la `1.1`) en los tres idiomas:
    - los consentimientos se comparan por versión (`ConsentsService`), así que cambiar de idioma no pide volver a aceptar nada;
    - una versión nueva se tendrá que publicar en los tres idiomas a la vez.
  - **Seed**: carga todos los idiomas (`prisma/legal-texts.ts`). `legal-texts.spec.ts` comprueba que cada texto catalán tiene su traducción con el mismo tipo, la misma versión y los mismos campos (`{{ENTITAT}}`, `{{ADREÇA}}`, `{{EMAIL_DPD}}`).
- **Consecuencias**:
  - El paquete de contenido ya exportaba todos los idiomas, pero solo publica los textos de un tipo si la instalación no tiene ninguno. Una instalación nueva recibe los tres idiomas; en una que ya tenga los textos en catalán, las traducciones se publican desde el backoffice (Administració → Textos legals) con la misma versión.
  - Queda para la revisión jurídica decidir qué versión prevalece si hay discrepancias entre idiomas.

## ADR-089 · Mensajes de error en el idioma de la petición

- **Contexto**:
  - la API escribía sus mensajes de error (unos 160) solo en catalán (ADR-052);
  - por eso, en castellano y en inglés los clientes mostraban un texto genérico por código. Por ejemplo, «Aquesta sessió encara no toca» llegaba como «Esta sesión no está disponible ahora mismo», y el usuario no sabía el motivo concreto.
- **Decisión**:
  - **`ApiException(status, code, { ca, es, en }, details?)`**:
    - el mensaje es un `ErrorText` con los tres idiomas, así que el compilador no deja lanzar un error sin traducir;
    - se escribe donde se lanza el error, y los mensajes con datos (un máximo, un tipo MIME, un email) llevan una plantilla en cada idioma;
    - el cuerpo por defecto (`getResponse()`, `message`) sigue en catalán, así que no cambian los registros, la CLI ni los tests;
    - `bodyFor(locale)` da el cuerpo en otro idioma.
  - **`ApiExceptionFilter`**:
    - responde en el idioma de la petición (`requestLocale`: `?locale=` o `Accept-Language`, que las dos apps envían siempre);
    - las `HttpException` que no son nuestras (una ruta que no existe, el límite de peticiones) llevan el texto genérico del código (`errorText` de `@e-rehab/shared`), en lugar del inglés de Nest.
  - **Otros errores**: los del parser del cuerpo (413 y JSON no válido) y el `ValidationPipe` también siguen el idioma de la petición.
  - **`/sync`**:
    - los rechazos van en el idioma del lote;
    - el texto que se guarda (`SyncOperation.errorMessage`) es el de la primera petición, y las repeticiones lo devuelven igual.
  - **Clientes**: `apiErrorMessage` aplica la misma regla en los tres idiomas:
    - el mensaje del servidor;
    - salvo los códigos que tienen un texto propio de la app, más orientado al usuario (credenciales, correo sin confirmar, sesión caducada, validación, permisos, no encontrado…). Son los mismos en los que el catalán ya lo hacía;
    - si el mensaje llega vacío, el texto del código.
  - **Avisos de la cola sin conexión** (`rejectionReason`): muestran el mensaje del servidor en cualquier idioma.
  - **Catálogo `ERRORS`**: tiene todos los códigos en los tres idiomas (lo comprueba `i18n.spec.ts`).
- **Consecuencias**:
  - Un error nuevo necesita sus tres textos. Se traducen con el mismo estilo que las apps: castellano de España tuteando e inglés británico.
  - Al traducir el 404 del catálogo se corrigió la concordancia en catalán: «Zona no trobada», en lugar de «Zona no trobat».
  - La CLI y los registros siguen en catalán.
  - Una versión antigua de la app no cambia: en castellano e inglés sigue mostrando el texto del código.

## ADR-090 · Limpieza de los ficheros sin enlazar

- **Contexto**:
  - un fichero se sube en tres pasos (ADR-027) y después se enlaza a algo: un mensaje del chat, una valoración, la foto de perfil, un ejercicio o un patrocinador;
  - los que nunca se enlazan se quedaban para siempre: una subida sin confirmar, una foto del chat que no se llegó a enviar, un vídeo sustituido o los adjuntos de una valoración borrada;
  - algunos son datos de salud que no forman parte de ningún historial (minimización, RGPD), y ocupan espacio;
  - `DEPLOY.md` lo dejaba en manos de una regla del bucket, que no se puede aplicar: el bucket no sabe qué ficheros están enlazados, los ficheros van directamente a su carpeta definitiva y en local no hay reglas.
- **Decisión**: una tarea nocturna de la API, `MediaCleanupService`, borra el registro y el objeto de:
  - las subidas `PENDING` de más de 24 h (la ventana para confirmar es de 30 min) y las filas `REJECTED` de más de 24 h;
  - los ficheros `READY` que no usa nada:
    - **del paciente** (`CHAT`, `FEEDBACK` y `PROFILE`), a los 7 días, que dan margen a la cola sin conexión para enviar el enlace (ADR-087);
    - **de contenido** (`CATALOG` y `BRANDING`), a los 30 días, por si un editor tiene el fichero en un formulario sin guardar.
  - **Plazo**: se cuenta desde la subida. No se guarda cuándo un fichero dejó de estar enlazado, y no hace falta: sin una biblioteca de ficheros, nada puede volver a enlazar uno que ya se ha soltado.
  - **Seguridad del borrado**: primero la fila, con la misma condición en la sentencia (si alguien lo enlaza a la vez, no se borra); después, el objeto. Si falla el objeto, se cuenta y queda en el registro de la API.
  - **Enlaces sin clave foránea**: la foto de perfil (por la clave, `PatientProfile.photoKey`) y los logotipos (ids en `AppSetting`) se comprueban aparte.
  - **Programación**: como las demás nocturnas (ADR-085): cada hora de 0:30 a 5:30, una vez al día (`JobRunner`), con un máximo de 1000 ficheros por ejecución.
  - **Auditoría**: una entrada `media.purged` sin actor y solo con los totales.
- **Consecuencias**:
  - Si se añade un ámbito o un enlace nuevo a `MediaAsset`, hay que añadirlo a las condiciones de `MediaCleanupService`; si no, sus ficheros se borrarían.
  - Si la cola sin conexión envía el enlace de un adjunto después de 7 días, el servidor lo rechaza y la app avisa de que el fichero se ha descartado.
  - **Fuera de alcance**: los objetos que quedan en el almacenamiento sin registro (p. ej., porque falló su borrado). Para encontrarlos habría que listar el bucket entero.

## ADR-091 · Especificación propia y textos legales 1.1

- **Contexto**:
  - el repositorio citaba el trabajo académico del que salió el proyecto: guardaba su PDF en `docs/`, daba el título, la autoría y la universidad en el README y en la especificación, y remitía a sus anexos, tablas y figuras en la documentación y en los comentarios del código;
  - los pacientes veían dos de esas citas: la pantalla «Sobre e-Rehab» y la nota inicial de los cuatro textos legales.
- **Decisión** (del usuario): quitar todas las referencias.
  - La especificación propia es la única, y se retira el PDF.
  - Las citas de tablas, anexos y figuras se sustituyen por el identificador del requisito (p. ej., RF-BO-5) o se quitan.
  - «Sobre e-Rehab» solo describe la app.
  - La nota inicial de los textos legales solo dice que están pendientes de revisión (y, en castellano e inglés, que son una traducción).
  - **Versión 1.1**: los textos legales pasan a la `1.1` en los tres idiomas, así que cada usuario los vuelve a aceptar al entrar.
- **Consecuencias**:
  - El historial de git y las PR anteriores conservan las referencias y el PDF: no se reescribe el historial.
  - En una instalación que ya tenga la `1.0`, el seed añade la `1.1`. En producción, se publica desde el backoffice (Administració → Textos legals), porque el paquete de contenido solo publica los textos de un tipo si la instalación no tiene ninguno (ADR-088).

## ADR-092 · Selectores de fecha y hora del backoffice

- **Contexto**:
  - las fechas y las horas del backoffice eran campos nativos (`type="date"`, `"time"` y `"datetime-local"`, 11 campos en 7 pantallas), y el navegador los pinta en su propio idioma, no en el que se elige en el backoffice;
  - con un navegador en inglés de EE. UU. salían «12/08/2026» y «06:00 PM», y un fisio podía confundir el 8 de diciembre con el 12 de agosto al programar una tele-consulta o un plan.
- **Decisión** (del usuario): los selectores de Angular Material (`matDatepicker` y `matTimepicker`), con el formato del idioma del backoffice.
  - **`ErDateAdapter`** (`core/date-adapter.ts`, sobre el `NativeDateAdapter`):
    - lee lo que se escribe como día/mes/año (el nativo usa `Date.parse`, al estilo de EE. UU.) y también `aaaa-mm-dd`, siempre en hora local;
    - lee como valor los textos de los formularios (`aaaa-mm-dd`, `HH:mm`, `aaaa-mm-ddTHH:mm`);
    - la semana empieza en lunes.
  - **Formatos** (`ER_DATE_FORMATS`, con `Intl`): dd/mm/aaaa y 24 h en los tres idiomas (ca-ES, es-ES, en-GB).
  - **Idioma**:
    - `DatePickerLocale` cambia el idioma del adaptador cuando cambia el del backoffice. Va en `provideI18n()`, junto con el adaptador, así que también lo tienen los tests de componentes.
    - Las etiquetas del calendario (`ErDatepickerIntl`) las da cada pantalla que usa `matDatepicker`, con `providers: [provideDatepickerIntl()]`. Darlas al arrancar metía casi todo el código del calendario en el paquete inicial (de 754 kB a 1,01 MB). Así solo crece 31 kB.
    - Se importan las piezas sueltas (`MatDatepicker`, `MatDatepickerInput`, `MatDatepickerToggle`…), no `MatDatepickerModule`: el módulo trae su propio `MatDatepickerIntl`, que quedaría en inglés.
    - El botón de las horas lleva un `aria-label` traducido.
  - **Los formularios siguen trabajando con texto**: al cargar se muestran bien gracias a `deserialize`; al editar, el selector deja un `Date` (`DateValue`). Se pasa a texto al enviar con `isoDate` y `hourMinute`, y la hora se valida con `validTime`.
  - **Entrada en vigor de un texto legal**: fecha y hora en dos campos sobre el mismo control.
- **Consecuencias**:
  - El formato ya no depende del navegador.
  - Se puede escribir la fecha (`8/12/2026`) y la hora (`03:47`): los e2e siguen rellenándolas con `aaaa-mm-dd` y `HH:mm`.
  - Un campo de fecha u hora nuevo del backoffice tiene que usar estos selectores, nunca uno nativo.

## ADR-093 · Nombre de la app: Fisiorecuperación

- **Contexto**: la app, el backoffice, los correos, los textos legales y el vídeo de demostración decían «e-Rehab», un nombre de trabajo. El usuario quiere que la app se llame **Fisiorecuperación**.
- **Decisión** (del usuario): «Fisiorecuperación», con F mayúscula y tilde, en todo lo que se ve y en los tres idiomas (es un nombre propio, no se traduce).
  - **Una sola fuente**: `APP_NAME` (`@e-rehab/shared`). La usan el splash, la bienvenida, Inicio, la barra y los títulos del backoffice, los correos, el PDF de los datos, el calendario y Swagger.
  - **Textos**: los de la app, del backoffice y de la API, en ca/es/en. En catalán sin elisión: «de Fisiorecuperación», «l'equip de Fisiorecuperación».
  - **Nativo y web**: nombre de la app en Android e iOS, textos de los permisos, `manifest.webmanifest` y `index.html`.
  - **Ficheros que se descargan**, sin tilde: `fisiorecuperacion.ics`, `fisiorecuperacion-dades-<data>.pdf|json` y `fisiorecuperacion-estudi-<data>.csv|json`. El `PRODID` del calendario también va sin tilde.
  - **Valores por defecto**: emisor del TOTP y remitente del correo (`TOTP_ISSUER`, `SMTP_FROM`). Las instalaciones que los fijen en el entorno los tienen que cambiar ellas.
  - **Textos legales 1.2**: privacidad, consentimiento informado y aviso legal nombran la app, así que pasan a la 1.2 en los tres idiomas, y cada usuario los vuelve a aceptar. El de datos de salud no cambia (1.1).
  - **Vídeo de marcador de posición** (ADR-029): se regenera con ffmpeg (VP8, 480×270, 4 s, 30 fps), con el mismo aspecto y el nombre nuevo. El seed lo vuelve a subir si el fichero guardado no tiene el mismo tamaño, para que las instalaciones de desarrollo también lo cambien.
  - **Título**: el nombre es 2,5 veces más largo. En el splash y en Inicio el tamaño se adapta a la pantalla (`clamp(2rem, 10vw, 3rem)`), y con el texto grande se parte en lugar de desbordar.
- **Lo que no cambia**: los identificadores internos que no ve nadie. Cambiarlos rompería instalaciones, datos o reproducibilidad:
  - los paquetes `@e-rehab/*`;
  - el `appId` `cat.erehab.app` (sería otra app en las tiendas);
  - la BD local de la app;
  - la cabecera CSRF, el emisor del JWT y el `service` de `/health`;
  - los nombres de BD, usuarios y _bucket_;
  - las sales de las URL firmadas y de los seudónimos, y la semilla del estudio;
  - los formatos del paquete de contenido y de la exportación de datos;
  - el `uid` de los eventos del calendario.
- **Consecuencias**:
  - En el escritorio del móvil, el nombre puede salir cortado («Fisiorecupera…»).
  - En una instalación que ya tenga la 1.1, el seed añade la 1.2. En producción, se publica desde el backoffice.
  - El cuestionario final de las instalaciones existentes conserva su texto hasta que se publique una versión nueva.
  - Las ADR y las entradas de `PROGRESS.md` anteriores conservan «e-Rehab» como historia.
