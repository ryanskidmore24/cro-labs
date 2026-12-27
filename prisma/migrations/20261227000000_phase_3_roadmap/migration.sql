-- CreateEnum
CREATE TYPE "IdeaStatus" AS ENUM ('OPEN', 'TESTING', 'DONE', 'DISMISSED');

-- CreateTable
CREATE TABLE "roadmap_ideas" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "opportunity" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "change" TEXT NOT NULL,
    "why" TEXT NOT NULL,
    "effort" "EffortEstimate" NOT NULL,
    "sections" TEXT[],
    "new_code" BOOLEAN NOT NULL DEFAULT false,
    "direct_fix" BOOLEAN NOT NULL DEFAULT false,
    "status" "IdeaStatus" NOT NULL DEFAULT 'OPEN',
    "test_id" UUID,
    "gap_lift" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roadmap_ideas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_ideas_test_id_key" ON "roadmap_ideas"("test_id");

-- CreateIndex
CREATE INDEX "roadmap_ideas_organization_id_opportunity_idx" ON "roadmap_ideas"("organization_id", "opportunity");

-- AddForeignKey
ALTER TABLE "roadmap_ideas" ADD CONSTRAINT "roadmap_ideas_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_ideas" ADD CONSTRAINT "roadmap_ideas_test_id_fkey" FOREIGN KEY ("test_id") REFERENCES "tests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

