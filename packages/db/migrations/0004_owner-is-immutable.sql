-- The copied owner of a row never changes (02-architecture §2.1). Also for the retention jobs, which may update.
CREATE FUNCTION keep_user_id() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'user_id of % cannot change', TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
END
$$;
--> statement-breakpoint
CREATE TRIGGER keep_user_id BEFORE UPDATE ON action_groups FOR EACH ROW WHEN (NEW.user_id IS DISTINCT FROM OLD.user_id) EXECUTE FUNCTION keep_user_id();
--> statement-breakpoint
CREATE TRIGGER keep_user_id BEFORE UPDATE ON action_log FOR EACH ROW WHEN (NEW.user_id IS DISTINCT FROM OLD.user_id) EXECUTE FUNCTION keep_user_id();
