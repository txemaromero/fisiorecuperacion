-- CreateTable
CREATE TABLE "ScreenVisit" (
    "userId" UUID NOT NULL,
    "day" DATE NOT NULL,
    "screen" TEXT NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "ScreenVisit_pkey" PRIMARY KEY ("userId","day","screen")
);

-- CreateIndex
CREATE INDEX "ScreenVisit_day_idx" ON "ScreenVisit"("day");

-- AddForeignKey
ALTER TABLE "ScreenVisit" ADD CONSTRAINT "ScreenVisit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
