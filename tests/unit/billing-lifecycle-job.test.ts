import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/**
 * F-30 — tes regresi EKSEKUSI job billing-lifecycle (bukan hanya grep sumber).
 * Tes S-01 lama (`security-fixes.test.ts`) hanya mengecek sumber tidak
 * menyebut `subscription_contracts`, sehingga langkah 4 yang membaca tabel
 * hantu `governance_installments` lolos. Tes ini mengeksekusi `POST`
 * sungguhan terhadap klien admin palsu berbasis memori:
 * - tabel yang tidak ada di skema → error PGRST205 (seperti PostgREST),
 *   sehingga job yang membaca tabel hantu akan 500 seperti di produksi;
 * - data cicilan di-seed, lalu dibuktikan langkah 4 berjalan (cicilan lewat
 *   due_at + grace 7 hari → `overdue`) dan job berakhir 200.
 */
type Row = Record<string, unknown>;
type Db = Record<string, Row[]>;

/** Tabel yang benar-benar dibuat migrasi 0001–0009 dan dipakai job/sync. */
const KNOWN_TABLES = new Set([
  "subscription_invoices",
  "subscriptions",
  "subscription_events",
  "module_entitlements",
  "subscription_installments",
]);

const { holder, createFakeAdmin } = vi.hoisted(() => {
  const holder: { db: Db | null } = { db: null };

  class FakeQuery {
    private op: "select" | "update" | "insert" | null = null;
    private patch: Row | null = null;
    private insertRow: Row | null = null;
    private filters: Array<(r: Row) => boolean> = [];
    private limitN: number | null = null;

    constructor(
      private db: Db,
      private table: string,
    ) {}

    select(): this {
      this.op = "select";
      return this;
    }

    insert(row: Row): this {
      this.op = "insert";
      this.insertRow = { ...row };
      return this;
    }

    update(patch: Row): this {
      this.op = "update";
      this.patch = patch;
      return this;
    }

    eq(col: string, val: unknown): this {
      this.filters.push((r) => r[col] === val);
      return this;
    }

    lt(col: string, val: string): this {
      this.filters.push((r) => String(r[col]) < val);
      return this;
    }

    gt(col: string, val: string): this {
      this.filters.push((r) => String(r[col]) > val);
      return this;
    }

    limit(n: number): this {
      this.limitN = n;
      return this;
    }

    then(
      onFulfilled?: (v: { data: unknown; error: { message: string } | null }) => unknown,
      onRejected?: (e: unknown) => unknown,
    ): Promise<unknown> {
      let result: { data: unknown; error: { message: string } | null };
      if (!KNOWN_TABLES.has(this.table)) {
        // PostgREST mengembalikan PGRST205 untuk tabel tak ada — persis
        // inilah yang membuat job lama selalu 500 di langkah 4 (F-30).
        result = {
          data: null,
          error: {
            message: `PGRST205: Could not find the table 'public.${this.table}' in the schema cache`,
          },
        };
      } else if (this.op === "insert") {
        const row = { id: `fake-${Math.random()}`, ...(this.insertRow ?? {}) };
        (this.db[this.table] ??= []).push(row);
        result = { data: [row], error: null };
      } else if (this.op === "update") {
        const rows = (this.db[this.table] ?? []).filter((r) =>
          this.filters.every((f) => f(r)),
        );
        for (const r of rows) Object.assign(r, this.patch);
        result = { data: rows, error: null };
      } else {
        let rows = (this.db[this.table] ?? []).filter((r) =>
          this.filters.every((f) => f(r)),
        );
        if (this.limitN !== null) rows = rows.slice(0, this.limitN);
        result = { data: rows, error: null };
      }
      return Promise.resolve(result).then(onFulfilled, onRejected);
    }
  }

  const createFakeAdmin = (db: Db) => ({
    from: (table: string) => new FakeQuery(db, table),
  });

  return { holder, createFakeAdmin };
});

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => createFakeAdmin(holder.db as Db),
}));

const { notifyMock } = vi.hoisted(() => ({
  notifyMock: vi.fn(),
}));

vi.mock("@/lib/notifications/notify", () => ({
  notifyBillingOwner: (...args: unknown[]) => notifyMock(...args),
}));

// Diimpor SETELAH vi.mock di atas supaya mock berlaku.
import { POST } from "@/app/api/jobs/billing-lifecycle/route";

const ROOT = process.cwd();
const CRON = "test-cron-secret";

function daysFromNow(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function hoursFromNow(hours: number): string {
  return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
}

function authedRequest(): Request {
  return {
    headers: new Headers({ authorization: `Bearer ${CRON}` }),
  } as unknown as Request;
}

function seedDb(): Db {
  return {
    subscription_invoices: [
      // Lewat jendela 72 jam → harus di-void (langkah 1).
      {
        id: "inv-void",
        subscription_id: "sub-pending",
        workspace_id: "ws-1",
        status: "pending",
        payment_window_ends_at: hoursFromNow(-1),
      },
      // Masih dalam jendela → tidak disentuh.
      {
        id: "inv-ok",
        subscription_id: "sub-active",
        workspace_id: "ws-1",
        status: "pending",
        payment_window_ends_at: hoursFromNow(10),
      },
    ],
    subscriptions: [
      {
        id: "sub-pending",
        workspace_id: "ws-1",
        status: "pending_payment",
        contract_ends_at: daysFromNow(90),
      },
      // Lewat contract_ends_at → harus expired (langkah 2).
      {
        id: "sub-expired",
        workspace_id: "ws-1",
        status: "active",
        contract_ends_at: daysFromNow(-1),
      },
      // Berakhir 30 hari lagi → pengingat 30 hari (langkah 3).
      {
        id: "sub-remind",
        workspace_id: "ws-1",
        status: "active",
        contract_ends_at: daysFromNow(30),
      },
    ],
    subscription_events: [],
    module_entitlements: [
      { id: "ent-1", subscription_id: "sub-expired", status: "active" },
    ],
    subscription_installments: [
      // Lewat due_at + grace 7 hari → harus overdue (langkah 4, F-30).
      { id: "inst-overdue", status: "pending", due_at: daysFromNow(-10) },
      // Lewat due_at tapi masih dalam grace 7 hari → tetap pending.
      { id: "inst-grace", status: "pending", due_at: daysFromNow(-3) },
      // Belum jatuh tempo → tetap pending.
      { id: "inst-future", status: "pending", due_at: daysFromNow(1) },
      // Sudah lunas, due_at lama → tetap paid.
      { id: "inst-paid", status: "paid", due_at: daysFromNow(-30) },
    ],
  };
}

describe("F-30 — job billing-lifecycle langkah 4 (cicilan)", () => {
  beforeEach(() => {
    process.env.CRON_SECRET = CRON;
    holder.db = seedDb();
    notifyMock.mockClear();
  });

  it("job berakhir 200; cicilan lewat due_at + grace menjadi overdue", async () => {
    const res = await POST(authedRequest());
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      processed: Record<string, number>;
    };
    expect(body.processed).toEqual({
      invoices_voided: 1,
      subscriptions_cancelled: 1,
      contracts_expired: 1,
      reminders_sent: 1,
      installments_overdue: 1,
    });

    const db = holder.db as Db;
    const byId = (rows: Row[], id: string) =>
      rows.find((r) => r.id === id) as Row;
    expect(byId(db.subscription_installments, "inst-overdue").status).toBe(
      "overdue",
    );
    expect(byId(db.subscription_installments, "inst-grace").status).toBe(
      "pending",
    );
    expect(byId(db.subscription_installments, "inst-future").status).toBe(
      "pending",
    );
    expect(byId(db.subscription_installments, "inst-paid").status).toBe(
      "paid",
    );

    // Langkah 1–3 juga bermutasi seperti yang diharapkan.
    expect(byId(db.subscription_invoices, "inv-void").status).toBe("void");
    expect(byId(db.subscription_invoices, "inv-ok").status).toBe("pending");
    expect(byId(db.subscriptions, "sub-pending").status).toBe("cancelled");
    expect(byId(db.subscriptions, "sub-expired").status).toBe("expired");
    expect(byId(db.module_entitlements, "ent-1").status).toBe("expired");

    // F-35: void faktur (langkah 1) memakai nama event/notifikasi sendiri —
    // `payment_window_expired`, bukan `subscription_expired` yang hanya
    // dipakai untuk kontrak yang benar-benar berakhir (langkah 2).
    const eventTypes = (db.subscription_events as Row[]).map(
      (e) => e.event_type,
    );
    expect(eventTypes).toContain("payment_window_expired");
    expect(eventTypes).toContain("contract_expired");
    expect(eventTypes).toContain("reminder_sent");
    expect(eventTypes).not.toContain("subscription_expired");
    const notifiedTypes = notifyMock.mock.calls.map(
      (c) => (c[0] as { type: string }).type,
    );
    expect(notifiedTypes).toEqual([
      "payment_window_expired",
      "subscription_expired",
      "subscription_reminder",
    ]);
  });

  it("job idempotent: jalan kedua 200 dengan semua hitungan 0", async () => {
    const first = await POST(authedRequest());
    expect(first.status).toBe(200);
    const second = await POST(authedRequest());
    expect(second.status).toBe(200);
    const body = (await second.json()) as {
      processed: Record<string, number>;
    };
    expect(body.processed).toEqual({
      invoices_voided: 0,
      subscriptions_cancelled: 0,
      contracts_expired: 0,
      reminders_sent: 0,
      installments_overdue: 0,
    });
  });

  it("tanpa Bearer / Bearer salah -> 401, tanpa mutasi", async () => {
    const noAuth = await POST({ headers: new Headers() } as unknown as Request);
    expect(noAuth.status).toBe(401);
    const wrong = await POST({
      headers: new Headers({ authorization: "Bearer salah" }),
    } as unknown as Request);
    expect(wrong.status).toBe(401);
    expect((holder.db as Db).subscription_installments).toHaveLength(4);
  });

  it("sumber route tidak lagi MEMAKAI tabel hantu governance_installments", () => {
    const src = readFileSync(
      `${ROOT}/app/api/jobs/billing-lifecycle/route.ts`,
      "utf8",
    );
    // Nama tabel lama boleh disebut di komentar penjelas F-30, tetapi tidak
    // boleh lagi dipakai sebagai argumen .from() (itulah yang 500 di live).
    expect(src).not.toContain('from("governance_installments")');
    expect(src).toContain('from("subscription_installments")');
  });
});
