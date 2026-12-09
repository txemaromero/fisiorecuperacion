-- Qüestionari final sense connexió (ADR-086): la cua admet les respostes, que no tenen sessió.
-- AlterEnum
ALTER TYPE "SyncOperationType" ADD VALUE 'QUESTIONNAIRE_RESPONSE';

-- AlterTable
ALTER TABLE "SyncOperation" ALTER COLUMN "sessionId" DROP NOT NULL;

