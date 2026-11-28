DROP INDEX "cart_items_cart_product_idx";--> statement-breakpoint
ALTER TABLE "cart_items" ADD COLUMN "selected_options" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "cart_items" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "cart_items" ADD COLUMN "item_signature" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "merchants" ADD COLUMN "is_open" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "merchants" ADD COLUMN "opening_hours_text" text;--> statement-breakpoint
ALTER TABLE "merchants" ADD COLUMN "max_cash_order_amount" integer;--> statement-breakpoint
ALTER TABLE "merchants" ADD COLUMN "require_momo_first_order" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "selected_options" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "product_categories" ADD COLUMN "image_url" text;--> statement-breakpoint
ALTER TABLE "product_categories" ADD COLUMN "image_thumb_base64" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "image_url" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "image_thumb_base64" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "options" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "whatsapp_accounts" ADD COLUMN "flow_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "cart_items_cart_product_idx" ON "cart_items" USING btree ("cart_id","product_number","item_signature");