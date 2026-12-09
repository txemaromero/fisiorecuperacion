-- Respostes ràpides traduïbles (ADR-084): el text de sempre passa a ser el català, `{ "ca": … }`.
-- Escrita a mà: la que genera Prisma esborra les columnes i en crea de noves (es perdrien les dades).

-- AlterTable
ALTER TABLE "QuickReply"
  ALTER COLUMN "title" TYPE JSONB USING jsonb_build_object('ca', "title"),
  ALTER COLUMN "body" TYPE JSONB USING jsonb_build_object('ca', "body");
