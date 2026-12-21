import { describe, expect, it } from "vitest";
import {
  type PulseProductSnapshotV1,
  pulseProductSnapshotV1Schema,
} from "./pulse-snapshot";

function makeValidSnapshot(): PulseProductSnapshotV1 {
  return {
    schemaVersion: 1 as const,
    generatedAt: "2026-12-21T12:00:00.000Z",
    health: {
      dbOk: true,
      latencyMs: 14,
    },
    kpis: [
      {
        key: "transactions",
        label: "Transações registradas",
        value: 1420,
        format: "number" as const,
        hint: "7d: 180 · 30d: 640",
      },
    ],
    users: {
      total: 100,
      today: 2,
      last7d: 12,
      last30d: 40,
      onboardedPct: 85.5,
      active7d: 35,
      active30d: 72,
      dailyNew30d: [{ day: "2026-12-21", count: 2 }],
      growthTimeline: [
        { day: "2026-12-21", newUsers: 2, totalUsers: 100 },
      ],
      segments: [{ key: "integracao_total", label: "Integração total", count: 40 }],
    },
    userList: {
      items: [
        {
          id: "usr_1",
          name: "Ana Silva",
          email: "ana@example.com",
          segmentKey: "integracao_total",
          segmentLabel: "Integração total",
          statusKey: "onboarded",
          statusLabel: "Ativo",
          activitySummary: "14 tx · 2 contas",
          badges: [{ label: "Pluggy", tone: "ok" as const }],
          createdAt: "2026-10-01T10:00:00.000Z",
          lastLoginAt: "2026-12-21T09:00:00.000Z",
        },
      ],
      limit: 50,
      truncated: false,
      loadError: false,
    },
    series: [
      {
        key: "transactions_daily_30d",
        title: "Transações diárias",
        points: [{ day: "2026-12-21", value: 42 }],
      },
    ],
    breakdowns: [
      {
        key: "transactions_by_origin",
        title: "Por origem",
        items: [{ label: "Pluggy", count: 120 }],
      },
    ],
    adoption: [
      {
        key: "open_finance_errors",
        label: "Erros Open Finance",
        value: 0,
        tone: "ok" as const,
      },
    ],
  };
}

describe("pulseProductSnapshotV1Schema", () => {
  it("accepts a valid full snapshot payload", () => {
    const parsed = pulseProductSnapshotV1Schema.safeParse(makeValidSnapshot());
    expect(parsed.success).toBe(true);
  });

  it("rejects wrong schemaVersion and extra unknown fields", () => {
    const badVersion = { ...makeValidSnapshot(), schemaVersion: 2 };
    expect(pulseProductSnapshotV1Schema.safeParse(badVersion).success).toBe(
      false,
    );

    const extraField = { ...makeValidSnapshot(), unexpected: "x" };
    expect(pulseProductSnapshotV1Schema.safeParse(extraField).success).toBe(
      false,
    );
  });

  it("rejects oversized arrays exceeding defensive limits", () => {
    const snap = makeValidSnapshot();
    snap.kpis = Array.from({ length: 25 }, (_, i) => ({
      key: `kpi_${i}`,
      label: `KPI ${i}`,
      value: i,
    }));
    expect(pulseProductSnapshotV1Schema.safeParse(snap).success).toBe(false);
  });
});
