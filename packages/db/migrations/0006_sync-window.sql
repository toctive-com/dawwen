ALTER TABLE "action_groups" ADD COLUMN "in_window" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "action_log" ADD COLUMN "in_window" boolean DEFAULT true NOT NULL;