import { NextResponse } from "next/server";
import { authenticateMcpRequest } from "@/server/mcp/auth";
import {
  getMcpServerMetadata,
  handleMcpJsonRpcRequest,
} from "@/server/mcp/server";
import {
  checkSharedRateLimit,
  extractClientIp,
  hashIpShort,
  recordSharedFailure,
} from "@/server/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BODY_BYTES = 16 * 1024;
const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_MS = 60_000;

const DEFAULT_HEADERS: Record<string, string> = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

function rpcError(status: number, code: number, message: string, extra?: Record<string, string>) {
  return NextResponse.json(
    { jsonrpc: "2.0", id: null, error: { code, message } },
    { status, headers: { ...DEFAULT_HEADERS, ...extra } },
  );
}

function unauthorized() {
  return rpcError(401, -32001, "Unauthorized", {
    "WWW-Authenticate": "Bearer",
  });
}

// Retorna resposta de erro se a requisição deve ser bloqueada.
async function guard(request: Request): Promise<NextResponse | null> {
  const auth = await authenticateMcpRequest(request);
  if (!auth.ok) {
    return unauthorized();
  }

  const ip = extractClientIp(request.headers);
  const key = `mcp:pulse:${hashIpShort(ip)}`;
  const check = await checkSharedRateLimit(key, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS);
  if (!check.allowed) {
    return rpcError(429, -32029, "Too Many Requests", {
      "Retry-After": String(
        Math.max(1, Math.ceil((check.resetAt.getTime() - Date.now()) / 1000)),
      ),
    });
  }
  await recordSharedFailure(key, RATE_LIMIT_WINDOW_MS);
  return null;
}

type BodyResult = { ok: true; text: string } | { ok: false };

// Lê o corpo em streaming e para ao passar do limite; não confia em Content-Length.
async function readBoundedBody(request: Request): Promise<BodyResult> {
  const reader = request.body?.getReader();
  if (!reader) return { ok: true, text: "" };

  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return { ok: false };
    }
    chunks.push(value);
  }
  return { ok: true, text: Buffer.concat(chunks).toString("utf8") };
}

export async function POST(request: Request): Promise<NextResponse> {
  const blocked = await guard(request);
  if (blocked) return blocked;

  const body = await readBoundedBody(request);
  if (!body.ok) {
    return rpcError(413, -32600, "Payload Too Large");
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body.text);
  } catch {
    return rpcError(400, -32700, "Parse error");
  }

  const result = await handleMcpJsonRpcRequest(payload);
  if (result.kind === "notification") {
    return new NextResponse(null, {
      status: 202,
      headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
    });
  }
  return NextResponse.json(result.body, { status: 200, headers: DEFAULT_HEADERS });
}

export async function GET(request: Request): Promise<NextResponse> {
  const blocked = await guard(request);
  if (blocked) return blocked;

  const accept = request.headers.get("accept") ?? "";
  if (accept.includes("text/event-stream")) {
    return rpcError(405, -32600, "SSE stream not supported", {
      Allow: "POST, DELETE",
    });
  }
  return NextResponse.json(getMcpServerMetadata(), {
    status: 200,
    headers: DEFAULT_HEADERS,
  });
}

export async function DELETE(request: Request): Promise<NextResponse> {
  const blocked = await guard(request);
  if (blocked) return blocked;

  return NextResponse.json({ ok: true }, { status: 200, headers: DEFAULT_HEADERS });
}
