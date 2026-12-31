-- The furthest step of a visit, kept on the visit, so that reports need not read every event.
ALTER TABLE "sessions"
  ADD COLUMN "reached_step" SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN "scrolled_halfway" BOOLEAN NOT NULL DEFAULT false;

CREATE FUNCTION "event_step"("type" "TrackedEventType") RETURNS smallint LANGUAGE sql IMMUTABLE AS $$
  SELECT (CASE $1 WHEN 'CHECKOUT_START' THEN 3 WHEN 'ADD_TO_CART' THEN 2 WHEN 'PRODUCT_VIEW' THEN 1 ELSE 0 END)::smallint
$$;

CREATE FUNCTION "event_is_half_scroll"("type" "TrackedEventType", "data" jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT $1 = 'SCROLL' AND COALESCE(CASE WHEN jsonb_typeof($2->'depth') = 'number' THEN ($2->>'depth')::numeric >= 50 END, false)
$$;

-- In the database, so that every way of adding events keeps the visit up to date.
CREATE FUNCTION "keep_furthest_step"() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  UPDATE sessions s
  SET reached_step = GREATEST(s.reached_step, n.step), scrolled_halfway = s.scrolled_halfway OR n.scrolled
  FROM (
    SELECT organization_id, session_id, MAX(event_step(type)) AS step, bool_or(event_is_half_scroll(type, data)) AS scrolled
    FROM added GROUP BY 1, 2
  ) n
  WHERE s.organization_id = n.organization_id AND s.id = n.session_id
    AND (n.step > s.reached_step OR (n.scrolled AND NOT s.scrolled_halfway));
  RETURN NULL;
END
$$;

CREATE TRIGGER "tracked_events_furthest_step" AFTER INSERT ON "tracked_events"
  REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION "keep_furthest_step"();

-- Visits recorded before this
UPDATE "sessions" s SET "reached_step" = e.step, "scrolled_halfway" = e.scrolled
FROM (
  SELECT organization_id, session_id, MAX(event_step(type)) AS step, bool_or(event_is_half_scroll(type, data)) AS scrolled
  FROM "tracked_events" GROUP BY 1, 2
) e
WHERE s.organization_id = e.organization_id AND s.id = e.session_id AND (e.step > 0 OR e.scrolled);

-- Everyone who saw a page
CREATE INDEX "tracked_events_page_views" ON "tracked_events" ("organization_id", "path", "session_id") WHERE "type" = 'PAGE_VIEW';
