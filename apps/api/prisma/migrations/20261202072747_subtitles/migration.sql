-- AlterEnum
ALTER TYPE "MediaKind" ADD VALUE 'SUBTITLE';

-- CreateTable
CREATE TABLE "ExerciseSubtitle" (
    "id" UUID NOT NULL,
    "exerciseId" UUID NOT NULL,
    "locale" "Locale" NOT NULL,
    "assetId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExerciseSubtitle_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExerciseSubtitle_assetId_idx" ON "ExerciseSubtitle"("assetId");

-- CreateIndex
CREATE UNIQUE INDEX "ExerciseSubtitle_exerciseId_locale_key" ON "ExerciseSubtitle"("exerciseId", "locale");

-- AddForeignKey
ALTER TABLE "ExerciseSubtitle" ADD CONSTRAINT "ExerciseSubtitle_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "Exercise"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExerciseSubtitle" ADD CONSTRAINT "ExerciseSubtitle_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "MediaAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
