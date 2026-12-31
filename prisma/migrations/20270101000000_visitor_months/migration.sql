-- CreateTable
CREATE TABLE "visitor_months" (
    "organization_id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "visitors" INTEGER NOT NULL,

    CONSTRAINT "visitor_months_pkey" PRIMARY KEY ("organization_id","month")
);

-- AddForeignKey
ALTER TABLE "visitor_months" ADD CONSTRAINT "visitor_months_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Visitors already recorded this month
INSERT INTO "visitor_months" ("organization_id", "month", "visitors")
SELECT "organization_id", to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM'), COUNT(DISTINCT "visitor_id")
FROM "sessions"
WHERE "started_at" >= date_trunc('month', now() AT TIME ZONE 'UTC')
GROUP BY "organization_id";
