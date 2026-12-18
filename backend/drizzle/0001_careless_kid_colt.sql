CREATE TABLE "digest_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"cadence" text DEFAULT 'daily' NOT NULL,
	"language" text DEFAULT 'English' NOT NULL,
	"custom_question" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "digest_settings_email_unique" UNIQUE("email")
);
