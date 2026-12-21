export type RouteNormalizationMode = "auto" | "allowlist";

export interface NormalizeSiteRouteOptions {
  mode: RouteNormalizationMode;
  allowlist?: string[];
}

const MAX_ROUTE_LENGTH = 96;
const BLOCKED_PREFIXES = ["/api", "/_next", "/dashadmin", "/admin"];
const STATIC_EXTENSION_RE = /\.[a-z0-9]{1,8}$/i;
const UUID_SEGMENT_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NUMERIC_ID_RE = /^\d{2,}$/;
const CUID_OR_HASH_RE = /^(?=.*\d)[a-z0-9]{16,}$/i;

const CONTROL_CHARS_RE = /[\x00-\x1f\x7f]/;
const ENCODED_TRAVERSAL_RE = /%(?:2e|2f|5c)/i;

function stripQueryAndHash(rawPath: string): string {
  const hashIndex = rawPath.indexOf("#");
  const withoutHash = hashIndex === -1 ? rawPath : rawPath.slice(0, hashIndex);
  const queryIndex = withoutHash.indexOf("?");
  return queryIndex === -1 ? withoutHash : withoutHash.slice(0, queryIndex);
}

function cleanPathSyntax(rawPath: string): string | null {
  if (CONTROL_CHARS_RE.test(rawPath)) {
    return null;
  }

  const trimmed = rawPath.trim();
  if (!trimmed.startsWith("/")) {
    return null;
  }

  const stripped = stripQueryAndHash(trimmed);
  if (!stripped.startsWith("/")) {
    return null;
  }

  if (stripped.includes("\\") || ENCODED_TRAVERSAL_RE.test(stripped)) {
    return null;
  }

  const collapsed = stripped.replace(/\/{2,}/g, "/");
  const segments = collapsed.split("/").filter(Boolean);
  if (segments.some((seg) => seg === "." || seg === "..")) {
    return null;
  }

  if (collapsed.length > 1 && collapsed.endsWith("/")) {
    return collapsed.slice(0, -1);
  }
  return collapsed;
}

function isBlockedPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  for (const prefix of BLOCKED_PREFIXES) {
    if (lower === prefix || lower.startsWith(`${prefix}/`)) {
      return true;
    }
  }
  if (STATIC_EXTENSION_RE.test(lower)) {
    return true;
  }
  return false;
}

function matchesAllowlistPattern(pathname: string, pattern: string): boolean {
  const cleanedPattern = cleanPathSyntax(pattern);
  if (!cleanedPattern) return false;

  if (cleanedPattern === pathname) return true;

  const pathSegments = pathname.split("/").filter(Boolean);
  const patternSegments = cleanedPattern.split("/").filter(Boolean);
  if (pathSegments.length !== patternSegments.length) {
    return false;
  }

  for (let i = 0; i < patternSegments.length; i++) {
    const pSeg = patternSegments[i];
    const actualSeg = pathSegments[i];
    if (pSeg === ":id") {
      if (!actualSeg) return false;
      continue;
    }
    if (pSeg !== actualSeg) {
      return false;
    }
  }

  return true;
}

function normalizeAutoSegments(pathname: string): string {
  if (pathname === "/") return "/";

  const segments = pathname.split("/").filter(Boolean);
  const normalized = segments.map((segment) => {
    if (
      UUID_SEGMENT_RE.test(segment) ||
      NUMERIC_ID_RE.test(segment) ||
      CUID_OR_HASH_RE.test(segment)
    ) {
      return ":id";
    }
    return segment;
  });

  const joined = `/${normalized.join("/")}`;
  if (joined.length <= MAX_ROUTE_LENGTH) {
    return joined;
  }
  const truncated = joined.slice(0, MAX_ROUTE_LENGTH);
  return truncated.length > 1 && truncated.endsWith("/")
    ? truncated.slice(0, -1)
    : truncated;
}

export function normalizeSiteRoute(
  rawPath: string,
  options: NormalizeSiteRouteOptions,
): string | null {
  if (typeof rawPath !== "string" || rawPath.length === 0) {
    return null;
  }

  const cleaned = cleanPathSyntax(rawPath);
  if (!cleaned) {
    return null;
  }

  if (isBlockedPath(cleaned)) {
    return null;
  }

  if (options.mode === "allowlist") {
    const allowlist = options.allowlist ?? [];
    for (const pattern of allowlist) {
      if (matchesAllowlistPattern(cleaned, pattern)) {
        const canonical = cleanPathSyntax(pattern);
        if (!canonical || canonical.length > MAX_ROUTE_LENGTH) {
          return null;
        }
        return canonical;
      }
    }
    return null;
  }

  return normalizeAutoSegments(cleaned);
}
