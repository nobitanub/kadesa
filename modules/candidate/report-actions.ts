"use server";

import { requireMembership } from "@/lib/auth/context";
import {
  fail,
  failFromThrown,
  ok,
  ERROR_MESSAGES,
  type ActionResult,
} from "@/lib/action-result";
import { z } from "zod";
import { escapeCsvField, escapeIlikePattern } from "@/lib/utils";
import { writeAuditLog } from "@/lib/audit/write";
import { todayJakartaDate } from "@/lib/domain/state-machines";
import { programProgress } from "./types";
import {
  REPORT_DEFAULT_RANGE_DAYS,
  exportOperationalReportSchema,
  searchWorkspaceSchema,
  type ExportOperationalReportInput,
} from "./report-constants";

/**
 * Laporan + pencarian (S16, topbar) — §5.10 arsitektur.
 * exportOperationalReport: CSV per bagian + ringkasan .txt; BOM + CRLF +
 * RFC 4180; audit setiap export. Member TIDAK BOLEH export; Coordinator
 * hanya scope 'own'. Preset default 30 hari (G3-R15).
 * getDashboard: komposisi baca S04 (KPI + perhatian + agenda berikutnya +
 * tugas prioritas + progres program + aktivitas terbaru dari riwayat
 * domain — BUKAN audit_logs, G3-R26).
 */

// S-13: escape CSV via lib/utils (RFC 4180 + netralisasi formula `= + - @`).
const csvEscape = escapeCsvField;

/** S-05: agenda terlihat Member bila ia pemilik atau peserta. */
function isEventVisibleToMember(
  role: string,
  userId: string,
  row: { owner_user_id?: string | null; participants?: unknown },
): boolean {
  if (role !== "member") return true;
  if (row.owner_user_id === userId) return true;
  const parts = Array.isArray(row.participants) ? row.participants : [];
  return parts.includes(userId);
}

/** S-05: dokumen terlihat bila team, atau private milik sendiri (Member). */
function isDocumentVisibleToMember(
  role: string,
  userId: string,
  row: { visibility: string; uploaded_by?: string | null },
): boolean {
  if (role !== "member") return true;
  return row.visibility === "team" || row.uploaded_by === userId;
}

function cell(value: unknown): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number") return value;
  return String(value);
}

function toCsv(headers: string[], rows: (string | number | null)[][]): string {
  const lines = [
    headers.map((h) => csvEscape(h)).join(","),
    ...rows.map((row) => row.map((c) => csvEscape(c)).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export async function getOperationalSummary(
  workspaceId: string,
  rangeDays: number = REPORT_DEFAULT_RANGE_DAYS,
): Promise<
  ActionResult<{
    tasksTotal: number;
    tasksDone: number;
    tasksOverdue: number;
    eventsTotal: number;
    programsActive: number;
    documentsTotal: number;
    documentsByCategory: Record<string, number>;
    summaryText: string;
  }>
> {
  try {
    const ctx = await requireMembership(workspaceId);
    const from = new Date(Date.now() - rangeDays * 24 * 60 * 60 * 1000).toISOString();
    // S-05: Member hanya melihat agregat dalam scopenya (tugas miliknya,
    // agenda milik/peserta, dokumen team/miliknya). Hitungan program tetap
    // tingkat workspace (angka agregat, bukan data personal) — dicatat di
    // laporan perbaikan sebagai sisa yang diterima.
    let tasksQuery = ctx.supabase.from("tasks").select("status, due_at, assignee_user_id, created_by").eq("workspace_id", workspaceId).gte("created_at", from);
    if (ctx.role === "member") {
      tasksQuery = tasksQuery.or(`assignee_user_id.eq.${ctx.user.id},created_by.eq.${ctx.user.id}`);
    }
    const [tasks, events, programs, documents] = await Promise.all([
      tasksQuery,
      ctx.supabase.from("events").select("id, owner_user_id, participants").eq("workspace_id", workspaceId).gte("starts_at", from),
      ctx.supabase.from("programs").select("status").eq("workspace_id", workspaceId),
      ctx.supabase.from("documents").select("category, visibility, uploaded_by").eq("workspace_id", workspaceId).gte("created_at", from),
    ]);
    const taskRows = (tasks.data ?? []) as { status: string; due_at: string | null }[];
    const eventRows = ((events.data ?? []) as { id: string; owner_user_id: string | null; participants: unknown }[])
      .filter((e) => isEventVisibleToMember(ctx.role, ctx.user.id, e));
    const docRowsAll = (documents.data ?? []) as { category: string; visibility: string; uploaded_by: string | null }[];
    const docRows = docRowsAll.filter((d) => isDocumentVisibleToMember(ctx.role, ctx.user.id, d));
    const today = todayJakartaDate();
    const tasksDone = taskRows.filter((t) => t.status === "done").length;
    const tasksOverdue = taskRows.filter(
      (t) =>
        ["todo", "in_progress", "blocked"].includes(t.status) &&
        t.due_at !== null &&
        (t.due_at as string).slice(0, 10) < today,
    ).length;
    const documentsByCategory: Record<string, number> = {};
    for (const d of docRows) {
      documentsByCategory[d.category] = (documentsByCategory[d.category] ?? 0) + 1;
    }
    const programsActive = ((programs.data ?? []) as { status: string }[]).filter(
      (p) => p.status === "active",
    ).length;
    const summaryText =
      `Dalam ${rangeDays} hari terakhir: ${taskRows.length} tugas (${tasksDone} selesai, ${tasksOverdue} terlambat), ` +
      `${eventRows.length} agenda, ${programsActive} program berjalan, ` +
      `${docRows.length} dokumen.`;
    return ok({
      tasksTotal: taskRows.length,
      tasksDone,
      tasksOverdue,
      eventsTotal: eventRows.length,
      programsActive,
      documentsTotal: docRows.length,
      documentsByCategory,
      summaryText,
    });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function exportOperationalReport(
  workspaceId: string,
  input: ExportOperationalReportInput,
): Promise<
  ActionResult<{ fileName: string; csv: string; summaryTxt: string; rowCount: number }>
> {
  const parsed = exportOperationalReportSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireMembership(workspaceId);
    // Member TIDAK BOLEH export; Coordinator hanya scope 'own'.
    if (ctx.role === "member") throw new Error("FORBIDDEN");
    if (ctx.role === "coordinator" && parsed.data.scope !== "own") {
      throw new Error("FORBIDDEN");
    }
    const { from, to } = parsed.data.range;
    const sections = parsed.data.sections;
    const chunks: string[] = [];
    let rowCount = 0;
    if (sections.includes("tasks")) {
      let query = ctx.supabase
        .from("tasks")
        .select("title, status, priority, due_at, assignee_user_id")
        .eq("workspace_id", workspaceId)
        .gte("created_at", `${from}T00:00:00+07:00`)
        .lte("created_at", `${to}T23:59:59+07:00`);
      if (parsed.data.scope === "own") query = query.eq("assignee_user_id", ctx.user.id);
      const { data } = await query;
      const rows = (data ?? []) as Record<string, unknown>[];
      rowCount += rows.length;
      chunks.push(
        `# Bagian: tugas\n` +
          toCsv(
            ["judul", "status", "prioritas", "tenggat", "penanggung_jawab"],
            rows.map((r) => [cell(r.title), cell(r.status), cell(r.priority), cell(r.due_at), cell(r.assignee_user_id)]),
          ),
      );
    }
    if (sections.includes("events")) {
      const { data } = await ctx.supabase
        .from("events")
        .select("title, status, starts_at, ends_at, location_text, owner_user_id, participants")
        .eq("workspace_id", workspaceId)
        .gte("starts_at", `${from}T00:00:00+07:00`)
        .lte("starts_at", `${to}T23:59:59+07:00`);
      // S-05: scope 'own' (Coordinator) juga memfilter agenda — sebelumnya
      // hanya bagian tugas yang difilter.
      const rows = ((data ?? []) as Record<string, unknown>[])
        .filter((r) =>
          parsed.data.scope !== "own" ||
          isEventVisibleToMember("member", ctx.user.id, {
            owner_user_id: r.owner_user_id as string | null,
            participants: r.participants,
          }),
        );
      rowCount += rows.length;
      chunks.push(
        `# Bagian: agenda\n` +
          toCsv(
            ["judul", "status", "mulai", "selesai", "lokasi"],
            rows.map((r) => [cell(r.title), cell(r.status), cell(r.starts_at), cell(r.ends_at), cell(r.location_text)]),
          ),
      );
    }
    if (sections.includes("programs")) {
      const { data } = await ctx.supabase
        .from("programs")
        .select("title, category, status, start_date, end_date, owner_user_id")
        .eq("workspace_id", workspaceId)
        .gte("created_at", `${from}T00:00:00+07:00`)
        .lte("created_at", `${to}T23:59:59+07:00`);
      // S-05: scope 'own' = program yang dipimpin pengguna itu sendiri.
      const rows = ((data ?? []) as Record<string, unknown>[])
        .filter((r) => parsed.data.scope !== "own" || r.owner_user_id === ctx.user.id);
      rowCount += rows.length;
      chunks.push(
        `# Bagian: program\n` +
          toCsv(
            ["judul", "kategori", "status", "mulai", "selesai"],
            rows.map((r) => [cell(r.title), cell(r.category), cell(r.status), cell(r.start_date), cell(r.end_date)]),
          ),
      );
    }
    if (sections.includes("documents")) {
      const { data } = await ctx.supabase
        .from("documents")
        .select("title, category, visibility, created_at, uploaded_by")
        .eq("workspace_id", workspaceId)
        .gte("created_at", `${from}T00:00:00+07:00`)
        .lte("created_at", `${to}T23:59:59+07:00`);
      // S-05: scope 'own' = dokumen team + private milik sendiri.
      const rows = ((data ?? []) as Record<string, unknown>[])
        .filter(
          (r) =>
            parsed.data.scope !== "own" ||
            (r.visibility as string) === "team" ||
            (r.uploaded_by as string | null) === ctx.user.id,
        );
      rowCount += rows.length;
      chunks.push(
        `# Bagian: dokumen\n` +
          toCsv(
            ["judul", "kategori", "visibilitas", "dibuat"],
            rows.map((r) => [cell(r.title), cell(r.category), cell(r.visibility), cell(r.created_at)]),
          ),
      );
    }
    const stamp = `${from}_sd_${to}`;
    const fileName = `laporan-kadesa-${stamp}.csv`;
    const csv = chunks.join("\n");
    const summaryTxt =
      `Laporan operasional Kadesa — workspace ${workspaceId}\n` +
      `Rentang: ${from} s.d. ${to} | Bagian: ${sections.join(", ")} | Baris: ${rowCount}\n` +
      `Sumber data: database produksi Kadesa (bukan data contoh).\n`;
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "report_exported",
      entityType: "report",
      metadata: {
        scope: parsed.data.scope,
        from,
        to,
        sections: sections.join(","),
        row_count: rowCount,
      },
    });
    return ok({ fileName, csv, summaryTxt, rowCount });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function searchWorkspace(
  workspaceId: string,
  input: z.infer<typeof searchWorkspaceSchema>,
): Promise<
  ActionResult<{
    tasks: { id: string; title: string }[];
    events: { id: string; title: string }[];
    documents: { id: string; title: string }[];
  }>
> {
  const parsed = searchWorkspaceSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireMembership(workspaceId);
    // S-13: escape wildcard `%`/`_`/`\` dari input sebelum ilike.
    const pattern = `%${escapeIlikePattern(parsed.data.q)}%`;
    const [tasks, events, documents] = await Promise.all([
      ctx.supabase.from("tasks").select("id, title, assignee_user_id").eq("workspace_id", workspaceId).ilike("title", pattern).limit(5),
      ctx.supabase.from("events").select("id, title, owner_user_id, participants").eq("workspace_id", workspaceId).ilike("title", pattern).limit(5),
      ctx.supabase.from("documents").select("id, title, visibility, uploaded_by").eq("workspace_id", workspaceId).neq("visibility", "public").ilike("title", pattern).limit(5),
    ]);
    let taskRows = (tasks.data ?? []) as { id: string; title: string; assignee_user_id: string | null }[];
    if (ctx.role === "member") {
      taskRows = taskRows.filter((t) => t.assignee_user_id === ctx.user.id);
    }
    const docRows = (documents.data ?? []) as { id: string; title: string; visibility: string; uploaded_by: string | null }[];
    const visibleDocs = docRows.filter(
      (d) =>
        d.visibility === "team" ||
        d.uploaded_by === ctx.user.id ||
        ["owner", "admin"].includes(ctx.role),
    );
    // S-05: agenda di-scoping seperti tugas — sebelumnya Member bisa
    // mencari judul agenda yang ia tidak ikuti.
    const eventRows = ((events.data ?? []) as { id: string; title: string; owner_user_id: string | null; participants: unknown }[])
      .filter((e) => isEventVisibleToMember(ctx.role, ctx.user.id, e));
    return ok({
      tasks: taskRows.map((t) => ({ id: t.id, title: t.title })),
      events: eventRows.map((e) => ({ id: e.id, title: e.title })),
      documents: visibleDocs.map((d) => ({ id: d.id, title: d.title })),
    });
  } catch (error) {
    return failFromThrown(error);
  }
}


/**
 * S-05: dashboard Member — SEMUA bagian di-scoping ke tugas/agenda miliknya.
 * Versi non-Member di bawah tetap menghitung seluruh workspace.
 */
async function buildMemberDashboard(
  ctx: Awaited<ReturnType<typeof requireMembership>>,
  workspaceId: string,
) {
  const today = todayJakartaDate();
  const uid = ctx.user.id;
  const [taskRes, eventRes, programRes, docRes, memberCount] = await Promise.all([
    ctx.supabase
      .from("tasks")
      .select("id, title, status, priority, due_at, assignee_user_id, created_by, program_id")
      .eq("workspace_id", workspaceId)
      .or(`assignee_user_id.eq.${uid},created_by.eq.${uid}`)
      .limit(500),
    ctx.supabase
      .from("events")
      .select("id, title, starts_at, status, owner_user_id, participants")
      .eq("workspace_id", workspaceId)
      .limit(500),
    ctx.supabase.from("programs").select("id, title, status, owner_user_id").eq("workspace_id", workspaceId).neq("status", "archived").order("created_at", { ascending: false }).limit(4),
    ctx.supabase.from("documents").select("category, visibility, uploaded_by").eq("workspace_id", workspaceId),
    ctx.supabase.from("memberships").select("user_id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("status", "active"),
  ]);
  type TaskRow = { id: string; title: string; status: string; priority: string; due_at: string | null; assignee_user_id: string | null; created_by: string | null; program_id: string | null };
  const tasks = (taskRes.data ?? []) as TaskRow[];
  type EventRow = { id: string; title: string; starts_at: string; status: string; owner_user_id: string | null; participants: unknown };
  const events = ((eventRes.data ?? []) as EventRow[]).filter((e) => isEventVisibleToMember("member", uid, e));
  const activeTasks = tasks.filter((t) => ["todo", "in_progress", "blocked"].includes(t.status));
  const isToday = (iso: string) => iso.slice(0, 10) === today;
  const summary = {
    agendaHariIni: events.filter((e) => isToday(e.starts_at) && e.status !== "cancelled").length,
    tugasAktif: activeTasks.length,
    tugasTerlambat: activeTasks.filter((t) => t.due_at !== null && t.due_at.slice(0, 10) < today).length,
    programBerjalan: ((programRes.data ?? []) as { status: string }[]).filter((pr) => pr.status === "active").length,
    tasksDone: tasks.filter((t) => t.status === "done").length,
    tasksTotal: tasks.length,
    documentsTotal: ((docRes.data ?? []) as { visibility: string; uploaded_by: string | null }[]).filter((d) => isDocumentVisibleToMember("member", uid, d)).length,
  };
  const taskIds = tasks.map((t) => t.id);
  const { data: historyRows } =
    taskIds.length > 0
      ? await ctx.supabase.from("task_status_history").select("id, task_id, to_status, changed_at").eq("workspace_id", workspaceId).in("task_id", taskIds).order("changed_at", { ascending: false }).limit(6)
      : { data: [] as { id: string; task_id: string; to_status: string; changed_at: string }[] | null };
  const history = (historyRows ?? []) as { id: string; task_id: string; to_status: string; changed_at: string }[];
  const byProgram = new Map<string, { total: number; done: number }>();
  for (const t of tasks) {
    if (!t.program_id || t.status === "cancelled") continue;
    const e = byProgram.get(t.program_id) ?? { total: 0, done: 0 };
    e.total += 1;
    if (t.status === "done") e.done += 1;
    byProgram.set(t.program_id, e);
  }
  const programs = ((programRes.data ?? []) as { id: string; title: string; owner_user_id: string | null }[])
    .filter((pr) => pr.owner_user_id === uid || byProgram.has(pr.id))
    .map((pr) => {
      const c = byProgram.get(pr.id) ?? { total: 0, done: 0 };
      return { id: pr.id, title: pr.title, progress: programProgress(c.done, c.total), taskCount: c.total, taskDoneCount: c.done };
    });
  const documentsByCategory: Record<string, number> = {};
  for (const d of (docRes.data ?? []) as { category: string; visibility: string; uploaded_by: string | null }[]) {
    if (!isDocumentVisibleToMember("member", uid, d)) continue;
    documentsByCategory[d.category] = (documentsByCategory[d.category] ?? 0) + 1;
  }
  const priorityRank: Record<string, number> = { urgent: 4, high: 3, normal: 2, low: 1 };
  const priorityTasks = [...activeTasks]
    .sort((a, b) => (priorityRank[b.priority] ?? 0) - (priorityRank[a.priority] ?? 0))
    .slice(0, 5)
    .map((t) => ({ id: t.id, title: t.title, priority: t.priority, dueAt: t.due_at }));
  const trend7: { date: string; count: number }[] = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
    const key = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
    trend7.push({ date: key, count: 0 });
  }
  for (const r of history) {
    const key = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(r.changed_at));
    const slot = trend7.find((t) => t.date === key);
    if (slot) slot.count += 1;
  }
  return {
    summary,
    attention: {
      overdueTasks: summary.tugasTerlambat,
      eventsWithoutOwnerToday: events.filter((e) => isToday(e.starts_at) && e.owner_user_id === null && e.status !== "cancelled").length,
      tasksWithoutAssignee: activeTasks.filter((t) => t.assignee_user_id === null).length,
    },
    nextEvents: events
      .filter((e) => new Date(e.starts_at).getTime() >= Date.now() && e.status !== "cancelled")
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
      .slice(0, 3)
      .map((e) => ({ id: e.id, title: e.title, startsAt: e.starts_at })),
    priorityTasks,
    recentActivity: history.map((a) => ({ id: a.id, taskId: a.task_id, toStatus: a.to_status, changedAt: a.changed_at })),
    programs,
    documentsByCategory,
    teamCount: memberCount.count ?? 0,
    trend7,
  };
}

/**
 * Dashboard S04 (komposisi baca): KPI dari getDashboardSummary +
 * perhatian + agenda berikutnya + tugas prioritas + progres program +
 * aktivitas terbaru dari task_status_history (G3-R26 — bukan audit_logs).
 */
export async function getDashboard(
  workspaceId: string,
): Promise<
  ActionResult<{
    summary: { agendaHariIni: number; tugasAktif: number; tugasTerlambat: number; programBerjalan: number; tasksDone: number; tasksTotal: number; documentsTotal: number };
    attention: { overdueTasks: number; eventsWithoutOwnerToday: number; tasksWithoutAssignee: number };
    nextEvents: { id: string; title: string; startsAt: string }[];
    priorityTasks: { id: string; title: string; priority: string; dueAt: string | null }[];
    recentActivity: { id: string; taskId: string; toStatus: string; changedAt: string }[];
    programs: { id: string; title: string; progress: number; taskCount: number; taskDoneCount: number }[];
    documentsByCategory: Record<string, number>;
    teamCount: number;
    trend7: { date: string; count: number }[];
  }>
> {
  try {
    const ctx = await requireMembership(workspaceId);
    // S-05: Member mendapat dashboard yang di-scoping (tugas/agenda miliknya).
    if (ctx.role === "member") {
      return ok(await buildMemberDashboard(ctx, workspaceId));
    }
    const today = todayJakartaDate();
    // KPI dihitung di sini (bukan impor dari modules/workspace — ADR 0002 R2).
    const [agendaHariIni, tugasAktif, tugasTerlambat, programBerjalan, tasksDone, tasksTotal, documentsTotal] = await Promise.all([
      ctx.supabase.from("events").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).gte("starts_at", `${today}T00:00:00+07:00`).lt("starts_at", `${today}T23:59:59+07:00`).neq("status", "cancelled"),
      ctx.supabase.from("tasks").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).in("status", ["todo", "in_progress", "blocked"]),
      ctx.supabase.from("tasks").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).lt("due_at", `${today}T00:00:00+07:00`).in("status", ["todo", "in_progress", "blocked"]),
      ctx.supabase.from("programs").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("status", "active"),
      ctx.supabase.from("tasks").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("status", "done"),
      ctx.supabase.from("tasks").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId),
      ctx.supabase.from("documents").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId),
    ]);
    const summary = {
      agendaHariIni: agendaHariIni.count ?? 0,
      tugasAktif: tugasAktif.count ?? 0,
      tugasTerlambat: tugasTerlambat.count ?? 0,
      programBerjalan: programBerjalan.count ?? 0,
      tasksDone: tasksDone.count ?? 0,
      tasksTotal: tasksTotal.count ?? 0,
      documentsTotal: documentsTotal.count ?? 0,
    };
    const [overdue, noOwner, noAssignee, nextEvents, priorityTasks, activity, programRows, docRows, memberCount, trendRows] = await Promise.all([
      ctx.supabase.from("tasks").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).lt("due_at", `${today}T00:00:00+07:00`).in("status", ["todo", "in_progress", "blocked"]),
      ctx.supabase.from("events").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).is("owner_user_id", null).gte("starts_at", `${today}T00:00:00+07:00`).lt("starts_at", `${today}T23:59:59+07:00`).neq("status", "cancelled"),
      ctx.supabase.from("tasks").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).is("assignee_user_id", null).in("status", ["todo", "in_progress", "blocked"]),
      ctx.supabase.from("events").select("id, title, starts_at").eq("workspace_id", workspaceId).gte("starts_at", new Date().toISOString()).neq("status", "cancelled").order("starts_at", { ascending: true }).limit(3),
      ctx.supabase.from("tasks").select("id, title, priority, due_at").eq("workspace_id", workspaceId).in("status", ["todo", "in_progress", "blocked"]).order("priority", { ascending: false }).limit(5),
      ctx.supabase.from("task_status_history").select("id, task_id, to_status, changed_at").eq("workspace_id", workspaceId).order("changed_at", { ascending: false }).limit(6),
      ctx.supabase.from("programs").select("id, title").eq("workspace_id", workspaceId).neq("status", "archived").order("created_at", { ascending: false }).limit(4),
      ctx.supabase.from("documents").select("category").eq("workspace_id", workspaceId),
      ctx.supabase.from("memberships").select("user_id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("status", "active"),
      ctx.supabase.from("task_status_history").select("changed_at").eq("workspace_id", workspaceId).gte("changed_at", new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()).limit(500),
    ]);
    // Progres program (selesai ÷ bukan-dibatalkan) + donut dokumen + tren 7 hari.
    const programIds = ((programRows.data ?? []) as { id: string }[]).map((p) => p.id);
    const { data: programTasks } =
      programIds.length > 0
        ? await ctx.supabase.from("tasks").select("program_id, status").eq("workspace_id", workspaceId).in("program_id", programIds)
        : { data: [] as { program_id: string; status: string }[] | null };
    const byProgram = new Map<string, { total: number; done: number }>();
    for (const t of (programTasks ?? []) as { program_id: string; status: string }[]) {
      const e = byProgram.get(t.program_id) ?? { total: 0, done: 0 };
      if (t.status !== "cancelled") {
        e.total += 1;
        if (t.status === "done") e.done += 1;
      }
      byProgram.set(t.program_id, e);
    }
    const programs = ((programRows.data ?? []) as { id: string; title: string }[]).map((p) => {
      const c = byProgram.get(p.id) ?? { total: 0, done: 0 };
      return { id: p.id, title: p.title, progress: programProgress(c.done, c.total), taskCount: c.total, taskDoneCount: c.done };
    });
    const documentsByCategory: Record<string, number> = {};
    for (const d of (docRows.data ?? []) as { category: string }[]) {
      documentsByCategory[d.category] = (documentsByCategory[d.category] ?? 0) + 1;
    }
    const trend7: { date: string; count: number }[] = [];
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
      const key = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
      trend7.push({ date: key, count: 0 });
    }
    for (const r of (trendRows.data ?? []) as { changed_at: string }[]) {
      const key = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(r.changed_at));
      const slot = trend7.find((t) => t.date === key);
      if (slot) slot.count += 1;
    }
    return ok({
      summary,
      attention: {
        overdueTasks: overdue.count ?? 0,
        eventsWithoutOwnerToday: noOwner.count ?? 0,
        tasksWithoutAssignee: noAssignee.count ?? 0,
      },
      nextEvents: ((nextEvents.data ?? []) as { id: string; title: string; starts_at: string }[]).map((e) => ({
        id: e.id,
        title: e.title,
        startsAt: e.starts_at,
      })),
      priorityTasks: ((priorityTasks.data ?? []) as { id: string; title: string; priority: string; due_at: string | null }[]).map((t) => ({
        id: t.id,
        title: t.title,
        priority: t.priority,
        dueAt: t.due_at,
      })),
      recentActivity: ((activity.data ?? []) as { id: string; task_id: string; to_status: string; changed_at: string }[]).map((a) => ({
        id: a.id,
        taskId: a.task_id,
        toStatus: a.to_status,
        changedAt: a.changed_at,
      })),
      programs,
      documentsByCategory,
      teamCount: memberCount.count ?? 0,
      trend7,
    });
  } catch (error) {
    return failFromThrown(error);
  }
}
