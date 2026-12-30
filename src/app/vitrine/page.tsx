import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import { PulseHeader } from "@/components/pulse/pulse-header";
import { Card, CardHeader, Section } from "@/components/ui/card";
import {
  formatVitrineHost,
  VITRINE_PREVIEW_HEIGHT,
  VITRINE_PREVIEW_WIDTH,
  VITRINE_SITES,
} from "@/lib/vitrine-sites";
import { requireAdminSession } from "@/server/admin/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Vitrine — Mutano Pulse",
};

export default async function VitrinePage() {
  const session = await requireAdminSession();

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text)]">
      <PulseHeader username={session.username} showMonitoringBar={false} />

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        <Section aria-labelledby="vitrine-heading">
          <div className="flex min-w-0 flex-wrap items-end justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <h1
                id="vitrine-heading"
                className="text-xl font-semibold tracking-tight text-[var(--text)]"
              >
                Vitrine
              </h1>
              <p className="text-sm text-[var(--text-muted)]">
                Sites publicados na Vercel com pré-visualização e acesso direto.
              </p>
            </div>
            <span className="tnum shrink-0 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 font-mono text-xs font-medium text-[var(--text-muted)]">
              {VITRINE_SITES.length} sites
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {VITRINE_SITES.map((site, index) => (
              <Card
                key={site.id}
                className="flex min-w-0 flex-col gap-4 p-4"
              >
                <a
                  href={site.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Abrir ${site.name} em nova aba`}
                  className="group block overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]"
                >
                  <Image
                    src={site.previewImage}
                    alt={site.previewAlt}
                    width={VITRINE_PREVIEW_WIDTH}
                    height={VITRINE_PREVIEW_HEIGHT}
                    priority={index < 3}
                    sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
                    className="aspect-video w-full object-cover object-top transition-opacity duration-150 ease-out group-hover:opacity-90"
                  />
                </a>

                <div className="flex min-w-0 flex-1 flex-col gap-3">
                  <CardHeader
                    title={site.name}
                    description={formatVitrineHost(site.url)}
                    className="mb-0 [&_p]:truncate [&_p]:font-mono [&_p]:text-xs"
                  />

                  <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                    <span className="truncate font-mono text-xs text-[var(--text-muted)]">
                      {site.id}
                    </span>
                    <a
                      href={site.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-xs font-medium text-[var(--text)] transition-colors duration-150 ease-out hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] md:min-h-9"
                    >
                      <span>Abrir site</span>
                      <ExternalLink
                        className="h-4 w-4"
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                    </a>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </Section>
      </main>
    </div>
  );
}
