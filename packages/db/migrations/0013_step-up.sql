ALTER TABLE "devices" ADD COLUMN "step_up_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "step_up_level" smallint;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_step_up_check" CHECK (("devices"."step_up_at" IS NULL) = ("devices"."step_up_level" IS NULL) AND "devices"."step_up_level" BETWEEN 1 AND 2);