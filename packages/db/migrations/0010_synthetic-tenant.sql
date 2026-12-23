-- A synthetic tenant holds only made-up data, and its spend is kept apart from that of real tenants (02-architecture
-- §2.2). The flag never changes: a real tenant turned synthetic would hide its costs and open its data to fixture
-- recording (06-quality §2.2), and the reverse would mix made-up usage into the owner's costs.
CREATE FUNCTION keep_synthetic() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'tenants.synthetic cannot change'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'tenants_synthetic_fixed';
END
$$;
--> statement-breakpoint
CREATE TRIGGER keep_synthetic BEFORE UPDATE ON tenants FOR EACH ROW WHEN (NEW.synthetic IS DISTINCT FROM OLD.synthetic) EXECUTE FUNCTION keep_synthetic();
--> statement-breakpoint
-- Only the seed and ops scripts, as `dawwen_owner`, create a synthetic tenant; sign-up never can (E9 F9.3).
CREATE FUNCTION synthetic_by_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user <> 'dawwen_owner' THEN
    RAISE EXCEPTION 'only dawwen_owner creates a synthetic tenant'
      USING ERRCODE = 'insufficient_privilege', CONSTRAINT = 'tenants_synthetic_by_owner';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER synthetic_by_owner BEFORE INSERT ON tenants FOR EACH ROW WHEN (NEW.synthetic) EXECUTE FUNCTION synthetic_by_owner();
