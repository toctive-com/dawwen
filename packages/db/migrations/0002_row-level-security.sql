ALTER TABLE "auth_identities" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth_passkeys" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth_verifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "devices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "security_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tenant_secrets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tenants" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspaces" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant" ON "auth_identities" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("auth_identities"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK ("auth_identities"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "lookup" ON "auth_identities" AS PERMISSIVE FOR SELECT TO "dawwen_auth" USING ("auth_identities"."provider_subject" = current_setting('app.lookup_key', true));--> statement-breakpoint
CREATE POLICY "tenant" ON "auth_passkeys" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("auth_passkeys"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK ("auth_passkeys"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "lookup" ON "auth_passkeys" AS PERMISSIVE FOR SELECT TO "dawwen_auth" USING ("auth_passkeys"."credential_id" = decode(current_setting('app.lookup_key', true), 'hex'));--> statement-breakpoint
CREATE POLICY "tenant" ON "auth_sessions" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("auth_sessions"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("auth_sessions"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "auth_verifications" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("auth_verifications"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK ("auth_verifications"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "lookup" ON "auth_verifications" AS PERMISSIVE FOR SELECT TO "dawwen_auth" USING ("auth_verifications"."token_hash" = decode(current_setting('app.lookup_key', true), 'hex'));--> statement-breakpoint
CREATE POLICY "tenant" ON "devices" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("devices"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("devices"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "idempotency_keys" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("idempotency_keys"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("idempotency_keys"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "security_events" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("security_events"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("security_events"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "tenant_secrets" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("tenant_secrets"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("tenant_secrets"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "tenants" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("tenants"."id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("tenants"."id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "user_settings" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("user_settings"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("user_settings"."tenant_id" = current_setting('app.tenant_id')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "users" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("users"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK ("users"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "lookup" ON "users" AS PERMISSIVE FOR SELECT TO "dawwen_auth" USING ("users"."email" = current_setting('app.lookup_key', true)::citext);--> statement-breakpoint
CREATE POLICY "tenant" ON "workspaces" AS PERMISSIVE FOR ALL TO "dawwen_app", "dawwen_auth", "dawwen_ops" USING ("workspaces"."tenant_id" = current_setting('app.tenant_id')::uuid) WITH CHECK ("workspaces"."tenant_id" = current_setting('app.tenant_id')::uuid);