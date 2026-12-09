import { describe, expect, it } from 'vitest';
import { validateQuestions } from '../admin/admin-requests.service';
import { FINAL_QUESTIONNAIRE_V1 } from './final-questionnaire';

describe('FINAL_QUESTIONNAIRE_V1', () => {
  it('passes the same validation as the admin editor and the content import', () => {
    // La v1 fa servir identificadors en camelCase: l'editor ha de poder partir d'ella (ADR-079).
    expect(validateQuestions(FINAL_QUESTIONNAIRE_V1.questions)).toEqual([]);
  });
});
