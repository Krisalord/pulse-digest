CREATE TABLE "ai_digests" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_email" text NOT NULL,
	"digest_type" text NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"summary_markdown" text NOT NULL,
	"model_used" text NOT NULL,
	"email_sent" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "daily_metrics" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_email" text NOT NULL,
	"metric_date" date NOT NULL,
	"steps" integer,
	"active_minutes" integer,
	"calories_burned" integer,
	"resting_heart_rate" integer,
	"hrv_rmssd" real,
	"sleep_minutes" integer,
	"deep_sleep_minutes" integer,
	"rem_sleep_minutes" integer,
	"light_sleep_minutes" integer,
	"raw_payload" jsonb,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "oauth_tokens" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"access_token" text NOT NULL,
	"refresh_token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"scope" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "oauth_tokens_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "daily_metrics_user_date_idx" ON "daily_metrics" USING btree ("user_email","metric_date");