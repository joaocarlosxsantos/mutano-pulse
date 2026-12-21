CREATE TABLE "admin_users" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"password_hash" text NOT NULL,
	"must_change_password" boolean DEFAULT true NOT NULL,
	"session_version" integer DEFAULT 1 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_users_username_unique" UNIQUE("username")
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer NOT NULL,
	"reset_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_access_daily" (
	"site_id" varchar(32) NOT NULL,
	"day" date NOT NULL,
	"route" varchar(96) NOT NULL,
	"views" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_access_daily_site_id_day_route_pk" PRIMARY KEY("site_id","day","route")
);
--> statement-breakpoint
CREATE TABLE "site_health_checks" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"site_id" varchar(32) NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ok" boolean NOT NULL,
	"status_code" integer,
	"latency_ms" integer NOT NULL,
	"error_code" varchar(40)
);
--> statement-breakpoint
CREATE TABLE "site_snapshot_cache" (
	"site_id" varchar(32) PRIMARY KEY NOT NULL,
	"payload" jsonb,
	"fetched_at" timestamp with time zone,
	"latency_ms" integer,
	"last_error" varchar(64),
	"last_error_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "sites" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"slug" varchar(48) NOT NULL,
	"name" text NOT NULL,
	"base_url" text NOT NULL,
	"color_token" varchar(24) DEFAULT 'accent' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"public_ingest_key" varchar(48) NOT NULL,
	"allowed_origins" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"route_mode" varchar(16) DEFAULT 'auto' NOT NULL,
	"route_allowlist" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"health_url" text,
	"health_expected_status" integer DEFAULT 200 NOT NULL,
	"snapshot_url" text,
	"snapshot_secret_enc" text,
	"capabilities" jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sites_slug_unique" UNIQUE("slug"),
	CONSTRAINT "sites_public_ingest_key_unique" UNIQUE("public_ingest_key")
);
--> statement-breakpoint
ALTER TABLE "site_access_daily" ADD CONSTRAINT "site_access_daily_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_health_checks" ADD CONSTRAINT "site_health_checks_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_snapshot_cache" ADD CONSTRAINT "site_snapshot_cache_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "site_access_daily_day_idx" ON "site_access_daily" USING btree ("day");--> statement-breakpoint
CREATE INDEX "site_access_daily_site_day_idx" ON "site_access_daily" USING btree ("site_id","day");--> statement-breakpoint
CREATE INDEX "site_health_checks_site_checked_idx" ON "site_health_checks" USING btree ("site_id","checked_at" DESC NULLS LAST);