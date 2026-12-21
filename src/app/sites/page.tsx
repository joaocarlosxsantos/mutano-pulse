import { headers } from "next/headers";
import { PulseHeader } from "@/components/pulse/pulse-header";
import { SitesManager } from "@/components/sites/sites-manager";
import { Section } from "@/components/ui/card";
import type { SiteAdminView } from "@/lib/site-snippets";
import { resolvePulseOrigin } from "@/lib/pulse-origin";
import { requireAdminSession } from "@/server/admin/auth";
import { listSitesForAdmin } from "@/server/sites/service";

export const dynamic = "force-dynamic";

export default async function SitesPage() {
  const session = await requireAdminSession();
  const headerStore = await headers();
  const pulseOrigin = resolvePulseOrigin(headerStore);

  let initialSites: SiteAdminView[] = [];
  let dbUnavailable = false;

  try {
    initialSites = await listSitesForAdmin();
  } catch (err) {
    dbUnavailable = true;
    console.error(
      "[sites-page] listSitesForAdmin failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
  }

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text)]">
      <PulseHeader username={session.username} showMonitoringBar={false} />

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        <Section>
          <SitesManager
            initialSites={initialSites}
            pulseOrigin={pulseOrigin}
            dbUnavailable={dbUnavailable}
          />
        </Section>
      </main>
    </div>
  );
}
