-- Finds the session of a refresh token before the tenant is known (02-architecture §2.1.1). It returns the tenant and the
-- id of at most one row, and nothing else; the caller then reads the row under row-level security.
-- It runs with the rights of the owner of the table. Moving it to the NOLOGIN role dawwen_routing needs that role to be
-- grantable by dawwen_owner, which the production roles of T0.6-04 provide.
CREATE FUNCTION resolve_refresh(token_hash bytea) RETURNS TABLE (tenant_id uuid, id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT s.tenant_id, s.id FROM public.auth_sessions s WHERE s.refresh_token_hash = token_hash LIMIT 1
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION resolve_refresh(bytea) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION resolve_refresh(bytea) TO dawwen_auth;
