CREATE TABLE "google_protected_items" (
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "source" "GoogleCleanupSource" NOT NULL,
  "item_id" VARCHAR(256) NOT NULL,
  "name" VARCHAR(2048) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("user_id", "source", "item_id")
);
