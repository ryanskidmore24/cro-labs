-- CreateEnum
CREATE TYPE "TrackedEventType" AS ENUM ('PAGE_VIEW', 'SCROLL', 'PRODUCT_VIEW', 'VARIANT_SELECT', 'ADD_TO_CART', 'CHECKOUT_START', 'PURCHASE');

-- CreateTable
CREATE TABLE "visitors" (
    "organization_id" UUID NOT NULL,
    "id" TEXT NOT NULL,
    "first_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "visitors_pkey" PRIMARY KEY ("organization_id","id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "organization_id" UUID NOT NULL,
    "id" TEXT NOT NULL,
    "visitor_id" TEXT NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL,
    "last_seen_at" TIMESTAMP(3) NOT NULL,
    "new_visitor" BOOLEAN NOT NULL,
    "device" TEXT NOT NULL,
    "landing_path" TEXT NOT NULL,
    "referrer" TEXT,
    "channel" TEXT NOT NULL,
    "platform" TEXT,
    "utm_source" TEXT,
    "utm_medium" TEXT,
    "utm_campaign" TEXT,
    "utm_content" TEXT,
    "utm_term" TEXT,
    "campaign_id" TEXT,
    "ad_group_id" TEXT,
    "ad_id" TEXT,
    "placement" TEXT,
    "match_type" TEXT,
    "network" TEXT,
    "click_ids" JSONB,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("organization_id","id")
);

-- CreateTable
CREATE TABLE "tracked_events" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "session_id" TEXT NOT NULL,
    "visitor_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "type" "TrackedEventType" NOT NULL,
    "path" TEXT,
    "data" JSONB,
    "occurred_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tracked_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "shop" TEXT NOT NULL,
    "shopify_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "placed_at" TIMESTAMP(3) NOT NULL,
    "shopify_updated_at" TIMESTAMP(3) NOT NULL,
    "total" DECIMAL(16,3) NOT NULL,
    "currency" TEXT NOT NULL,
    "financial_status" TEXT,
    "cancelled_at" TIMESTAMP(3),
    "test" BOOLEAN NOT NULL DEFAULT false,
    "visitor_id" TEXT,
    "session_id" TEXT,
    "ad_id" TEXT,
    "saved_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sessions_organization_id_started_at_idx" ON "sessions"("organization_id", "started_at");

-- CreateIndex
CREATE INDEX "sessions_organization_id_visitor_id_idx" ON "sessions"("organization_id", "visitor_id");

-- CreateIndex
CREATE INDEX "tracked_events_organization_id_session_id_idx" ON "tracked_events"("organization_id", "session_id");

-- CreateIndex
CREATE INDEX "tracked_events_organization_id_visitor_id_type_idx" ON "tracked_events"("organization_id", "visitor_id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "tracked_events_organization_id_key_key" ON "tracked_events"("organization_id", "key");

-- CreateIndex
CREATE INDEX "orders_organization_id_placed_at_idx" ON "orders"("organization_id", "placed_at");

-- CreateIndex
CREATE INDEX "orders_organization_id_visitor_id_idx" ON "orders"("organization_id", "visitor_id");

-- CreateIndex
CREATE INDEX "orders_organization_id_session_id_idx" ON "orders"("organization_id", "session_id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_organization_id_shopify_id_key" ON "orders"("organization_id", "shopify_id");

-- AddForeignKey
ALTER TABLE "visitors" ADD CONSTRAINT "visitors_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_organization_id_visitor_id_fkey" FOREIGN KEY ("organization_id", "visitor_id") REFERENCES "visitors"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tracked_events" ADD CONSTRAINT "tracked_events_organization_id_session_id_fkey" FOREIGN KEY ("organization_id", "session_id") REFERENCES "sessions"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

