-- Varias instancias de l'API (ADR-085).

-- Esdeveniments grans del xat entre instàncies (la mateixa definició que demana @socket.io/postgres-adapter).
-- CreateTable
CREATE TABLE "socket_io_attachments" (
    "id" BIGSERIAL NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "payload" BYTEA
);

-- Límit de peticions compartit. UNLOGGED, editat a mà: comptadors d'un minut, sense WAL (si PostgreSQL
-- s'atura de cop, la taula queda buida, com quan es reiniciava l'API amb el límit en memòria).
-- CreateTable
CREATE UNLOGGED TABLE "RateLimitBucket" (
    "key" TEXT NOT NULL,
    "hits" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "blockedUntil" TIMESTAMP(3),

    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "socket_io_attachments_id_key" ON "socket_io_attachments"("id");

-- CreateIndex
CREATE INDEX "RateLimitBucket_expiresAt_idx" ON "RateLimitBucket"("expiresAt");
