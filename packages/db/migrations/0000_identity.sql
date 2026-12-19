CREATE TYPE "public"."address_gender" AS ENUM('m', 'f');--> statement-breakpoint
CREATE TYPE "public"."capture_kind" AS ENUM('watch', 'share');--> statement-breakpoint
CREATE TYPE "public"."device_platform" AS ENUM('ios', 'android', 'web', 'macos', 'windows', 'linux', 'watchos', 'wearos');--> statement-breakpoint
CREATE TYPE "public"."device_scope" AS ENUM('full', 'capture', 'probe');--> statement-breakpoint
CREATE TYPE "public"."form_factor" AS ENUM('phone', 'tablet', 'desktop', 'watch', 'web');--> statement-breakpoint
CREATE TYPE "public"."identity_provider" AS ENUM('google', 'apple', 'microsoft');--> statement-breakpoint
CREATE TYPE "public"."locale" AS ENUM('ar', 'en');--> statement-breakpoint
CREATE TYPE "public"."numerals" AS ENUM('arab', 'latn');--> statement-breakpoint
CREATE TYPE "public"."push_provider" AS ENUM('expo', 'webpush', 'none');--> statement-breakpoint
CREATE TYPE "public"."security_event_kind" AS ENUM('auth.sign_in', 'auth.sign_in_failed', 'auth.magic_link_verify_failed', 'auth.refresh_reuse_revoked', 'auth.logout', 'auth.passkey_registered', 'auth.passkey_removed', 'auth.oauth_linked', 'auth.oauth_unlinked', 'auth.email_changed', 'auth.step_up_verified', 'auth.step_up_failed', 'auth.signing_key_rotated', 'auth.new_device_sign_in', 'device.revoked', 'device.capture_credential_issued', 'device.capture_credential_revoked', 'device.capture_credential_rejected', 'device.probe_credential_issued', 'device.probe_credential_rotated', 'device.probe_credential_rejected', 'whatsapp.bridge_enabled', 'whatsapp.bridge_disabled', 'whatsapp.owner_verified', 'whatsapp.owner_number_changed', 'whatsapp.button_payload_rejected', 'whatsapp.webhook_signature_failed', 'whatsapp.webhook_channel_mismatch', 'whatsapp.capture_mode_changed', 'whatsapp.capture_mode_auto_downgraded', 'whatsapp.bridge_paired', 'whatsapp.bridge_repaired', 'whatsapp.bridge_kill_switch', 'whatsapp.agent_paused', 'whatsapp.agent_resumed', 'whatsapp.agent_allowlist_changed', 'email.suspicious_rejected', 'email.inbox_created', 'email.inbox_rotated', 'email.inbox_disabled', 'email.allowed_senders_changed', 'calendar.account_connected', 'calendar.account_disconnected', 'calendar.write_enabled', 'calendar.write_disabled', 'meeting.recording_notice_acknowledged', 'settings.ai_config_changed', 'settings.privacy_changed', 'settings.budget_changed', 'export.requested', 'export.downloaded', 'deletion.requested', 'deletion.cancelled', 'deletion.executed', 'person.erased', 'rate_limit.exceeded');--> statement-breakpoint
CREATE TYPE "public"."security_outcome" AS ENUM('success', 'failure', 'blocked');--> statement-breakpoint
CREATE TYPE "public"."tenant_plan" AS ENUM('self');--> statement-breakpoint
CREATE TYPE "public"."tenant_status" AS ENUM('active', 'deleting');--> statement-breakpoint
CREATE TYPE "public"."theme" AS ENUM('light', 'dark', 'system');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('owner', 'member');--> statement-breakpoint
CREATE TYPE "public"."user_status" AS ENUM('active', 'disabled');--> statement-breakpoint
CREATE TYPE "public"."verification_purpose" AS ENUM('magic_link', 'email_change', 'step_up');--> statement-breakpoint
CREATE TYPE "public"."workspace_kind" AS ENUM('business', 'personal');--> statement-breakpoint
CREATE TABLE "auth_identities" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" "identity_provider" NOT NULL,
	"provider_subject" text NOT NULL,
	"email" "citext",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_identities_tenant_id_provider_subject_key" UNIQUE("tenant_id","provider","provider_subject")
);
--> statement-breakpoint
CREATE TABLE "auth_passkeys" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"credential_id" "bytea" NOT NULL,
	"public_key" "bytea" NOT NULL,
	"counter" bigint DEFAULT 0 NOT NULL,
	"transports" text[],
	"name" text,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"refresh_token_hash" "bytea" NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone,
	"ip_hash" "bytea",
	"user_agent" text,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_verifications" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid,
	"email" "citext" NOT NULL,
	"purpose" "verification_purpose" NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"code_hash" "bytea",
	"request_nonce_hash" "bytea",
	"attempts" smallint DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_verifications_user_check" CHECK (("auth_verifications"."purpose" = 'magic_link') = ("auth_verifications"."user_id" IS NULL)),
	CONSTRAINT "auth_verifications_attempts_check" CHECK ("auth_verifications"."attempts" BETWEEN 0 AND 5)
);
--> statement-breakpoint
CREATE TABLE "devices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"platform" "device_platform" NOT NULL,
	"form_factor" "form_factor" NOT NULL,
	"app_version" text,
	"locale" "locale" NOT NULL,
	"push_provider" "push_provider" DEFAULT 'none' NOT NULL,
	"push_token" text,
	"webpush_subscription" jsonb,
	"last_seen_at" timestamp with time zone,
	"disabled_at" timestamp with time zone,
	"restricted_until" timestamp with time zone,
	"scope" "device_scope" DEFAULT 'full' NOT NULL,
	"capture_kind" "capture_kind",
	"credential_hash" "bytea",
	"credential_prev_hash" "bytea",
	"credential_expires_at" timestamp with time zone,
	"credential_rotated_at" timestamp with time zone,
	"paired_from_device_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "devices_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "devices_capture_kind_check" CHECK (("devices"."scope" = 'capture') = ("devices"."capture_kind" IS NOT NULL)),
	CONSTRAINT "devices_credential_check" CHECK ("devices"."scope" <> 'full' OR ("devices"."credential_hash" IS NULL AND "devices"."credential_prev_hash" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"tenant_id" uuid NOT NULL,
	"key" text NOT NULL,
	"route" text NOT NULL,
	"request_hash" "bytea" NOT NULL,
	"response_status" smallint,
	"response_body" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY("tenant_id","key")
);
--> statement-breakpoint
CREATE TABLE "security_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid,
	"device_id" uuid,
	"kind" "security_event_kind" NOT NULL,
	"outcome" "security_outcome" NOT NULL,
	"ip_hash" "bytea",
	"user_agent" text,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tenant_secrets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	"dek_wrapped" "bytea" NOT NULL,
	"key_version" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rotated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "tenants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"plan" "tenant_plan" DEFAULT 'self' NOT NULL,
	"status" "tenant_status" DEFAULT 'active' NOT NULL,
	"default_locale" "locale" DEFAULT 'ar' NOT NULL,
	"default_timezone" text DEFAULT 'Africa/Cairo' NOT NULL,
	"synthetic" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_settings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"locale" "locale" NOT NULL,
	"timezone" text NOT NULL,
	"numerals" "numerals" DEFAULT 'latn' NOT NULL,
	"theme" "theme" DEFAULT 'system' NOT NULL,
	"location_city" text,
	"location_lat" numeric(4, 2),
	"location_lng" numeric(5, 2),
	"religious_features_enabled" boolean,
	"address_gender" "address_gender",
	"time_prefs" jsonb DEFAULT '{"v":1}'::jsonb NOT NULL,
	"planning_prefs" jsonb DEFAULT '{"v":1}'::jsonb NOT NULL,
	"notify_prefs" jsonb DEFAULT '{"v":1}'::jsonb NOT NULL,
	"religious_prefs" jsonb DEFAULT '{"v":1}'::jsonb NOT NULL,
	"ai_prefs" jsonb DEFAULT '{"v":1}'::jsonb NOT NULL,
	"capture_prefs" jsonb DEFAULT '{"v":1}'::jsonb NOT NULL,
	"security_prefs" jsonb DEFAULT '{"v":1}'::jsonb NOT NULL,
	"portfolio_prefs" jsonb DEFAULT '{"v":1}'::jsonb NOT NULL,
	"shell_prefs" jsonb DEFAULT '{"v":1}'::jsonb NOT NULL,
	"feature_flags" jsonb DEFAULT '{"v":1}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_settings_tenant_id_user_id_key" UNIQUE("tenant_id","user_id"),
	CONSTRAINT "user_settings_location_check" CHECK (("user_settings"."location_lat" IS NULL) = ("user_settings"."location_lng" IS NULL) AND "user_settings"."location_lat" BETWEEN -90 AND 90 AND "user_settings"."location_lng" BETWEEN -180 AND 180)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"email" "citext" NOT NULL,
	"phone_e164" text,
	"display_name" text NOT NULL,
	"locale" "locale" NOT NULL,
	"timezone" text NOT NULL,
	"role" "user_role" NOT NULL,
	"status" "user_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "users_tenant_id_email_key" UNIQUE("tenant_id","email"),
	CONSTRAINT "users_phone_e164_check" CHECK ("users"."phone_e164" ~ '^\+[1-9][0-9]{6,14}$'),
	CONSTRAINT "users_system_tenant_check" CHECK ("users"."tenant_id" <> '00000000-0000-0000-0000-000000000000'::uuid)
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"name_alt" text,
	"kind" "workspace_kind" NOT NULL,
	"color" text,
	"icon" text,
	"timezone" text,
	"capacity_share_pct" smallint,
	"vocabulary" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"pulse_enabled" boolean DEFAULT true NOT NULL,
	"work_days" smallint[],
	"work_hours" jsonb,
	"weekend_active" boolean DEFAULT false NOT NULL,
	"sort_key" text COLLATE "C" NOT NULL,
	"archived_at" timestamp with time zone,
	"created_by" jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspaces_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "workspaces_capacity_share_pct_check" CHECK ("workspaces"."capacity_share_pct" BETWEEN 0 AND 100),
	CONSTRAINT "workspaces_work_days_check" CHECK (cardinality("workspaces"."work_days") > 0 AND "workspaces"."work_days" <@ '{0,1,2,3,4,5,6}'::smallint[])
);
--> statement-breakpoint
ALTER TABLE "auth_identities" ADD CONSTRAINT "auth_identities_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_identities" ADD CONSTRAINT "auth_identities_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_passkeys" ADD CONSTRAINT "auth_passkeys_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_passkeys" ADD CONSTRAINT "auth_passkeys_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_device_fk" FOREIGN KEY ("tenant_id","device_id") REFERENCES "public"."devices"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_verifications" ADD CONSTRAINT "auth_verifications_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_verifications" ADD CONSTRAINT "auth_verifications_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_paired_from_device_fk" FOREIGN KEY ("tenant_id","paired_from_device_id") REFERENCES "public"."devices"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_events" ADD CONSTRAINT "security_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_events" ADD CONSTRAINT "security_events_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_events" ADD CONSTRAINT "security_events_device_fk" FOREIGN KEY ("tenant_id","device_id") REFERENCES "public"."devices"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_secrets" ADD CONSTRAINT "tenant_secrets_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_identities_provider_subject_idx" ON "auth_identities" USING btree ("provider","provider_subject");--> statement-breakpoint
CREATE INDEX "auth_identities_tenant_id_user_id_idx" ON "auth_identities" USING btree ("tenant_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "auth_passkeys_credential_id_key" ON "auth_passkeys" USING btree ("credential_id");--> statement-breakpoint
CREATE INDEX "auth_passkeys_tenant_id_user_id_idx" ON "auth_passkeys" USING btree ("tenant_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "auth_sessions_refresh_token_hash_key" ON "auth_sessions" USING btree ("refresh_token_hash");--> statement-breakpoint
CREATE INDEX "auth_sessions_tenant_id_user_id_idx" ON "auth_sessions" USING btree ("tenant_id","user_id");--> statement-breakpoint
CREATE INDEX "auth_sessions_tenant_id_device_id_idx" ON "auth_sessions" USING btree ("tenant_id","device_id");--> statement-breakpoint
CREATE UNIQUE INDEX "auth_verifications_token_hash_key" ON "auth_verifications" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "auth_verifications_active_key" ON "auth_verifications" USING btree ("tenant_id","email","purpose") WHERE "auth_verifications"."consumed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "devices_tenant_id_user_id_idx" ON "devices" USING btree ("tenant_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "devices_credential_hash_key" ON "devices" USING btree ("credential_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "devices_credential_prev_hash_key" ON "devices" USING btree ("credential_prev_hash");--> statement-breakpoint
CREATE INDEX "idempotency_keys_created_at_idx" ON "idempotency_keys" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "security_events_tenant_id_at_idx" ON "security_events" USING btree ("tenant_id","at");--> statement-breakpoint
CREATE INDEX "tenant_secrets_tenant_id_kind_idx" ON "tenant_secrets" USING btree ("tenant_id","kind");--> statement-breakpoint
CREATE INDEX "users_email_idx" ON "users" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_tenant_id_name_key" ON "workspaces" USING btree ("tenant_id",lower("name")) WHERE "workspaces"."deleted_at" IS NULL;