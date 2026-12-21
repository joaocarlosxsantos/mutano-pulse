import { z } from "zod";

const boundedShortString = z.string().min(1).max(128);
const boundedLabelString = z.string().min(1).max(200);
const boundedHintString = z.string().max(300);
const boundedDayString = z.string().min(1).max(32);

const kpiSchema = z
  .object({
    key: boundedShortString,
    label: boundedLabelString,
    value: z.number().finite(),
    format: z.enum(["number", "percent", "ms", "bytes"]).optional(),
    hint: boundedHintString.optional(),
  })
  .strict();

const usersSchema = z
  .object({
    total: z.number().int().min(0),
    today: z.number().int().min(0),
    last7d: z.number().int().min(0),
    last30d: z.number().int().min(0),
    onboardedPct: z.number().finite().min(0).max(100).optional(),
    active7d: z.number().int().min(0).optional(),
    active30d: z.number().int().min(0).optional(),
    dailyNew30d: z
      .array(
        z
          .object({
            day: boundedDayString,
            count: z.number().int().min(0),
          })
          .strict(),
      )
      .max(60),
    growthTimeline: z
      .array(
        z
          .object({
            day: boundedDayString,
            newUsers: z.number().int().min(0),
            totalUsers: z.number().int().min(0),
          })
          .strict(),
      )
      .max(400),
    segments: z
      .array(
        z
          .object({
            key: boundedShortString,
            label: boundedLabelString,
            count: z.number().int().min(0),
          })
          .strict(),
      )
      .max(32)
      .optional(),
  })
  .strict();

const userListItemSchema = z
  .object({
    id: boundedShortString,
    name: boundedLabelString,
    email: z.string().max(254).optional(),
    segmentKey: boundedShortString.optional(),
    segmentLabel: boundedLabelString.optional(),
    statusKey: boundedShortString.optional(),
    statusLabel: boundedLabelString.optional(),
    activitySummary: boundedHintString.optional(),
    badges: z
      .array(
        z
          .object({
            label: z.string().min(1).max(64),
            tone: z.enum(["info", "accent", "warn", "ok", "neutral"]).optional(),
          })
          .strict(),
      )
      .max(10)
      .optional(),
    createdAt: z.string().min(1).max(64),
    lastLoginAt: z.string().min(1).max(64).nullable(),
  })
  .strict();

const userListSchema = z
  .object({
    items: z.array(userListItemSchema).max(1000),
    limit: z.number().int().min(1).max(1000),
    truncated: z.boolean(),
    loadError: z.boolean(),
  })
  .strict();

const seriesSchema = z
  .object({
    key: boundedShortString,
    title: boundedLabelString,
    subtitle: boundedHintString.optional(),
    unit: z.string().max(32).optional(),
    points: z
      .array(
        z
          .object({
            day: boundedDayString,
            value: z.number().finite(),
          })
          .strict(),
      )
      .max(400),
  })
  .strict();

const breakdownSchema = z
  .object({
    key: boundedShortString,
    title: boundedLabelString,
    subtitle: boundedHintString.optional(),
    items: z
      .array(
        z
          .object({
            label: boundedLabelString,
            count: z.number().int().min(0),
          })
          .strict(),
      )
      .max(100),
  })
  .strict();

const adoptionSchema = z
  .object({
    key: boundedShortString,
    label: boundedLabelString,
    value: z.number().finite(),
    tone: z.enum(["default", "ok", "warn", "danger"]).optional(),
  })
  .strict();

export const pulseProductSnapshotV1Schema = z
  .object({
    schemaVersion: z.literal(1),
    generatedAt: z.string().min(1).max(64),
    health: z
      .object({
        dbOk: z.boolean(),
        latencyMs: z.number().finite().min(0),
      })
      .strict(),
    kpis: z.array(kpiSchema).max(24).optional(),
    users: usersSchema.optional(),
    userList: userListSchema.optional(),
    series: z.array(seriesSchema).max(16).optional(),
    breakdowns: z.array(breakdownSchema).max(16).optional(),
    adoption: z.array(adoptionSchema).max(64).optional(),
  })
  .strict();

export type PulseProductSnapshotV1 = z.infer<
  typeof pulseProductSnapshotV1Schema
>;
