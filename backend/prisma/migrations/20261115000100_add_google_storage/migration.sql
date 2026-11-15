CREATE TABLE "google_storage_connections" (
  "user_id" UUID PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "subject" VARCHAR(255) NOT NULL,
  "email" TEXT NOT NULL,
  "refresh_cipher" TEXT NOT NULL,
  "connected_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE "google_storage_challenges" (
  "state_hash" CHAR(64) PRIMARY KEY,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "verifier_cipher" TEXT NOT NULL,
  "nonce_hash" CHAR(64) NOT NULL,
  "expires_at" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX "google_storage_challenges_expires_at_idx" ON "google_storage_challenges"("expires_at");
