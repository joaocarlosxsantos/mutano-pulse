import type { SiteCapabilities } from "@/db/schema";

export const SITE_COLOR_TOKENS = [
  "accent",
  "info",
  "warn",
  "ok",
  "danger",
  "neutral",
] as const;

export type SiteColorToken = (typeof SITE_COLOR_TOKENS)[number];

export interface SiteAdminView {
  id: string;
  slug: string;
  name: string;
  baseUrl: string;
  colorToken: SiteColorToken;
  active: boolean;
  publicIngestKey: string;
  allowedOrigins: string[];
  routeMode: "auto" | "allowlist";
  routeAllowlist: string[];
  healthUrl: string | null;
  healthExpectedStatus: number;
  snapshotUrl: string | null;
  hasSnapshotSecret: boolean;
  capabilities: SiteCapabilities;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface SiteIntegrationSnippets {
  publicIngestKey: string;
  ingestEndpoint: string;
  htmlSnippet: string;
  nextProxySnippet: string;
  nextTrackerSnippet: string;
  snapshotContractSnippet: string;
}

export function buildIntegrationSnippets(
  site: Pick<SiteAdminView, "publicIngestKey" | "slug" | "name">,
  pulseOrigin: string,
): SiteIntegrationSnippets {
  const cleanOrigin =
    pulseOrigin.trim().replace(/\/+$/, "") || "https://pulse.seudominio.app";
  const ingestEndpoint = `${cleanOrigin}/api/v1/ingest/hit`;

  const htmlSnippet = `<script>
(function(){
  var k=${JSON.stringify(site.publicIngestKey)},u=${JSON.stringify(ingestEndpoint)},last="";
  function send(){
    var p=location.pathname;if(!p||p===last)return;last=p;
    var b=JSON.stringify({siteKey:k,path:p});
    if(navigator.sendBeacon){navigator.sendBeacon(u,b);}
    else{fetch(u,{method:"POST",headers:{"Content-Type":"text/plain"},body:b,keepalive:true,mode:"cors"}).catch(function(){});}
  }
  send();
})();
</script>`;

  const nextProxySnippet = `// src/app/api/pulse/hit/route.ts
import { NextResponse } from "next/server";

const PULSE_INGEST_URL = process.env.PULSE_INGEST_URL ?? ${JSON.stringify(ingestEndpoint)};
const PULSE_SITE_KEY = process.env.PULSE_SITE_KEY ?? ${JSON.stringify(site.publicIngestKey)};

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && host && new URL(origin).host !== host) {
    return new NextResponse(null, { status: 204 });
  }

  const raw = await request.text().catch(() => "");
  if (!raw || raw.length > 512) {
    return new NextResponse(null, { status: 204 });
  }

  try {
    const parsed = JSON.parse(raw) as { path?: string };
    if (typeof parsed.path === "string" && parsed.path.startsWith("/")) {
      await fetch(PULSE_INGEST_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ siteKey: PULSE_SITE_KEY, path: parsed.path }),
        signal: AbortSignal.timeout(2000),
      }).catch(() => {});
    }
  } catch {
    // Silencioso para não afetar o app cliente
  }

  return new NextResponse(null, { status: 204 });
}`;

  const nextTrackerSnippet = `// src/components/pulse-tracker.tsx
"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

export function PulseTracker() {
  const pathname = usePathname();
  const lastSent = useRef<string>("");

  useEffect(() => {
    if (!pathname || pathname === lastSent.current) return;
    lastSent.current = pathname;

    const body = JSON.stringify({ path: pathname });
    if (navigator.sendBeacon) {
      navigator.sendBeacon("/api/pulse/hit", body);
    } else {
      fetch("/api/pulse/hit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      }).catch(() => {});
    }
  }, [pathname]);

  return null;
}`;

  const snapshotContractSnippet = `// GET /api/pulse/snapshot (no app monitorado: ${site.name})
// Header obrigatório: Authorization: Bearer <PULSE_REPORT_SECRET>
// Comparar token com crypto.timingSafeEqual; responder 401 + Cache-Control: no-store se inválido.
{
  "schemaVersion": 1,
  "generatedAt": "2026-12-21T12:00:00.000Z",
  "health": { "dbOk": true, "latencyMs": 14 },
  "kpis": [
    { "key": "transactions", "label": "Transações", "value": 1240, "format": "number", "hint": "7d: 180" }
  ],
  "users": {
    "total": 420,
    "today": 5,
    "last7d": 32,
    "last30d": 110,
    "onboardedPct": 78,
    "active7d": 190,
    "active30d": 310,
    "dailyNew30d": [{ "day": "2026-12-21", "count": 5 }],
    "growthTimeline": [{ "day": "2026-12-21", "newUsers": 5, "totalUsers": 420 }]
  },
  "series": [],
  "breakdowns": [],
  "adoption": []
}`;

  return {
    publicIngestKey: site.publicIngestKey,
    ingestEndpoint,
    htmlSnippet,
    nextProxySnippet,
    nextTrackerSnippet,
    snapshotContractSnippet,
  };
}
