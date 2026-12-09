-- Adjunts de la valoració sense connexió (ADR-087): s'afegeixen a una valoració ja enviada.
-- AlterEnum
ALTER TYPE "SyncOperationType" ADD VALUE 'FEEDBACK_ATTACHMENTS';
