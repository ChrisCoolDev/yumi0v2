import { sql } from 'drizzle-orm'
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import type { ProductOptionGroup, SelectedOption } from '@/lib/product-options'

// ─── Auth (Better Auth compatible) ────────────────────────────────────────────

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  platformRole: text('platform_role').notNull().default('user'), // 'super_admin' | 'user'
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
})

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
})

// ─── Tenants & Access ─────────────────────────────────────────────────────────

export const merchants = pgTable('merchants', {
  id: uuid('id').defaultRandom().primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  currency: text('currency').notNull().default('FCFA'),
  language: text('language').notNull().default('fr'),
  ownerPhone: text('owner_phone'),
  status: text('status').notNull().default('onboarding'), // 'onboarding' | 'active' | 'suspended'
  testMode: boolean('test_mode').notNull().default(true),
  isOpen: boolean('is_open').notNull().default(true),
  openingHoursText: text('opening_hours_text'),
  coverImageUrl: text('cover_image_url'),
  logoImageUrl: text('logo_image_url'),
  addressText: text('address_text'),
  deliveryTimeText: text('delivery_time_text'),
  maxCashOrderAmount: integer('max_cash_order_amount'),
  requireMomoFirstOrder: boolean('require_momo_first_order').notNull().default(false),
  orderSeq: integer('order_seq').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const merchantMembers = pgTable(
  'merchant_members',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('owner'), // 'owner' | 'manager'
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('merchant_members_merchant_user_idx').on(table.merchantId, table.userId),
  ],
)

export const invitations = pgTable(
  'invitations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    role: text('role').notNull().default('owner'),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('invitations_merchant_idx').on(table.merchantId)],
)

// ─── Encrypted Integrations ───────────────────────────────────────────────────

export const whatsappAccounts = pgTable('whatsapp_accounts', {
  id: uuid('id').defaultRandom().primaryKey(),
  merchantId: uuid('merchant_id')
    .notNull()
    .references(() => merchants.id, { onDelete: 'cascade' }),
  phoneNumberId: text('phone_number_id').notNull().unique(),
  accessTokenEnc: text('access_token_enc').notNull(),
  wabaId: text('waba_id'),
  displayPhone: text('display_phone'),
  flowId: text('flow_id'),
  status: text('status').notNull().default('active'), // 'active' | 'inactive'
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const paymentAccounts = pgTable(
  'payment_accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull().default('notchpay'),
    publicKey: text('public_key').notNull(),
    secretKeyEnc: text('secret_key_enc').notNull(),
    webhookHashEnc: text('webhook_hash_enc').notNull(),
    sandbox: boolean('sandbox').notNull().default(true),
    enabledMethods: jsonb('enabled_methods')
      .$type<{ mtn: boolean; orange: boolean; cash: boolean }>()
      .notNull()
      .default({ mtn: true, orange: true, cash: true }),
    allowPickup: boolean('allow_pickup').notNull().default(true),
    allowDelivery: boolean('allow_delivery').notNull().default(true),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('payment_accounts_merchant_provider_idx').on(table.merchantId, table.provider),
  ],
)

// ─── Commerce (Drivers, Catalog, Delivery Zones) ──────────────────────────────

export const merchantDrivers = pgTable(
  'merchant_drivers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    name: text('name').notNull().default('Le livreur'),
    phone: text('phone').notNull(),
    status: text('status').notNull().default('active'), // 'active' | 'inactive'
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('merchant_drivers_merchant_phone_idx').on(table.merchantId, table.phone),
  ],
)

export const productCategories = pgTable(
  'product_categories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    nameEn: text('name_en'),
    icon: text('icon'),
    imageUrl: text('image_url'),
    imageThumbBase64: text('image_thumb_base64'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('product_categories_merchant_name_idx').on(table.merchantId, table.name),
  ],
)

export const products = pgTable(
  'products',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => productCategories.id, { onDelete: 'cascade' }),
    productNumber: integer('product_number').notNull(),
    name: text('name').notNull(),
    nameEn: text('name_en'),
    description: text('description'),
    price: integer('price').notNull(),
    originalPrice: integer('original_price'),
    isFeatured: boolean('is_featured').notNull().default(false),
    promoBadge: text('promo_badge'),
    imageUrl: text('image_url'),
    imageThumbBase64: text('image_thumb_base64'),
    options: jsonb('options').$type<ProductOptionGroup[]>().notNull().default([]),
    isActive: boolean('is_active').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('products_merchant_number_idx').on(table.merchantId, table.productNumber),
    index('products_merchant_active_idx').on(table.merchantId, table.isActive, table.sortOrder),
  ],
)

export const deliveryZones = pgTable(
  'delivery_zones',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    quarter: text('quarter').notNull().default('Général'),
    zoneNumber: integer('zone_number').notNull(),
    name: text('name').notNull(),
    price: integer('price').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('delivery_zones_merchant_number_idx').on(table.merchantId, table.zoneNumber),
  ],
)

// ─── Stateless Bot Runtime ────────────────────────────────────────────────────

export const customers = pgTable(
  'customers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    phone: text('phone').notNull(),
    pushName: text('push_name'),
    language: text('language').notNull().default('fr'),
    lastAddress: text('last_address'),
    lastZoneNumber: integer('last_zone_number'),
    lastZoneName: text('last_zone_name'),
    lastLat: text('last_lat'),
    lastLng: text('last_lng'),
    lastPaymentMethod: text('last_payment_method'),
    lastPaymentPhone: text('last_payment_phone'),
    completedOrdersCount: integer('completed_orders_count').notNull().default(0),
    cancelledOrdersCount: integer('cancelled_orders_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('customers_merchant_phone_idx').on(table.merchantId, table.phone)],
)

export const conversationSessions = pgTable(
  'conversation_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    customerPhone: text('customer_phone').notNull(),
    step: text('step').notNull().default('idle'),
    greeted: boolean('greeted').notNull().default(false),
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('conversation_sessions_merchant_phone_idx').on(
      table.merchantId,
      table.customerPhone,
    ),
  ],
)

export const conversationMessages = pgTable(
  'conversation_messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    customerPhone: text('customer_phone').notNull(),
    role: text('role').notNull(), // 'user' | 'assistant'
    content: text('content').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('conversation_messages_lookup_idx').on(
      table.merchantId,
      table.customerPhone,
      table.createdAt,
    ),
  ],
)

export const carts = pgTable(
  'carts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    customerPhone: text('customer_phone').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('carts_merchant_phone_idx').on(table.merchantId, table.customerPhone)],
)

export const cartItems = pgTable(
  'cart_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    cartId: uuid('cart_id')
      .notNull()
      .references(() => carts.id, { onDelete: 'cascade' }),
    productNumber: integer('product_number').notNull(),
    name: text('name').notNull(),
    nameEn: text('name_en'),
    unitPrice: integer('unit_price').notNull(),
    quantity: integer('quantity').notNull(),
    selectedOptions: jsonb('selected_options').$type<SelectedOption[]>().notNull().default([]),
    note: text('note'),
    itemSignature: text('item_signature').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('cart_items_cart_product_idx').on(
      table.cartId,
      table.productNumber,
      table.itemSignature,
    ),
  ],
)

// ─── Orders, Payments, Deliveries & Webhook Audit ─────────────────────────────

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    orderNumber: text('order_number').notNull(),
    customerPhone: text('customer_phone').notNull(),
    customerName: text('customer_name'),
    customerPaymentPhone: text('customer_payment_phone'),
    customerAddress: text('customer_address'),
    deliveryLat: text('delivery_lat'),
    deliveryLng: text('delivery_lng'),
    scheduledFor: text('scheduled_for'),
    collectionMode: text('collection_mode').notNull().default('delivery'), // 'delivery' | 'pickup'
    status: text('status').notNull().default('pending'),
    paymentMethod: text('payment_method'), // 'mtn' | 'orange' | 'cash'
    paymentReference: text('payment_reference'),
    deliveryFee: integer('delivery_fee').notNull().default(0),
    subtotal: integer('subtotal').notNull().default(0),
    total: integer('total').notNull().default(0),
    isTest: boolean('is_test').notNull().default(false),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('orders_merchant_number_idx').on(table.merchantId, table.orderNumber),
    uniqueIndex('orders_payment_reference_idx')
      .on(table.paymentReference)
      .where(sql`${table.paymentReference} IS NOT NULL`),
    index('orders_merchant_status_idx').on(table.merchantId, table.status),
  ],
)

export const orderItems = pgTable('order_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  orderId: uuid('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  productNumber: integer('product_number').notNull(),
  name: text('name').notNull(),
  nameEn: text('name_en'),
  unitPrice: integer('unit_price').notNull(),
  quantity: integer('quantity').notNull(),
  subtotal: integer('subtotal').notNull(),
  selectedOptions: jsonb('selected_options').$type<SelectedOption[]>().notNull().default([]),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
    provider: text('provider').notNull().default('notchpay'),
    providerReference: text('provider_reference').notNull(),
    method: text('method'),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull().default('XAF'),
    status: text('status').notNull().default('pending'),
    rawPayload: jsonb('raw_payload').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('payments_provider_ref_idx').on(table.provider, table.providerReference),
  ],
)

export const deliveries = pgTable(
  'deliveries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
    orderNumber: text('order_number').notNull(),
    clientPhone: text('client_phone').notNull(),
    clientName: text('client_name'),
    address: text('address'),
    deliveryLat: text('delivery_lat'),
    deliveryLng: text('delivery_lng'),
    scheduledFor: text('scheduled_for'),
    items: jsonb('items')
      .$type<
        Array<{
          productNumber: number
          name: string
          unitPrice: number
          quantity: number
          selectedOptions?: SelectedOption[]
          note?: string | null
        }>
      >()
      .notNull()
      .default([]),
    deliveryFee: integer('delivery_fee').notNull().default(0),
    total: integer('total').notNull().default(0),
    paymentMethod: text('payment_method'),
    status: text('status').notNull().default('preparing'),
    driverName: text('driver_name'),
    driverPhone: text('driver_phone'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('deliveries_merchant_order_idx').on(table.merchantId, table.orderNumber),
    index('deliveries_merchant_status_idx').on(table.merchantId, table.status),
  ],
)

export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    merchantId: uuid('merchant_id').references(() => merchants.id, { onDelete: 'set null' }),
    provider: text('provider').notNull(), // 'whatsapp' | 'notchpay'
    externalId: text('external_id'),
    eventType: text('event_type'),
    signatureValid: boolean('signature_valid').notNull().default(false),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: text('status').notNull().default('received'), // 'received' | 'processed' | 'failed' | 'rejected'
    errorMessage: text('error_message'),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('webhook_events_provider_external_idx')
      .on(table.provider, table.externalId)
      .where(sql`${table.externalId} IS NOT NULL`),
    index('webhook_events_merchant_created_idx').on(table.merchantId, table.createdAt),
  ],
)
