# Despliegue de Fisiorecuperación

Cómo poner Fisiorecuperación en producción:

- la API y el backoffice en contenedores;
- la app de paciente como web y como apps nativas de iOS y Android;
- la base de datos, los ficheros, el correo y los avisos push.

La seguridad está en [SECURITY.md](SECURITY.md) y la protección de datos en [RGPD.md](RGPD.md). Lo que no se puede hacer en la máquina de desarrollo (no hay Docker, ni Xcode, ni el SDK de Android; ADR-013) lo valida GitHub Actions.

## Piezas

| Pieza                 | Cómo se despliega                                                        | Notas                                                                                |
| --------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| API (NestJS)          | Imagen `apps/api/Dockerfile` (usuario `node`)                            | Aplica las migraciones al arrancar (`start:prod`). **Una sola instancia** (ADR-066). |
| Backoffice            | Imagen `apps/backoffice/Dockerfile` (nginx sin privilegios, puerto 8080) | Hace de proxy de `/api` al contenedor de la API. CSP con `MEDIA_ORIGIN`.             |
| App de paciente (web) | Estáticos de `pnpm --filter @e-rehab/mobile build`                       | Necesita un proxy `/api` en el mismo origen (ver abajo).                             |
| Apps nativas          | Proyectos `apps/mobile/android` y `apps/mobile/ios`                      | Llaman a la API por su URL (`ER_API_URL`).                                           |
| PostgreSQL 18         | Servicio gestionado (UE)                                                 | Copias de seguridad diarias y PITR.                                                  |
| S3                    | Bucket privado (UE), con SSE                                             | MinIO o cualquier S3 compatible.                                                     |
| SMTP                  | Proveedor con SPF y DKIM                                                 | Correos sin datos de salud.                                                          |
| Firebase (opcional)   | Proyecto con FCM y la clave APNs                                         | Avisos push (ADR-072).                                                               |

## Variables de entorno de la API

El esquema validado está en `apps/api/src/config/env.ts` y los ejemplos en `.env.example`. En producción (`NODE_ENV=production`) la API **no arranca** si:

- los secretos son los de desarrollo;
- el correo es `memory`;
- falta la configuración de S3 o de FCM que se haya pedido.

| Grupo         | Variables                                                                                                                                                                                                                                                                             | Producción   |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Básicas       | `NODE_ENV=production`, `API_PORT`, `APP_VERSION`, `DATABASE_URL`                                                                                                                                                                                                                      | Obligatorias |
| Orígenes      | `CORS_ORIGINS`: el backoffice, la app web y, para las apps nativas, `capacitor://localhost` y `https://localhost`                                                                                                                                                                     | Obligatoria  |
| URLs públicas | `APP_PUBLIC_URL`, `BACKOFFICE_PUBLIC_URL`, `API_PUBLIC_URL` (enlaces de los correos y del calendario)                                                                                                                                                                                 | Obligatorias |
| Secretos      | `JWT_ACCESS_SECRET` (`openssl rand -base64 48`), `DATA_ENCRYPTION_KEY` (`openssl rand -base64 32`, **guarda una copia fuera de línea**)                                                                                                                                               | Obligatorias |
| Sesiones      | `JWT_ACCESS_TTL_SECONDS`, `REFRESH_TTL_DAYS`, `REFRESH_TTL_HOURS_PROFESSIONAL`, `COOKIE_SECURE` (por defecto activada), `REFRESH_COOKIE_PATH`                                                                                                                                         | Por defecto  |
| Proxy         | `TRUST_PROXY=true` detrás del proxy TLS                                                                                                                                                                                                                                               | Recomendada  |
| Límites       | `RATE_LIMIT_PER_MINUTE`, `AUTH_RATE_LIMIT_PER_MINUTE`, `JSON_BODY_LIMIT`, `REVOCATION_SYNC_SECONDS`                                                                                                                                                                                   | Por defecto  |
| Documentación | `API_DOCS_ENABLED` (por defecto, desactivada en producción)                                                                                                                                                                                                                           | —            |
| Ficheros      | `STORAGE_DRIVER=s3`, `S3_ENDPOINT`, `S3_PUBLIC_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_FORCE_PATH_STYLE`, **`S3_SSE=AES256`** (o `aws:kms` con `S3_SSE_KMS_KEY_ID`), `S3_CONFIGURE_CORS`, `MEDIA_URL_TTL_SECONDS` y los límites `MEDIA_*`/`CHAT_*` | Obligatorias |
| Correo        | `MAIL_TRANSPORT=smtp`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`                                                                                                                                                                             | Obligatorias |
| Push          | `PUSH_DRIVER=fcm`, `FCM_PROJECT_ID`, `FCM_SERVICE_ACCOUNT` (JSON en base64)                                                                                                                                                                                                           | Si hay push  |
| Google        | `GOOGLE_CLIENT_IDS` (solo para la web: en las apps nativas no está disponible)                                                                                                                                                                                                        | Opcional     |
| Legal         | `LEGAL_ENTITY`, `LEGAL_ADDRESS`, `LEGAL_DPO_EMAIL` (sin las dos primeras, los textos legales muestran un marcador en su idioma)                                                                                                                                                       | Obligatorias |
| Jobs          | `JOBS_ENABLED=true`                                                                                                                                                                                                                                                                   | Por defecto  |

Los secretos van en el gestor de secretos de la plataforma, nunca en el repositorio ni en la imagen.

## Contenedores

```bash
docker build -f apps/api/Dockerfile -t e-rehab-api .
docker build -f apps/backoffice/Dockerfile -t e-rehab-backoffice .
```

- **API**: escucha en el 3000. El healthcheck usa `/health` y la readiness `/health/ready` (BD y almacenamiento). Al arrancar ejecuta `prisma migrate deploy`.
- **Backoffice**: escucha en el **8080**. `MEDIA_ORIGIN` es el origen de las URLs firmadas de los ficheros (por ejemplo `https://e-rehab.s3.eu-south-2.amazonaws.com`). Hace de proxy de `/api/` a `http://api:3000/`, con el WebSocket del chat.
- **Referencia**: `docker-compose.yml` con el perfil `app` (MinIO con SSE y una clave KMS de desarrollo). La CI lo levanta en el job `compose-smoke`, que comprueba la salud, las cabeceras y que no corren como root.

## Base de datos

- **Migraciones**: solo `prisma migrate deploy`, que lanza la API al arrancar. **Nunca** `migrate reset` ni `migrate dev` en producción.
- **Seed**: `pnpm db:seed` es **solo para la demo**, porque crea usuarios con la contraseña `erehab-dev-2026` y contenido clínico de demostración. No se ejecuta en producción.
- **Copias de seguridad**:
  - `pg_dump` diario cifrado y PITR (WAL) con retención acordada con el DPD;
  - restaurar una copia cada trimestre para comprobarla;
  - la `DATA_ENCRYPTION_KEY` se guarda aparte: sin ella, los campos cifrados de la copia no sirven.

## Puesta en marcha (primera vez)

En producción no se carga el seed: una base de datos nueva no tiene usuarios, textos legales, cuestionario ni catálogo. Se pone en marcha con la CLI de la API (ADR-078), que va en la imagen:

```bash
cli() { docker compose exec api node dist/cli/main.js "$@"; }   # o el equivalente de tu orquestador
cli help
```

1. **Desplegar**. La API aplica las migraciones al arrancar.
2. **Primer ADMIN**:

   ```bash
   cli admin:create --email coordinacio@centre.cat --name "Coordinació Fisiorecuperación"
   ```

   Crea la cuenta y le envía el enlace para elegir la contraseña, que caduca en una hora (después: «He oblidat la contrasenya» en el backoffice). En el primer acceso hay que dar de alta el TOTP. Necesita el SMTP configurado.

3. **Cuentas profesionales**: el ADMIN las crea en el backoffice (Administració → Usuaris). Para importar hacen falta, como mínimo:
   - un CONTENT_EDITOR o ADMIN, que consta como autor;
   - el fisioterapeuta que ha firmado el [dosier de validación clínica](VALIDACION-CLINICA.md), que consta como validador.
4. **Contenido validado** (ADR-079). Se exporta del entorno donde el equipo clínico ha corregido y publicado el contenido (preproducción) y se copia al contenedor:

   ```bash
   # En preproducción
   docker compose exec api node dist/cli/main.js content:export --out /tmp/paquet
   docker compose cp api:/tmp/paquet ./paquet
   # En producción
   docker compose cp ./paquet api:/tmp/paquet
   cli content:import --from /tmp/paquet --author editora@centre.cat --validator fisio@centre.cat --dry-run
   cli content:import --from /tmp/paquet --author editora@centre.cat --validator fisio@centre.cat
   ```

   - **Qué incluye el paquet**:
     - el catálogo publicado, con los vídeos y las miniaturas;
     - los textos legales vigentes y el cuestionario final activo, que solo se publican si producción no tiene ninguno de ese tipo;
     - las respuestas rápidas compartidas, con sus traducciones.
   - **Validación previa**: antes de escribir nada se comprueban todos los ficheros (tamaño, `sha256` y tipo real). Se rechaza el contenido que conserve la marca de demostración.
   - **Qué escribe**: lo importado queda publicado, con el validador indicado y una nota en el historial editorial. Nunca borra nada.

5. **Comprobación**:

   ```bash
   cli check
   ```

   Lista lo que falta para abrir, como los textos legales, el cuestionario, el catálogo publicado o el SMTP, y acaba con el código 1 si hay algún error. También avisa de las cuentas o del contenido de demostración.

6. **Ajustes** en el backoffice: los enlaces de la app, el horario del chat, los límites de los ficheros y los patrocinadores.

La CI ensaya este recorrido en cada cambio, con el build real y una BD vacía, hasta que un paciente ve su primera sesión (ADR-082). Para repetirlo en local: `pnpm --filter @e-rehab/api build && pnpm --filter @e-rehab/api fresh-install`.

### Actualizar el contenido

El mismo `content:export` / `content:import`: crea lo nuevo, actualiza lo que ha cambiado (lo vuelve a validar con `--validator`) y deja igual el resto. Primero, siempre `--dry-run`. Las versiones nuevas de los textos legales y del cuestionario se publican en el backoffice, porque publicar una versión nueva pide a los usuarios que la vuelvan a aceptar. Los textos legales están en catalán, castellano e inglés (ADR-088): una versión nueva se publica en los tres idiomas con el mismo número. En una instalación que solo tenga los textos en catalán, las traducciones se añaden desde el backoffice con la misma versión, y así nadie tiene que volver a aceptarlos.

Las respuestas rápidas compartidas también se pueden editar en el backoffice (Administració → Respostes ràpides, ADR-084). Al importar se emparejan por el título en catalán: si en producción se ha cambiado el título, el paquete crea otra respuesta en lugar de actualizarla. Si una respuesta del paquete no trae alguna traducción, la importación la quita.

## Almacenamiento (S3)

1. **Bucket privado**: bloqueo del acceso público y política solo para el usuario de la API.
2. **Cifrado por defecto** del bucket (SSE-S3 o SSE-KMS), además de `S3_SSE`, que lo exige en cada subida (ADR-068).
3. **CORS**: la API lo configura al arrancar con `CORS_ORIGINS` (GET, HEAD y POST). Si el proveedor no admite `PutBucketCors`, como MinIO (lo avisa en el log), hay que configurarlo a mano. En MinIO: `mc admin config set <alias> api cors_allow_origin="https://backoffice…,https://app…,capacitor://localhost,https://localhost"`.
4. **Ciclo de vida**: no hace falta ninguna regla para los ficheros. La API borra cada noche las subidas sin completar y los ficheros que no usa nada (ADR-090): los del paciente a los 7 días y los del catálogo y los logotipos a los 30. Si activas el versionado del bucket para recuperar borrados accidentales, añade una regla que borre las versiones antiguas (p. ej., a los 30 días); si no, los ficheros borrados seguirán ocupando espacio.
5. **Vídeos del catálogo**: súbelos en **MP4 (H.264 + AAC)**. Los WebM no se reproducen en los iPhone con iOS anterior al 17.4: el CMS lo avisa al subirlos, `check` cuenta los que hay publicados y la app enseña un mensaje en lugar del reproductor (ADR-083). El vídeo de demostración es WebM. Los vídeos de un iPhone (`.mov`, HEVC) hay que exportarlos antes en MP4.
6. **Subtítulos**: un fichero **WebVTT** (`.vtt`, UTF-8, como mucho 512 kB) por idioma, en la ficha del ejercicio del CMS (sección «Subtítols»). La app muestra los del idioma del paciente y deja elegir los otros en el reproductor. Los vídeos con voz los necesitan (WCAG 1.2.2); en los que no tienen audio, la descripción escrita es la alternativa.

## TLS, proxy y dominios

- **TLS**: todo el tráfico va por TLS (1.2+) con un proxy (nginx, Traefik o el balanceador del proveedor) que termina el TLS y reenvía `X-Forwarded-For` (`TRUST_PROXY=true`). HSTS en el dominio.
- **WebSocket**: el proxy tiene que pasar el _upgrade_ en `/socket.io` (o en `/api/socket.io`, por el backoffice).
- **Dominios sugeridos**: `backoffice.<dominio>` (contenedor del backoffice), `app.<dominio>` (app web) y `api.<dominio>` (API, para las apps nativas y los feeds del calendario).

### App de paciente en la web

El build (`apps/mobile/dist/mobile/browser`) es una SPA con service worker que llama a `/api` en el mismo origen. Ejemplo de nginx:

```nginx
location /api/ { proxy_pass http://api:3000/; proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade";
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; }
location = /ngsw-worker.js { add_header Cache-Control "no-cache"; try_files $uri =404; }
location / { try_files $uri $uri/ /index.html; }
```

Añade las mismas cabeceras de seguridad que el backoffice (`apps/backoffice/nginx/security-headers.inc.template`). Si se usa Google Sign-In, la CSP tiene que admitir `https://accounts.google.com` en `script-src`, `frame-src` y `connect-src`.

## Escalado y tareas programadas

- **Varias instancias** (ADR-085): la API se puede escalar sin cambiar nada del código. El chat (salas y presencia, con el adaptador de Socket.IO para PostgreSQL), el límite de peticiones, la revocación y las tareas se comparten a través de la BD. Lo que pide la infraestructura:
  - **Afinidad de sesión** en el balanceador de `api.<dominio>` y del backoffice (por cookie o por IP): el chat usa WebSocket, pero si la red no lo deja, hace _polling_, y entonces todas las peticiones de un cliente tienen que llegar a la misma instancia. El nginx del backoffice ya lo hace (`hash $binary_remote_addr`). Para probarlo en local: `docker compose -f docker-compose.yml -f docker-compose.scale.yml --profile app up -d --scale api=2`.
  - **`TRUST_PROXY`** con el número de proxys delante de la API: `true` (o `1`) con nginx; `2` con balanceador + nginx. Si no, el límite por IP tomaría la del proxy y lo compartirían todos los usuarios.
  - **Conexiones a PostgreSQL**: cada instancia abre hasta `DATABASE_POOL_SIZE` (10 por defecto) + 3 (chat). Con N instancias, `max_connections` ≥ N × (pool + 3), más un margen para las migraciones y la CLI.
  - **Ficheros en S3**: el almacenamiento `local` está en el disco de cada instancia.
  - **`REVOCATION_SYNC_SECONDS` > 0** (5 por defecto): es lo que tardan las demás instancias en rechazar un token revocado. Los límites de subida que se cambian en el backoffice tardan hasta 30 s en llegar a las demás.
  - **Despliegue sin corte**: la API atiende `SIGTERM` y cierra las conexiones antes de salir. Las migraciones de `migrate deploy` se serializan si arrancan dos réplicas a la vez.

- **Jobs**: con `JOBS_ENABLED=true` se ejecutan cada noche (sesiones perdidas, cuestionario final y purga de la analítica) y cada 15 min (SLA del chat y recordatorios de las tele-consultas). La tabla `JobRun` impide que se repitan. Las nocturnas se lanzan cada hora entre las 0 y las 5: si la instancia que la hacía se para a mitad, otra la retoma al cabo de 30 min.

## Avisos push (Firebase Cloud Messaging)

1. Crea un proyecto de Firebase (con la región de datos en la UE) y añade:
   - la app de **Android** `cat.erehab.app` → `google-services.json`;
   - la app de **iOS** `cat.erehab.app` → `GoogleService-Info.plist`.

   Sube la **clave APNs** (`.p8`) de Apple Developer a Firebase.

2. **API**: crea una cuenta de servicio con el rol _Firebase Cloud Messaging API Admin_ y descarga el JSON. Configura `PUSH_DRIVER=fcm`, `FCM_PROJECT_ID=<id>` y `FCM_SERVICE_ACCOUNT=$(base64 -w0 cuenta.json)`.
3. **Android**: copia `google-services.json` a `apps/mobile/android/app/` (no se versiona). El plugin de Gradle se aplica solo si el fichero existe.
4. **iOS**:
   - En Xcode, activa **Push Notifications** y **Background Modes → Remote notifications**.
   - Copia `GoogleService-Info.plist` a `ios/App/App/` (no se versiona).
   - Añade el paquete SPM `firebase-ios-sdk` (producto _FirebaseMessaging_). En `AppDelegate.swift`, configura Firebase (`FirebaseApp.configure()`) y, en `didRegisterForRemoteNotificationsWithDeviceToken`, entrega a Capacitor el **token de FCM** (`Messaging.messaging().token`) en lugar del de APNs. Lo explica la guía oficial de Capacitor _Push Notifications – Firebase_.

   Sin este paso, iOS recibe un token de APNs que FCM no acepta.

5. **Compilación**: compila con `ER_PUSH_ENABLED=true` (ver abajo). Las demás compilaciones no registran el dispositivo.

Los avisos no llevan datos de salud. Los tokens que FCM rechaza se borran solos.

## Apps nativas: compilar con Android Studio y Xcode

Los proyectos `apps/mobile/android` y `apps/mobile/ios` están en el repositorio (Capacitor 8, iOS con Swift Package Manager, sin CocoaPods). El código web se copia con `cap sync`. La CI los compila:

- el workflow **Native** compila Android en cada cambio de la app y sube el APK de depuración como artefacto;
- iOS se compila a mano: `gh workflow run native.yml -f ios=true` y `gh run watch`. Los minutos de macOS cuentan ×10.

### Requisitos

|              | Android                                              | iOS                                                         |
| ------------ | ---------------------------------------------------- | ----------------------------------------------------------- |
| Sistema      | Windows, macOS o Linux                               | macOS                                                       |
| Herramientas | Android Studio (Ladybug o posterior), SDK 36, JDK 21 | Xcode 16 o posterior; cuenta de Apple Developer para firmar |
| Comunes      | Node 24.15+, pnpm 12 (`corepack enable`)             | Igual                                                       |

### Pasos

```bash
pnpm install
pnpm --filter @e-rehab/shared build

# Build web + cap sync con la URL de la API (obligatoria en nativo)
ER_API_URL=https://api.<dominio> pnpm --filter @e-rehab/mobile build:native android
ER_API_URL=https://api.<dominio> pnpm --filter @e-rehab/mobile build:native ios   # en macOS

pnpm --filter @e-rehab/mobile cap:open:android   # Android Studio → Run
pnpm --filter @e-rehab/mobile cap:open:ios       # Xcode → elige el equipo de firma → Run
```

- **`ER_API_URL`**: la URL absoluta de la API, con el valor fijado en la compilación. **`ER_PUSH_ENABLED=true`** activa el registro push.
- **Iconos y splash**: se regeneran desde el logo con `pnpm --filter @e-rehab/mobile assets` (las imágenes de origen están en `apps/mobile/resources/`).

### Desarrollo con la API local

- **Android (emulador)**:
  - compila con `ER_API_URL=http://10.0.2.2:3000`; solo las compilaciones de depuración admiten http hacia `10.0.2.2` y `localhost`;
  - con un dispositivo por USB, usa `adb reverse tcp:3000 tcp:3000` y `http://localhost:3000`.
- **iOS (simulador)**: `ER_API_URL=http://localhost:3000` (`NSAllowsLocalNetworking`).
- **En la `.env` de la API**:
  - `CORS_ORIGINS` con `https://localhost` (Android) y `capacitor://localhost` (iOS);
  - `MEDIA_PUBLIC_BASE_URL` y `API_PUBLIC_URL` con la URL absoluta de la API (por ejemplo `http://10.0.2.2:3000`), porque con el almacenamiento local las URLs de los ficheros son relativas y el feed del calendario usa `API_PUBLIC_URL`.

### Versiones y firma

- **Android**:
  - `versionCode` y `versionName` en `android/app/build.gradle`; súbelos en cada publicación.
  - Firma con una _upload key_ propia y _Play App Signing_. El keystore y sus contraseñas no van al repositorio; en la CI irían como secretos cifrados.
  - Release: `./gradlew bundleRelease` (AAB para Google Play).
- **iOS**:
  - _Version_ y _Build_ en el target App de Xcode.
  - Firma automática con el equipo de la entidad.
  - Release: _Product → Archive_ y subida a App Store Connect (TestFlight).

### Autodiagnóstico en el emulador (ADR-080)

La CI arranca una versión de prueba de la app, compilada con `ER_SELFTEST=true`:

- **Android**: en el emulador, en cada cambio de la app (workflow `Native`, job «Android (emulador, autodiagnòstic)»).
- **iOS**: en el simulador, cuando se lanza el workflow a mano (`gh workflow run native.yml -f ios=true`).

La app se comprueba sola y escribe una línea `ER_SELFTEST {…}` en el registro con:

- `webCrypto`: `crypto.subtle` cifra y descifra;
- `secureStorage`: Keychain o Keystore;
- `localDb`: tiene que ser `encrypted`; con `memory` o `plain` la app no cifraría los datos;
- `files`: `Filesystem` y la purga de `exports/`;
- `ready`: la primera pantalla se pinta;
- `timings`: lo que tarda cada prueba. En un emulador recién arrancado, el primer acceso al Keystore puede tardar más de 10 s, y por eso cada paso tiene un máximo de 30 s.

El job falla si `ok` no es `true` y muestra el informe completo. **Nunca publiques una versión compilada con `ER_SELFTEST`.**

### Pruebas manuales en un dispositivo (antes de cada publicación)

En la máquina de desarrollo no hay emulador: estas pruebas se hacen en un dispositivo real o en el emulador del equipo de QA.

- [ ] La pantalla de inicio nativa da paso al splash de la app con los patrocinadores; la barra de estado es legible.
- [ ] Registro, verificación del correo, login, cerrar y volver a abrir la app (la sesión se mantiene, Keychain/Keystore) y cerrar sesión (no se mantiene).
- [ ] **Datos cifrados (ADR-076)**: el autodiagnóstico ya los comprueba en el simulador y en el emulador. En un dispositivo real:
  - con la sesión iniciada y la app cerrada del todo, abrirla en modo avión: el plan y el calendario se ven, porque los datos se han guardado cifrados. Si no se ven, el WebView no puede cifrar y la app trabaja solo en memoria;
  - cerrar sesión y volver a entrar con otra cuenta: no queda nada de la anterior.
- [ ] En Android, `adb shell bmgr backupnow cat.erehab.app` no copia nada (copia de seguridad desactivada).
- [ ] Tras exportar los datos, cerrar y abrir la app: la copia de la caché (`exports/`) ya no está.
- [ ] Bloquear la cuenta desde el backoffice saca la app de la sesión.
- [ ] Sesión de hoy sin conexión (modo avión), valoración, reconexión y sincronización sin duplicados.
- [ ] Recordatorios locales a la hora y con el sonido elegidos; permiso de notificaciones de Android 13+.
- [ ] Push del chat con la app cerrada (si `ER_PUSH_ENABLED`); al tocarlo, se abre el chat.
- [ ] Foto del perfil y adjuntos del chat con la cámara y con la galería.
- [ ] Descargar el `.ics` y la exportación de datos (JSON y PDF): se abre la hoja de compartir.
- [ ] «Unir-se» a una tele-consulta y los enlaces externos se abren en el navegador; `mailto:` abre el correo.
- [ ] Botón atrás de Android; texto grande del sistema (200 %); modo oscuro; VoiceOver o TalkBack en las pantallas principales.

## Publicación en las tiendas (checklist)

**Comunes**:

- [ ] `appId` definitivo (hoy `cat.erehab.app`): no se puede cambiar una vez publicada la app.
- [ ] Textos legales revisados por asesoría jurídica y publicados en la web (política de privacidad con URL pública).
- [ ] Contenido clínico validado por profesionales con el [dosier de validación clínica](VALIDACION-CLINICA.md) firmado: quitar las marcas «Contingut de demostració» solo cuando lo esté.
- [ ] Cuentas de demostración para la revisión (no las del seed) y notas para el revisor: «no sustituye la atención médica», 112 en urgencias.
- [ ] Capturas en ca/es/en y descripción con el aviso médico.

**Google Play**:

- [ ] Formulario _Data safety_: datos de salud, cifrado en tránsito, eliminación de la cuenta.
- [ ] **Enlace web para pedir la supresión de la cuenta**, que Play exige además de la opción en la app.
- [ ] Declaración de **apps de salud**.
- [ ] Justificación de `SCHEDULE_EXACT_ALARM`: recordatorios de las sesiones a la hora elegida.
- [ ] Clasificación de contenido, público objetivo (menores de 16 con tutor), _target API_ vigente y pista de pruebas cerrada antes de producción.

**App Store**:

- [ ] Etiquetas de privacidad: salud, contacto, identificadores y uso, «vinculados a la identidad».
- [ ] Supresión de la cuenta desde la app (ya existe, RF-13).
- [ ] Textos de permisos (`NSCameraUsageDescription`…) y cumplimiento de exportación (`ITSAppUsesNonExemptEncryption=false`, ya en el `Info.plist`).
- [ ] Clasificación por edad.
- [ ] TestFlight con el equipo clínico antes de enviarla a revisión.

## Distintivo AppSalut (Fundació TIC Salut Social)

Lista orientativa para preparar la acreditación. **Comprueba los criterios vigentes** en la web de la Fundació TIC Salut Social antes de presentarla.

| Ámbito                        | Evidencias en Fisiorecuperación                                                                                                                                                                                               |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contenido y seguridad clínica | Flujo editorial con validación por un profesional distinto del autor (ADR-026). Falta: **validación clínica real del catálogo y del cuestionario**, que hoy son contenido de demostración, y las fuentes de cada tratamiento. |
| Usabilidad                    | Diseño según los wireframes, mini-tutoriales y preguntas frecuentes, ca/es/en; pendiente: **pruebas con usuarios** (estudio post-diseño, RF-BO-8).                                                                            |
| Accesibilidad                 | WCAG 2.1 AA verificada con axe en las pantallas principales: modo oscuro, texto al 200 % y teclado en el backoffice (ADR-074).                                                                                                |
| Protección de datos           | [RGPD.md](RGPD.md): base jurídica, consentimientos versionados, derechos desde la app, EIPD (pendiente de hacer), DPD.                                                                                                        |
| Seguridad                     | [SECURITY.md](SECURITY.md): cifrado, autenticación robusta, auditoría, revocación, análisis en la CI. Recomendable: una auditoría o pentest externo.                                                                          |
| Tecnología                    | Funciona sin conexión, apps nativas iOS y Android, API documentada ([API.md](API.md)), interoperabilidad preparada (`HealthRecordConnector`, HL7 FHIR, ADR-075).                                                              |
| Soporte                       | Correo de soporte en la app, horario del chat con respuesta automática y SLA de 48 h.                                                                                                                                         |

## Antes de ir a producción

- [ ] Secretos propios generados y guardados (y copia fuera de línea de `DATA_ENCRYPTION_KEY`).
- [ ] TLS, HSTS, `TRUST_PROXY`, `CORS_ORIGINS` y `MEDIA_ORIGIN` con los dominios reales.
- [ ] Bucket privado con cifrado por defecto, CORS y ciclo de vida.
- [ ] Copias de seguridad programadas y restauración probada.
- [ ] SMTP con SPF y DKIM; `SMTP_FROM` del dominio.
- [ ] Sin seed; cuenta `ADMIN` inicial creada con `admin:create`, TOTP dado de alta y `check` sin errores (ver «Puesta en marcha»).
- [ ] Revisión del DPD de [RGPD.md](RGPD.md), contratos de encargado y EIPD.
- [ ] Monitorización de `/health/ready` y de los logs de la API (sin datos de salud).
