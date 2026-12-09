/**
 * Dosier de validació clínica (`docs/VALIDACION-CLINICA.md`): tot el contingut de demostració que veu
 * o fa servir un pacient (catàleg, regles del seguiment, valoració de la sessió, qüestionari final,
 * valoració clínica i respostes ràpides del xat), perquè un fisioterapeuta l'aprovi o el corregeixi
 * abans de fer servir l'app amb pacients. Es genera a partir del seed i de les regles compartides:
 *
 *   pnpm --filter @e-rehab/api clinical-dossier           # el torna a generar
 *   pnpm --filter @e-rehab/api clinical-dossier --check   # a la CI: falla si no està al dia
 *
 * El document és en castellà (com la resta de la documentació); els textos de l'app, en català, tal
 * com els veu el pacient.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import {
  ASSESSMENT_LIMITS,
  autoReplyText,
  DEFAULT_CHAT_SETTINGS,
  describeChatHours,
  describeSla,
  EMERGENCY_NOTICE_CA,
  type ExerciseLoad,
  LOW_RATING_THRESHOLD,
  MEDICAL_DISCLAIMER_CA,
  MISSED_SESSIONS_ALERT_THRESHOLD,
  type QuestionTemplate,
  RATING_MAX,
  RATING_MIN,
  SLA_TRAFFIC_LIGHT_HOURS,
} from '@e-rehab/shared';
import { format, resolveConfig } from 'prettier';
import { FINAL_QUESTIONNAIRE_V1 } from '../src/plans/final-questionnaire';
import {
  EXERCISES,
  type ExerciseSeed,
  TREATMENTS,
  type TreatmentSeed,
  ZONES,
} from './seed-catalog';
import { QUICK_REPLIES } from './seed-chat';

const TARGET = join(__dirname, '..', '..', '..', 'docs', 'VALIDACION-CLINICA.md');

/** Arbre de textos de l'app de pacient (`apps/mobile/src/app/i18n`). */
interface Texts {
  readonly [key: string]: string | Texts;
}
/**
 * Els textos de la valoració de la sessió, tal com els veu el pacient. Es carreguen en executar el
 * script (tsx): no formen part del projecte TypeScript de l'API.
 */
const MOBILE_PLAN_TEXTS = join(
  __dirname,
  '..',
  '..',
  'mobile',
  'src',
  'app',
  'i18n',
  'texts',
  'plan.ts',
);
const { plan } = createRequire(__filename)(MOBILE_PLAN_TEXTS) as {
  plan: Record<'ca' | 'es' | 'en', Texts>;
};
const COMMAND = 'pnpm --filter @e-rehab/api clinical-dossier';

const REVIEW = '☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar';
const CORRECTIONS = '**Correcciones:**';

const GROUPS: Record<string, string> = {
  CERVICAL_CRANI: 'Cervical y craneal',
  EESS: 'Extremidades superiores',
  TRONC: 'Tronco',
  EEII: 'Extremidades inferiores',
};
const VIEWS: Record<string, string> = {
  FRONT: 'delante',
  BACK: 'detrás',
  BOTH: 'delante y detrás',
};
const STATUSES: Record<string, string> = {
  DRAFT: 'borrador',
  IN_REVIEW: 'en revisión',
};
const QUESTION_TYPES: Record<QuestionTemplate['type'], string> = {
  SCALE: 'Escala',
  YES_NO: 'Sí / no',
  TEXT: 'Texto libre',
  SINGLE_CHOICE: 'Una opción',
};

/** Les entrades del catàleg amb el seu número (E01, T01) per poder-les citar. */
const exercises = Object.entries(EXERCISES).map(([key, exercise], index) => ({
  key,
  code: `E${String(index + 1).padStart(2, '0')}`,
  ...exercise,
}));
const treatments = TREATMENTS.map((treatment, index) => ({
  ...treatment,
  code: `T${String(index + 1).padStart(2, '0')}`,
}));
const exerciseByKey = new Map(exercises.map((exercise) => [exercise.key, exercise]));
const published = treatments.filter((treatment) => !treatment.status);
const unpublished = treatments.filter((treatment) => treatment.status);

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function seconds(value: number): string {
  return value >= 60 && value % 60 === 0 ? `${value / 60} min` : `${value} s`;
}

/** «3 series de 10 repeticiones · mantener 5 s · descanso de 30 s · 7 días por semana». */
export function loadText(load: ExerciseLoad): string {
  const { sets, reps, durationSec, restSec, perWeek } = load;
  const parts: string[] = [];
  const series = sets ? plural(sets, 'serie', 'series') : null;
  const holdsEachRep = durationSec !== undefined && reps !== undefined && reps > 1;
  if (series && reps !== undefined && reps > 1) {
    parts.push(`${series} de ${plural(reps, 'repetición', 'repeticiones')}`);
  } else if (series && durationSec !== undefined) {
    parts.push(`${series} de ${seconds(durationSec)}`);
  } else if (series) {
    parts.push(series);
  }
  if (holdsEachRep) parts.push(`mantener ${seconds(durationSec)}`);
  if (restSec) parts.push(`descanso de ${seconds(restSec)}`);
  if (perWeek) parts.push(`${plural(perWeek, 'día', 'días')} por semana`);
  return parts.join(' · ') || 'sin carga por defecto';
}

/** Escapa el que el Markdown llegiria com a format dins d'una cel·la de taula. */
const cell = (text: string) => text.replaceAll('|', '\\|').replaceAll('\n', ' ');
const quote = (text: string) => `«${text}»`;

function textAt(tree: Texts, path: string): string {
  let node: string | Texts = tree;
  for (const part of path.split('.')) {
    if (typeof node === 'string' || !(part in node)) throw new Error(`Falta el text ${path}`);
    node = node[part]!;
  }
  if (typeof node !== 'string') throw new Error(`${path} no és un text`);
  return node;
}

function usedIn(key: string): string {
  const list = treatments.filter((treatment) => treatment.exercises.includes(key));
  if (list.length === 0) return 'ningún tratamiento';
  return list.map((t) => `${t.code} ${t.name}${t.status ? ' — sin publicar' : ''}`).join('; ');
}

function treatmentBlock(treatment: TreatmentSeed & { code: string }): string[] {
  const zone = ZONES.find((z) => z.slug === treatment.zone);
  const lines = [
    `#### ${treatment.code} · ${treatment.name}`,
    '',
    `- **Patología**: ${treatment.pathology}`,
    `- **Zona**: ${zone?.name ?? treatment.zone}${treatment.phase ? ` · **Fase**: ${treatment.phase}` : ''}`,
    ...(treatment.status ? [`- **Estado**: ${STATUSES[treatment.status]}`] : []),
    `- **Descripción**: ${treatment.description}`,
    '- **Fuentes**: ninguna (hay que añadirlas al validarlo)',
    '- **Ejercicios, en este orden**:',
  ];
  treatment.exercises.forEach((key, index) => {
    const exercise = exerciseByKey.get(key);
    if (!exercise) throw new Error(`Exercici desconegut: ${key}`);
    lines.push(`  ${index + 1}. ${exercise.code} ${exercise.title} — ${loadText(exercise.load)}`);
  });
  lines.push('', REVIEW, '', CORRECTIONS, '');
  return lines;
}

function exerciseBlock(exercise: ExerciseSeed & { key: string; code: string }): string[] {
  return [
    `#### ${exercise.code} · ${exercise.title}`,
    '',
    `- **Descripción**: ${exercise.description}`,
    `- **Precauciones**: ${exercise.precautions}`,
    `- **Carga por defecto**: ${loadText(exercise.load)}`,
    `- **Etiquetas**: ${exercise.tags.join(', ')}`,
    `- **Se usa en**: ${usedIn(exercise.key)}`,
    '- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)',
    '',
    REVIEW,
    '',
    CORRECTIONS,
    '',
  ];
}

function questionRow(question: QuestionTemplate, index: number): string {
  const type =
    question.type === 'SCALE'
      ? `${QUESTION_TYPES.SCALE} de ${question.min} (${quote(question.minLabel?.ca ?? '')}) a ${question.max} (${quote(question.maxLabel?.ca ?? '')})`
      : question.type === 'TEXT' && question.maxLength
        ? `${QUESTION_TYPES.TEXT} (hasta ${question.maxLength} caracteres)`
        : QUESTION_TYPES[question.type];
  const options = question.options?.map((option) => option.label.ca).join(' / ');
  return `| ${index + 1} | ${cell(question.label.ca)} | ${cell(question.label.es ?? '—')} | ${cell(question.label.en ?? '—')} | ${cell(options ? `${type}: ${options}` : type)} | ${question.required ? 'Sí' : 'No'} | ☐ Sí ☐ Cambiar |`;
}

export function renderDossier(): string {
  const ca = plan['ca'];
  const feedback = (key: string) => textAt(ca, `feedback.${key}`);
  const L = ASSESSMENT_LIMITS;
  const lines: string[] = [
    '# Dosier de validación clínica del contenido de demostración',
    '',
    `> Se genera a partir del seed con \`${COMMAND}\`: no lo edites a mano. La CI comprueba que esté al día.`,
    '',
    '**Para quién**: el equipo de fisioterapia que tiene que validar el contenido antes de usar Fisiorecuperación con pacientes.',
    '',
    'Todo lo que hay aquí lo escribió el equipo de desarrollo como **contenido de demostración**, sin fuentes bibliográficas. En la app va marcado como _Contingut de demostració — pendent de validació professional_. No se puede usar con pacientes hasta que un fisioterapeuta lo valide.',
    '',
    '## Cómo revisarlo',
    '',
    `- Cada elemento tiene tres casillas: **Aprobado**, **Aprobado con cambios** (anota debajo la corrección) y **Retirar** (no debe aparecer en la app).`,
    '- **En cada ejercicio**:',
    '  - que la descripción se entienda sin ayuda y sea segura;',
    '  - que las precauciones sean suficientes;',
    '  - que la carga por defecto sea razonable (el fisioterapeuta la puede ajustar para cada paciente en su plan).',
    '- **En cada tratamiento**: la patología, la descripción, qué ejercicios incluye y en qué orden, y si las fases tienen sentido.',
    '- **Idioma**: los textos están en catalán, que es la versión de referencia. El catálogo y el cuestionario también están en castellano y en inglés (traducciones de demostración): cuando se valide el catalán, hay que revisar que las traducciones digan lo mismo.',
    '- **Vídeos**: todos los ejercicios usan el mismo vídeo genérico. Hay que grabar uno para cada ejercicio aprobado, en MP4 (H.264), y, si tiene voz, hacer sus subtítulos WebVTT en catalán, castellano e inglés.',
    '- **Cargas**: «mantener» es lo que dura cada repetición y «días por semana», cuántos días se hace.',
    '',
    '### Qué pasa después',
    '',
    '1. Las correcciones se pasan al backoffice (Catàleg). Una persona edita el contenido y otro fisioterapeuta, distinto del autor, lo valida antes de publicarlo. Así funciona el flujo editorial de la app.',
    '2. Al validarlo, se quita la marca de demostración y se añaden las fuentes.',
    '3. En producción no se carga el seed de demostración: el contenido validado se exporta del entorno donde se ha corregido y se importa con la CLI de la API (`content:import`, ver docs/DEPLOY.md). Se publica con el fisioterapeuta que firma este dosier como validador.',
    '',
    '## Resumen',
    '',
    '| Contenido | Cantidad |',
    '| --- | --- |',
    `| Zonas del cuerpo | ${ZONES.length} |`,
    `| Tratamientos publicados | ${published.length} |`,
    `| Tratamientos sin publicar | ${unpublished.length} |`,
    `| Ejercicios | ${exercises.length} |`,
    `| Preguntas del cuestionario final | ${FINAL_QUESTIONNAIRE_V1.questions.length} |`,
    `| Respuestas rápidas del chat | ${QUICK_REPLIES.length} |`,
    '',
    '## 1. Reglas del seguimiento',
    '',
    'Son las reglas que deciden cuándo se avisa al fisioterapeuta y qué mensajes de seguridad ve el paciente.',
    '',
    '| Regla | Valor actual | Revisión |',
    '| --- | --- | --- |',
    `| Valoración de cada sesión | De ${RATING_MIN} (${quote(feedback('ratingMin'))}) a ${RATING_MAX} (${quote(feedback('ratingMax'))}) | ☐ Sí ☐ Cambiar |`,
    `| Alerta «valoración baja» | Valoración de ${LOW_RATING_THRESHOLD} o menos | ☐ Sí ☐ Cambiar |`,
    `| Alerta «duda» | El paciente responde que sí a ${quote(feedback('doubt'))} y la valoración es mayor que ${LOW_RATING_THRESHOLD} | ☐ Sí ☐ Cambiar |`,
    `| Alerta «sesiones perdidas» | ${MISSED_SESSIONS_ALERT_THRESHOLD} sesiones perdidas seguidas | ☐ Sí ☐ Cambiar |`,
    `| Horario de atención del chat | ${quote(describeChatHours(DEFAULT_CHAT_SETTINGS))}; se puede cambiar en el backoffice | ☐ Sí ☐ Cambiar |`,
    `| Tiempo máximo de respuesta del chat | ${DEFAULT_CHAT_SETTINGS.slaHours} horas (en la app, ${quote(describeSla(DEFAULT_CHAT_SETTINGS.slaHours))}). En la bandeja, verde hasta ${SLA_TRAFFIC_LIGHT_HOURS.green} h, ámbar hasta ${SLA_TRAFFIC_LIGHT_HOURS.amber} h y rojo después | ☐ Sí ☐ Cambiar |`,
    `| Respuesta automática fuera de horario | ${quote(cell(autoReplyText(DEFAULT_CHAT_SETTINGS)))} | ☐ Sí ☐ Cambiar |`,
    `| Aviso de urgencias en el chat | ${quote(EMERGENCY_NOTICE_CA)} | ☐ Sí ☐ Cambiar |`,
    `| Aviso médico de la app | ${quote(MEDICAL_DISCLAIMER_CA)} | ☐ Sí ☐ Cambiar |`,
    '',
    CORRECTIONS,
    '',
    '## 2. Valoración después de cada sesión',
    '',
    'Lo que ve el paciente al acabar una sesión. Puede adjuntar fotos o vídeos, y «Observacions» abre el chat con su fisioterapeuta.',
    '',
    '| Texto | En la app | Revisión |',
    '| --- | --- | --- |',
    `| Título | ${quote(feedback('heading'))} | ☐ Sí ☐ Cambiar |`,
    `| Pregunta de la valoración | ${quote(feedback('rating'))} | ☐ Sí ☐ Cambiar |`,
    `| Pregunta de las dudas | ${quote(feedback('doubt'))} | ☐ Sí ☐ Cambiar |`,
    `| Comentario si hay dudas | ${quote(feedback('commentDoubt'))} | ☐ Sí ☐ Cambiar |`,
    `| Comentario opcional | ${quote(feedback('commentOptional'))} | ☐ Sí ☐ Cambiar |`,
    `| Respuesta si se avisa al fisioterapeuta | ${quote(feedback('encouragement.alerted'))} | ☐ Sí ☐ Cambiar |`,
    `| Respuesta con una valoración alta | ${quote(feedback('encouragement.great'))} | ☐ Sí ☐ Cambiar |`,
    `| Respuesta en los demás casos | ${quote(feedback('encouragement.thanks'))} | ☐ Sí ☐ Cambiar |`,
    '',
    CORRECTIONS,
    '',
    '## 3. Zonas del cuerpo',
    '',
    'Son las zonas del mapa corporal desde donde el paciente busca ejercicios.',
    '',
    '| Zona | Se ve en el mapa | Grupo | Revisión |',
    '| --- | --- | --- | --- |',
    ...ZONES.map(
      (zone) => `| ${zone.name} | ${VIEWS[zone.view]} | ${GROUPS[zone.group]} | ☐ Sí ☐ Cambiar |`,
    ),
    '',
    CORRECTIONS,
    '',
    '## 4. Tratamientos',
    '',
    'Los tratamientos publicados son los que el paciente ve en la app y los que el fisioterapeuta usa como fases de un plan.',
    '',
  ];

  for (const zone of ZONES) {
    const list = published.filter((treatment) => treatment.zone === zone.slug);
    if (list.length === 0) continue;
    lines.push(`### ${zone.name}`, '');
    for (const treatment of list) lines.push(...treatmentBlock(treatment));
  }
  lines.push(
    '### Sin publicar',
    '',
    'No aparecen en la app. Hay que decidir si se completan o se eliminan.',
    '',
  );
  for (const treatment of unpublished) lines.push(...treatmentBlock(treatment));

  lines.push(
    '## 5. Ejercicios',
    '',
    'Cada ejercicio tiene una carga por defecto. El fisioterapeuta la puede cambiar para cada paciente al crear el plan.',
    '',
  );
  for (const exercise of exercises) lines.push(...exerciseBlock(exercise));

  const questionnaire = FINAL_QUESTIONNAIRE_V1;
  lines.push(
    `## 6. Cuestionario final (versión ${questionnaire.version})`,
    '',
    `El paciente lo responde al acabar la última fase del plan. Con las respuestas, el fisioterapeuta decide si da el tratamiento por acabado, si sigue o si lo cambia. Título: ${quote(questionnaire.title.ca)}.`,
    '',
    'El cuestionario está en catalán, castellano e inglés.',
    '',
    '| # | Pregunta (catalán) | Pregunta (castellano) | Pregunta (inglés) | Respuesta | Obligatoria | Revisión |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...questionnaire.questions.map(questionRow),
    '',
    CORRECTIONS,
    '',
    '## 7. Valoración clínica (RF-BO-5)',
    '',
    'La hace el fisioterapeuta en el backoffice: una inicial, las de seguimiento y una final. La comparativa enfrenta la inicial con la última.',
    '',
    '| Apartado | Qué se registra | Revisión |',
    '| --- | --- | --- |',
    `| Balance articular | Articulación, movimiento, lado (izquierdo, derecho o los dos) y grados (de ${L.degreesMin} a ${L.degreesMax}). Hasta ${L.maxItems} filas | ☐ Sí ☐ Cambiar |`,
    `| Balance muscular | Músculo, lado y grado en la escala de Daniels (de ${L.danielsMin}, sin contracción, a ${L.danielsMax}, fuerza normal). Hasta ${L.maxItems} filas | ☐ Sí ☐ Cambiar |`,
    `| Dolor | De ${L.scaleMin} (nada) a ${L.scaleMax} (el peor imaginable) | ☐ Sí ☐ Cambiar |`,
    `| Afectación en la vida diaria | De ${L.scaleMin} (nada) a ${L.scaleMax} (total) | ☐ Sí ☐ Cambiar |`,
    `| Escala específica de la patología | Nombre (p. ej., KOOS, Lysholm, DASH), puntuación, puntuación máxima y si una puntuación más alta es mejor o peor | ☐ Sí ☐ Cambiar |`,
    `| Adherencia | Días por semana que hace los ejercicios (de 0 a ${L.exercisesPerWeekMax}) y dudas sobre los ejercicios (de ${L.scaleMin}, ninguna, a ${L.scaleMax}, muchas) | ☐ Sí ☐ Cambiar |`,
    `| Saturación | Necesidad de una cita presencial y búsqueda de información fuera de Fisiorecuperación (de ${L.scaleMin}, nada, a ${L.scaleMax}, mucha) | ☐ Sí ☐ Cambiar |`,
    `| Solo en la valoración final | Satisfacción y mejora percibida (de ${L.scaleMin} a ${L.scaleMax}) | ☐ Sí ☐ Cambiar |`,
    '',
    '**En la comparativa**, un valor más bajo es una mejora en el dolor, la afectación en la vida diaria, las dudas, la necesidad de cita presencial y la búsqueda de información fuera. En la escala específica depende de la escala; en el resto, un valor más alto es una mejora.',
    '',
    `**Pregunta abierta**: la adherencia admite hasta ${L.exercisesPerWeekMax}. Si se cuentan días, el máximo debería ser 7; si se cuentan sesiones, hay que cambiar el texto.`,
    '',
    CORRECTIONS,
    '',
    '## 8. Respuestas rápidas del chat',
    '',
    'Mensajes que el fisioterapeuta puede enviar con un clic desde el chat del backoffice. Se inserta la versión del idioma del paciente. La administración los cambia en el backoffice (Administració → Respostes ràpides).',
    '',
    '| Título (ca / es / en) | Mensaje en catalán | En castellano | En inglés | Revisión |',
    '| --- | --- | --- | --- | --- |',
    ...QUICK_REPLIES.map(
      (reply) =>
        `| ${cell(`${reply.title.ca} / ${reply.title.es} / ${reply.title.en}`)} | ${quote(cell(reply.body.ca))} | ${quote(cell(reply.body.es))} | ${quote(cell(reply.body.en))} | ☐ Sí ☐ Cambiar |`,
    ),
    '',
    CORRECTIONS,
    '',
    '## Firma',
    '',
    '| Revisado por | Nº de colegiado | Fecha | Firma |',
    '| --- | --- | --- | --- |',
    '| | | | |',
    '| | | | |',
    '',
  );
  return lines.join('\n');
}

async function main(): Promise<void> {
  const config = (await resolveConfig(TARGET)) ?? {};
  const markdown = await format(renderDossier(), { ...config, filepath: TARGET });
  if (process.argv.includes('--check')) {
    const current = readFileSync(TARGET, 'utf8').replaceAll('\r\n', '\n');
    if (current !== markdown) {
      process.stderr.write(`docs/VALIDACION-CLINICA.md no està al dia: ${COMMAND}\n`);
      process.exitCode = 1;
    }
    return;
  }
  writeFileSync(TARGET, markdown);
  process.stdout.write(`Dosier escrit a ${TARGET}\n`);
}

if (require.main === module) void main();
