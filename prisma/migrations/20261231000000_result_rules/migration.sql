-- AlterTable
ALTER TABLE "organizations" ADD COLUMN "result_rules" JSONB;

-- AlterTable
ALTER TABLE "tests" ADD COLUMN "result_rules" JSONB;
