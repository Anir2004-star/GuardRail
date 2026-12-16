ALTER TABLE "google_cleanup_activity"
  ADD COLUMN "operation_id" UUID,
  ADD COLUMN "submitted_count" INTEGER,
  DROP CONSTRAINT "google_cleanup_activity_item_count_check",
  ADD CHECK ("item_count" >= 0),
  ADD CHECK ("submitted_count" IS NULL OR ("submitted_count" > 0 AND "item_count" <= "submitted_count"));

CREATE UNIQUE INDEX "google_cleanup_activity_operation_key"
  ON "google_cleanup_activity"("user_id", "source", "action", "operation_id");
