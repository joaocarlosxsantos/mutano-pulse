import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";

export interface SiteCapabilities {
  access: boolean;
  health: boolean;
  users: boolean;
  productMetrics: boolean;
}

export const adminUsers = pgTable("admin_users", {
  id: varchar("id", { length: 32 }).primaryKey(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  mustChangePassword: boolean("must_change_password").notNull().default(true),
  sessionVersion: integer("session_version").notNull().default(1),
  active: boolean("active").notNull().default(true),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Só o hash SHA-256 do token é persistido; o valor bruto é exibido uma única vez.
export const mcpTokens = pgTable(
  "mcp_tokens",
  {
    id: varchar("id", { length: 40 }).primaryKey(),
    name: varchar("name", { length: 80 }).notNull(),
    tokenPrefix: varchar("token_prefix", { length: 16 }).notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    createdByAdminId: varchar("created_by_admin_id", { length: 32 }).references(
      () => adminUsers.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [
    index("mcp_tokens_created_by_idx").on(table.createdByAdminId),
    index("mcp_tokens_revoked_idx").on(table.revokedAt),
  ],
);

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
});

export const sites = pgTable("sites", {
  id: varchar("id", { length: 32 }).primaryKey(),
  slug: varchar("slug", { length: 48 }).notNull().unique(),
  name: text("name").notNull(),
  baseUrl: text("base_url").notNull(),
  colorToken: varchar("color_token", { length: 24 }).notNull().default("accent"),
  active: boolean("active").notNull().default(true),
  publicIngestKey: varchar("public_ingest_key", { length: 48 }).notNull().unique(),
  allowedOrigins: jsonb("allowed_origins").$type<string[]>().notNull().default([]),
  routeMode: varchar("route_mode", { length: 16 }).notNull().default("auto"),
  routeAllowlist: jsonb("route_allowlist").$type<string[]>().notNull().default([]),
  healthUrl: text("health_url"),
  healthExpectedStatus: integer("health_expected_status").notNull().default(200),
  snapshotUrl: text("snapshot_url"),
  snapshotSecretEnc: text("snapshot_secret_enc"),
  capabilities: jsonb("capabilities").$type<SiteCapabilities>().notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const siteAccessDaily = pgTable(
  "site_access_daily",
  {
    siteId: varchar("site_id", { length: 32 })
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    route: varchar("route", { length: 96 }).notNull(),
    views: integer("views").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.siteId, table.day, table.route] }),
    index("site_access_daily_day_idx").on(table.day),
    index("site_access_daily_site_day_idx").on(table.siteId, table.day),
  ],
);

export const siteHealthChecks = pgTable(
  "site_health_checks",
  {
    id: varchar("id", { length: 32 }).primaryKey(),
    siteId: varchar("site_id", { length: 32 })
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
    ok: boolean("ok").notNull(),
    statusCode: integer("status_code"),
    latencyMs: integer("latency_ms").notNull(),
    errorCode: varchar("error_code", { length: 40 }),
  },
  (table) => [
    index("site_health_checks_site_checked_idx").on(
      table.siteId,
      table.checkedAt.desc(),
    ),
  ],
);

export const siteSnapshotCache = pgTable("site_snapshot_cache", {
  siteId: varchar("site_id", { length: 32 })
    .primaryKey()
    .references(() => sites.id, { onDelete: "cascade" }),
  payload: jsonb("payload").$type<Record<string, unknown> | null>(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }),
  latencyMs: integer("latency_ms"),
  lastError: varchar("last_error", { length: 64 }),
  lastErrorAt: timestamp("last_error_at", { withTimezone: true }),
});
