import type { I18nText, QuestionTemplate } from '@e-rehab/shared';
import type { Prisma } from '../generated/prisma/client';

/**
 * Plantilla del qüestionari final (RF-15, ADR-034), versió 1. La carrega el seed; l'editor de
 * plantilles és de la Fase 8. Contingut de demostració — pendent de validació professional.
 */
export const FINAL_QUESTIONNAIRE_V1: {
  version: string;
  title: I18nText;
  questions: QuestionTemplate[];
} = {
  version: '1',
  title: {
    ca: 'Com ha anat el tractament?',
    es: '¿Cómo ha ido el tratamiento?',
    en: 'How did the treatment go?',
  },
  questions: [
    {
      id: 'pain',
      type: 'SCALE',
      label: {
        ca: 'Quant dolor tens ara?',
        es: '¿Cuánto dolor tienes ahora?',
        en: 'How much pain do you have now?',
      },
      required: true,
      min: 1,
      max: 10,
      minLabel: { ca: 'Gens', es: 'Nada', en: 'Not at all' },
      maxLabel: { ca: 'Molt', es: 'Mucho', en: 'A lot' },
    },
    {
      id: 'dailyImpact',
      type: 'SCALE',
      label: {
        ca: 'Quant et limita la lesió en les activitats del dia a dia?',
        es: '¿Cuánto te limita la lesión en las actividades del día a día?',
        en: 'How much does the injury limit your everyday activities?',
      },
      required: true,
      min: 1,
      max: 10,
      minLabel: { ca: 'Gens', es: 'Nada', en: 'Not at all' },
      maxLabel: { ca: 'Molt', es: 'Mucho', en: 'A lot' },
    },
    {
      id: 'improvement',
      type: 'SCALE',
      label: {
        ca: 'Quant has millorat?',
        es: '¿Cuánto has mejorado?',
        en: 'How much have you improved?',
      },
      required: true,
      min: 1,
      max: 10,
      minLabel: { ca: 'Gens', es: 'Nada', en: 'Not at all' },
      maxLabel: { ca: 'Molt', es: 'Mucho', en: 'A lot' },
    },
    {
      id: 'satisfaction',
      type: 'SCALE',
      label: {
        ca: 'Quina és la teva satisfacció amb Fisiorecuperación?',
        es: '¿Cuál es tu satisfacción con Fisiorecuperación?',
        en: 'How satisfied are you with Fisiorecuperación?',
      },
      required: true,
      min: 1,
      max: 10,
      minLabel: { ca: 'Gens satisfet', es: 'Nada satisfecho', en: 'Not at all satisfied' },
      maxLabel: { ca: 'Molt satisfet', es: 'Muy satisfecho', en: 'Very satisfied' },
    },
    {
      id: 'inPersonVisits',
      type: 'YES_NO',
      label: {
        ca: 'Has necessitat visites presencials durant el tractament?',
        es: '¿Has necesitado visitas presenciales durante el tratamiento?',
        en: 'Have you needed in-person visits during the treatment?',
      },
      required: true,
    },
    {
      id: 'otherSources',
      type: 'YES_NO',
      label: {
        ca: 'Has buscat informació sobre la lesió en altres llocs (internet, xarxes…)?',
        es: '¿Has buscado información sobre la lesión en otros sitios (internet, redes…)?',
        en: 'Have you looked for information about the injury elsewhere (internet, social media…)?',
      },
      required: true,
    },
    {
      id: 'appImprovements',
      type: 'TEXT',
      label: {
        ca: "Què milloraries de l'app?",
        es: '¿Qué mejorarías de la app?',
        en: 'What would you improve in the app?',
      },
      required: false,
      maxLength: 2000,
    },
  ],
};

/** Dades per crear la plantilla a la BD (seed i tests). */
export function finalQuestionnaireData(): Prisma.QuestionnaireCreateInput {
  const { version, title, questions } = FINAL_QUESTIONNAIRE_V1;
  return {
    kind: 'FINAL',
    version,
    title: title as Prisma.InputJsonValue,
    questions: questions as unknown as Prisma.InputJsonValue,
  };
}
