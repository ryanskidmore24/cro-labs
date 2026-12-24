-- CreateEnum
CREATE TYPE "EvidenceKind" AS ENUM ('RECORDINGS', 'CUSTOMERS', 'AI');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "IntegrationType" ADD VALUE 'META_ADS';
ALTER TYPE "IntegrationType" ADD VALUE 'GOOGLE_ADS';

-- CreateTable
CREATE TABLE "ads" (
    "organization_id" UUID NOT NULL,
    "platform" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "name" TEXT,
    "status" TEXT,
    "campaign_id" TEXT,
    "campaign_name" TEXT,
    "ad_group_id" TEXT,
    "ad_group_name" TEXT,
    "headlines" TEXT[],
    "bodies" TEXT[],
    "image_url" TEXT,
    "link" TEXT,
    "angle" TEXT,
    "synced_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ads_pkey" PRIMARY KEY ("organization_id","platform","id")
);

-- CreateTable
CREATE TABLE "ad_daily" (
    "organization_id" UUID NOT NULL,
    "platform" TEXT NOT NULL,
    "ad_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "spend" DECIMAL(16,4) NOT NULL,
    "impressions" INTEGER NOT NULL,
    "clicks" INTEGER NOT NULL,

    CONSTRAINT "ad_daily_pkey" PRIMARY KEY ("organization_id","platform","ad_id","date")
);

-- CreateTable
CREATE TABLE "search_query_pages" (
    "organization_id" UUID NOT NULL,
    "path" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "clicks" INTEGER NOT NULL,
    "impressions" INTEGER NOT NULL,
    "position" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "search_query_pages_pkey" PRIMARY KEY ("organization_id","path","query")
);

-- CreateTable
CREATE TABLE "evidence" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "kind" "EvidenceKind" NOT NULL,
    "path" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "sample_size" INTEGER NOT NULL,
    "url" TEXT NOT NULL,
    "platform" TEXT,
    "ad_id" TEXT,
    "detail" JSONB,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evidence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ad_daily_organization_id_date_idx" ON "ad_daily"("organization_id", "date");

-- CreateIndex
CREATE INDEX "evidence_organization_id_path_idx" ON "evidence"("organization_id", "path");

-- AddForeignKey
ALTER TABLE "ads" ADD CONSTRAINT "ads_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_daily" ADD CONSTRAINT "ad_daily_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "search_query_pages" ADD CONSTRAINT "search_query_pages_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

