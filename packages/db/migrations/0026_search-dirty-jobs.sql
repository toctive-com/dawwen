-- The worker's sweep of `search_dirty` (02-architecture §2.1 *Text search*): `dawwen_ops` finds the tenants with marks,
-- and the age of the oldest, in one read; it then rewrites them per tenant as `dawwen_app`. The rows hold ids and times
-- only. A permissive policy only adds rows that a role may read.
CREATE POLICY "jobs" ON "search_dirty" AS PERMISSIVE FOR SELECT TO "dawwen_ops" USING (true);
