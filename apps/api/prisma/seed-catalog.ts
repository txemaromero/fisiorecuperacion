/**
 * Catàleg de demostració (ADR-029). TOT el contingut és genèric i està marcat com a
 * "Contingut de demostració — pendent de validació professional": no és contingut clínic validat.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEMO_CONTENT_NOTICE,
  type ExerciseLoad,
  normalizeForSearch,
  SUPPORTED_LOCALES,
} from '@e-rehab/shared';
import type { ObjectStorage } from '../src/storage/object-storage';
import {
  EXERCISE_TRANSLATIONS,
  TREATMENT_TRANSLATIONS,
  type Translated,
  ZONE_TRANSLATIONS,
} from './seed-catalog-i18n';
import type {
  BodyView,
  CocreationGroup,
  ContentStatus,
  PrismaClient,
} from '../src/generated/prisma/client';

/** UUID estable a partir d'una clau del seed (perquè el seed sigui idempotent). */
export function seedId(key: string): string {
  const hex = createHash('sha256').update(`e-rehab:seed:${key}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const search = (...texts: (string | string[])[]): string =>
  normalizeForSearch(texts.flat().join(' '));

/** La traducció d'una entrada del catàleg: sense, el seed s'atura (el català no pot quedar sol). */
function translationOf<T>(map: Record<string, Translated<T>>, key: string): Translated<T> {
  const found = map[key];
  if (!found) throw new Error(`Falta la traducció al castellà i a l'anglès de «${key}»`);
  return found;
}

/** Text de demostració en els tres idiomes, amb la marca obligatòria al final. */
const withNotice = (ca: string, t: Translated<string>) => ({
  ca: `${ca}\n\n${DEMO_CONTENT_NOTICE.ca}.`,
  es: `${t.es}\n\n${DEMO_CONTENT_NOTICE.es}.`,
  en: `${t.en}\n\n${DEMO_CONTENT_NOTICE.en}.`,
});

export interface ZoneSeed {
  slug: string;
  name: string;
  regions: string[];
  view: BodyView;
  group: CocreationGroup;
}

/** Les regions han de coincidir amb les de l'ErBodyMap de l'app (apps/mobile/src/app/ui/body-map). */
export const ZONES: ZoneSeed[] = [
  {
    slug: 'cervicals',
    name: 'Cervicals',
    regions: ['neck'],
    view: 'BACK',
    group: 'CERVICAL_CRANI',
  },
  {
    slug: 'espatlla',
    name: 'Espatlla',
    regions: ['shoulder-l', 'shoulder-r'],
    view: 'BOTH',
    group: 'EESS',
  },
  { slug: 'colze', name: 'Colze', regions: ['elbow-l', 'elbow-r'], view: 'BOTH', group: 'EESS' },
  {
    slug: 'canell-ma',
    name: 'Canell / Mà',
    regions: ['wrist-l', 'wrist-r'],
    view: 'FRONT',
    group: 'EESS',
  },
  { slug: 'lumbar', name: 'Lumbar / Tronc', regions: ['lower-back'], view: 'BACK', group: 'TRONC' },
  { slug: 'maluc', name: 'Maluc', regions: ['hip-l', 'hip-r'], view: 'FRONT', group: 'EEII' },
  { slug: 'genoll', name: 'Genoll', regions: ['knee-l', 'knee-r'], view: 'FRONT', group: 'EEII' },
  {
    slug: 'turmell',
    name: 'Turmell',
    regions: ['ankle-l', 'ankle-r'],
    view: 'BOTH',
    group: 'EEII',
  },
  { slug: 'peu', name: 'Peu', regions: ['foot-l', 'foot-r'], view: 'FRONT', group: 'EEII' },
];

export interface ExerciseSeed {
  title: string;
  description: string;
  precautions: string;
  load: ExerciseLoad;
  tags: string[];
}

const STOP_IF_PAIN = "Atura't si el dolor augmenta o no desapareix en descansar.";

/** També el llegeix el dosier de validació clínica (`clinical-dossier.ts`). */
export const EXERCISES: Record<string, ExerciseSeed> = {
  'quad-set': {
    title: 'Contracció isomètrica del quàdriceps',
    description:
      "Estirat d'esquena amb la cama estirada, prem la part de darrere del genoll contra el llit i mantén la contracció del múscul de la cuixa.",
    precautions: `No aguantis la respiració. ${STOP_IF_PAIN}`,
    load: { sets: 3, reps: 10, durationSec: 5, restSec: 30, perWeek: 7 },
    tags: ['quàdriceps', 'isomètric'],
  },
  'heel-slide': {
    title: 'Lliscament del taló',
    description:
      "Estirat d'esquena, fes lliscar el taló cap a les natges doblegant el genoll tant com puguis sense forçar i torna a estirar la cama.",
    precautions: 'Moviment lent i controlat, sense rebots.',
    load: { sets: 2, reps: 15, restSec: 30, perWeek: 7 },
    tags: ['mobilitat', 'flexió de genoll'],
  },
  'straight-leg-raise': {
    title: 'Elevació de la cama estirada',
    description:
      "Estirat d'esquena amb l'altra cama doblegada, contrau la cuixa i aixeca la cama estirada fins a l'altura del genoll contrari.",
    precautions:
      'Mantén la zona lumbar recolzada. Si el genoll es doblega, encara no toca aquest exercici.',
    load: { sets: 3, reps: 10, restSec: 45, perWeek: 5 },
    tags: ['quàdriceps', 'força'],
  },
  'patellar-mobilization': {
    title: 'Mobilització de la ròtula',
    description:
      'Amb la cama relaxada i estirada, mou suaument la ròtula amb els dits amunt, avall i cap als costats.',
    precautions: 'Sense dolor. No ho facis si hi ha una ferida oberta a prop.',
    load: { sets: 2, reps: 10, perWeek: 7 },
    tags: ['ròtula', 'mobilitat'],
  },
  'ankle-pumps': {
    title: 'Bombeig de turmell',
    description:
      'Estirat o assegut, mou els peus amunt i avall de manera rítmica, com si premessis un pedal.',
    precautions: 'Exercici suau: es pot fer diverses vegades al dia.',
    load: { sets: 3, reps: 20, perWeek: 7 },
    tags: ['circulació', 'mobilitat'],
  },
  'knee-extension-seated': {
    title: 'Extensió de genoll asseguda',
    description:
      'Assegut en una cadira, estira el genoll fins a deixar la cama recta, mantén un moment i baixa a poc a poc.',
    precautions: STOP_IF_PAIN,
    load: { sets: 3, reps: 12, restSec: 45, perWeek: 5 },
    tags: ['quàdriceps', 'força'],
  },
  'mini-squat': {
    title: 'Mig esquat amb suport',
    description:
      "De peu, agafat al respatller d'una cadira, doblega lleugerament els genolls com si t'anessis a asseure i torna a pujar.",
    precautions: 'Els genolls no han de passar per davant de les puntes dels peus.',
    load: { sets: 3, reps: 10, restSec: 60, perWeek: 4 },
    tags: ['esquat', 'força'],
  },
  'step-up': {
    title: "Pujada a l'esglaó",
    description:
      'Puja a un esglaó baix amb la cama treballada, estira-la del tot a dalt i baixa de manera controlada.',
    precautions: "Fes-ho al costat d'una barana o una paret per si perds l'equilibri.",
    load: { sets: 3, reps: 10, restSec: 60, perWeek: 4 },
    tags: ['funcional', 'força'],
  },
  'hamstring-curl-standing': {
    title: 'Flexió de genoll de peu',
    description:
      'De peu i agafat a un suport, doblega el genoll portant el taló cap a les natges i baixa a poc a poc.',
    precautions: 'Mantén els genolls alineats i el tronc recte.',
    load: { sets: 3, reps: 12, restSec: 45, perWeek: 4 },
    tags: ['isquiotibials', 'força'],
  },
  'wall-squat-isometric': {
    title: 'Esquat isomètric a la paret',
    description:
      "Recolza l'esquena a la paret i baixa fins a una flexió de genoll moderada. Mantén la posició.",
    precautions: "El dolor durant l'exercici ha de ser lleu i ha de desaparèixer en acabar.",
    load: { sets: 5, reps: 1, durationSec: 45, restSec: 60, perWeek: 5 },
    tags: ['isomètric', 'tendó'],
  },
  'decline-squat': {
    title: 'Esquat en pla inclinat',
    description:
      'De peu sobre una superfície inclinada (talons més alts que les puntes), baixa lentament amb una cama i puja amb les dues.',
    precautions:
      "Fase de baixada lenta (3 segons). No el facis el dia següent d'un partit o entrenament intens.",
    load: { sets: 3, reps: 15, restSec: 90, perWeek: 3 },
    tags: ['excèntric', 'tendó'],
  },
  'hamstring-stretch': {
    title: "Estirament d'isquiotibials",
    description:
      "Assegut amb una cama estirada, inclina el tronc endavant amb l'esquena recta fins a notar estirament darrere la cuixa.",
    precautions: 'Ha de ser un estirament agradable, no dolorós. No facis rebots.',
    load: { sets: 3, reps: 1, durationSec: 30, restSec: 15, perWeek: 7 },
    tags: ['estirament', 'isquiotibials'],
  },
  'calf-stretch': {
    title: 'Estirament de bessons a la paret',
    description:
      "Davant d'una paret, porta una cama enrere amb el taló a terra i el genoll estirat, i inclina el cos endavant.",
    precautions: "El taló de darrere no s'ha d'aixecar.",
    load: { sets: 3, reps: 1, durationSec: 30, restSec: 15, perWeek: 7 },
    tags: ['estirament', 'bessons'],
  },
  'calf-raise': {
    title: 'Elevació de talons',
    description: 'De peu i agafat a un suport, puja de puntetes i baixa a poc a poc.',
    precautions: 'Comença amb els dos peus abans de fer-ho amb un de sol.',
    load: { sets: 3, reps: 15, restSec: 45, perWeek: 5 },
    tags: ['bessons', 'força'],
  },
  'single-leg-balance': {
    title: 'Equilibri monopodal',
    description:
      "Mantén l'equilibri sobre una cama. Quan et resulti fàcil, prova-ho amb els ulls tancats.",
    precautions: "Fes-ho a prop d'una paret o una cadira per poder recolzar-te.",
    load: { sets: 3, reps: 1, durationSec: 30, restSec: 30, perWeek: 7 },
    tags: ['equilibri', 'propiocepció'],
  },
  'glute-bridge': {
    title: 'Pont de glutis',
    description:
      "Estirat d'esquena amb els genolls doblegats, aixeca la pelvis fins a alinear espatlles, malucs i genolls.",
    precautions: "No arquegis la zona lumbar; l'esforç ha de ser dels glutis.",
    load: { sets: 3, reps: 12, restSec: 45, perWeek: 5 },
    tags: ['glutis', 'força'],
  },
  clamshell: {
    title: 'Obertura en petxina',
    description:
      'Estirat de costat amb els genolls doblegats i els peus junts, obre el genoll de dalt sense moure la pelvis.',
    precautions: 'La pelvis ha de quedar quieta: no giris el tronc enrere.',
    load: { sets: 3, reps: 15, restSec: 45, perWeek: 5 },
    tags: ['glutis', 'maluc'],
  },
  'hip-abduction-side': {
    title: 'Abducció de maluc estirat de costat',
    description:
      'Estirat de costat amb la cama de sota doblegada, aixeca la cama de dalt estirada uns 30 cm i baixa a poc a poc.',
    precautions: 'La punta del peu mira endavant, no cap amunt.',
    load: { sets: 3, reps: 12, restSec: 45, perWeek: 5 },
    tags: ['glutis', 'maluc'],
  },
  'hip-flexor-stretch': {
    title: 'Estirament del psoes',
    description:
      "Amb un genoll a terra i l'altre peu davant, porta la pelvis endavant fins a notar estirament a la part davantera del maluc.",
    precautions: "Posa un coixí sota el genoll de terra. No arquegis l'esquena.",
    load: { sets: 3, reps: 1, durationSec: 30, restSec: 15, perWeek: 7 },
    tags: ['estirament', 'maluc'],
  },
  pendulum: {
    title: 'Pèndol de Codman',
    description:
      'Inclinat endavant i recolzat amb el braç sa, deixa penjar el braç afectat i fes-lo balancejar suaument en cercles petits.',
    precautions: 'El moviment ve del balanceig del cos, no de la força del braç.',
    load: { sets: 2, reps: 1, durationSec: 60, perWeek: 7 },
    tags: ['mobilitat', 'espatlla'],
  },
  'wall-slide': {
    title: 'Lliscament a la paret',
    description:
      'De cara a la paret, fes lliscar les mans amunt tant com puguis sense dolor i torna a baixar.',
    precautions: 'No aixequis les espatlles cap a les orelles.',
    load: { sets: 2, reps: 10, restSec: 30, perWeek: 7 },
    tags: ['mobilitat', 'espatlla'],
  },
  'external-rotation-band': {
    title: 'Rotació externa amb banda elàstica',
    description:
      "Amb el colze enganxat al cos i doblegat a 90 graus, separa l'avantbraç cap enfora estirant la banda.",
    precautions: 'Comença amb una banda de poca resistència.',
    load: { sets: 3, reps: 12, restSec: 45, perWeek: 4 },
    tags: ['manegot dels rotadors', 'força'],
  },
  'scapular-retraction': {
    title: 'Retracció escapular',
    description:
      "Assegut o de peu amb l'esquena recta, junta els omòplats cap enrere i avall, mantén i relaxa.",
    precautions: 'No aixequis les espatlles.',
    load: { sets: 3, reps: 10, durationSec: 5, restSec: 30, perWeek: 7 },
    tags: ['postura', 'escàpula'],
  },
  'cross-body-stretch': {
    title: "Estirament posterior d'espatlla",
    description:
      "Porta el braç estirat per davant del pit i ajuda't amb l'altra mà a acostar-lo al cos.",
    precautions: 'Estirament suau, sense dolor punxant.',
    load: { sets: 3, reps: 1, durationSec: 30, restSec: 15, perWeek: 7 },
    tags: ['estirament', 'espatlla'],
  },
  'wrist-extensor-eccentric': {
    title: "Excèntric d'extensors del canell",
    description:
      "Amb l'avantbraç recolzat i un pes lleuger, ajuda't amb l'altra mà a pujar el canell i baixa'l lentament tu sol.",
    precautions: 'Molèstia lleu acceptable; dolor intens, no.',
    load: { sets: 3, reps: 15, restSec: 60, perWeek: 5 },
    tags: ['excèntric', 'tendó'],
  },
  'wrist-extensor-stretch': {
    title: "Estirament d'extensors del canell",
    description:
      "Amb el colze estirat i el palmell mirant avall, doblega el canell amb l'ajuda de l'altra mà.",
    precautions: 'Sense rebots.',
    load: { sets: 3, reps: 1, durationSec: 30, restSec: 15, perWeek: 7 },
    tags: ['estirament', 'canell'],
  },
  'grip-strength': {
    title: 'Prensió amb pilota tova',
    description: 'Prem una pilota tova amb tota la mà, mantén uns segons i relaxa.',
    precautions: 'No forcis si apareix formigueig als dits.',
    load: { sets: 3, reps: 10, durationSec: 3, restSec: 30, perWeek: 5 },
    tags: ['prensió', 'mà'],
  },
  'forearm-rotation': {
    title: 'Pronosupinació amb pes lleuger',
    description:
      'Amb el colze a 90 graus i un pes lleuger a la mà, gira el palmell amunt i avall a poc a poc.',
    precautions: 'Comença sense pes.',
    load: { sets: 3, reps: 12, restSec: 45, perWeek: 5 },
    tags: ['avantbraç', 'mobilitat'],
  },
  'tendon-glides': {
    title: 'Lliscaments tendinosos dels dits',
    description: 'Passa per les posicions de mà oberta, ganxo, puny i puny recte, de manera lenta.',
    precautions: 'Sense forçar les articulacions.',
    load: { sets: 2, reps: 10, perWeek: 7 },
    tags: ['dits', 'mobilitat'],
  },
  'wrist-flexion-extension': {
    title: 'Flexoextensió activa del canell',
    description:
      "Amb l'avantbraç recolzat a la taula i la mà fora, mou el canell amunt i avall tant com puguis sense dolor.",
    precautions: 'Moviment lent.',
    load: { sets: 2, reps: 15, restSec: 30, perWeek: 7 },
    tags: ['canell', 'mobilitat'],
  },
  'chin-tuck': {
    title: 'Retracció cervical',
    description:
      "Assegut amb l'esquena recta, porta el cap enrere com si fessis «doble papada», sense mirar avall.",
    precautions: "Si apareix formigueig als braços, atura't i consulta.",
    load: { sets: 3, reps: 10, durationSec: 5, restSec: 30, perWeek: 7 },
    tags: ['postura', 'coll'],
  },
  'neck-rotation': {
    title: 'Rotació cervical activa',
    description:
      "Gira el cap a poc a poc cap a un costat i després cap a l'altre, fins on puguis sense dolor.",
    precautions: 'Mai de manera brusca.',
    load: { sets: 2, reps: 10, perWeek: 7 },
    tags: ['mobilitat', 'coll'],
  },
  'upper-trap-stretch': {
    title: 'Estirament del trapezi superior',
    description: "Inclina el cap cap a un costat i ajuda't suaument amb la mà del mateix costat.",
    precautions: "Estirament suau. Mantén l'espatlla contrària avall.",
    load: { sets: 3, reps: 1, durationSec: 30, restSec: 15, perWeek: 7 },
    tags: ['estirament', 'coll'],
  },
  'pelvic-tilt': {
    title: 'Basculació pèlvica',
    description:
      "Estirat d'esquena amb els genolls doblegats, aplana la zona lumbar contra el terra i relaxa.",
    precautions: 'Respira amb normalitat.',
    load: { sets: 3, reps: 10, durationSec: 5, restSec: 30, perWeek: 7 },
    tags: ['lumbar', 'control motor'],
  },
  'cat-camel': {
    title: 'Gat i camell',
    description:
      "A quatre grapes, arrodoneix l'esquena cap amunt i després deixa-la baixar suaument.",
    precautions: 'Moviment lent, dins del rang sense dolor.',
    load: { sets: 2, reps: 10, perWeek: 7 },
    tags: ['lumbar', 'mobilitat'],
  },
  'knee-to-chest': {
    title: 'Genolls al pit',
    description:
      "Estirat d'esquena, porta els genolls cap al pit amb l'ajuda de les mans i mantén.",
    precautions: "Si irradia dolor a la cama, atura't.",
    load: { sets: 3, reps: 1, durationSec: 30, restSec: 15, perWeek: 7 },
    tags: ['lumbar', 'estirament'],
  },
  'bird-dog': {
    title: 'Quadrupèdia alterna',
    description:
      "A quatre grapes, estira alhora un braç i la cama contrària mantenint l'esquena quieta.",
    precautions: "L'esquena no s'ha de girar ni arquejar.",
    load: { sets: 3, reps: 8, durationSec: 3, restSec: 45, perWeek: 5 },
    tags: ['lumbar', 'estabilitat'],
  },
  'ankle-alphabet': {
    title: 'Alfabet amb el turmell',
    description:
      "Assegut amb la cama a l'aire, «escriu» les lletres de l'alfabet amb la punta del peu.",
    precautions: 'Mou només el turmell, no tota la cama.',
    load: { sets: 2, reps: 1, perWeek: 7 },
    tags: ['turmell', 'mobilitat'],
  },
  'band-eversion': {
    title: 'Eversió amb banda elàstica',
    description:
      'Assegut, amb una banda al voltant del peu, gira la planta del peu cap enfora contra la resistència.',
    precautions: 'Comença amb una banda suau.',
    load: { sets: 3, reps: 12, restSec: 45, perWeek: 4 },
    tags: ['turmell', 'força'],
  },
  'towel-curl': {
    title: 'Arrugar la tovallola amb els dits',
    description:
      'Assegut amb el peu sobre una tovallola, arruga-la cap a tu fent servir només els dits.',
    precautions: 'Sense rampes: si apareixen, descansa.',
    load: { sets: 3, reps: 10, restSec: 30, perWeek: 5 },
    tags: ['peu', 'força'],
  },
  'plantar-fascia-stretch': {
    title: 'Estirament de la fàscia plantar',
    description:
      "Assegut, agafa els dits del peu i estira'ls cap a tu fins a notar estirament a la planta.",
    precautions: 'Molt útil al matí, abans de les primeres passes.',
    load: { sets: 3, reps: 1, durationSec: 30, restSec: 15, perWeek: 7 },
    tags: ['peu', 'estirament'],
  },
  'foot-roll': {
    title: 'Massatge plantar amb pilota',
    description: 'Assegut, fes rodar una pilota sota la planta del peu des del taló fins als dits.',
    precautions: 'Pressió moderada.',
    load: { sets: 1, reps: 1, durationSec: 120, perWeek: 7 },
    tags: ['peu', 'automassatge'],
  },
};

export interface TreatmentSeed {
  key: string;
  zone: string;
  pathology: string;
  name: string;
  phase?: number;
  description: string;
  exercises: (keyof typeof EXERCISES)[];
  status?: ContentStatus;
}

export const TREATMENTS: TreatmentSeed[] = [
  {
    key: 'knee-replacement-1',
    zone: 'genoll',
    pathology: 'Pròtesi de genoll',
    name: 'Exercici terapèutic pròtesi de genoll (Fase 1)',
    phase: 1,
    description:
      'Primeres setmanes després de la intervenció: recuperar la mobilitat i activar el quàdriceps.',
    exercises: [
      'quad-set',
      'heel-slide',
      'straight-leg-raise',
      'patellar-mobilization',
      'ankle-pumps',
    ],
  },
  {
    key: 'knee-replacement-2',
    zone: 'genoll',
    pathology: 'Pròtesi de genoll',
    name: 'Exercici terapèutic pròtesi de genoll (Fase 2)',
    phase: 2,
    description:
      'Guanyar força i tornar a les activitats del dia a dia (escales, aixecar-se de la cadira).',
    exercises: [
      'knee-extension-seated',
      'mini-squat',
      'step-up',
      'hamstring-curl-standing',
      'calf-raise',
      'single-leg-balance',
    ],
  },
  {
    key: 'knee-osteoarthritis',
    zone: 'genoll',
    pathology: 'Artrosi de genoll',
    name: 'Exercici terapèutic artrosi de genoll',
    description: 'Força i mobilitat per reduir el dolor i mantenir la funció.',
    exercises: [
      'quad-set',
      'straight-leg-raise',
      'mini-squat',
      'glute-bridge',
      'hamstring-stretch',
    ],
  },
  {
    key: 'baker-cyst',
    zone: 'genoll',
    pathology: 'Quist de Baker',
    name: 'Quist de Baker',
    description: 'Mobilitat i estiraments per alleujar la tensió de la part posterior del genoll.',
    exercises: ['heel-slide', 'hamstring-stretch', 'calf-stretch', 'knee-extension-seated'],
  },
  {
    key: 'patellar-tendinopathy',
    zone: 'genoll',
    pathology: 'Tendinopatia rotuliana',
    name: 'Tendinopatia del tendó rotulià',
    description: 'Càrrega progressiva del tendó: isomètrics, excèntrics i exercicis funcionals.',
    exercises: ['wall-squat-isometric', 'decline-squat', 'step-up', 'hamstring-stretch'],
  },
  {
    key: 'hip-osteoarthritis',
    zone: 'maluc',
    pathology: 'Artrosi de maluc',
    name: 'Exercici terapèutic artrosi de maluc',
    description: 'Enfortir la musculatura del maluc i mantenir-ne la mobilitat.',
    exercises: ['glute-bridge', 'clamshell', 'hip-abduction-side', 'hip-flexor-stretch'],
  },
  {
    key: 'hip-replacement-1',
    zone: 'maluc',
    pathology: 'Pròtesi de maluc',
    name: 'Exercici terapèutic pròtesi de maluc (Fase 1)',
    phase: 1,
    description:
      "Exercicis suaus dels primers dies, sempre dins les restriccions que t'hagin indicat.",
    exercises: ['ankle-pumps', 'quad-set', 'heel-slide', 'glute-bridge'],
  },
  {
    key: 'rotator-cuff',
    zone: 'espatlla',
    pathology: 'Tendinopatia del manegot dels rotadors',
    name: 'Tendinopatia del manegot dels rotadors',
    description: "Mobilitat sense dolor i enfortiment progressiu de la musculatura de l'espatlla.",
    exercises: ['pendulum', 'scapular-retraction', 'external-rotation-band', 'wall-slide'],
  },
  {
    key: 'frozen-shoulder',
    zone: 'espatlla',
    pathology: 'Capsulitis adhesiva',
    name: 'Espatlla rígida (capsulitis adhesiva)',
    description: 'Recuperar el rang de moviment a poc a poc.',
    exercises: ['pendulum', 'wall-slide', 'cross-body-stretch'],
  },
  {
    key: 'tennis-elbow',
    zone: 'colze',
    pathology: 'Epicondilitis',
    name: 'Epicondilitis (colze de tennista)',
    description: 'Càrrega progressiva dels extensors del canell i estiraments.',
    exercises: [
      'wrist-extensor-eccentric',
      'wrist-extensor-stretch',
      'grip-strength',
      'forearm-rotation',
    ],
  },
  {
    key: 'wrist-fracture',
    zone: 'canell-ma',
    pathology: 'Fractura de canell',
    name: 'Rehabilitació després de fractura de canell',
    description: 'Recuperar la mobilitat del canell i dels dits i la força de prensió.',
    exercises: ['wrist-flexion-extension', 'tendon-glides', 'grip-strength', 'forearm-rotation'],
  },
  {
    key: 'neck-pain',
    zone: 'cervicals',
    pathology: 'Cervicàlgia',
    name: 'Cervicàlgia mecànica',
    description: 'Control postural, mobilitat i estiraments suaus del coll.',
    exercises: ['chin-tuck', 'neck-rotation', 'upper-trap-stretch', 'scapular-retraction'],
  },
  {
    key: 'low-back-pain',
    zone: 'lumbar',
    pathology: 'Lumbàlgia',
    name: 'Lumbàlgia inespecífica',
    description: 'Moviment, control motor i força del tronc.',
    exercises: ['pelvic-tilt', 'cat-camel', 'knee-to-chest', 'bird-dog', 'glute-bridge'],
  },
  {
    key: 'ankle-sprain-1',
    zone: 'turmell',
    pathology: 'Esquinç de turmell',
    name: 'Esquinç de turmell (Fase 1)',
    phase: 1,
    description: 'Fase inicial: mobilitat i reducció de la inflamació.',
    exercises: ['ankle-pumps', 'ankle-alphabet', 'calf-stretch', 'towel-curl'],
  },
  {
    key: 'ankle-sprain-2',
    zone: 'turmell',
    pathology: 'Esquinç de turmell',
    name: 'Esquinç de turmell (Fase 2)',
    phase: 2,
    description: 'Força i equilibri per prevenir recaigudes.',
    exercises: ['single-leg-balance', 'calf-raise', 'band-eversion', 'step-up'],
  },
  {
    key: 'plantar-fasciitis',
    zone: 'peu',
    pathology: 'Fasciïtis plantar',
    name: 'Fasciïtis plantar',
    description: 'Estiraments i enfortiment del peu i de la cama.',
    exercises: ['plantar-fascia-stretch', 'foot-roll', 'calf-stretch', 'towel-curl', 'calf-raise'],
  },
  // Contingut no publicat: no ha d'aparèixer a l'app.
  {
    key: 'acl-draft',
    zone: 'genoll',
    pathology: 'Lligament encreuat anterior',
    name: 'Lligament encreuat anterior (esborrany)',
    description: 'Esborrany en preparació.',
    exercises: ['quad-set'],
    status: 'DRAFT',
  },
  {
    key: 'trochanteric-bursitis-review',
    zone: 'maluc',
    pathology: 'Bursitis trocantèria',
    name: 'Bursitis trocantèria (en revisió)',
    description: "Pendent de la revisió d'un fisioterapeuta.",
    exercises: ['clamshell', 'glute-bridge'],
    status: 'IN_REVIEW',
  },
];

const DEMO_VIDEO_KEY = 'catalog/videos/demo-exercise.webm';
const demoSubtitleKey = (locale: string) => `catalog/subtitles/demo-exercise-${locale}.vtt`;

/** Subtítols de demostració (ADR-083): una frase amb l'avís, durant els 4 s del vídeo. */
const demoSubtitle = (notice: string): Buffer =>
  Buffer.from(`WEBVTT\n\n00:00:00.000 --> 00:00:04.000\n${notice}\n`, 'utf8');

/** Crea o actualitza el catàleg de demostració. Retorna quants tractaments i exercicis hi ha. */
export async function seedCatalog(
  prisma: PrismaClient,
  storage: ObjectStorage,
  people: { authorId: string; validatorId: string },
): Promise<{ treatments: number; exercises: number }> {
  // Vídeo de marcador de posició (ADR-029), compartit per tots els exercicis. Es torna a pujar si el
  // fitxer ha canviat (ADR-093: el vídeo porta el nom de l'app).
  const demoVideo = readFileSync(join(__dirname, 'seed-assets', 'demo-exercise.webm'));
  if ((await storage.size(DEMO_VIDEO_KEY)) !== demoVideo.length) {
    await storage.put(DEMO_VIDEO_KEY, demoVideo, 'video/webm');
  }
  const videoSize = (await storage.size(DEMO_VIDEO_KEY)) ?? 0;
  const video = await prisma.mediaAsset.upsert({
    where: { key: DEMO_VIDEO_KEY },
    update: { status: 'READY', sizeBytes: videoSize },
    create: {
      id: seedId('media:demo-video'),
      key: DEMO_VIDEO_KEY,
      kind: 'VIDEO',
      mimeType: 'video/webm',
      sizeBytes: videoSize,
      status: 'READY',
    },
  });

  // Subtítols de demostració en cada idioma, compartits per tots els exercicis com el vídeo.
  const subtitles: { locale: (typeof SUPPORTED_LOCALES)[number]; assetId: string }[] = [];
  for (const locale of SUPPORTED_LOCALES) {
    const key = demoSubtitleKey(locale);
    const body = demoSubtitle(DEMO_CONTENT_NOTICE[locale]);
    await storage.put(key, body, 'text/vtt');
    const asset = await prisma.mediaAsset.upsert({
      where: { key },
      update: { status: 'READY', sizeBytes: body.length },
      create: {
        id: seedId(`media:demo-subtitle:${locale}`),
        key,
        kind: 'SUBTITLE',
        mimeType: 'text/vtt',
        sizeBytes: body.length,
        status: 'READY',
      },
    });
    subtitles.push({ locale, assetId: asset.id });
  }

  const zoneIds = new Map<string, string>();
  for (const [order, zone] of ZONES.entries()) {
    const t = translationOf(ZONE_TRANSLATIONS, zone.slug);
    const data = {
      slug: zone.slug,
      name: { ca: zone.name, es: t.es, en: t.en },
      svgRegionIds: zone.regions,
      view: zone.view,
      cocreationGroup: zone.group,
      order,
      searchText: search(zone.name, t.es, t.en, zone.slug),
    };
    const row = await prisma.bodyZone.upsert({
      where: { slug: zone.slug },
      update: data,
      create: data,
    });
    zoneIds.set(zone.slug, row.id);
  }

  const now = new Date();
  const published = {
    status: 'PUBLISHED' as const,
    authorId: people.authorId,
    validatedById: people.validatorId,
    validatedAt: now,
    publishedAt: now,
  };

  for (const [key, exercise] of Object.entries(EXERCISES)) {
    const t = translationOf(EXERCISE_TRANSLATIONS, key);
    const data = {
      title: { ca: exercise.title, es: t.es.title, en: t.en.title },
      description: withNotice(exercise.description, {
        es: t.es.description,
        en: t.en.description,
      }),
      precautions: { ca: exercise.precautions, es: t.es.precautions, en: t.en.precautions },
      defaultLoad: { ...exercise.load },
      videoAssetId: video.id,
      tags: [...exercise.tags, 'demo'],
      searchText: search(exercise.title, t.es.title, t.en.title, exercise.tags),
      ...published,
    };
    await prisma.exercise.upsert({
      where: { id: seedId(`exercise:${key}`) },
      update: { ...data, subtitles: { deleteMany: {}, create: subtitles } },
      create: { id: seedId(`exercise:${key}`), ...data, subtitles: { create: subtitles } },
    });
  }

  for (const [order, treatment] of TREATMENTS.entries()) {
    const zone = ZONES.find((z) => z.slug === treatment.zone);
    const zoneId = zoneIds.get(treatment.zone);
    if (!zone || !zoneId) throw new Error(`Zona desconeguda: ${treatment.zone}`);
    const status = treatment.status ?? 'PUBLISHED';
    const id = seedId(`treatment:${treatment.key}`);
    const t = translationOf(TREATMENT_TRANSLATIONS, treatment.key);
    const zoneT = translationOf(ZONE_TRANSLATIONS, zone.slug);
    const data = {
      zoneId,
      pathology: { ca: treatment.pathology, es: t.es.pathology, en: t.en.pathology },
      name: { ca: treatment.name, es: t.es.name, en: t.en.name },
      description: withNotice(treatment.description, {
        es: t.es.description,
        en: t.en.description,
      }),
      phase: treatment.phase ?? null,
      order,
      sources:
        'Contingut de demostració: sense fonts bibliogràfiques fins a la validació professional.',
      tags: ['demo'],
      searchText: search(
        [treatment.name, t.es.name, t.en.name],
        [treatment.pathology, t.es.pathology, t.en.pathology],
        [zone.name, zoneT.es, zoneT.en],
      ),
      ...(status === 'PUBLISHED'
        ? published
        : {
            status,
            authorId: people.authorId,
            validatedById: null,
            validatedAt: null,
            publishedAt: null,
          }),
    };
    await prisma.treatment.upsert({ where: { id }, update: data, create: { id, ...data } });
    await prisma.treatmentExercise.deleteMany({ where: { treatmentId: id } });
    await prisma.treatmentExercise.createMany({
      data: treatment.exercises.map((key, position) => ({
        treatmentId: id,
        exerciseId: seedId(`exercise:${key}`),
        order: position,
      })),
    });
  }

  return { treatments: TREATMENTS.length, exercises: Object.keys(EXERCISES).length };
}
