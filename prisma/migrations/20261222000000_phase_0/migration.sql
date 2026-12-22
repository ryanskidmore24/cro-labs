-- AlterEnum
ALTER TYPE "TestStatus" ADD VALUE 'PAUSED';

-- DropIndex
DROP INDEX "integrations_organization_id_idx";

-- DropIndex
DROP INDEX "test_results_test_id_idx";

-- DropIndex
DROP INDEX "test_events_test_id_idx";

-- CreateIndex
CREATE UNIQUE INDEX "integrations_organization_id_type_key" ON "integrations"("organization_id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "test_results_test_id_variant_id_key" ON "test_results"("test_id", "variant_id");

-- CreateIndex
CREATE INDEX "test_events_test_id_event_type_variant_id_visitor_id_idx" ON "test_events"("test_id", "event_type", "variant_id", "visitor_id");

