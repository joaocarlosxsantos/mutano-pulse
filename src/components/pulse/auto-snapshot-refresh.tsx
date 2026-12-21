"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type SyncStatus = "syncing" | "error";

export function AutoSnapshotRefresh({ slug }: { slug: string }) {
  const router = useRouter();
  const started = useRef(false);
  const [status, setStatus] = useState<SyncStatus>("syncing");

  useEffect(() => {
    // Ref survives StrictMode's double effect run, so the POST fires once per mount.
    if (started.current) return;
    started.current = true;

    fetch(`/api/sites/${encodeURIComponent(slug)}/refresh`, { method: "POST" })
      .then((res) => {
        if (!res.ok) setStatus("error");
      })
      .catch(() => setStatus("error"))
      .finally(() => router.refresh());
  }, [slug, router]);

  if (status === "error") {
    return (
      <p
        role="status"
        className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--text-muted)]"
      >
        Não foi possível sincronizar as métricas do produto. Tente atualizar
        manualmente.
      </p>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--text-muted)]"
    >
      <RefreshCw className="size-4 animate-spin" strokeWidth={1.5} aria-hidden />
      Sincronizando métricas do produto...
    </div>
  );
}
