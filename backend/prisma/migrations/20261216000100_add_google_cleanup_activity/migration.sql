CREATE TYPE "GoogleCleanupSource" AS ENUM ('gmail', 'drive');
CREATE TYPE "GoogleCleanupAction" AS ENUM ('trashed', 'deleted');

CREATE TABLE "google_cleanup_activity" (
  "id" UUID PRIMARY KEY,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "source" "GoogleCleanupSource" NOT NULL,
  "action" "GoogleCleanupAction" NOT NULL,
  "item_count" INTEGER NOT NULL CHECK ("item_count" > 0),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "google_cleanup_activity_user_id_created_at_id_idx"
  ON "google_cleanup_activity"("user_id", "created_at" DESC, "id" DESC);
