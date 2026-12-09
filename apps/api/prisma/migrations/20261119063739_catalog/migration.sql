-- Índexs trigrama per a la cerca tolerant a accents (ADR-025). pg_trgm és una extensió "trusted":
-- la pot crear el propietari de la BD sense ser superusuari.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateEnum
CREATE TYPE "BodyView" AS ENUM ('FRONT', 'BACK', 'BOTH');

-- CreateEnum
CREATE TYPE "CocreationGroup" AS ENUM ('EEII', 'EESS', 'TRONC', 'CERVICAL_CRANI');

-- CreateEnum
CREATE TYPE "ContentStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'VALIDATED', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "CatalogEntity" AS ENUM ('TREATMENT', 'EXERCISE');

-- CreateEnum
CREATE TYPE "MediaKind" AS ENUM ('VIDEO', 'IMAGE');

-- CreateEnum
CREATE TYPE "MediaStatus" AS ENUM ('PENDING', 'READY', 'REJECTED');

-- CreateTable
CREATE TABLE "BodyZone" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "svgRegionIds" TEXT[],
    "view" "BodyView" NOT NULL,
    "cocreationGroup" "CocreationGroup" NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "searchText" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BodyZone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Treatment" (
    "id" UUID NOT NULL,
    "zoneId" UUID NOT NULL,
    "pathology" JSONB NOT NULL,
    "name" JSONB NOT NULL,
    "description" JSONB NOT NULL,
    "phase" INTEGER,
    "order" INTEGER NOT NULL DEFAULT 0,
    "sources" TEXT,
    "tags" TEXT[],
    "searchText" TEXT NOT NULL DEFAULT '',
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "authorId" UUID NOT NULL,
    "validatedById" UUID,
    "validatedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Treatment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Exercise" (
    "id" UUID NOT NULL,
    "title" JSONB NOT NULL,
    "description" JSONB NOT NULL,
    "precautions" JSONB NOT NULL,
    "defaultLoad" JSONB NOT NULL,
    "videoAssetId" UUID,
    "videoUrl" TEXT,
    "videoLicense" TEXT,
    "thumbnailAssetId" UUID,
    "tags" TEXT[],
    "searchText" TEXT NOT NULL DEFAULT '',
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "authorId" UUID NOT NULL,
    "validatedById" UUID,
    "validatedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Exercise_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TreatmentExercise" (
    "treatmentId" UUID NOT NULL,
    "exerciseId" UUID NOT NULL,
    "order" INTEGER NOT NULL,

    CONSTRAINT "TreatmentExercise_pkey" PRIMARY KEY ("treatmentId","exerciseId")
);

-- CreateTable
CREATE TABLE "EditorialEvent" (
    "id" UUID NOT NULL,
    "entity" "CatalogEntity" NOT NULL,
    "entityId" UUID NOT NULL,
    "fromStatus" "ContentStatus" NOT NULL,
    "toStatus" "ContentStatus" NOT NULL,
    "actorId" UUID NOT NULL,
    "comment" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EditorialEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaAsset" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "kind" "MediaKind" NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "status" "MediaStatus" NOT NULL DEFAULT 'PENDING',
    "uploadedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BodyZone_slug_key" ON "BodyZone"("slug");

-- CreateIndex
CREATE INDEX "BodyZone_searchText_idx" ON "BodyZone" USING GIN ("searchText" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "Treatment_zoneId_status_idx" ON "Treatment"("zoneId", "status");

-- CreateIndex
CREATE INDEX "Treatment_searchText_idx" ON "Treatment" USING GIN ("searchText" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "Exercise_status_idx" ON "Exercise"("status");

-- CreateIndex
CREATE INDEX "Exercise_searchText_idx" ON "Exercise" USING GIN ("searchText" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "TreatmentExercise_treatmentId_order_idx" ON "TreatmentExercise"("treatmentId", "order");

-- CreateIndex
CREATE INDEX "EditorialEvent_entity_entityId_at_idx" ON "EditorialEvent"("entity", "entityId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "MediaAsset_key_key" ON "MediaAsset"("key");

-- AddForeignKey
ALTER TABLE "Treatment" ADD CONSTRAINT "Treatment_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "BodyZone"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Treatment" ADD CONSTRAINT "Treatment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Treatment" ADD CONSTRAINT "Treatment_validatedById_fkey" FOREIGN KEY ("validatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exercise" ADD CONSTRAINT "Exercise_videoAssetId_fkey" FOREIGN KEY ("videoAssetId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exercise" ADD CONSTRAINT "Exercise_thumbnailAssetId_fkey" FOREIGN KEY ("thumbnailAssetId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exercise" ADD CONSTRAINT "Exercise_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exercise" ADD CONSTRAINT "Exercise_validatedById_fkey" FOREIGN KEY ("validatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreatmentExercise" ADD CONSTRAINT "TreatmentExercise_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "Treatment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreatmentExercise" ADD CONSTRAINT "TreatmentExercise_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "Exercise"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EditorialEvent" ADD CONSTRAINT "EditorialEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Historial editorial de només inserció (com AuditLog i Consent).
CREATE TRIGGER "EditorialEvent_append_only"
  BEFORE UPDATE OR DELETE ON "EditorialEvent"
  FOR EACH ROW EXECUTE FUNCTION "forbid_row_change"();
