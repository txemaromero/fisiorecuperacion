# Protección de datos (RGPD y LOPDGDD) — borrador

> **Borrador técnico, pendiente de revisión por el Delegado de Protección de Datos (DPD) y por asesoría jurídica.** Describe lo que hace hoy el software; las decisiones sobre la base jurídica, los plazos y los encargados son del responsable del tratamiento.

Fisiorecuperación trata **datos de salud**, que son una categoría especial (art. 9 RGPD). Este documento recoge:

- el registro de actividades de tratamiento (art. 30 RGPD);
- los derechos de las personas y dónde se ejercen;
- las medidas técnicas (art. 25 y 32);
- notas para la evaluación de impacto (EIPD, art. 35).

Las medidas de seguridad, con más detalle, están en [SECURITY.md](SECURITY.md). Las decisiones de diseño, en [DECISIONS.md](DECISIONS.md) (ADR).

## Responsable del tratamiento

| Campo       | Valor                                                              |
| ----------- | ------------------------------------------------------------------ |
| Responsable | `LEGAL_ENTITY` (configurable; en el seed, «[Entitat responsable]») |
| Dirección   | `LEGAL_ADDRESS`                                                    |
| DPD         | `LEGAL_DPO_EMAIL`                                                  |

Los textos legales que ve la persona (`docs/legal/`, versionados y con reaceptación) usan estos mismos valores.

## Base jurídica

- **Asistencia sanitaria**:
  - art. 6.1 e) RGPD (misión de interés público) cuando lo presta un servicio público de salud, o la ejecución del contrato asistencial en el ámbito privado;
  - para los datos de salud, art. 9.2 h) (asistencia sanitaria, bajo secreto profesional) y la disposición adicional 17.ª de la LOPDGDD;
  - el **consentimiento explícito** `HEALTH_DATA` (art. 9.2 a), que la app pide y permite revocar (ADR-056). Sin él, las rutas de datos de salud responden 403.
- **Estudio post-diseño** (RF-BO-8): art. 9.2 j) e investigación en salud con **seudonimización** (DA 17.ª 2 d) LOPDGDD). Necesita la aprobación de un comité de ética.
- **Analítica de uso**: consentimiento (art. 6.1 a), opcional y revocable (`ANALYTICS`).
- **Menores**:
  - por debajo de 16 años, el consentimiento lo da el tutor (art. 7 LOPDGDD; ADR-020);
  - la cuenta del menor no se activa hasta que el tutor la autoriza, y el tutor ve y gestiona la actividad del menor.

## Registro de actividades de tratamiento (art. 30)

### 1. Seguimiento de la rehabilitación

| Campo          | Contenido                                                                                                                                                                                                                                                                                                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Finalidad      | Planificar y seguir el tratamiento de fisioterapia: planes, sesiones, valoraciones de las sesiones, alertas, cuestionario final y valoraciones clínicas (RF-BO-5).                                                                                                                                                                                                                    |
| Interesados    | Pacientes (también menores) y sus tutores.                                                                                                                                                                                                                                                                                                                                            |
| Datos          | Identificativos (nombre, email, fecha de nacimiento); salud (lesiones, plan, sesiones hechas o perdidas, dolor y valoraciones, comentarios, balance articular y muscular, cuestionarios); datos físicos (altura, peso, deporte habitual).                                                                                                                                             |
| Destinatarios  | Fisioterapeuta asignado y administración (autorización por relación, ADR-021). No se ceden a terceros.                                                                                                                                                                                                                                                                                |
| Encargados     | Proveedor de alojamiento (API y PostgreSQL) y de almacenamiento S3 (adjuntos), con contrato del art. 28.                                                                                                                                                                                                                                                                              |
| Transferencias | Ninguna si el alojamiento está en la UE (recomendado: `S3_REGION=eu-south-2`).                                                                                                                                                                                                                                                                                                        |
| Conservación   | Mientras dura la relación asistencial. Al suprimir la cuenta, se borran los identificativos y los ficheros, y el historial clínico queda seudonimizado (ADR-055). El plazo de la historia clínica (Llei 21/2000 de Catalunya: un mínimo de 15 años desde el alta) lo decide el responsable. Los adjuntos de una valoración que no llegan a enviarse se borran a los 7 días (ADR-090). |
| Medidas        | TLS; autorización por rol y por relación; auditoría de cada lectura y escritura; notas clínicas cifradas (AES-256-GCM); adjuntos con SSE y URLs firmadas de corta duración.                                                                                                                                                                                                           |

### 2. Comunicación con el equipo (chat y Tele Fisio)

| Campo         | Contenido                                                                                                                                                                                      |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Finalidad     | Resolver dudas y hacer el seguimiento por chat (con SLA de 48 h) y por tele-consulta (enlace de Zoom o Meet).                                                                                  |
| Interesados   | Pacientes, tutores (solo lectura) y profesionales.                                                                                                                                             |
| Datos         | Mensajes y adjuntos (fotos y vídeos), motivo, notas y enlace de la tele-consulta.                                                                                                              |
| Destinatarios | Fisioterapeuta asignado y administración. Las videollamadas pasan por el proveedor del enlace (Zoom o Google), que actúa con sus propias condiciones: solo recibe a quien entra en la llamada. |
| Encargados    | Alojamiento y almacenamiento, como en 1.                                                                                                                                                       |
| Conservación  | Como el historial clínico (1). Las fotos y los vídeos que se suben pero no llegan a enviarse se borran a los 7 días (ADR-090).                                                                 |
| Medidas       | Cuerpos de los mensajes, motivos, notas y enlaces cifrados en la BD (`DataCipher`, ADR-038 y ADR-041); aviso de no usar el chat para urgencias (112).                                          |

### 3. Cuentas, autenticación y consentimientos

| Campo         | Contenido                                                                                                                                                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Finalidad     | Gestionar el acceso a la app y al backoffice, y registrar los consentimientos y la aceptación de los textos legales.                                                                                                                             |
| Interesados   | Pacientes, tutores y profesionales (fisioterapeutas, editores de contenido y administración).                                                                                                                                                    |
| Datos         | Email, contraseña (hash argon2id), segundo factor de los profesionales (secreto TOTP cifrado), número de colegiado, consentimientos con la versión del texto, la fecha, la IP y el dispositivo. Si se usa Google, el identificador de la cuenta. |
| Destinatarios | Nadie fuera del responsable. Google, solo si la persona elige iniciar sesión con Google.                                                                                                                                                         |
| Conservación  | La cuenta, mientras esté activa. Los consentimientos, mientras haga falta demostrar que se dieron (art. 7.1), también después de suprimir la cuenta, sin identificativos.                                                                        |
| Medidas       | Bloqueo progresivo, límites por IP, refresh tokens rotatorios con detección de reutilización, revocación inmediata (ADR-066) y sesiones más cortas para los profesionales.                                                                       |

### 4. Avisos (correo y notificaciones)

| Campo          | Contenido                                                                                                                                             |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Finalidad      | Recordatorios de sesiones, mensajes nuevos, tele-consultas y avisos de la cuenta.                                                                     |
| Datos          | Email, token del dispositivo (push) y preferencias. Los avisos **no llevan datos de salud** (ADR-049).                                                |
| Encargados     | Proveedor SMTP; Google (FCM) y Apple (APNs) para el push.                                                                                             |
| Transferencias | FCM y APNs pueden tratar datos fuera de la UE (EE. UU., Marco de Privacidad de Datos UE-EE. UU.). Por eso el aviso solo dice que hay algo nuevo.      |
| Conservación   | Los tokens se borran al cerrar sesión, al desactivar las notificaciones, al bloquear la cuenta o cuando el proveedor los da por no válidos (ADR-072). |

### 5. Analítica propia de uso

| Campo         | Contenido                                                                                                         |
| ------------- | ----------------------------------------------------------------------------------------------------------------- |
| Finalidad     | Saber qué pantallas se usan y con qué frecuencia para mejorar la app.                                             |
| Base          | Consentimiento `ANALYTICS` (opcional y revocable).                                                                |
| Datos         | Plantilla de la pantalla (sin ids), día y número de visitas, ligados a la cuenta (seudónimo). Sin datos de salud. |
| Destinatarios | Solo agregados en el backoffice. Sin terceros.                                                                    |
| Conservación  | 12 meses (job nocturno). Se borra al revocar el consentimiento o suprimir la cuenta (ADR-073).                    |

### 6. Estudio post-diseño

| Campo         | Contenido                                                                                                                                                                                            |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Finalidad     | Evaluar Fisiorecuperación con un grupo de intervención y un grupo control (RF-BO-8).                                                                                                                 |
| Datos         | Exportación **seudonimizada**: seudónimo HMAC, franja de edad, grupo, zonas, contadores de uso y puntuaciones. Sin nombre, email, fecha de nacimiento, ids, texto libre ni fechas exactas (ADR-065). |
| Destinatarios | Equipo investigador, con la exportación (solo `ADMIN`, auditada).                                                                                                                                    |
| Conservación  | La que fije el protocolo aprobado por el comité de ética.                                                                                                                                            |
| Medidas       | La clave del seudónimo se deriva de la clave de datos (HKDF) y no sale del servidor. Un test comprueba que la exportación no contiene identificadores directos.                                      |

### 7. Auditoría y seguridad

| Campo         | Contenido                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------------- |
| Finalidad     | Registrar quién accede a los datos de salud, y detectar y responder a incidentes (art. 32 y 33).        |
| Datos         | Persona que actúa, rol, acción, entidad, paciente afectado, IP y fecha (`AuditLog`, de solo inserción). |
| Destinatarios | Administración. La persona ve quién ha accedido a sus datos en su exportación.                          |
| Conservación  | La que fije el responsable (orientativo: 5 años).                                                       |

## Derechos de las personas

| Derecho                               | Dónde                               | Cómo                                                                                                                                        |
| ------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Acceso y portabilidad (art. 15 y 20)  | App → Configuració → Els meus drets | Exportación inmediata en JSON y PDF, con todas las secciones (también la analítica y quién ha accedido). El tutor la pide para sus menores. |
| Rectificación (art. 16)               | Perfil de la app; solicitud         | Perfil editable; el resto, con una solicitud que la administración resuelve en el backoffice (`/drets`).                                    |
| Supresión (art. 17)                   | App → Suprimir el compte            | Anonimiza la cuenta, borra los ficheros y revoca las sesiones al momento; el historial clínico queda seudonimizado (ADR-055).               |
| Oposición y limitación (art. 18 y 21) | Solicitud desde la app              | La administración la resuelve con una respuesta que llega por correo y se ve en la app.                                                     |
| Revocar el consentimiento (art. 7.3)  | App → Configuració                  | `HEALTH_DATA` (deja de tratar datos de salud), `ANALYTICS` (borra la analítica) y `MARKETING`.                                              |

Plazo de respuesta: un mes (art. 12.3). El backoffice muestra las solicitudes pendientes y su antigüedad.

## Privacidad desde el diseño y por defecto (art. 25)

- **Minimización**:
  - los avisos push y los correos no llevan datos de salud;
  - la analítica no guarda rutas reales;
  - la exportación del estudio no tiene identificadores directos.
- **Seudonimización**: en el estudio, en la analítica (ligada a la cuenta, nunca a datos clínicos) y en el historial que se conserva tras la supresión.
- **Por defecto**: la analítica y el marketing están desactivados hasta que se aceptan, y el sistema no usa ninguna analítica de terceros.
- **Cifrado**:
  - **Campos sensibles**: TOTP, notas clínicas, mensajes, motivos y enlaces de las tele-consultas y solicitudes de derechos, con AES-256-GCM.
  - **Adjuntos**: SSE en S3.
  - **Comunicaciones**: TLS.
- **Dispositivo**:
  - **Datos sin conexión**: van en IndexedDB y se borran al cerrar sesión o si cambia el usuario.
  - **En la app nativa**, se cifran con AES-256-GCM y una clave del dispositivo en Keychain o Keystore, que se destruye al cerrar sesión. No hay copia de seguridad de Android, y los ficheros exportados se borran de la caché (ADR-076).
  - **Sesión en nativo**: el refresh token va en Keychain o Keystore (ADR-071).

## Notas para la evaluación de impacto (EIPD)

La EIPD es obligatoria: hay un tratamiento a gran escala de datos de salud, con menores, seguimiento sistemático y tecnologías nuevas (lista de la AEPD). Para hacerla:

1. **Descripción**: las actividades 1 a 7 de este documento y el modelo de datos (`apps/api/prisma/schema.prisma`).
2. **Necesidad y proporcionalidad**: la minimización y los plazos de cada actividad.
3. **Riesgos**: la tabla de amenazas de [SECURITY.md](SECURITY.md). Los más relevantes son estos:
   - acceso indebido de un profesional a pacientes que no tiene asignados (mitigado por la autorización por relación y la auditoría);
   - pérdida del móvil con los datos sin conexión;
   - fuga de la exportación del estudio;
   - uso del chat para urgencias.
4. **Medidas**: las de este documento y de SECURITY.md.
5. **Consulta previa** a la autoridad de control (art. 36) si el riesgo residual sigue siendo alto.

## Pendiente antes de producción

- Revisión jurídica de los textos legales (`docs/legal/`, en catalán y sus traducciones al castellano y al inglés, marcados como pendientes) y de este registro. También hay que decidir qué idioma prevalece si las versiones no coinciden (ADR-088).
- Contratos de encargado (art. 28) con el alojamiento, el almacenamiento, el SMTP y, si se activa, Firebase.
- Plazos de conservación definitivos (historia clínica, auditoría y estudio) y el procedimiento de bloqueo.
- Aprobación del estudio por un comité de ética.
- Procedimiento de notificación de brechas en 72 horas (art. 33), descrito en [SECURITY.md](SECURITY.md).
