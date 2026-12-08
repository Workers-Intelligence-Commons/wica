ALTER TABLE "identities" ADD COLUMN "email" text;--> statement-breakpoint
CREATE INDEX "identities_email" ON "identities" USING btree ("email");