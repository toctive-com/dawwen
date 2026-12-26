-- The Personal workspace stays personal (F4.1). `workspaces_personal_check` holds only while kind = 'personal', so without
-- this an UPDATE could make it a business and delete it in one statement, and the tenant would have no filing target.
-- The error is the check violation of that constraint, which the sync server rejects like any invariant (§3.4 rule 4).
CREATE FUNCTION workspaces_keep_personal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'The Personal workspace cannot change its kind'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'workspaces_personal_check', TABLE = 'workspaces';
END;
$$;--> statement-breakpoint
CREATE TRIGGER keep_personal BEFORE UPDATE OF kind ON workspaces FOR EACH ROW
  WHEN (OLD.kind = 'personal' AND NEW.kind <> 'personal') EXECUTE FUNCTION workspaces_keep_personal();
