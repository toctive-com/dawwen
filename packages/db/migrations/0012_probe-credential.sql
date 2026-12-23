-- The machine credential of CI's smoke test, the rollback drill and the latency probe (06-quality §2.7.1): a device with
-- scope 'probe'. It exists only in a synthetic tenant, so it can never read or write a real one. The function runs with
-- the rights of the caller, so row-level security limits it to the tenant of the device.
CREATE FUNCTION probe_in_synthetic_tenant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.credential_hash IS NULL
    OR NOT coalesce((SELECT t.synthetic FROM public.tenants t WHERE t.id = NEW.tenant_id), false) THEN
    RAISE EXCEPTION 'a probe credential needs a synthetic tenant and a credential'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'devices_probe_check';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER probe_in_synthetic_tenant BEFORE INSERT OR UPDATE ON devices FOR EACH ROW WHEN (NEW.scope = 'probe') EXECUTE FUNCTION probe_in_synthetic_tenant();
--> statement-breakpoint
-- Finds the device of a credential before the tenant is known (02-architecture §2.1.1). It returns the tenant, the id and
-- which hash matched, of at most one row, and nothing else; the caller then reads the row under row-level security.
-- Owned by dawwen_owner for now, like resolve_refresh: dawwen_routing comes with the production roles (T0.6-04).
-- The capture routes (T1.5-02) add dawwen_app to its callers when they need it.
CREATE FUNCTION resolve_capture_credential(hash bytea) RETURNS TABLE (tenant_id uuid, id uuid, matched text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT d.tenant_id, d.id, CASE WHEN d.credential_hash = hash THEN 'current' ELSE 'prev' END
  FROM public.devices d WHERE d.credential_hash = hash OR d.credential_prev_hash = hash LIMIT 1
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION resolve_capture_credential(bytea) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION resolve_capture_credential(bytea) TO dawwen_auth;
