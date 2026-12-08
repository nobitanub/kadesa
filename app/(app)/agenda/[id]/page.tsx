import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { getAppContext } from "@/lib/app/context";
import { getEventDetail } from "@/modules/candidate/event-actions";
import { listMembers } from "@/modules/workspace/actions";
import { listPrograms } from "@/modules/candidate/program-actions";
import { EntitlementBanner } from "@/components/billing/entitlement-banner";
import { EventForm } from "@/components/agenda/event-form";
import { EventDetailActions } from "@/components/agenda/event-detail-actions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EVENT_STATUS_LABELS } from "@/modules/candidate/types";
import { formatTanggal, formatJam } from "@/lib/utils";
import { hasCapability } from "@/lib/permissions/roles";

/** S11 — Detail agenda: waktu, lokasi, PIC, peserta, catatan, hasil. */
export default async function EventDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const { id } = await params;
  const result = await getEventDetail(ctx.workspaceId, id);
  if (!result.ok) notFound();
  const membersResult = await listMembers(ctx.workspaceId).catch(() => null);
  const members = membersResult && membersResult.ok ? membersResult.data : [];
  const programsResult = await listPrograms(ctx.workspaceId, { limit: 50 }).catch(() => null);
  const programs = programsResult && programsResult.ok ? programsResult.data.map((p) => ({ id: p.id, title: p.title })) : [];
  const canWrite = hasCapability(ctx.role, "manageEvents") && ctx.hasEntitlement;
  const e = result.data;
  const ownerName = members.find((m) => m.userId === e.owner_user_id)?.displayName;
  const participantNames = e.participants.map((pid) => members.find((m) => m.userId === pid)?.displayName ?? pid);
  const programTitle = programs.find((p) => p.id === e.program_id)?.title;

  return (
    <div className="space-y-5">
      <header>
        <p className="text-sm text-ink-muted">
          <Link href="/agenda" className="text-action underline-offset-4 hover:underline">← Semua agenda</Link>
        </p>
        <h1 className="mt-1 text-2xl font-bold text-navy">{e.title}</h1>
        <p className="text-sm text-ink-muted">
          <Badge>{EVENT_STATUS_LABELS[e.status as keyof typeof EVENT_STATUS_LABELS] ?? e.status}</Badge>
        </p>
      </header>
      <EntitlementBanner hasEntitlement={ctx.hasEntitlement} expiresAt={ctx.entitlementExpiresAt} />
      <Card>
        <CardContent className="space-y-2 p-5 text-sm">
          <p><span className="text-ink-muted">Waktu: </span>{formatTanggal(e.starts_at)} · {formatJam(e.starts_at)}–{formatJam(e.ends_at)}</p>
          <p><span className="text-ink-muted">Lokasi: </span>{e.location_text ?? "—"}</p>
          <p><span className="text-ink-muted">PIC: </span>{ownerName ?? "Belum ditentukan"}</p>
          <p><span className="text-ink-muted">Peserta: </span>{participantNames.length > 0 ? participantNames.join(", ") : "—"}</p>
          <p><span className="text-ink-muted">Program: </span>{programTitle ?? "—"}</p>
          {e.description ? <p><span className="text-ink-muted">Catatan: </span>{e.description}</p> : null}
          {e.outcome_notes ? <p><span className="text-ink-muted">Hasil: </span>{e.outcome_notes}</p> : null}
        </CardContent>
      </Card>
      {canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle>Ubah agenda</CardTitle>
          </CardHeader>
          <CardContent>
            <EventForm
              workspaceId={ctx.workspaceId}
              event={{
                id: e.id,
                title: e.title,
                description: e.description,
                location_text: e.location_text,
                starts_at: e.starts_at,
                ends_at: e.ends_at,
                owner_user_id: e.owner_user_id,
                program_id: e.program_id,
                participants: e.participants,
              }}
              members={members}
              programs={programs}
              canWrite={canWrite}
            />
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>Hasil &amp; status</CardTitle>
        </CardHeader>
        <CardContent>
          <EventDetailActions
            workspaceId={ctx.workspaceId}
            eventId={e.id}
            status={e.status}
            members={members}
            canWrite={canWrite}
          />
        </CardContent>
      </Card>
    </div>
  );
}
