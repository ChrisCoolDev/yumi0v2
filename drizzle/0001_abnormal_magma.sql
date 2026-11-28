ALTER TABLE "customers" ADD COLUMN "last_address" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "last_zone_number" integer;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "last_zone_name" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "last_lat" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "last_lng" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "last_payment_method" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "last_payment_phone" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "completed_orders_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "cancelled_orders_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "delivery_lat" text;--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "delivery_lng" text;--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "scheduled_for" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_lat" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_lng" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "scheduled_for" text;