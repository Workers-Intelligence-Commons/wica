ALTER TABLE "machines" ADD COLUMN "visibility" text DEFAULT 'private' NOT NULL;--> statement-breakpoint
CREATE INDEX "machines_visibility" ON "machines" USING btree ("visibility");