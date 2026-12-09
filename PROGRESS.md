# PROGRESS

Avance de la implementación de Fisiorecuperación, fase a fase.

| Fase                              | Estado                     |
| --------------------------------- | -------------------------- |
| 0. Base                           | ✅ Completada (2026-11-18) |
| 1. Identidad y legal              | ✅ Completada (2026-11-19) |
| 2. Catálogo                       | ✅ Completada (2026-11-19) |
| 3. Planes, calendario y feedback  | ✅ Completada (2026-11-19) |
| 4. Chat                           | ✅ Completada (2026-11-27) |
| 5. Tele Fisio                     | ✅ Completada (2026-11-28) |
| 6. Notificaciones y offline       | ✅ Completada (2026-11-28) |
| 7. Perfil y configuración         | ✅ Completada (2026-11-28) |
| 8. Backoffice completo            | ✅ Completada (2026-11-28) |
| 9. Calidad y entrega              | ✅ Completada (2026-11-29) |
| 10. Cifrado sin conexión (nativo) | ✅ Completada (2026-11-29) |
| 11. Puesta en marcha y contenido  | ✅ Completada (2026-11-29) |
| 12. Verificación nativa en la CI  | ✅ Completada (2026-11-29) |
| 13. Vídeos accesibles             | ✅ Completada (2026-12-04) |
| 14. Respuestas rápidas            | ✅ Completada (2026-12-04) |
| 15. Varias instancias de la API   | ✅ Completada (2026-12-04) |
| 16. Cuestionario sin conexión     | ✅ Completada (2026-12-07) |
| 17. Adjuntos sin conexión         | ✅ Completada (2026-12-07) |
| 18. Limpieza de ficheros          | ✅ Completada (2026-12-08) |

---

## Fase 18 · Limpieza de los ficheros sin enlazar — ✅

Los ficheros que se subían pero no llegaban a enlazarse se quedaban para siempre. Por ejemplo, una subida sin confirmar, una foto del chat que no se llegó a enviar, un vídeo sustituido en el CMS o los adjuntos de una valoración borrada. Algunos son datos de salud que no forman parte de ningún historial. La regla del bucket que proponía `DEPLOY.md` no se podía aplicar, porque el bucket no sabe qué ficheros están enlazados. Ahora una tarea nocturna de la API los borra (ADR-090).

### Hecho

- **`MediaCleanupService`** (`src/storage/`): cada noche, como las demás tareas (una vez al día con `JobRunner`), borra el registro y el objeto de:
  - las subidas sin confirmar (`PENDING`) y las filas rechazadas (`REJECTED`) de más de 24 h;
  - los ficheros del paciente (chat, valoración y foto de perfil) que no usa nada, a los 7 días: margen para la cola sin conexión;
  - los del catálogo y los logotipos que no usa nada, a los 30 días.
- **Sin carreras**: la fila se borra con la misma condición en la sentencia, así que un fichero que se enlaza a la vez no se borra. La foto de perfil (por la clave) y los logotipos (ids en `AppSetting`) se comprueban aparte.
- **Límites y errores**: como mucho, 1000 ficheros por noche. Si falla el borrado de un objeto, se cuenta y queda en el registro de la API.
- **Auditoría**: una entrada `media.purged`, sin actor y solo con los totales.
- **Documentación**: `DEPLOY.md` ya no pide una regla de ciclo de vida para los ficheros (solo para las versiones antiguas, si se activa el versionado). Notas en `RGPD.md` y `SECURITY.md`.

### Verificación

- **Tests nuevos**:
  - `media-cleanup.e2e-spec.ts`:
    - qué se borra y qué se conserva en cada ámbito y estado, dentro y fuera de plazo;
    - lo enlazado de cualquier edad: mensaje, valoración, foto de perfil, vídeo, miniatura, subtítulo y logotipo;
    - los adjuntos de una valoración borrada;
    - la auditoría;
    - un fallo al borrar el objeto;
    - el límite por ejecución.
  - `jobs.e2e-spec.ts`: la tarea `media-cleanup` (`30 0-5 * * *`), una vez al día y con reintento después de un fallo.
  - Cobertura de `media-cleanup.service.ts`: 100 % de las líneas.
- **API**: ✅ 286. `chat.e2e-spec` y `multi-instance.e2e-spec` se cortaron por el fallo de Node en Windows (0xC0000409) y pasaron al repetirlos solos.
- `format:check`, `lint`, `typecheck`, `build` y `fresh-install`: ✅.
- `pnpm e2e`: ✅ 48/48 con `--workers=2`.

---

## Fase 17 · Adjuntos de la valoración sin conexión — ✅

Las fotos y los vídeos de la valoración (tele-fisioterapia asíncrona) solo se podían adjuntar con conexión: sin red, la pantalla decía «cal connexió». Ahora se guardan en el dispositivo (cifrados en nativo) y se suben después de la valoración, también sin conexión (ADR-087).

### Hecho

- **Primero la valoración** (decisión del usuario):
  - la valoración, con la alerta si es baja, llega al fisio en cuanto hay conexión;
  - los ficheros se suben después, en segundo plano, y se añaden a esa valoración con una operación nueva de la cola, `FEEDBACK_ATTACHMENTS`.
- **API**:
  - se pueden pedir subidas para una sesión ya valorada mientras la valoración tenga menos de 3 adjuntos;
  - `attachToFeedback` valida como la valoración (del paciente, de la sesión, confirmados y sin otra valoración), no deja pasar de 3, actualiza el número de adjuntos de la alerta y lo audita. Repetirlo no da error;
  - el paquete sin conexión lleva los límites de los adjuntos (`uploadLimits`);
  - migración: el valor nuevo del enum.
- **El fichero en el dispositivo** (decisión del usuario: fotos y vídeos):
  - `LocalDb` v2 tiene un almacén nuevo, `attachments`: en nativo, cifrado con AES-GCM (`sealBytes`) y la clave del dispositivo; en la web, tal cual; si no se puede cifrar, solo en memoria. Se borra al cerrar sesión;
  - `OfflineAttachments` comprueba el tipo, el tamaño y el espacio antes de guardarlo, y lo sube en tres pasos.
- **La cola** (`SyncQueue`):
  - corta el lote antes de la operación con ficheros y los sube aparte, sin hacer esperar a la pantalla;
  - después envía el enlace;
  - se acuerda del fichero pedido, para retomarlo confirmando primero;
  - reintenta los errores de red y descarta con aviso los que el servidor rechaza.
- **Pantalla de la valoración**:
  - se pueden elegir fotos y vídeos siempre: aviso si el fichero no es válido, es demasiado grande o no cabe en el dispositivo;
  - «S'enviaran després de la valoració, en segon pla»;
  - los ficheros que no se llegan a enviar se borran al salir, y se liberan las vistas previas;
  - un aviso propio si se rechaza un fichero en segundo plano.
- **Autodiagnóstico nativo**: comprueba también que el almacén de ficheros queda cifrado (Android, en la CI).
- **Documentación**: ADR-087, ADR-044 y `SECURITY.md` (el almacén nuevo).

### Tests

- API: ✅ 273 (5 omitidos en local: S3 con MinIO), con el umbral de cobertura cumplido. Son nuevos, en `offline.e2e-spec.ts`:
  - añadir fotos a una valoración ya enviada, con la alerta y el detalle del plan;
  - `DUPLICATE`, y repetir el enlace sin error;
  - el máximo de 3, ficheros de otra sesión, una valoración de otra sesión y otro paciente;
  - los límites en el paquete.
- App: ✅ 164. Son nuevos:
  - `offline-attachments.spec.ts`: guardar con límites y espacio, las tres fases de la subida, retomarla y qué errores se reintentan;
  - la cola en `offline.spec.ts`: primero la valoración y después el fichero y el enlace; un error de red que se retoma; un fichero rechazado y descartado con aviso;
  - `local-db.spec.ts`: los ficheros cifrados en nativo, tal cual en la web y solo en memoria;
  - `feedback.page.spec.ts`: elegir, el aviso de tamaño y el borrado de los ficheros que no se envían;
  - el autodiagnóstico.
- Backoffice: ✅ 138. Shared: ✅ 36.
- `pnpm e2e`: ✅ 48/48 con `--workers=2`. En `offline.spec.ts`:
  - Clara adjunta una foto sin red y el banner cuenta 3 cambios;
  - al volver la red, `/sync` recibe la sesión y la valoración (dos veces, porque se pierde la primera respuesta) y después el enlace;
  - el backoffice muestra «1 adjunt» en la alerta y la foto en el plan.
- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build` y `fresh-install`: ✅.

### Pendiente / avisos

- **Memoria**: un vídeo se cifra entero en memoria (50 MB, con los límites por defecto).
- ~~**Servidor**: los `MediaAsset` que no llegan a enlazarse dependen de la regla del bucket (`DEPLOY.md`).~~ Hecho en la Fase 18 (ADR-090).

### Después: textos en el idioma de quien los ve (2026-12-08)

- **El fallo**: con el backoffice o la app en castellano o en inglés, varios textos del catálogo salían en catalán:
  - el nombre del tratamiento en los planes del backoffice (ficha, detalle, crear, avanzar, decidir…), en sus sesiones y en las alertas;
  - las preguntas del cuestionario final, en la app y en las respuestas que ve el backoffice;
  - en el chat, el título de la tarjeta de ejercicio y el tratamiento de la sesión citada.
- **El arreglo**:
  - los endpoints de planes y alertas del backoffice reciben el idioma de la petición;
  - las alertas resuelven el nombre del tratamiento al listarse (lo guardaban como texto al crearse);
  - el cuestionario pendiente se da en el idioma pedido;
  - el chat usa el idioma del paciente, el de la conversación (ADR-052, ADR-084), para que el mensaje del socket y el que se recarga coincidan.
- **Datos de ejemplo**: los textos libres del seed pasan al castellano (mensajes del chat, comentarios y objetivos, motivos y notas de las teleconsultas, valoraciones clínicas, nombres de los administradores, especialidades, correo de soporte y patrocinador). El catálogo, el cuestionario y las respuestas rápidas siguen en los tres idiomas.
- **Tests**: `plans.e2e-spec.ts` (planes, sesiones, alertas y cuestionario en castellano; sin cabecera, en catalán) y `chat.e2e-spec.ts` (tarjeta de ejercicio en el idioma del paciente, a los dos lados).
- **Tour**: `demo.webp` regrabado con estos arreglos y con el del chat del backoffice (#37): ya no sale texto en catalán en las pantallas en castellano.

### Después: tour en vídeo en el README (2026-12-08)

- **Tour**: `demo.webp` (13 min, con subtítulos y sin sonido) al principio del README. `demo.mp4`, con la voz, no se sube.

### Después: conversación del backoffice que se recargaba sin parar (2026-12-08)

- **El fallo**: con una conversación abierta en el backoffice, los mensajes aparecían y desaparecían varias veces por segundo, y la API recibía peticiones sin parar (la conversación, los mensajes y el `JOIN` del socket).
  - El `effect` de `ConversationPage` llamaba a `BoChatStore.open`, que lee `current()` antes del primer `await`: el efecto quedaba suscrito a `current`.
  - `open` vuelve a fijar `current`, así que el efecto se relanzaba: vaciaba la lista, la volvía a cargar, y así una y otra vez.
  - Sin mensajes no se notaba; se vio en el tour en vídeo.
- **El arreglo**: la llamada va dentro de `untracked`, como en los demás efectos; el efecto solo depende del `id`.
- **Test**: `chat.spec.ts` abre una conversación con el `BoChatStore` real y comprueba que no se vuelve a pedir. Sin el arreglo, falla.

### Después: texto blanco sobre el fondo azul en modo claro (2026-12-08)

- **El fallo**: con el sistema en modo claro, el texto de todas las pantallas con fondo azul de la app (Inicio, Ayuda, catálogo, sesión…) salía negro.
  - `.er-brand-bg` ponía `color`, pero el contenido de `ion-content` toma el color de `--color`, que en modo claro es negro;
  - en modo oscuro salía bien porque la paleta oscura de Ionic pone el texto en blanco;
  - axe no lo detectaba: no calcula el contraste sobre un degradado.
- **El arreglo**: `.er-brand-bg` también pone `--color: #ffffff`.
- **Test**: `smoke.spec.ts` comprueba que el título de Inicio es blanco en modo claro. Sin el arreglo, falla.

### Después: nombre de la app, Fisiorecuperación (2026-12-08, ADR-093)

- **El cambio** (decisión del usuario): la app se llama **Fisiorecuperación** en todo lo que se ve, en los tres idiomas.
  - `APP_NAME` (`@e-rehab/shared`) para el splash, la bienvenida, Inicio, la barra y los títulos del backoffice, los correos, el PDF, el calendario y Swagger;
  - los textos de la app, del backoffice y de la API (en catalán, «de Fisiorecuperación»), el emisor del TOTP y el remitente por defecto;
  - el nombre y los permisos de las apps nativas, el `manifest` y los `index.html`;
  - los ficheros descargados: `fisiorecuperacion.ics`, `fisiorecuperacion-dades-…` y `fisiorecuperacion-estudi-…`;
  - el seed (administradores y redes de ejemplo) y el vídeo de marcador de posición, regenerado con ffmpeg (el seed lo vuelve a subir si el fichero ha cambiado).
- **Textos legales 1.2**: privacidad, consentimiento informado y aviso legal, en los tres idiomas.
- **Sin cambios**: los identificadores internos (`@e-rehab/*`, `cat.erehab.app`, BD, cabeceras, sales y semillas).
- **El título cabe**: en el splash y en Inicio, `clamp(2rem, 10vw, 3rem)`. Sin desplazamiento horizontal a 320, 360 y 412 px; con el texto al 200 %, el nombre se parte.
- **Verificación**:
  - tests: shared ✅ 37, app ✅ 166, backoffice ✅ 145 y API ✅ 288. `teleconsultations.e2e-spec` se cortó por el fallo de Node en Windows (0xC0000409) y pasó al repetirlo;
  - `format:check`, `lint`, `typecheck`, `build` y el dosier clínico regenerado: ✅.

### Después: selectores de fecha y hora del backoffice (2026-12-08, ADR-092)

- **El fallo**: las fechas y las horas del backoffice eran campos nativos y salían en el idioma del navegador, no en el del backoffice. Con un navegador en inglés de EE. UU. aparecían «12/08/2026» y «06:00 PM».
- **El arreglo** (decisión del usuario): los 11 campos de las 7 pantallas pasan a los selectores de Angular Material.
  - las pantallas son auditoría, textos legales, valoración, métricas, «Nou pla», editar el plan y programar una tele-consulta;
  - `ErDateAdapter` muestra dd/mm/aaaa y 24 h en los tres idiomas, y lee lo que se escribe como día/mes/año;
  - el calendario está traducido;
  - los formularios siguen trabajando con texto (`isoDate`, `hourMinute`).
- **Dos problemas detectados al revisar las capturas**:
  - **el botón del calendario salía en inglés**: `MatDatepickerModule` trae su propio `MatDatepickerIntl`. Ahora se importan las piezas sueltas, y cada pantalla da las etiquetas traducidas (`provideDatepickerIntl`);
  - **el paquete inicial superaba el límite de 1 MB** si las etiquetas se daban al arrancar. Así solo crece de 754 kB a 785 kB.
- **Verificación**:
  - tests nuevos: `date-adapter.spec.ts`, `date-fields.spec.ts`, los envíos con `Date` de un plan y de una tele-consulta, y la etiqueta del calendario en catalán y en castellano (con el módulo, este test falla);
  - backoffice ✅ 145;
  - `format:check`, `lint`, `typecheck` y `build`: ✅;
  - `pnpm e2e`: ✅ 48/48. El flujo crítico comprueba «dd/mm/aaaa», «18:00» y «Obrir el calendari» con el Chromium de Playwright, que tiene la interfaz en inglés de EE. UU.;
  - capturas: el calendario en catalán y en castellano (semana desde el lunes), las horas en 24 h cada 15 min, Métricas y el formulario de la tele-consulta.
- **Aparte**: un test de cuestionarios del backoffice (2,1 s) a veces pasa de 5 s en la ejecución completa en local. Pasa igual sin este cambio.

### Después: marcadores de los textos legales en su idioma (2026-12-08)

- **El fallo**: sin configurar el responsable (`LEGAL_ENTITY`, `LEGAL_ADDRESS`), los textos legales en castellano y en inglés mostraban los marcadores en catalán («[Entitat responsable]»).
- **El arreglo**: `LegalService` pone el marcador en el idioma del texto («[Entidad responsable]», «[Responsible entity]»…). Los datos configurados se usan tal cual en los tres idiomas.
  - las dos variables pasan a ser opcionales, sin valor por defecto;
  - `.env.example` ya no las fija.
- **Verificación**:
  - `legal.service.spec.ts` (nuevo);
  - unitarios de la API ✅ 91;
  - e2e de consentimientos, autenticación, backoffice y cuenta ✅ 52.

### Después: selector de día de Tele Fisio (2026-12-08)

- **El fallo**: en el móvil, el día de cada franja salía cortado («dimecres, 9 de des…»), porque el día y la franja iban en dos columnas iguales.
- **El arreglo**: ahora solo van de lado si cabe la fecha entera (columnas de 20rem como mínimo). Si no, la franja va debajo.
- **Test**: `teleconsultation.spec.ts` comprueba que el día elegido se ve entero. Con el diseño anterior falla.
- **Verificación**:
  - app ✅ 166;
  - `lint`, `typecheck` y `build`: ✅;
  - Playwright de tele-consultas y accesibilidad: ✅ 14/14.

### Después: título del mes en el calendario (2026-12-08)

- **El fallo**: al recorrer la aplicación entera, el calendario del paciente mostraba «Desembre De 2026» («Diciembre De 2026» en castellano). La regla `text-transform: capitalize` ponía en mayúscula cada palabra.
- **El arreglo**: ahora el componente pone en mayúscula solo la primera letra: «Desembre de 2026», «Diciembre de 2026», «December 2026».
- **Verificación**:
  - `calendar.component.spec.ts`, con el caso en castellano;
  - app ✅ 166;
  - `lint`, `typecheck` y `build`: ✅;
  - Playwright de planes y accesibilidad: ✅ 16/16.

### Después: especificación propia y textos legales 1.1 (2026-12-08, ADR-091)

- **Referencias**: se han quitado todas las referencias al trabajo académico de origen: el PDF de `docs/`, el título, la autoría y la universidad (README y especificación), y las citas de sus anexos, tablas y figuras en la documentación y en los comentarios. Donde hacía falta, apuntan al identificador del requisito.
- **Lo que ve el usuario**:
  - «Sobre e-Rehab» solo describe la app;
  - la nota inicial de los textos legales solo dice que están pendientes de revisión.
- **Textos legales 1.1** (decisión del usuario): versión nueva en los tres idiomas. Cada usuario los vuelve a aceptar al entrar. En una instalación que ya tenga la 1.0, se publica desde el backoffice.
- **Verificación**:
  - una búsqueda amplia ya no encuentra referencias (solo «taula», «oberta» y «memòria» en otro sentido);
  - `format:check`, `lint`, `typecheck`, `build`, `fresh-install` y el dosier clínico regenerado: ✅;
  - tests: unitarios de la API ✅ 87, app ✅ 166 y backoffice ✅ 138;
  - `pnpm e2e`: ✅ 48/48. La prueba de accesibilidad del texto legal ahora espera la «Versió 1.1». El servidor de la app se cayó a media ejecución por el fallo de Node en Windows, y las pruebas afectadas pasaron al repetirlas.

### Después: mensajes de error del servidor en castellano e inglés (2026-12-07, ADR-089)

- **Antes**: la API escribía sus mensajes de error (unos 160) solo en catalán. En castellano y en inglés, las apps mostraban un texto genérico por código, sin el motivo concreto.
- **API**:
  - `ApiException` recibe el mensaje en los tres idiomas (`{ ca, es, en }`): el compilador no deja lanzar uno sin traducir;
  - el filtro responde en el idioma de la petición (`Accept-Language`, que las dos apps envían siempre);
  - también se traducen los errores que no son de la API (ruta inexistente, límite de peticiones), los del parser del cuerpo y los rechazos de `/sync`;
  - la CLI y los registros siguen en catalán.
- **Clientes**: muestran el mensaje concreto del servidor en los tres idiomas, salvo los códigos que tienen un texto propio de la app (los mismos que ya lo tenían en catalán). El catálogo de textos por código (`ERRORS`) cubre ahora todos los códigos en los tres idiomas.
- **De paso**: el 404 del catálogo dice «Zona no trobada» (antes, «Zona no trobat»), y un fichero descartado de la cola sin conexión ya no muestra el texto técnico de un error que no viene de la API.
- **Verificación**:
  - `format:check`, `lint`, `typecheck`, `build` y `fresh-install`: ✅.
  - Tests: API ✅ 292 (`chat.e2e-spec` se cortó por el fallo de Node en Windows, 0xC0000409, y pasó al repetirlo solo); shared ✅ 37; app ✅ 166; backoffice ✅ 138.
  - `pnpm e2e`: ✅ 48/48 con `--workers=2`. Antes hubo que borrar la caché de Vite de las apps por la exportación nueva de `@e-rehab/shared`. El servidor de la app se cayó a media ejecución por el mismo fallo de Node, y las 27 pruebas afectadas pasaron al repetirlas.

### Después: textos legales en castellano e inglés (2026-12-07, ADR-088)

- **Traducciones**: los cuatro textos legales (aviso legal, privacidad, consentimiento informado y datos de salud) estaban solo en catalán, y quien usaba la app en castellano o en inglés los aceptaba en catalán. Ahora tienen su traducción en `docs/legal/es/` y `docs/legal/en/`, pendiente de revisión jurídica como los originales.
- **Versión**: la misma (`1.0`) en los tres idiomas, así que cambiar de idioma no pide volver a aceptarlos.
- **Seed**: carga los tres idiomas (12 textos). `legal-texts.spec.ts` comprueba que cada traducción tiene el mismo tipo, la misma versión y los mismos campos que el original catalán.
- **Verificación**: `format:check`, `lint`, `typecheck`, `build` y `pnpm e2e` (48/48 con `--workers=2`): ✅. API: todos los tests pasan; en local, `chat.e2e-spec` se cortó dos veces por el fallo de Node en Windows (0xC0000409) y pasó al repetirlo solo. `fresh-install`: el paquete exporta los 12 textos y la instalación nueva los publica.

---

## Fase 16 · Cuestionario final sin conexión — ✅

El cuestionario final solo se podía enviar con conexión: sin red, el paciente veía un error y perdía lo que había respondido, y la pantalla ni siquiera cargaba si nunca se había abierto con red. Ahora va por la misma cola sin conexión que las sesiones y las valoraciones (ADR-086).

### Hecho

- **Cola**:
  - una operación nueva, `QUESTIONNAIRE_RESPONSE`, en `POST /sync`, con el id del cliente (idempotente) y la hora del dispositivo;
  - la operación no tiene sesión: `SyncOperation.sessionId` admite nulos (migración) y `isSessionOperation` separa los tipos en `@e-rehab/shared`.
- **Regla del servidor** (`QuestionnairesService.respond`, la misma con conexión y desde la cola):
  - **plan cerrado mientras tanto**: si tenía el cuestionario pedido y sin responder, las respuestas se guardan igualmente (decisión del usuario) y el fisio las ve en el detalle del plan;
  - **versión de la plantilla**: se valida contra la que vio el paciente, aunque ya haya otra activa;
  - **ya respondido**: 409, por ejemplo si respondió desde otro dispositivo;
  - **hora**: un reloj del dispositivo atrasado no deja la respuesta antes de la petición.
- **App del paciente**:
  - las respuestas siempre pasan por `SyncQueue`, y si quedan en la cola, la pantalla lo dice («Respostes desades sense connexió…»);
  - las preguntas salen del paquete sin conexión, aunque nunca se haya abierto la pantalla con red;
  - una respuesta en la cola quita el cuestionario de la lista y de Inici;
  - un aviso propio si el servidor la rechaza;
  - un mensaje de error si la pantalla no puede cargar.
- **Documentación**: ADR-086 y la nota de ADR-046.

### Tests

- API: ✅ 270 (5 omitidos en local: S3 con MinIO), con el umbral de cobertura cumplido (`src/sync`: 98 % de líneas). Son nuevos, en `offline.e2e-spec.ts`:
  - `APPLIED` y después `DUPLICATE`, sin `sessionId`;
  - el reloj atrasado;
  - el plan cerrado mientras tanto, que sale en el detalle;
  - la versión anterior de la plantilla;
  - un segundo envío (409), el plan de otro paciente y un plan sin la petición (404);
  - la validación del lote.
- App: ✅ 155. Son nuevos:
  - `questionnaire.page.spec.ts`: el mensaje de la cola, el agradecimiento normal y el error de carga;
  - en `offline.spec.ts`: el cuestionario desde el paquete, las respuestas en la cola fuera de la lista y de Inici, y el envío al volver la red.
- Backoffice: ✅ 138. Shared: ✅ 36.
- `pnpm e2e`: ✅ 48/48 con `--workers=2`. En `offline.spec.ts`, después de la sesión y la valoración:
  - el fisio (`fisio4`) acaba la fase de Clara y se le pide el cuestionario;
  - Clara lo responde sin red, con axe en la pantalla, y Inici deja de pedírselo;
  - al volver la red se envía una sola vez y el backoffice muestra «Respost el».
- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build` y `fresh-install`: ✅. El primer `fresh-install` se cortó por el fallo de Node en Windows (0xC0000409); al repetirlo pasó entero.

### Pendiente / avisos

- ~~**Adjuntos de la valoración**: siguen necesitando conexión.~~ Hecho en la Fase 17 (ADR-087).

---

## Fase 15 · Varias instancias de la API — ✅

Hasta ahora la API solo funcionaba bien con una instancia. Con dos (por alta disponibilidad, o solo durante unos segundos en un despliegue sin corte), un mensaje del chat no llegaba a quien estaba conectado a la otra, quedaba «no entregado» y el límite de peticiones se multiplicaba. Ahora el estado compartido está en PostgreSQL y la API se puede escalar sin cambiar nada (ADR-085).

### Hecho

- **Chat**:
  - el adaptador de Socket.IO para PostgreSQL (`@socket.io/postgres-adapter`, con `LISTEN/NOTIFY`) en `ChatIoAdapter`, con un pool propio de 3 conexiones y la tabla `socket_io_attachments` para los eventos grandes;
  - los mensajes, «está escribiendo», los estados y la desconexión de un usuario revocado llegan a todas las instancias;
  - la presencia pregunta a todas las instancias (`fetchSockets`, con 1 s como máximo). Si una no responde, cuenta como no conectado y el mensaje se entrega al conectarse;
  - el temporizador de caducidad del token sale de `socket.data`, que el adaptador envía en msgpack.
- **Límite de peticiones** (`PgThrottlerStorage`):
  - los contadores están en la tabla `UNLOGGED` `RateLimitBucket`, con un `INSERT … ON CONFLICT` atómico y la hora de la BD;
  - ventana fija y bloqueo como los de `@nestjs/throttler`;
  - los caducados se borran cada 500 peticiones.
- **Siempre en PostgreSQL**, también con una sola instancia (decisión del usuario).
- **Tareas**:
  - `JobRunner` retoma una ejecución que una instancia dejó a medias, pasados 30 min;
  - las nocturnas se lanzan cada hora entre las 0 y las 5.
- **Despliegues**:
  - la API atiende `SIGTERM` (`enableShutdownHooks`);
  - `TRUST_PROXY` admite el número de saltos (`2` = balanceador + nginx);
  - `DATABASE_POOL_SIZE` para el pool de Prisma.
- **Compose y CI**:
  - el nginx del backoffice reparte entre las réplicas con afinidad por IP, para el _polling_ del chat (decisión del usuario: se mantiene);
  - `docker-compose.scale.yml` para levantar varias réplicas;
  - en `compose-smoke`, dos réplicas desde una BD vacía, con las migraciones aplicadas una sola vez y la API y Socket.IO por nginx.
- **Documentación**:
  - ADR-085;
  - la sección «Escalado» de `DEPLOY.md`: afinidad, `TRUST_PROXY`, conexiones, S3 y tiempos de propagación;
  - `SECURITY.md` y `.env.example`.

### Tests

- API: ✅ 264 (5 omitidos en local: S3 con MinIO), con el umbral de cobertura cumplido. Son nuevos:
  - `multi-instance.e2e-spec.ts`, con dos apps sobre la misma BD:
    - un mensaje enviado a A llega al paciente conectado a B y queda entregado (y no, si se ha desconectado);
    - «está escribiendo» pasa de una instancia a la otra;
    - la presencia del ADMIN se ve desde la otra instancia;
    - revocar en A cierra al instante el socket en B: en los tests no hay sincronización, así que lo hace el adaptador;
    - el límite de peticiones es el mismo alternando las instancias;
  - `rate-limit-storage.e2e-spec.ts`: la ventana, el bloqueo y su fin, sin bloqueo y la limpieza;
  - `jobs.e2e-spec.ts` y `job-runner.service.spec.ts`: retomar una ejecución abandonada y no tocar una en marcha, y los crons nocturnos;
  - `env.spec.ts`: `TRUST_PROXY` con saltos y `DATABASE_POOL_SIZE`;
  - los límites de `auth` y de `hardening` también usan ahora los contadores de PostgreSQL (`withRateLimits`).
- App y backoffice: sin cambios de código.
- `pnpm e2e`: ✅ 48/48 con `--workers=2`. La app y el backoffice usan ya el adaptador y el limitador de PostgreSQL.
- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build` y `fresh-install`: ✅.
- El compose de dos réplicas solo se puede probar en la CI (no hay Docker en local).

### Pendiente / avisos

- **Balanceador de producción**: hay que configurar la afinidad de sesión y `TRUST_PROXY` en el proveedor elegido.
- **Redis**: no hace falta para el volumen de un centro. Si creciera mucho, el adaptador y el limitador se podrían pasar a Redis.

---

## Fase 14 · Respuestas rápidas compartidas y traducidas — ✅

Las respuestas rápidas compartidas del chat solo llegaban con el seed o con el paquete de contenido: el backoffice no tenía editor. Además, eran un único texto, aunque cada paciente usa la app en su idioma. Ahora la administración las gestiona desde el backoffice, en catalán, castellano e inglés, y el chat inserta la versión del idioma del paciente (ADR-084).

### Hecho

- **Modelo**:
  - el título y el texto de `QuickReply` pasan a ser traducibles (`{ ca, es?, en? }`), como el catálogo, y las personales guardan solo `ca`;
  - la migración se escribió a mano para convertir el texto en `{ ca: … }`, porque la de Prisma borraba las columnas. Se comprobó con las 4 respuestas de la BD local.
- **API**:
  - un `QuickRepliesService` nuevo, que toma la lógica que estaba en el controlador;
  - las compartidas solo las gestiona ADMIN, con `POST /bo/quick-replies/shared` y `PUT /bo/quick-replies/shared/:id`. El catalán es obligatorio y los límites son por idioma (80 y 2000 caracteres, en `@e-rehab/shared`);
  - crearlas, editarlas y borrarlas queda auditado (`quickReply.shared.*`, sin el texto);
  - cada profesional puede **editar** sus respuestas (`PUT /bo/quick-replies/:id`); antes solo podía crearlas y borrarlas;
  - `ConversationView.patient` lleva el idioma del paciente.
- **Backoffice**:
  - una página nueva, «Administració → Respostes ràpides», con la lista y los idiomas de cada respuesta, el formulario con las pestañas de idiomas del catálogo (`er-i18n-fields`) y la confirmación al borrar. Al editar, el foco va al formulario;
  - en la conversación, el menú muestra el título en el idioma del backoffice e inserta el texto en el del paciente (en catalán si falta);
  - el panel «Les meves respostes ràpides» permite editar las propias, y la administración tiene allí un enlace a la página nueva.
- **Paquete de contenido**:
  - exporta las traducciones y sigue aceptando el formato anterior (un texto, que es el catalán), así que los paquetes ya exportados sirven;
  - se empareja por el título en catalán.
- **Seed**: las 4 respuestas, en los tres idiomas, con un test que lo comprueba. El dosier clínico muestra las tres versiones.
- **Documentación**: ADR-084 (y la nota de ADR-051), `DEPLOY.md`, `API.md` y `README.md`.

### Tests

- API: ✅ 253 (5 omitidos en local: S3 con MinIO), con el umbral de cobertura cumplido (`quick-replies.service.ts`: 100 % de líneas). Son nuevos:
  - `quick-reply-text.spec.ts`: recortar, quitar los idiomas vacíos, el catalán obligatorio y la lectura de lo guardado;
  - `chat.e2e-spec.ts`:
    - las propias: editar la suya y no la de otro ni una compartida (404), y el título en blanco (400);
    - las compartidas: solo ADMIN (403 al PHYSIO), la validación por idioma, el orden, que una propia no se toca por la ruta de las compartidas ni al revés, y la auditoría;
    - el idioma del paciente en la conversación;
  - `content-transfer.e2e-spec.ts`: exportar las traducciones e importar un paquete con el formato anterior (y después las traducciones, por el título en catalán);
  - el seed, en los tres idiomas y dentro de los límites.
- Backoffice: ✅ 138. Son nuevos:
  - la página: la lista sin las propias, el catalán obligatorio, crear con castellano (recortado y sin idiomas vacíos), editar con el foco en el formulario y borrar con confirmación (y cancelar);
  - la conversación: la versión del idioma del paciente (y el catalán si falta), editar una propia y el enlace solo para la administración.
- App: ✅ 150. Shared: ✅ 36.
- `pnpm e2e`: ✅ 48/48 con `--workers=2`, como en la CI. Con los workers por defecto, el servidor del e2e se cerró a mitad con 0xC0000409, el fallo de Node en Windows que ya se conoce. El nuevo, con `admin2`:
  - ve las del seed en los tres idiomas y pasa axe;
  - crea una en catalán y castellano y la edita para añadir el inglés;
  - la inserta en el chat de Anna en catalán;
  - la borra con confirmación.
- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, `fresh-install` (exporta e importa las 4 respuestas) y `clinical-dossier --check`: ✅.

### Pendiente / avisos

- **Títulos en catalán**: al importar, las respuestas se emparejan por el título en catalán. Si en producción se cambia, el paquete crea otra respuesta.
- **Versiones anteriores**: un paquete exportado con esta versión no se puede importar en una instalación anterior.

---

## Fase 13 · Vídeos accesibles — ✅

Antes de que lleguen los vídeos reales, con voz, el catálogo admite subtítulos WebVTT en los tres idiomas, y un vídeo que el dispositivo no puede reproducir (WebM en los iPhone con iOS anterior al 17.4) ya no deja un reproductor roto sin ningún mensaje (ADR-083).

### Hecho

- **Ficheros de subtítulos** (API y `@e-rehab/shared`):
  - un tipo nuevo, `MediaKind.SUBTITLE` (`text/vtt`), con un límite fijo de 512 kB (`SUBTITLE_MAX_BYTES`);
  - solo en el catálogo: el chat, la valoración y los logotipos lo rechazan;
  - un fichero de texto no se reconoce por los primeros bytes, así que, además de la cabecera `WEBVTT`, al acabar la subida y al importar el paquete se comprueba el fichero entero (`isValidWebVtt`: UTF-8 válido y sin bytes nulos);
  - el almacenamiento local lo sirve como `text/vtt; charset=utf-8`.
- **Modelo**: `ExerciseSubtitle`, uno por idioma y ejercicio, con su migración. El CMS envía la lista entera, que sustituye a la anterior. La vista pública, la sesión del plan y el paquete sin conexión llevan los subtítulos de todos los idiomas, con la URL firmada.
- **Paquete de contenido**: exporta e importa los subtítulos. Los paquetes anteriores siguen sirviendo, porque `subtitles` vale `[]` por defecto.
- **`check`**: avisa de los ejercicios publicados con vídeo WebM (con el seed, 42). Es un aviso, no un error.
- **CMS** (ficha del ejercicio):
  - la sección «Subtítols», con una fila por idioma para elegir, sustituir o quitar el fichero. Windows da un tipo vacío a los `.vtt`, así que se mira la extensión;
  - la vista previa del vídeo lleva los subtítulos;
  - un aviso al elegir un vídeo WebM o si el guardado lo es, y el texto de ayuda recomienda MP4.
- **App del paciente** (`ErVideoPlayer`):
  - un `<track>` por idioma, siempre con una URL `blob:`: la copia del dispositivo o, con conexión, el fichero bajado. Así el `<video>` no necesita `crossorigin`, que rompería los vídeos externos sin CORS;
  - se ve la pista del idioma de la app, también al cambiarlo, y las demás se pueden elegir en el control del reproductor;
  - sin conexión, los subtítulos se descargan, se podan y se borran con los vídeos;
  - si el vídeo da error, un aviso accesible en lugar del reproductor: «no es pot reproduir en aquest dispositiu» si el navegador no sabe reproducir el tipo, o «no s'ha pogut carregar» en los demás casos.
- **Seed**: subtítulos de demostración en catalán, castellano e inglés, con el aviso de contenido de demostración, en todos los ejercicios. Se generan en `seed-catalog.ts` en lugar de guardarlos como ficheros en `seed-assets/`.
- **Ensayo de instalación nueva**: comprueba también que los subtítulos importados se descargan como WebVTT.
- **Documentación**: ADR-083 (y las consecuencias de ADR-029 y ADR-074), «Vídeos del catálogo» y «Subtítulos» en `DEPLOY.md`.

### Chromium y la selección automática de pistas

En el e2e del catálogo salían dos subtítulos a la vez: el catalán y el inglés. Chromium hace su propia selección de pistas en una tarea posterior a insertar los `<track>`. Si ya hay una pista visible, enciende además la última, y da igual el idioma del navegador. Se comprobó con un experimento aparte: 20 de 20 veces al poner los modos justo después de insertar las pistas. El reproductor vuelve a dejar visible solo la del idioma de la app cuando llega cada pista (evento `addtrack`, que va después de esa selección). Así, 20 de 20 veces sale bien. Esto no cambia lo que el usuario elija después en el control, porque elegir no añade pistas.

### Arreglo aparte

- `backoffice.e2e-spec.ts` fallaba desde el 2 de diciembre: calculaba la fecha «futura» de un texto legal con el reloj de los planes (`FakeClock`, en noviembre), mientras que los textos legales van con la hora real. Ahora usa la hora real.

### Tests

- API: ✅ 245 (5 omitidos en local: S3 con MinIO, que corren en la CI), con el umbral de cobertura cumplido (`src/catalog` 98 %, `src/content` 96 % de líneas). Son nuevos:
  - el tipo real de un VTT (con BOM y sin él), `WEBVTTX`, el UTF-8 inválido y los bytes nulos;
  - la subida de un VTT, un PNG disfrazado (422), uno de más de 512 kB (400), un `VIDEO` como subtítulo, los idiomas repetidos y la vista pública ordenada y firmada;
  - `SUBTITLE` rechazado en el chat y en la valoración;
  - el paquete sin conexión con los tres idiomas;
  - exportar e importar los subtítulos sin cambios al repetir;
  - el aviso de WebM de `check`.
- App: ✅ 150 (`video-player.component.spec.ts`, nuevo: las pistas, el idioma activo y su cambio, la pista de Chromium que se vuelve a apagar, el aviso del vídeo que no se puede reproducir y la copia del dispositivo; `bundleMedia` con los subtítulos). Backoffice: ✅ 133 (el `.vtt` con tipo vacío, quitar un subtítulo y el aviso de WebM). Shared: ✅ 36.
- `pnpm e2e`: ✅ 47/47. Son nuevos: el subtítulo del idioma de la app visible y como `blob:`, el aviso del vídeo que no se puede reproducir (con axe), la editora que sube un `.vtt` y un WebM y ve el aviso (con axe) y, sin conexión, el subtítulo desde la copia del dispositivo.
- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm --filter @e-rehab/api fresh-install` y `clinical-dossier --check`: ✅.

### Pendiente / avisos

- **Los vídeos del chat y de la valoración** tienen su propio `<video>` y el mismo problema con WebM en los iOS antiguos.
- **Safari**: la selección automática de pistas de WebKit no se ha podido probar en local (no hay WebKit de Playwright ni Mac). Hay que mirarla en un iPhone real, como el resto de la checklist de `DEPLOY.md`.
- **Vídeos de demostración**: siguen en WebM, así que `check` avisa de los 42 ejercicios del seed. Los vídeos reales se tienen que subir en MP4.

---

## Fase 12 · Verificación nativa en la CI — ✅

La app nativa ya no solo se compila en la CI: se **ejecuta** en el emulador de Android y en el simulador de iOS, y se comprueba sola (ADR-080).

### Hecho

- **Versión de prueba**: con `ER_SELFTEST=true` en `build:native`, la app ejecuta `core/native-selftest.ts` al arrancar y escribe `ER_SELFTEST {…}` en el registro nativo. Comprueba:
  - `crypto.subtle`;
  - Keychain y Keystore;
  - que `LocalDb` guarda cifrado (lo lee directamente de IndexedDB);
  - `Filesystem` y la purga de `exports/`;
  - `er:ready`.

  El informe dice también lo que tarda cada paso.

- **Bundle**: `native-selftest.ts` no importa nada de la app; las piezas le llegan en `SelfTestDeps`, desde `native-selftest-deps.ts`. Así el paquete inicial crece 0,5 kB, en lugar de los 3,8 kB que se midieron cuando el fragmento perezoso importaba módulos de la app. Las versiones normales ni lo descargan.
- **CI** (workflow `Native`):
  - **Android**: el job `android-selftest`, en cada cambio de la app, con emulador de API 34 y un segundo intento. Libera espacio en el disco del runner y usa una partición de datos de 3 GB: con la de 7,4 GB que pide por defecto, el emulador no llegaba a arrancar.
  - **iOS**: el job manual firma ad hoc, arranca un iPhone del simulador y lee la salida de la app.
- **Documentación**: ADR-080, la sección «Autodiagnóstico en el emulador» de `DEPLOY.md` y su checklist.

### Resultados

| Plataforma                               | `webCrypto` | `secureStorage` | `localDb`   | `files` | `ready` |
| ---------------------------------------- | ----------- | --------------- | ----------- | ------- | ------- |
| iOS (simulador, `capacitor://localhost`) | ✅          | ✅              | `encrypted` | ✅      | ✅      |
| Android (emulador API 34)                | ✅          | ✅              | `encrypted` | ✅      | ✅      |

- **iOS**: el WebView de iOS **sí** tiene `crypto.subtle`, el Keychain funciona con la firma ad hoc del simulador y los datos sin conexión quedan cifrados. Queda resuelto el aviso que dejó la Fase 10.
- **Android**: en un intento, el primer acceso al Keystore de un emulador recién arrancado superó los 10 s del paso, mientras la app creaba su propia clave a la vez. Por eso el máximo es ahora de 30 s y el informe dice lo que tarda cada paso. La app no tiene ningún límite de tiempo en ese acceso: solo espera.

### Tests

- `native-selftest.spec.ts` (6 tests): todo correcto, sin WebCrypto, sin Keychain/Keystore, fallo de los ficheros, sin `er:ready` y el formato de la línea.
- App: 143. `pnpm format:check`, `pnpm lint`, `pnpm typecheck` y `pnpm build`: ✅. La CI de la PR: en verde.

### Pendiente / avisos

- **Push real**: queda pendiente del proyecto de Firebase.
- **Dispositivos reales**: el emulador y el simulador no sustituyen las pruebas en un dispositivo. Siguen en la checklist de `DEPLOY.md`.

---

## Fase 11 · Puesta en marcha de producción y contenido validado — ✅

Hasta ahora, una instalación nueva de producción (sin seed) no tenía ADMIN, textos legales, cuestionario ni catálogo. Sin un ADMIN no se podía entrar al backoffice y sin los textos legales no se podía registrar ningún paciente. Esta fase la pone en marcha con la CLI de la API (ADR-078) y lleva el contenido validado de un entorno a otro (ADR-079).

### Hecho

- **CLI de la API** (`src/cli/`, compilada en la imagen: `node dist/cli/main.js`):
  - `admin:create`: el primer ADMIN, sin contraseña, con el enlace para elegirla y el TOTP en el primer acceso;
  - `check`: lo que falta para abrir, con código 1 si hay errores, y los avisos de demostración;
  - `content:export` y `content:import` (`--dry-run`, `--allow-demo`).
- **Paquete de contenido** (`src/content/`):
  - **Contenido**: el catálogo publicado con sus vídeos y miniaturas (con `sha256`), los textos legales vigentes, el cuestionario final activo y las respuestas rápidas compartidas.
  - **Validación antes de escribir**: el manifiesto (zod) con los límites de los DTO, las referencias, los ficheros (tamaño, empremta, tipo real y límite) y las personas (`--author` editor; `--validator` PHYSIO, distinto del autor). Se rechaza la marca de demostración.
  - **Escritura**: crea o actualiza, nunca borra. Lo importado queda publicado con el validador del dosier, un `EditorialEvent` por elemento y una auditoría. Los textos legales y el cuestionario solo se publican si no hay ninguno de ese tipo. Repetir la importación no cambia nada.
- **Almacenamiento**: `ObjectStorage.read` y `put(..., length)`, para leer un objeto entero y subir un flujo a S3.
- **Regiones del mapa corporal**: `BODY_REGION_IDS` en `@e-rehab/shared`. La API, el CMS y la app usan la misma lista; antes el CMS aceptaba cualquier texto.
- **Arreglos**:
  - si un plan acaba sin cuestionario final activo, ya no se envían un correo y un push con un enlace que daba 404;
  - los identificadores de las preguntas admiten camelCase, como los de la v1 del seed, que el editor del backoffice rechazaba.
- **CI**: `compose-smoke` ejecuta la CLI con la imagen real. Comprueba que `check` sobre la BD vacía falla, que `admin:create` envía el correo a Mailpit y el mensaje de un paquete que no existe.
- **Documentación**:
  - ADR-078 y ADR-079;
  - en `DEPLOY.md`, las secciones «Puesta en marcha (primera vez)» y «Actualizar el contenido», y la checklist;
  - `README.md`;
  - el dosier clínico, que remite a la importación.

### Tests

- `pnpm --filter @e-rehab/api test:cov`: ✅ 238 tests (5 omitidos en local: S3 con MinIO, que corren en la CI), con el umbral de cobertura cumplido (`src/content`: 96 % de líneas). Son nuevos:
  - `content-transfer.e2e-spec.ts` (9 tests): el viaje completo exportar → instalación vacía → importar, repetir sin cambios, actualizar sin borrar, textos legales y cuestionario solo si faltan, rechazos sin escribir nada (empremta, tipo disfrazado, tamaño, marca de demostración, personas, región, zona, JSON), `admin:create`, `check` y las órdenes de la CLI;
  - `args.spec.ts`, `final-questionnaire.spec.ts`, la lectura del almacenamiento local y de S3 (MinIO, en la CI), y el aviso del cuestionario en el e2e de planes.
- Backoffice: ✅ 130 (las regiones de la zona se validan como en la API). App: ✅ 137 (el mapa dibuja exactamente `BODY_REGION_IDS`).
- `pnpm e2e`: ✅ 46/46. `pnpm format:check`, `pnpm lint`, `pnpm typecheck` y `pnpm build`: ✅.
- Prueba manual con el seed: `content:export` (9 zonas, 42 ejercicios, 16 tratamientos, 1 vídeo, 4 textos legales); `content:import --dry-run` rechaza la marca de demostración y, con `--allow-demo`, todo sale «igual»; `check` avisa de las cuentas y el contenido de demostración.

### Pendiente / avisos

- **Producción real**: hay que probar la puesta en marcha en el proveedor elegido. La CI la prueba con docker compose, y la lectura de S3 con MinIO.
- ~~**Respuestas rápidas compartidas**: solo llegan con el paquete; el backoffice no tiene un editor para ellas.~~ Hecho en la Fase 14: se editan en «Administració → Respostes ràpides», en los tres idiomas (ADR-084).

### Después: ensayo de instalación nueva en la CI (2026-11-30, ADR-082)

- `apps/api/scripts/fresh-install.mts` (`pnpm --filter @e-rehab/api fresh-install`) recorre la puesta en marcha entera con el build real:
  1. una BD vacía y `check`, que falla;
  2. `admin:create`;
  3. el ADMIN, el fisio y la editora, con su contraseña y su TOTP;
  4. `content:export` de una preproducción con el seed, y `content:import` (sin `--allow-demo` se rechaza; después, `--dry-run` y la importación real);
  5. `check`, sin errores;
  6. el registro de un paciente;
  7. el catálogo en castellano;
  8. la asignación y el plan;
  9. la sesión en Inicio y la descarga del vídeo importado.
- Corre en el job `quality` de la CI, después del build. En local usa un clúster embebido propio.
- Al ensayarlo a mano apareció un `ECONNRESET`: con `spawnSync`, el bucle de eventos se quedaba parado y `fetch` reutilizaba una conexión que la API ya había cerrado. Ahora el script ejecuta la CLI de forma asíncrona.
- Resultado en local: todas las comprobaciones correctas, con 9 zonas, 16 tratamientos, 4 textos legales y el vídeo de 53 840 bytes descargado entero.

---

## Fase 10 · Cifrado de los datos sin conexión en la app nativa — ✅

Fase añadida después de la entrega, a petición del usuario: cierra el riesgo residual «IndexedDB sin cifrado propio» de `docs/SECURITY.md` (ADR-076).

### Hecho

- **Cifrado en el dispositivo** (`apps/mobile/src/app/offline/`):
  - `device-key.ts`: clave aleatoria de 32 bytes por dispositivo en Keychain/Keystore (`er.localdb.key`, solo este dispositivo) y AES-256-GCM con WebCrypto, con un IV por escritura y el registro como `additionalData`. Sin dependencias nuevas.
  - `LocalDb` cifra en nativo los valores de `kv`, `responses`, `outbox` y `chat`, con la misma API: los servicios que la usan no cambian. Los vídeos (`media`) no se cifran: son contenido del catálogo.
  - Sin clave o con la clave dañada, se crea una nueva y se vacía la BD. Si no se puede cifrar, todo va **solo en memoria**, nunca en claro al disco (decisión del usuario).
  - Al cerrar sesión se borra la clave (_crypto-shredding_). Las escrituras que llegan durante el borrado esperan a la clave nueva.
  - En la web no cambia nada.
- **Android**: `allowBackup="false"` y `data_extraction_rules.xml`, sin copia en la nube ni transferencia a otro dispositivo.
- **Ficheros compartidos**: la exportación de los datos y el `.ics` van a `Cache/exports/`, y `purgeSavedFiles` los borra al arrancar la app nativa y al cerrar sesión.
- **Documentación**: ADR-076; `SECURITY.md` (STRIDE, datos en el dispositivo y riesgos residuales), `RGPD.md`, la checklist de pruebas en un dispositivo de `DEPLOY.md` y `README.md`.

### Tests

- `pnpm --filter @e-rehab/mobile test`: ✅ 136/136. Son nuevos `local-db.spec.ts` (9 tests: web en claro; en nativo, registros cifrados sin el texto ni `createdAt`; la misma clave en el siguiente arranque; clave perdida o dañada → BD vacía; error del almacén seguro o sin WebCrypto → solo en memoria y sin borrar nada; registros alterados o movidos; _crypto-shredding_ al cerrar sesión; escrituras durante el borrado) y los casos de `purgeSavedFiles`. `native-session.spec.ts` comprueba que cerrar sesión borra también la clave de los datos.
- `pnpm e2e`: ✅ 46/46 (la web no cambia; el flujo sin conexión sigue en verde).
- `pnpm perf`: mediana de 1664 ms instalada y 2560 ms con 4G (presupuesto de 3000 ms); con Slow 4G, 3752 ms (solo se informa). El bundle inicial de la app crece 0,8 kB comprimido.
- `pnpm format:check`, `pnpm lint`, `pnpm typecheck` y `pnpm build`: ✅.

### Pendiente / avisos

- ~~**En un dispositivo**: no se ha podido comprobar que el WebView de iOS (`capacitor://localhost`) tenga `crypto.subtle`.~~ Comprobado en la Fase 12 con el autodiagnóstico en el simulador de iOS: lo tiene, y los datos quedan cifrados.
- **Modo solo en memoria**: si la app se cierra antes de sincronizar, la cola se pierde. Solo pasa si falla el Keychain/Keystore.

---

## Fase 9 · Calidad y entrega — ✅

### Hecho

- **Seguridad** (ADR-066 a ADR-069):
  - **Revocación compartida**: tabla `AccessRevocation`; cada instancia la lee cada 5 s. Al bloquear, cambiar el rol, restablecer el TOTP o suprimir la cuenta, el chat cierra los sockets de esa persona.
  - **Límites por IP**: uno global para toda la API y uno estricto para la autenticación y las rutas públicas sensibles; `/health` queda sin límite.
  - **Swagger** solo con `API_DOCS_ENABLED`.
  - **Cuerpos**: límite de tamaño con errores 413/400 en el formato de la API.
  - **Errores**: textos es/en para todos los códigos, y un test que lo comprueba.
  - **S3**: SSE (`S3_SSE`) en la subida prefirmada y en `PutObject`, y CORS del bucket al arrancar. MinIO arranca con una clave KMS en compose y en la CI.
  - **Backoffice**: nginx sin privilegios (8080) con CSP y cabeceras de seguridad en cada `location`; el build ya no tiene scripts en línea.
  - **CI**: job `security` (`pnpm audit --prod` y gitleaks sobre todo el historial). compose-smoke comprueba que no hay root, las cabeceras y que no hay Swagger. Un `override` de `effect` corrige GHSA-7589-6fvf-x4pw.
- **Huecos funcionales** (ADR-073 y ADR-075):
  - **Asignación**: la administración asigna el fisioterapeuta desde la ficha y filtra los pacientes sin asignar.
  - **Analítica propia mínima**: `ScreenVisit` y `POST /me/analytics`, solo con el consentimiento `ANALYTICS`.
    - Guarda plantillas de ruta anónimas.
    - Se borra al revocar el consentimiento o suprimir la cuenta, y a los 12 meses.
    - Aparece en la exportación de la persona.
    - El backoffice muestra la sección «Ús de l'app» en Mètriques.
    - La app tiene un `AnalyticsTracker`.
  - **Ayuda**: cuatro mini-tutoriales.
  - **Extensión**: `HealthRecordConnector` como punto de extensión para La Meva Salut / FHIR.
  - **Pendientes de la Fase 8**:
    - vista previa del vídeo y la miniatura guardados en el CMS;
    - cargas de los ejercicios no publicados conservadas en el editor del plan;
    - códigos de error del CMS en `@e-rehab/shared`.
- **App nativa** (ADR-070 a ADR-072):
  - **Proyectos**: `android/` e `ios/` versionados (Capacitor 8.6, iOS con SPM).
  - **Iconos y splash**: generados desde el logo, con los textos de los permisos.
  - **Compilación**: `build:native` con `ER_API_URL` y `ER_PUSH_ENABLED`.
  - **Sesión**: `X-Client: native` con el refresh token en Keychain/Keystore.
  - **Descargas**: ICS y exportación con `Filesystem` + `Share`.
  - **Enlaces externos**: con `Browser`.
  - **Chat**: el socket usa la URL absoluta.
  - **Google Sign-In**: oculto en nativo.
  - **Splash y barra de estado** nativos.
  - **Push real**: con FCM HTTP v1 (JWT de la cuenta de servicio con `node:crypto`), y se borran los tokens no válidos.
- **Calidad** (ADR-074):
  - **Cobertura**: cada servicio de dominio ≥ 80 % de líneas, sentencias y funciones (umbral `perFile`, `pnpm test:cov` en la CI). En total, 94 % de líneas, 93 % de sentencias y funciones y 82 % de ramas.
  - **e2e** (46 tests; antes, 25):
    - **`critical-flow`**: registro → consentimientos → asignación (`admin3`) → «Nou pla», sesión y valoración 3/10 → alerta → respuesta por el chat → tele-consulta → cuestionario final → «Tractament finalitzat» (`fisio5`).
    - **`accessibility`**: axe en las pantallas que no tenían, en modo oscuro, en es/en y con el texto al 200 % sin desplazamiento horizontal, y el teclado en el backoffice (enlace «Saltar al contingut», `mat-select` y diálogo que retiene el foco).
    - **`analytics`**: sin el consentimiento no se envía nada; con él, solo plantillas de ruta.
  - **Correcciones de accesibilidad**:
    - azul primario legible en modo oscuro (la paleta de Ionic lo pisaba);
    - `er-password-toggle` traducido en lugar del de Ionic, que estaba en inglés;
    - nombres de los días de la semana;
    - lista de consentimientos;
    - con el texto al 200 %, las cuadrículas y las tablas se reorganizan.
  - **Arranque** (`pnpm perf`, CPU ×4, mediana de 3 arranques en frío):
    - app instalada: **1,9 s**;
    - web con 4G: **2,6 s**;
    - web con «Slow 4G»: 3,8 s (solo se informa, por decisión del usuario).
- **Documentación**:
  - [docs/API.md](docs/API.md) (convenciones, errores, tiempo real, rutas por área; `pnpm --filter @e-rehab/api openapi` exporta el OpenAPI);
  - [docs/SECURITY.md](docs/SECURITY.md) (STRIDE, controles, datos en el dispositivo, riesgos residuales, claves e incidentes);
  - [docs/RGPD.md](docs/RGPD.md) (registro de actividades, derechos, privacidad desde el diseño y notas para la EIPD; borrador);
  - [docs/DEPLOY.md](docs/DEPLOY.md) (despliegue, guía de **Android Studio y Xcode**, push, pruebas en dispositivo, tiendas y AppSalut).
- **Seed**: `admin3` y `fisio5` (flujo crítico) y `admin4` (accesibilidad).

### Verificación

- **En local** (Windows 11, sin Docker):
  - `pnpm format:check`, `pnpm lint`, `pnpm typecheck` y `pnpm build`: ✅
  - `pnpm test:cov`: ✅ API: 224 tests (4 de S3 se saltan sin MinIO); en total, 94 % de líneas. El umbral se cumple en los 47 servicios.
  - Backoffice: 130. App: 126. Shared: 36.
  - `pnpm e2e --workers=2`: ✅ 46/46 (3,3 min). Dos ejecuciones anteriores no terminaron porque el servidor de desarrollo del backoffice o de la app se cerró con 0xC0000409 (`ERR_CONNECTION_REFUSED`); no falló ningún test.
  - `pnpm perf`: ✅
  - `pnpm audit --prod`: sin vulnerabilidades altas.
  - `build:native android ios` y `cap sync`: ✅
  - Paquete inicial de la app: 1,17 MB (por debajo del aviso de 1,2 MB); los plugins nativos se cargan bajo demanda.
- **En la CI** (PR #9):
  - `quality` (con cobertura y MinIO con SSE), `security`, `compose-smoke` y `e2e`: ✅
  - **Native**: Android (`assembleDebug`, APK como artefacto) ✅, e **iOS** (`xcodebuild` para el simulador, lanzado a mano) ✅
- **Criterios de aceptación**:
  1. `pnpm test` y `pnpm e2e` en verde.
  2. Sin violaciones de axe serias ni críticas: todas las pantallas de las dos apps, también en modo oscuro, en es/en y con el texto al 200 %.
  3. Guía para compilar en Xcode y Android Studio en `docs/DEPLOY.md`, con los dos proyectos compilando en la CI.

### Definition of Done global

- [x] **Pantallas de los wireframes**: implementadas y navegables en la app (Fases 2 a 7).
- [x] **Backoffice** operativo para fisioterapeutas, editores y administración (Fase 8; asignación del fisioterapeuta en la Fase 9).
- [x] **`docker compose up` + `pnpm dev`**: funciona con el seed.
  - `pnpm dev`, en local con PostgreSQL embebido.
  - `docker compose`, en la CI (compose-smoke): no hay Docker en esta máquina (ADR-013).
- [x] **CI en verde**: lint, typecheck, tests unitarios (con cobertura) y e2e.
- [x] **RGPD**:
  - consentimientos versionados;
  - derechos desde la app (exportación JSON y PDF, supresión, solicitudes);
  - auditoría de solo inserción;
  - seudonimización (estudio y analítica);
  - cifrado de campos sensibles y SSE.
- [x] **WCAG 2.1 AA verificada con axe** en todas las pantallas de las dos apps (modo oscuro, es/en y texto al 200 %), con el teclado en el backoffice (ADR-074).
- [x] **Sin conexión**: plan, calendario, recordatorios y feedback (Fase 6).
- [x] **Documentación**: `README.md`, `PROGRESS.md`, `docs/DECISIONS.md` (ADR-001 a 075), `docs/API.md`, `docs/SECURITY.md`, `docs/RGPD.md` y `docs/DEPLOY.md`.

### Decisiones relevantes

ADR-066 a ADR-075. Además:

- **iOS en la CI**: solo a mano, por decisión del usuario (los minutos de macOS cuentan ×10). El `appId` sigue siendo `cat.erehab.app`.
- **Push en iOS**: el plugin entrega el token de APNs. Para FCM, el `AppDelegate` necesita Firebase Messaging, un paso en Xcode descrito en `DEPLOY.md`.
- **Backoffice sin CSS crítico en línea**: así la CSP prohíbe los scripts en línea.
- **Código muerto**: se elimina `GuardianService.wards()` (lo hace `WardsService.list()`).

### Pendiente / avisos (para después de la entrega)

- **Antes de producción**:
  - validación clínica del catálogo, del cuestionario y de las valoraciones (hoy son _Contingut de demostració — pendent de validació professional_). El [dosier de validación clínica](docs/VALIDACION-CLINICA.md) ya está listo para el equipo de fisioterapia (ADR-077);
  - revisión jurídica de los textos legales y de `docs/RGPD.md`;
  - EIPD;
  - contratos de encargado.
- **Pruebas en dispositivos reales**: aquí no hay emulador. Hay una checklist en `DEPLOY.md`.
- **Push**:
  - FCM sin probar con credenciales reales (el controlador se prueba con `fetch` simulado);
  - en iOS falta integrar Firebase Messaging en Xcode.
- ~~**Una sola instancia de la API**: el adaptador de Socket.IO y el limitador compartido quedan documentados como trabajo futuro.~~ Hecho en la Fase 15 (ADR-085).
- **Mejoras documentadas**:
  - ~~cifrado propio de IndexedDB en nativo~~: hecho en la Fase 10 (ADR-076);
  - Google Sign-In nativo;
  - subtítulos WebVTT;
  - vídeos MP4 para iOS anterior a 17.4.
- **Tiendas**: la publicación y el distintivo AppSalut quedan como checklist en `DEPLOY.md` (fuera de alcance).
- **Windows**: en local, Node se cierra a veces con 0xC0000409 en algún fichero de tests de la API. Al repetirlo pasa; no ocurre en la CI.
- **Arranque en la web con «Slow 4G»**: 3,8 s (2,3 s de descarga y 1,25 s del splash de RF-01). Por decisión del usuario, solo se informa. Mejoras posibles:
  - diccionarios por idioma;
  - Brotli o HTTP/2 en el servidor.

---

## Fase 8 · Backoffice completo — ✅

### Hecho

- **Modelo** (migración `backoffice`): `ClinicalAssessment` (observaciones cifradas), `StudyEnrollment`, ámbito `BRANDING` y la respuesta cifrada de `DataRightsRequest`.
- **Compartido** (`@e-rehab/shared`):
  - `assessments.ts`: esquema de las valoraciones (RF-BO-5), `validateAssessment` y `compareAssessments`.
  - Tipos de la bandeja, las métricas, el estudio, los usuarios, los ajustes, los patrocinadores (`/config`) y las versiones del cuestionario.
  - `DATA_RIGHTS_TYPE_LABELS` en ca/es/en.
- **API** (ADR-060 a ADR-065):
  - **Bandeja** (`/bo/inbox`): conversaciones sin responder con el semáforo del SLA, alertas abiertas, tele-consultas por confirmar y cuestionarios finales pendientes de decisión.
  - **Valoraciones clínicas** (`/bo/patients/:id/assessments` y `/compare`): acceso por relación, auditoría y borrado del autor o la administración. El paciente las recibe en su exportación (sin las observaciones) y al suprimir la cuenta se borran las observaciones.
  - **Métricas** (`/bo/metrics`):
    - pacientes activos;
    - sesiones y adherencia;
    - valoración media;
    - tiempo de primera respuesta y % dentro del SLA (la respuesta automática no cuenta);
    - tele-consultas, alertas y escalados;
    - serie diaria.
  - **Estudio** (`/bo/study`): asignación reproducible con la semilla y grupos equilibrados, y seguimiento del uso y de las valoraciones.
  - **Exportación** (`/bo/exports/study`, CSV y JSON, solo `ADMIN`): seudónimo estable (HMAC con subclave HKDF), edad por franjas y días relativos. No incluye nombres, emails, fechas de nacimiento, ids, texto libre ni fechas exactas.
  - **Administración**:
    - Usuarios: alta de profesionales con correo para elegir la contraseña, rol, bloqueo y desbloqueo, y restablecer el TOTP. Estas acciones cierran las sesiones e invalidan al momento los tokens emitidos antes.
    - Ajustes: enlaces, patrocinadores y límites de subida que ganan al entorno.
    - Solicitudes de derechos: respuesta por correo, que la persona también ve en la app.
    - Versiones del cuestionario final.
    - Detalle de los textos legales y fecha de entrada en vigor.
    - Auditoría filtrada por fechas y por prefijo de acción.
  - **Ficha**: historial de lesiones en el backoffice y cargas ajustadas en el detalle del plan.
- **Backoffice** (ADR-059 y ADR-063):
  - **i18n ca/es/en** como la app:
    - diccionarios por área, selector de idioma en la barra y en el login, títulos de página traducidos y el idioma guardado en la cuenta;
    - todas las páginas anteriores pasadas a claves sin cambiar el catalán.
  - **Navegación por rol**: la entrada es la bandeja (o el catálogo para el editor de contenido) y la administración tiene un menú propio.
  - **Inici**: la bandeja de trabajo y, para la administración, el resumen de las métricas.
  - **Mètriques**: periodo con accesos rápidos, indicadores, tablas por estado y tipo, y la gráfica diaria accesible con tabla alternativa.
  - **Pacient**: historial de lesiones, racha en los planes, valoraciones clínicas y su comparativa.
    - Formulario de valoración con Daniels, escalas 1–10, escala específica y los campos de la final.
  - **Editor del plan**: datos del plan, fases y carga por ejercicio (con las cargas guardadas precargadas).
  - **Catàleg**: zonas, tratamientos con ejercicios ordenados y ejercicios.
    - Textos ca/es/en, subida de vídeo y miniatura o URL externa con licencia.
    - Acciones del flujo según el rol y el estado, con el historial.
  - **Qüestionaris**: constructor de una versión nueva del cuestionario final con vista previa.
  - **Administració**: usuarios, textos legales (Markdown con vista previa), ajustes (enlaces, patrocinadores con logotipo, límites), auditoría y solicitudes de derechos.
  - **Estudi**: configuración, inscripción, seguimiento y descarga de la exportación.
- **App**: los logotipos de los patrocinadores visibles salen en el splash (RF-01).
- **Seed**:
  - valoraciones de Anna (inicial y de seguimiento) y de Pau (inicial y final);
  - estudio desactivado con una semilla de ejemplo;
  - un patrocinador de ejemplo oculto con un logotipo generado;
  - `admin2` (Gestió e-Rehab) para el e2e;
  - una respuesta del chat de Nil fuera del SLA.

### Verificación (local, Windows 11, sin Docker)

- `pnpm format:check`, `pnpm lint`, `pnpm typecheck` y `pnpm build`: ✅
  - Backoffice: 736 kB iniciales. El aviso de presupuesto pasa a 800 kB por los diccionarios (ADR-059).
  - App: 1,15 MB.
- `pnpm test`: ✅
  - API: 177 tests (3 de S3 se saltan sin MinIO). Hay 11 e2e nuevos del backoffice; el de la exportación comprueba, para cada paciente, que no aparecen el nombre, el email, la fecha de nacimiento ni el id.
  - Backoffice: 117. App: 82. Shared: 33.
  - En la ejecución completa, tres ficheros de la API se cayeron por el cuelgue de Node en Windows (0xC0000409) y pasaron al repetirlos.
- `pnpm e2e --workers=2`: ✅ 25/25 a la primera (6 nuevos del backoffice).
  - **Criterios de aceptación**:
    1. La exportación no contiene identificadores directos: lo comprueban el e2e de la API y Playwright, que descarga el CSV desde el backoffice y no encuentra nombres ni emails.
    2. El dashboard muestra la adherencia y el % dentro del SLA con los datos del seed (`admin2`, que no es 100 % por la respuesta tardía a Nil).
  - **Backoffice** (`backoffice.spec.ts`, axe en todas las pantallas nuevas):
    - la bandeja con el semáforo ámbar de Anna;
    - una valoración final de Anna que actualiza la comparativa;
    - el alta de un fisioterapeuta con el correo, el bloqueo y el desbloqueo;
    - el CMS: el editor crea un ejercicio y lo envía a revisión, la administración lo valida, el editor lo publica y el catálogo público lo sirve;
    - el backoffice en castellano.

### Decisiones relevantes

ADR-059 a ADR-065. Además:

- La entrada del backoffice pasa de Pacients a la bandeja (`/inici`); se han adaptado `identity.spec.ts` y `loginProfessional`.
- `RevokedAccessService` ahora compara el `iat`, para que el desbloqueo no deje fuera los tokens nuevos.
- La etiqueta del tipo de derecho en el correo al DPD sale con mayúscula inicial (las etiquetas son compartidas).

### Pendiente / avisos

- **Contenido clínico**: las valoraciones y el ejercicio del e2e son de demostración (_Contingut de demostració — pendent de validació professional_).
- **CMS**:
  - Al editar un ejercicio, el vídeo o la miniatura ya guardados no tienen vista previa (falta una URL firmada en `BoCatalogExercise`).
  - Los códigos `SELF_VALIDATION`, `CONTENT_NOT_EDITABLE` y `CONTENT_INCOMPLETE` se traducen en el backoffice, pero no en `@e-rehab/shared`.
- **Editor del plan**: la carga ajustada de un ejercicio que ya no está publicado no aparece en el formulario; si se guarda la fase con el ajuste activado, se pierde.
- **Revocación de tokens**: sigue en memoria; con varias instancias de la API hará falta un almacén compartido (Fase 9).
- Los diccionarios de los tres idiomas van en el paquete inicial del backoffice; si crecen, se podrán cargar por idioma.

### Siguiente: Fase 9 · Calidad y entrega (completada, ver arriba)

---

## Fase 7 · Perfil y configuración — ✅

### Hecho

- **Modelo** (migración `profile_rights`): ámbito `PROFILE` para la foto, `User.pendingEmail`, token `EMAIL_CHANGE` y `DataRightsRequest` (oposición, limitación, rectificación u otra; mensaje cifrado).
- **Compartido** (`@e-rehab/shared`):
  - Módulo `i18n`: fechas, errores por código, aviso médico, aviso del 112, etiquetas de las tele-consultas y de los recordatorios, y horario del chat, en ca/es/en.
  - Tipos de la cuenta (`account`).
  - `hasPassword`, `pendingEmail` y la foto en `/me`.
- **API** (ADR-052 a ADR-058):
  - **Perfil**: `PATCH /me` con límites (una fecha de menor sin tutor da 409), cambio de email confirmado desde la dirección nueva y foto de perfil, que también se ve en la ficha del backoffice.
  - **Historial y exportación**: `GET /me/history` y `GET /me/export?format=json|pdf`, con todos los datos y quién ha accedido a ellos, pero sin las anotaciones del equipo.
  - **Supresión**: `DELETE /me`.
    - Anonimiza la cuenta, purga físicamente los ficheros y borra los tokens, los dispositivos y la cola.
    - Cierra el plan, la asignación y las tele-consultas.
    - El access token deja de valer en el acto.
    - Envía un correo a la dirección anterior.
    - El tutor con menores a cargo recibe un 409.
  - **Consentimientos**: revocar `HEALTH_DATA` bloquea las rutas de salud. Las solicitudes de oposición y limitación se avisan al DPD.
  - **Tutor**: menores con los textos pendientes, aceptación en su nombre, actividad, tele-consultas, exportación y supresión.
  - **Enlaces**: `/config` sirve los de la app.
  - **Idioma**:
    - correos, push y respuesta automática del chat en el idioma de la cuenta;
    - catálogo, planes, paquete sin conexión, horario del chat y textos legales según `Accept-Language`.
  - **Arreglo**: los tutores ya no tienen pendientes los textos de paciente.
- **App** (ADR-051, ADR-053, ADR-057, ADR-058):
  - **i18n** con `@ngx-translate/core`:
    - diccionarios por área con los tres idiomas juntos (si falta una clave, no compila);
    - servicio `I18n` con señal, `t`, `plural` y fechas;
    - idioma inicial: el elegido, si no el del dispositivo y si no el catalán; sincronizado con la cuenta;
    - `Accept-Language` en cada petición;
    - el cambio se ve **en caliente**, también en las páginas que Ionic mantiene en memoria.

    Se han pasado a claves todos los textos de la app (unos 75 ficheros); el catalán no ha cambiado, salvo dos plurales de «1» que antes eran incorrectos.

  - **Perfil**: foto, nombre, fecha de nacimiento, estatura, peso y deporte con «Guardar», cambio de email y aviso de cambios sin enviar al cerrar la sesión.
  - **Configuració**:
    - idioma, xarxes de confiança y reseña según la plataforma;
    - ajuda (preguntas frecuentes, contacto, «Sobre e-Rehab» y el aviso médico);
    - privadesa i termes legals, notificacions (el mismo formulario del Calendari) e historial de lesions;
    - els meus drets: JSON y PDF, rectificar, consentimientos, oposición y limitación, y suprimir la cuenta;
    - els meus menors (tutor).
  - **Textos legales**: en castellano e inglés se muestra la versión catalana con un aviso.
- **Seed**: enlaces de ejemplo de la app (`app.links`).

### Verificación (local, Windows 11, sin Docker)

- `pnpm format:check`, `pnpm lint`, `pnpm typecheck` y `pnpm build`: ✅ (app: 1,15 MB iniciales).
- `pnpm test`: ✅
  - API: 163 tests. Los 11 nuevos de perfil, exportación, supresión, consentimientos, derechos, tutor e idiomas son e2e; los 3 de S3 se saltan sin MinIO.
  - App: 82. Backoffice: 20. Shared: 28.
- `pnpm e2e --workers=2`: ✅ 19/19. En la primera ejecución completa pasaron 18. El fallo era «Guardar» del perfil: los `ion-input` numéricos entregan números; se corrigió y el spec pasó aparte.
  - **Criterio de aceptación**:
    1. Un usuario nuevo edita el perfil y sube la foto.
    2. Cambia a **Castellano** y a **English** y la app cambia sin recargar (pestañas, Configuración, `lang` del documento).
    3. Descarga sus datos en **JSON** (perfil, consentimientos…) y en **PDF** (`%PDF-`) y acepta la analítica.
    4. **Suprime la cuenta**: vuelve a Inici sin sesión y el inicio de sesión con su email falla.
  - El tutor ve la actividad y las tele-consultas de Nil.
  - axe sin violaciones serias ni críticas en el perfil, la configuración, la ayuda, los derechos y los menores.

### Decisiones relevantes

ADR-051 a ADR-058. La migración de los textos se repartió por áreas, con las mismas reglas y sin tocar el catalán.

### Pendiente / avisos

- **Fase 8**:
  - backoffice en ca/es/en;
  - editores de los enlaces, los textos legales y las solicitudes de derechos (RF-BO-7);
  - traducciones del contenido clínico (CMS).
- **Fase 9**:
  - cámara y galería nativas para la foto;
  - descargas en nativo (`Filesystem`/`Share`);
  - revocación de tokens compartida si hay varias instancias de la API.
- ~~En castellano e inglés, los errores muestran el texto genérico de cada código: el texto concreto del servidor solo está en catalán.~~ Hecho después de la Fase 17 (ADR-089).

### Siguiente: Fase 8 · Backoffice completo (completada, ver arriba)

RF-BO-1 a RF-BO-8: bandeja, ficha, planes, valoraciones (Daniels), CMS, administración, métricas, modo estudio y exportación seudonimizada.

---

## Fase 6 · Notificaciones y offline — ✅

### Hecho

- **Modelo** (migración `offline_notifications`):
  - `NotificationPreference` con notificaciones, sonido, tono y antelación.
  - `DeviceToken` (dispositivos para el push).
  - `SyncOperation`: operaciones de la cola ya procesadas, por id del cliente.
- **Compartido** (`@e-rehab/shared`):
  - Tipos de `/sync` y del paquete sin conexión.
  - Tonos (`NOTIFICATION_SOUNDS`) y antelaciones (5, 15, 30 y 60 min, 1 día) con sus textos en catalán.
  - `CatalogMedia.assetId` y `sizeBytes`.
- **API** (ADR-045–050):
  - **`POST /sync`** (hasta 50 operaciones): aplica en orden las sesiones hechas y las valoraciones con la hora del dispositivo (nunca futura).
    - Si el mismo id vuelve a llegar, responde `DUPLICATE` sin aplicar nada otra vez. Si llegan dos lotes a la vez, tampoco duplica.
    - Una sesión que el job de la noche marcó como perdida se acepta si se hizo ese mismo día.
    - Los rechazos (otro paciente, plan cambiado…) se guardan y se repiten igual.
  - Arreglada la carrera de dos valoraciones simultáneas, que daba un 500.
  - **`GET /me/offline`**: planes, sesiones del mes anterior a los dos siguientes y ejercicios de cada fase con la carga del paciente.
  - **Preferencias de notificaciones** en `/me/preferences`.
  - **Push**:
    - Adaptador `PushSender` (`none` | `console` | `memory`) y `PUT`/`DELETE /me/devices/:deviceId`.
    - Avisos genéricos, sin datos de salud: mensaje nuevo del equipo, tele-consulta confirmada, cambiada o cancelada, recordatorio de 24 h, sesiones perdidas y cuestionario final.
    - Solo se envían con las notificaciones activadas.
- **App**:
  - **Datos sin conexión** en IndexedDB (`idb`):
    - Un interceptor _network-first_ guarda las respuestas y, sin red, responde con lo guardado o con el paquete.
    - Los cambios pendientes se ven encima de los datos: «Feta · pendent d'enviar».
    - Todo se borra al cerrar sesión o si entra otro usuario.
  - **Cola de sincronización**:
    - La sesión y la valoración siempre pasan por la cola: un envío a la vez, reintentos y avisos si el servidor las rechaza.
    - La cola del chat ahora también se guarda en el dispositivo.
    - Sin red no se puede adjuntar, y la app lo explica.
  - **Indicador de conexión** en la cabecera y en Inici: «Sense connexió», cambios pendientes y «Tornar-ho a provar».
  - **«Fer el pla sense connexió»**:
    - En Inici se descargan los vídeos del plan, con consentimiento, tamaño y comprobación del espacio, y se pueden borrar.
    - El reproductor usa la copia del dispositivo; sin copia ni red, lo avisa.
  - **Recordatorios locales** programados con los datos del dispositivo (funcionan sin red): sesiones y tele-consultas de los próximos 14 días.
    - **Campanita** del Calendari: pide el permiso y explica qué hacer si está bloqueado.
    - Interruptores de Notificacions y So, tono y antelación.
  - **Sesión sin conexión** con el perfil guardado: ya no manda al login si se abre sin red.
  - Precarga de todas las pantallas.
  - **Service worker** y `manifest.webmanifest` en el build web de producción.
- **Seed**: `fisio4` Pere Camps y `pacient5` Clara Vidal, con un plan diario de hombro a las 19:00 y la sesión de hoy pendiente, para el e2e.

### Verificación (local, Windows 11, sin Docker)

- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` y `pnpm build`: ✅
  - API: 155 tests en la CI; en local, 152 (los 3 de S3 se saltan sin MinIO). Hay 10 e2e nuevos de sincronización, paquete, preferencias y push con reloj simulado.
  - App: 64. Backoffice: 20. Shared: 24.
- `pnpm e2e --workers=2`: ✅ 17/17.
  - **Criterio de aceptación**:
    1. Clara activa los recordatorios con la campanita (permiso concedido, antelación de 30 min) y descarga los vídeos del plan.
    2. **Con la red cortada** (`context.setOffline`), hace la sesión (el vídeo sale del dispositivo) y la valora con un 3/10. Inici muestra «Feta · pendent d'enviar» y «2 canvis pendents d'enviar».
    3. Se recupera la conexión y **la primera respuesta de `/sync` se pierde**: el servidor la aplica, pero la app no la recibe. La app la reenvía y el servidor responde `DUPLICATE`.
    4. Pere (TOTP) ve **una sola** alerta y **una sola** valoración 3/10.
  - axe sin violaciones serias ni críticas en las notificaciones del Calendari, la descarga de vídeos, Inici sin conexión y la sesión sin conexión.

### Decisiones relevantes

ADR-045 a ADR-050. El umbral de aviso del bundle inicial de la app pasa de 1 MB a 1,2 MB (ahora 1,04 MB) por el service worker, IndexedDB y los plugins de Capacitor; el de error sigue en 1,5 MB.

### Pendiente / avisos

- **Fase 7**: la pantalla Configuració reutilizará el formulario de notificaciones.
- **Fase 9**:
  - Envío real por FCM/APNs y ficheros de los tonos con los proyectos nativos (`PUSH_ENABLED`).
  - CORS del bucket S3 para descargar los vídeos.
  - Almacenamiento cifrado en nativo, si hace falta.
  - Documentar en `docs/SECURITY.md` los datos guardados en el dispositivo.
- La recarga de la app sin red solo funciona con el build de producción (service worker), y el e2e usa `ng serve`, así que no la prueba. Se ha comprobado con un script de Playwright contra el build servido en estático, sin sesión: con la red cortada, la app recarga y muestra el indicador y las pestañas. La sesión sin conexión con el perfil guardado está cubierta por los tests unitarios de `AuthStore`.
- El cuestionario final y los adjuntos siguen requiriendo conexión. (El cuestionario funciona sin conexión desde la Fase 16, ADR-086; los adjuntos, no.)
- Si el fisioterapeuta cambia el plan mientras el paciente no tiene conexión, la sesión hecha sin red se puede rechazar. La app lo avisa y pide escribir por el chat.

### Siguiente: Fase 7 · Perfil y configuración

RF-12, RF-13 y RF-14, derechos RGPD (exportar, suprimir, revocar), historial de lesiones e i18n ca/es/en.

---

## Fase 5 · Tele Fisio — ✅

### Hecho

- **Modelo** (migración `teleconsultations`): tele-consultas con origen, motivo y franjas preferidas, fecha en UTC, duración, proveedor, enlace, recordatorio, cancelación y resultado (textos cifrados); ámbito `FEEDBACK` en `MediaAsset` y `MediaAsset.feedbackId`.
- **Compartido** (`@e-rehab/shared`): estados y transiciones, franjas (Matí / Migdia / Tarda, hoy a +14 días), ventana de conexión (`joinWindow`: 10 minutos antes y hasta 15 después del final), validación del enlace por proveedor y fechas largas en catalán (`longDateCa`).
- **API** (ADR-041–044): el paciente pide (máximo 3 abiertas), lista y cancela; el profesional asignado (o la administración) lista la agenda, **propone**, **confirma o reprograma** con fecha en hora de Madrid, proveedor y enlace (`MeetingProvider`: Zoom, Meet, Otro), cancela con motivo y **registra el resultado** (hecha o no presentado, con notas solo para el equipo) desde que se abre la ventana; 409 en las transiciones no válidas, 404 fuera de su cartera y auditoría. Correos de petición, confirmación, cambio y cancelación; **recordatorio 24 h antes** (job cada 15 minutos, una vez, se repite al reprogramar). La tele-consulta entra en el **ICS** y el feed con el enlace a la app. **Adjuntos del feedback**: hasta 3 fotos o vídeos por valoración, visibles en el plan.
- **App**: pestaña **Tele Fisio** con las próximas, las peticiones, el formulario «Demanar una tele-consulta» (motivo y hasta 3 franjas), el acceso a la consulta asíncrona por el chat y el historial; **«Unir-se»** abre el enlace fuera de la app dentro de la ventana (antes, cuándo se activará); cancelar con confirmación. **Calendari** con marcador propio (forma distinta y texto en la etiqueta del día) y la cita en la lista del día. Valoración con **«Adjuntar una foto o un vídeo»** (vista previa y quitar).
- **Backoffice**: «**Tele-consultes**» en la navegación con el número de peticiones por confirmar; agenda (per confirmar / programades / historial) con confirmar, reprogramar, cancelar, abrir la videollamada y registrar el resultado; en la **ficha**, sus tele-consultas y «Proposar una tele-consulta»; en el **plan**, los adjuntos del feedback y «Respondre pel xat»; las alertas indican cuántos adjuntos hay.
- **Seed**: Anna con una tele-consulta programada mañana a las 17:00 (Meet) y una hecha hace 12 días; Pau con una petición pendiente; `fisio3` Laia Ferrer y `pacient4` Joan Mas para el e2e.

### Verificación (local, Windows 11, sin Docker)

- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` y `pnpm build`: ✅ — API 142 tests (5 e2e nuevos de tele-consultas con reloj simulado y 1 de adjuntos del feedback; 3 de S3 se saltan sin MinIO), app 45, backoffice 20, shared 23.
- `pnpm e2e`: ✅ 16/16 — **criterio de aceptación**: Joan pide una tele-consulta desde la app → Laia (TOTP) la confirma en el backoffice para dentro de 5 minutos con un enlace de Meet (antes, un enlace de Zoom se rechaza) → en la app aparece «Unir-se», que **abre la URL externa** en otra pestaña (la página de Meet se simula) → Laia registra «Completada» → en la app pasa al historial sin las notas del equipo. axe sin violaciones serias ni críticas en la pestaña Tele Fisio, la agenda, el formulario de confirmación y la ficha.

### Decisiones relevantes

ADR-041 a ADR-044. Los tests encontraron y se corrigieron: el quinto enlace de la barra del backoffice se salía del fondo en pantallas estrechas (Material no parte líneas en la barra).

### Pendiente / avisos

- Fase 6: notificaciones locales y push del recordatorio (ahora es por correo). Fase 7: vista del tutor de las tele-consultas y purga de los adjuntos al suprimir la cuenta. Fase 9: abrir el enlace con el plugin Browser de Capacitor en nativo.
- Crear la reunión automáticamente con la API de Zoom o de Google: otra implementación de `MeetingProvider.createLink()`.
- En Windows, Node se cierra a veces con `0xC0000409` (un worker de vitest o la API del e2e con muchos workers de Playwright en paralelo); al repetir pasa. Con `--workers=2` (como en la CI) no ha vuelto a pasar. Si la app falla en local con «does not provide an export named…» tras cambiar `@e-rehab/shared`, hay que borrar `apps/*/.angular/cache`.

### Siguiente: Fase 6 · Notificaciones y offline

Notificaciones locales con preferencias (sonido y antelación; también para las tele-consultas), adaptador de push, descarga del plan, cola de sincronización e indicador sin conexión.

---

## Fase 4 · Chat — ✅

### Hecho

- **Modelo** (migraciones `chat` y `chat_waiting`): conversaciones (una por paciente, con el primer mensaje sin respuesta), mensajes con id del cliente y texto cifrado, respuestas rápidas, ajustes (`AppSetting`) y ámbito de los ficheros (`MediaAsset.scope`).
- **API** (ADR-036–040): conversaciones para el paciente, el tutor (solo lectura), el fisioterapeuta asignado y la administración; envío idempotente por REST; **Socket.IO** (`/chat`) con mensajes nuevos, entregado/leído, «està escrivint» y cambios de la lista; horario de atención con **respuesta automática** una vez por periodo cerrado; **job del SLA** cada 15 minutos con alerta `SLA_BREACH` y correo, que se resuelve al responder; adjuntos privados de foto y vídeo; tarjetas de ejercicio y de enlace; respuestas rápidas; ejercicio público para las tarjetas; `Clock` y `JobRunner` globales.
- **App**: pestaña **Xat** con burbujas, estados en texto, avisos del 112 y de fuera de horario, adjuntos, tarjetas, separadores por días, globo rojo de no leídos en la pestaña y cola en memoria sin conexión; «Observacions» en la valoración abre el chat con el contexto de la sesión; página del ejercicio; el tutor lee las conversaciones de sus menores.
- **Backoffice**: «Xat» con el total de no leídos, lista con el **semáforo del SLA**, conversación en tiempo real con adjuntos, «Enviar exercici», «Enviar enllaç» y respuestas rápidas; la administración configura el horario; «Obrir el xat» desde la ficha y desde las alertas de SLA.
- **Seed**: respuestas rápidas y conversaciones de Anna (pregunta sin responder, semáforo ámbar) y de Nil.

### Verificación (local, Windows 11, sin Docker)

- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` y `pnpm build`: ✅ — API 136 tests (12 e2e nuevos del chat, con WebSocket real y reloj simulado), app 39, backoffice 14, shared 19.
- `pnpm e2e`: ✅ 15/15 — **criterio de aceptación**: Pau escribe desde la app y el mensaje aparece en el backoffice sin recargar; al abrirlo pasa a «Llegit» en la app; la respuesta y una tarjeta de ejercicio llegan a la app en tiempo real; con el horario cerrado, aparece la respuesta automática con el horario y el 112. La **alerta de 48 h** se comprueba con reloj simulado en el e2e de la API (47 h no, 49 h sí, una sola vez, correo; al responder se resuelve). axe sin violaciones serias ni críticas en el chat de la app y del backoffice.

### Decisiones relevantes

ADR-036 a ADR-040. Los tests encontraron y se corrigieron: una carrera al crear la conversación (el socket y la pantalla la pedían a la vez) y una lista con `role="log"` que perdía su semántica de lista.

### Pendiente / avisos

- Fase 5: tele-consulta y adjuntos en el feedback. Fase 6: notificaciones push y cola sin conexión persistente. Fase 8: bandeja de trabajo completa, pantalla de ajustes y métricas de tiempo de respuesta.
- Con varias instancias de la API hará falta un adaptador de Socket.IO (PostgreSQL o Redis).
- Cifrado en reposo de los adjuntos (SSE del bucket) al desplegar (Fase 9).

### Siguiente: Fase 5 · Tele Fisio

Solicitud, agenda, enlace externo, recordatorios y tele-fisioterapia asíncrona con adjuntos.

---

## Fase 3 · Planes, calendario y feedback — ✅

### Hecho

- **Modelo** (migraciones `plans` y `job_runs`): planes con fases, ajuste de carga por ejercicio, sesiones programadas, registro de ejercicios hechos, feedback, alertas, cuestionarios versionados y respuestas, tokens del feed de calendario, preferencias del calendario y ejecuciones de las tareas programadas.
- **Planes** (ADR-030): generación de sesiones en hora local de Madrid (también en los cambios de horario), regeneración solo de las futuras pendientes al editar, pausar o reanudar, paso de fase manual o automático, un solo plan activo por tratamiento y paciente, y acceso solo a pacientes asignados (404) con auditoría.
- **Paciente**: `GET /me/summary` (hoy, siguiente sesión, progreso, cuestionarios pendientes), sesiones por rango, detalle con la carga ajustada, iniciar, completar (con paso de fase y petición del cuestionario final) y feedback idempotente; valoración ≤ 4 o duda → **alerta** para el fisioterapeuta (ADR-032).
- **Tareas nocturnas** (ADR-031): sesiones perdidas, alerta y correo tras tres seguidas y cuestionario final al pasar la fecha final; reloj inyectable y una sola ejecución por día con `JobRun`.
- **Cuestionario final** (ADR-034): plantilla v1 de RF-15 en el seed, validación compartida y decisión del fisioterapeuta (finalizado, continuar o cambiar).
- **Calendario externo** (ADR-033): `.ics` descargable y feed de suscripción con token revocable, validados con `ical.js`; preferencias de color y tamaño.
- **App**: home con «Avui», «Començar sessió», progreso (sesiones hechas, racha, adherencia, fase actual) y aviso del cuestionario; sesión del plan (reproductor compartido con el catálogo); valoración «EXPLICA'NS COM HA ANAT» con `ErRatingSlider`; **Calendari** con `ErCalendar` (lunes primero, teclado, marcadores por forma y color), lista del día, fase actual, ICS, suscripción y personalización; cuestionario final genérico.
- **Backoffice** (ADR-035): planes en la ficha del paciente, «Nou pla», detalle del plan (progreso, gráfica de valoraciones, feedback, respuestas finales, decisión, pausa y paso de fase) y página **Alertes** con resolución.
- **Seed**: planes de Anna (alerta de valoración baja abierta), Nil (sesión de hoy) y Pau (cuestionario final pendiente), con fechas relativas al día del seed.

### Verificación (local, Windows 11, sin Docker)

- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` y `pnpm build`: ✅ — API 120 tests (3 del adaptador S3 solo en la CI; 12 e2e nuevos de planes con reloj simulado), app 33, backoffice 10, shared 15.
- `pnpm e2e`: ✅ 14/14 — **criterio de aceptación**: Nil hace la sesión de hoy y la valora con un 3/10; `fisio2` entra con TOTP, ve la alerta en «Alertes», la resuelve y ve la valoración en el plan. El calendario de Anna muestra hecha, perdida y pendiente; el `.ics` descargado y el feed se leen con `ical.js`; Pau responde el cuestionario final. **axe** sin violaciones serias ni críticas en home, sesión, valoración, calendario, cuestionario, alertas y plan del backoffice.

### Decisiones relevantes

ADR-030 a ADR-035. Los tests encontraron y se corrigieron: las miniaturas de la sesión tenían un `aria-label` distinto del texto visible (WCAG 2.5.3) y la barra superior del backoffice no tenía contraste suficiente (la primera vez que axe revisa el backoffice).

### Pendiente / avisos

- **Contenido clínico**: el cuestionario final y los planes del seed son de demostración, pendientes de validación profesional.
- Fase 4: botón «Observacions» → chat con el contexto de la sesión. Fase 5: adjuntos en el feedback. Fase 6: notificaciones (campanita del calendario, sonido y antelación) y cola sin conexión (el feedback ya es idempotente). Fase 8: editor completo de planes (ajuste de carga por ejercicio, edición de fases) y de plantillas de cuestionario.
- En la app nativa, descargar el `.ics` necesitará compartir el fichero (Fase 9); la suscripción por URL ya funciona.
- CI de la PR #3: ✅ tras dos ajustes de los e2e en la CI (más tiempo y sin reintentos para el flujo de aceptación; la acción de la alerta elegida con el teclado porque la etiqueta flotante de Material tapaba el desplegable).
- En Windows, `pnpm test` (los cuatro paquetes en paralelo) a veces termina con un cierre nativo del worker de Vitest de la API (0xC0000409) sin ningún test fallido; al repetirlo, o con `pnpm --filter @e-rehab/api test`, pasa. No se ha visto en la CI (Linux).

### Siguiente: Fase 4 · Chat (completada, ver arriba)

---

## Fase 2 · Catálogo — ✅

### Hecho

- **Modelo** (migración `catalog`): zonas del cuerpo (vista, regiones del mapa, ámbito de cocreación), tratamientos (patología, fase, fuentes y evidencia), ejercicios (carga por defecto, vídeo subido o externo con licencia, miniatura), relación ordenada tratamiento–ejercicio, ficheros (`MediaAsset`) e historial editorial de solo inserción. Textos en `Json` `{ ca, es?, en? }` (ADR-024).
- **Catálogo público** (`/catalog/*`, sin sesión): zonas con tratamientos visibles, tratamientos agrupados por patología y fase, detalle con los ejercicios publicados en orden y URLs firmadas, y búsqueda tolerante a acentos con índices trigrama (ADR-025). **Solo se muestra el contenido `PUBLISHED`.**
- **Gestión del catálogo** (`/bo/catalog/*`, API documentada en OpenAPI; la interfaz es de la Fase 8): CRUD de zonas, tratamientos y ejercicios y flujo editorial `DRAFT → IN_REVIEW → VALIDATED → PUBLISHED → ARCHIVED` con validación de un profesional distinto del autor, historial y auditoría (ADR-026).
- **Ficheros** (ADR-027): adaptador `local`/`s3`, subida en tres pasos con comprobación del tipo real por los primeros bytes y del tamaño, URLs firmadas con `Range` (streaming progresivo), bucket creado por la API y `/health/ready` con el almacenamiento.
- **Seed**: 9 zonas, 16 tratamientos publicados (los 5 de Genoll del wireframe), uno en borrador y otro en revisión, 42 ejercicios genéricos y un vídeo de marcador de posición propio (ADR-029). Todo marcado como contenido de demostración.
- **Sistema de diseño de la app** (ADR-028): Nunito Sans autoalojada, `ErButton`, `ErLogo` (la columna en S), splash de RF-01 (con el espacio para patrocinadores, oculto), `ErBodyMap` y `ErVideoPlayer`; la home muestra el logo.
- **Pantallas** (RF-04 a RF-07): Exercicis con mapa corporal (vista de davant y de darrere, teclado y lector de pantalla), «Buscar per llistat» con la lista de zonas y resultados de búsqueda, Tractaments agrupados por patología y fase, y la sesión con vídeo, Anterior/Següent, «Veure descripció» (descripción, carga, precauciones y aviso médico), miniaturas en orden, «Fet» por ejercicio y «Finalitzar sessió».

### Verificación (local, Windows 11, sin Docker)

- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` y `pnpm build`: ✅ — API 101 tests (3 del adaptador S3 solo en la CI), app 19, backoffice 5, shared 11.
- `pnpm e2e`: ✅ 11/11 — incluye mapa → Genoll → tratamientos → sesión con el vídeo cargando por el proxy, Anterior/Següent, descripción, búsqueda sin acentos y lista de zonas, con **axe sin violaciones serias ni críticas** en el mapa, la lista, los tratamientos y la sesión.
- CI de la PR #2: test del adaptador S3 contra MinIO (POST prefirmado, `Range`, rechazo por la política) y `compose-smoke` con la API sobre MinIO.

### Decisiones relevantes

ADR-024 a ADR-029. Los tests encontraron y se corrigieron: `res.sendFile` rechazaba la ruta `.data/storage` (segmentos con punto), el nombre accesible del buscador de Ionic y un `aria-controls` que Ionic trasladaba al shadow DOM.

### Pendiente / avisos

- **Contenido clínico**: todo el catálogo es de demostración y necesita validación profesional antes de usarse con pacientes.
- La interfaz del CMS (crear, editar, subir vídeos, revisar y publicar) es de la Fase 8; ahora se gestiona por la API o con el seed.
- «El teu pla» en Tractaments, el feedback al finalizar (RF-08) y el registro de sesiones llegan con los planes en la Fase 3. La descarga sin conexión, en la Fase 6.
- El vídeo de demostración es WebM: no se reproduce en Safari anterior a iOS 17.4 (Fase 9: versión MP4 si hace falta).
- El mapa corporal es un dibujo propio y estilizado; se puede refinar sin cambiar las regiones.

### Siguiente: Fase 3 · Planes, calendario y feedback (completada, ver arriba)

---

## Fase 1 · Identidad y legal — ✅

### Hecho

- **Persistencia**: Prisma 7.10 con el adaptador de `pg` y la primera migración (usuarios, perfiles, sesiones, tokens de un solo uso, TOTP, invitaciones de tutor, textos legales, consentimientos, asignaciones y auditoría). `AuditLog` y `Consent` son de solo inserción (trigger). `GET /health/ready` comprueba la BD.
- **PostgreSQL sin Docker** (ADR-015): `pnpm db:start`/`db:stop` con los binarios de `embedded-postgres` y `pg_ctl`; los tests de la API y Playwright usan clústeres propios con una BD plantilla por hash de migraciones (~9 s por ejecución en Windows). En la CI, PostgreSQL de servicio.
- **Autenticación** (ADR-016, 017, 020): registro sin enumeración de emails, verificación por correo, login con bloqueo progresivo, access JWT de 15 min y refresh opaco rotatorio con familia y detección de reutilización (cookie `httpOnly` + `SameSite=Strict` + cabecera anti-CSRF; cuerpo para la futura app nativa), logout, recuperación de contraseña, límite por IP en `/auth/*`. Códigos de error estables (`ApiErrorCode`) en todas las respuestas.
- **Profesionales** (ADR-018): TOTP obligatorio con QR, secreto cifrado (AES-256-GCM), protección contra reutilización y 10 códigos de recuperación.
- **Google Sign-In** (ADR-022): verificación del ID token en el backend, vinculación de cuentas y paso de registro con fecha de nacimiento y consentimientos. Desactivado mientras no haya `GOOGLE_CLIENT_IDS`; el script de Google solo se carga al pulsar el botón.
- **Legal y consentimientos** (RF-02, RF-14): aviso legal y política de privacidad en `docs/legal/ca/` (v1.0, con placeholders del responsable), borradores del consentimiento informado y del tratamiento de datos de salud, `GET /legal`, registro de consentimientos con versión, fecha, IP, dispositivo y user-agent, y reaceptación cuando se publica una versión nueva (`POST /bo/legal`).
- **Menores** (RF-LEG-2, ADR-020): con menos de 16 años la cuenta queda bloqueada hasta que el tutor, desde el enlace del correo, crea su cuenta (o entra con la suya) y acepta los consentimientos en su nombre.
- **Autorización por relación y auditoría** (ADR-021): `PatientAccessService` (un fisio solo ve a sus pacientes; 404 si no), auditoría de cada lectura, `GET /bo/audit` para administración.
- **App del paciente**: onboarding de 3 pasos con el aviso médico, login (manual y Google), registro en dos pasos con detección de menores, confirmación del correo, contraseña olvidada y nueva, visor de textos legales (Markdown), reaceptación de consentimientos, autorización del tutor y perfil mínimo. Xat, Tele Fisio y Calendari exigen sesión y consentimientos al día.
- **Backoffice**: login, alta y verificación del TOTP con códigos de recuperación, navegación por rol, lista y ficha de pacientes, contraseña olvidada y nueva. Los pacientes no pueden entrar.
- **Seed** (`pnpm db:seed`): admin, 2 fisioterapeutas, editor, 3 pacientes (uno menor con tutora), textos legales 1.0, consentimientos y asignaciones. Contraseñas en el README.

### Verificación (local, Windows 11, Node 24.15, sin Docker)

- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` y `pnpm build`: ✅ — API 77 tests (unitarios + e2e con PostgreSQL real), app 12, backoffice 5, shared 7.
- Criterios de aceptación cubiertos por tests e2e de la API: registro, login, refresh (rotación y reutilización), consentimientos (versión nueva → reaceptación), **menor bloqueado hasta que el tutor acepta** y **un fisioterapeuta recibe 404 con un paciente ajeno** (el administrador sí accede; la lectura queda auditada).
- `pnpm e2e`: ✅ 9/9 — onboarding, pestañas, registro → correo → login, menor → tutor → login del menor, fisioterapeuta con alta de TOTP que solo ve a sus pacientes, paciente rechazado en el backoffice.
- `pnpm dev` con `.env`: API con la BD embebida, enlaces de los correos en el log.
- CI de la PR #1 (GitHub Actions): `quality` y `e2e` con PostgreSQL de servicio y `compose-smoke` con migraciones al arrancar el contenedor y `/health/ready`.

### Decisiones relevantes

ADR-014 (Prisma 7), ADR-015 (PostgreSQL embebido), ADR-016 (sesiones), ADR-017 (argon2), ADR-018 (TOTP), ADR-019 (correo), ADR-020 (registro y tutor), ADR-021 (autorización por relación), ADR-022 (Google) y ADR-023 (presupuesto del bundle).

### Pendiente / avisos

- **Textos legales pendientes de revisión jurídica.** El aviso legal y la política de privacidad se han adaptado (placeholders del responsable, «dispositiu» en lugar de «ordinador», ejercicio de derechos desde la app y aviso de reaceptación). En el aviso legal, punto 9, el texto de partida decía que el contenido «es pot utilitzar per a realitzar diagnòstics», lo que contradice el aviso del propio texto: se ha corregido a «no es poden utilitzar». El consentimiento informado y el de datos de salud son borradores propios.
- Google Sign-In está implementado y probado con un verificador simulado, pero no se ha probado con un client ID real (hace falta crear uno en Google Cloud).
- La reaceptación de textos nuevos para un menor la tiene que hacer el tutor desde su cuenta: falta la pantalla del tutor para gestionar a sus menores (Fase 7).
- Restablecer el TOTP de un profesional que pierde el móvil y los códigos será una acción de administración (Fase 8).
- Prisma 7 bloquea `migrate reset` cuando lo ejecuta un agente de IA: los tests nunca lo usan; para reiniciar la BD local, ejecuta tú `pnpm --filter @e-rehab/api db:reset`.

### Siguiente: Fase 2 · Catálogo (completada, ver arriba)

---

## Fase 0 · Base — ✅

### Hecho

- **Monorepo** pnpm 12 con catálogo de versiones: `apps/api`, `apps/mobile`, `apps/backoffice`, `libs/shared` y `e2e`.
- **`libs/shared`**: roles, idiomas, constantes de las reglas de negocio (horario del chat, SLA de 48 h, umbrales de alertas, edad mínima de 16 años), `calculateAge`/`requiresGuardian` y el tipo `HealthResponse`.
- **API (NestJS 12)**: `GET /health`, OpenAPI en `/api/docs`, helmet, CORS con lista blanca, `ValidationPipe` global y variables de entorno validadas con zod. Dockerfile multietapa (`pnpm deploy`, usuario `node` y healthcheck).
- **App del paciente (Ionic 9 + Angular 22, zoneless)**: barra inferior con las 5 pestañas de los wireframes (Exercicis, Xat, Tele Fisio, Calendari, Configuració), inicio provisional con la marca, tokens de color y `capacitor.config.ts`.
- **Backoffice (Angular 22 + Material 3)**: barra superior y página de inicio con el estado de la API. Dockerfile con nginx que hace de proxy de `/api`.
- **docker-compose**: postgres 18, MinIO (pgsty) y Mailpit; con el perfil `app`, además, la API y el backoffice.
- **Calidad**: ESLint 10 (TypeScript, Angular y accesibilidad de plantillas), Prettier, Husky + lint-staged.
- **Tests**: Vitest (21 tests: `shared`, la API —unitarios y e2e con Supertest—, la app y el backoffice) y Playwright (4 smoke tests).
- **CI** (GitHub Actions): `quality` (format → lint → typecheck → test → build), `e2e` (Playwright) y `compose-smoke` (`docker compose up --wait` + comprobaciones HTTP).
- **Documentación**: `README.md`, `docs/DECISIONS.md` (ADR-001 a ADR-012) y `.env.example`.

### Verificación (local, Windows 11, Node 24.15)

- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` y `pnpm build`: ✅
- `pnpm e2e`: ✅ 4/4 (API, inicio y pestañas de la app, estado de la API en el backoffice a través del proxy).
- `pnpm dev`: ✅ `/health` responde, Swagger da 200, la app (:8100) y el backoffice (:4200) se sirven, y el proxy `/api` funciona.
- `docker compose`: **no se ha podido probar en local (no hay Docker en esta máquina)**; lo valida el job `compose-smoke` de la CI.

### Decisiones relevantes

- MinIO: las imágenes oficiales ya no se publican → `pgsty/minio` (ADR-007).
- TypeScript 6.0.x por compatibilidad con Angular 22 (ADR-002).
- Degradado de marca oscurecido para cumplir AA (ADR-008).
- Ionic 9.0.11 en lugar de 9.0.12, que se publicó hace menos de 24 h (ADR-010).

### Pendiente / avisos

- **No habrá Docker en local** (ADR-013): las migraciones y los tests con base de datos se validan en GitHub Actions. En local se usa `embedded-postgres` desde la Fase 1 (ADR-015).
- `pnpm peers check` avisa de `@emnapi/*` en `@napi-rs/wasm-runtime`. Es el _fallback_ WASM de rolldown, que no se usa en win32-x64 ni en linux-x64; no tiene impacto.
- El `appId` de Capacitor (`cat.erehab.app`) es provisional.

### Siguiente: Fase 1 · Identidad y legal (completada, ver arriba)
