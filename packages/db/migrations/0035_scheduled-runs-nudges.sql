-- Scheduled nudge evaluations (02-architecture §7.2, E3 F3.7 Behavior 2, T3.7-01): a `scheduled_runs` row of kind
-- `nudge` per user and nudge rule (rule_id = the `nudge_rules` id, `payload.kind` the nudge kind). `scheduler.tick`
-- finds the tenants with runs due as `dawwen_ops`, then takes them per tenant as `dawwen_app`; the rows hold ids, kinds
-- and times only. A permissive policy only adds rows that a role may read.
ALTER TYPE "public"."scheduled_run_kind" ADD VALUE 'nudge';--> statement-breakpoint
CREATE POLICY "jobs" ON "scheduled_runs" AS PERMISSIVE FOR SELECT TO "dawwen_ops" USING (true);
