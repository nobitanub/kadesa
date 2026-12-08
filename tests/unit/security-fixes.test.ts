import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { escapeCsvField, escapeIlikePattern } from "@/lib/utils";
import {
  isPaymentProofStoragePath,
  sha256HexBytes,
} from "@/lib/storage/verify";
import { reminderKindForDaysLeft } from "@/modules/billing/manual";
import { validateConflictPatch } from "@/lib/validations/sync";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(`${ROOT}/${rel}`, "utf8");
const UUID = "11111111-1111-4111-8111-111111111111";
const UUID2 = "22222222-2222-4222-8222-222222222222";

describe("S-13 — netralisasi formula CSV", () => {
  it("field diawali = + - @ diawali petik satu", () => {
    expect(escapeCsvField("=2+5+cmd|' /C calc'!A0")).toBe(
      "'=2+5+cmd|' /C calc'!A0",
    );
    expect(escapeCsvField("+123")).toBe("'+123");
    expect(escapeCsvField("-5")).toBe("'-5");
    expect(escapeCsvField("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(escapeCsvField("  =formula")).toBe("'  =formula");
  });

  it("field normal tidak berubah; koma/quote tetap RFC 4180", () => {
    expect(escapeCsvField("Tugas biasa")).toBe("Tugas biasa");
    expect(escapeCsvField('a,"b"')).toBe('"a,""b"""');
    expect(escapeCsvField(null)).toBe("");
  });
});

describe("S-13 — escape pola ilike", () => {
  it("%, _ dan \\ di-escape supaya tidak jadi wildcard", () => {
    expect(escapeIlikePattern("100%_x\\y")).toBe("100\\%\\_x\\\\y");
    expect(escapeIlikePattern("tugas")).toBe("tugas");
  });
});

describe("S-14 — hash file dihitung server-side", () => {
  it("sha256('abc') sesuai vektor yang dikenal", () => {
    expect(sha256HexBytes(new TextEncoder().encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("S-07 — validasi path bukti bayar", () => {
  const ws = UUID;
  const sub = UUID2;
  const pay = "33333333-3333-4333-8333-333333333333";
  it("path kanonik diterima", () => {
    expect(
      isPaymentProofStoragePath(ws, sub, pay, `${ws}/${sub}/${pay}/bukti.png`),
    ).toBe(true);
  });
  it("path lintas workspace/langganan/pembayaran ditolak", () => {
    expect(
      isPaymentProofStoragePath(ws, sub, pay, `${UUID2}/${sub}/${pay}/bukti.png`),
    ).toBe(false);
    expect(
      isPaymentProofStoragePath(ws, sub, pay, `${ws}/${UUID}/${pay}/bukti.png`),
    ).toBe(false);
    expect(
      isPaymentProofStoragePath(ws, sub, pay, `${ws}/${sub}/${UUID}/bukti.png`),
    ).toBe(false);
  });
  it("traversal dan segmen tambahan ditolak", () => {
    expect(
      isPaymentProofStoragePath(ws, sub, pay, `${ws}/${sub}/${pay}/../x.png`),
    ).toBe(false);
    expect(
      isPaymentProofStoragePath(ws, sub, pay, `${ws}/${sub}/${pay}/a/b.png`),
    ).toBe(false);
    expect(isPaymentProofStoragePath(ws, sub, pay, "")).toBe(false);
  });
});

describe("S-01 — jendela pengingat kedaluwarsa", () => {
  it("30/14/7 hari, di luar jendela atau lewat -> null", () => {
    expect(reminderKindForDaysLeft(31)).toBeNull();
    expect(reminderKindForDaysLeft(30)).toBe(30);
    expect(reminderKindForDaysLeft(15)).toBe(30);
    expect(reminderKindForDaysLeft(14)).toBe(14);
    expect(reminderKindForDaysLeft(8)).toBe(14);
    expect(reminderKindForDaysLeft(7)).toBe(7);
    expect(reminderKindForDaysLeft(1)).toBe(7);
    expect(reminderKindForDaysLeft(0)).toBeNull();
    expect(reminderKindForDaysLeft(-3)).toBeNull();
  });
});

describe("S-04 — validasi Zod merged_payload konflik", () => {
  it("patch tugas valid lolos, field status/assignee dibuang", () => {
    const patch = validateConflictPatch(
      "task",
      { title: "Judul baru", priority: "high", status: "done", assignee_user_id: UUID },
      UUID,
    );
    expect(patch).toEqual({ title: "Judul baru", priority: "high" });
  });

  it("judul terlalu pendek / enum liar -> null", () => {
    expect(validateConflictPatch("task", { title: "ab" }, UUID)).toBeNull();
    expect(
      validateConflictPatch("task", { priority: "super" }, UUID),
    ).toBeNull();
    expect(validateConflictPatch("task", { due_at: "bukan-tanggal" }, UUID)).toBeNull();
  });

  it("entitas tak dikenal -> null", () => {
    expect(validateConflictPatch("document_meta", { title: "x" }, UUID)).toBeNull();
  });
});

describe("S-01/S-10 — regresi sumber (job tidak baca tabel hantu; revoke tanpa target)", () => {
  it("billing-lifecycle tidak lagi menyebut subscription_contracts", () => {
    const src = read("app/api/jobs/billing-lifecycle/route.ts");
    expect(src).not.toContain('from("subscription_contracts")');
    expect(src).toContain('from("subscriptions")');
    expect(src).toContain("JOB_FAILED");
  });

  it("revokeAllSessions tanpa parameter target", () => {
    const src = read("lib/auth/actions.ts");
    expect(src).toMatch(/export async function revokeAllSessions\(\): Promise</);
    expect(src).not.toContain("targetUserId");
  });

  it("retention purge rate_limit_counters memakai kolom key", () => {
    const src = read("app/api/jobs/retention/route.ts");
    expect(src).toContain('"key"');
  });

  it("0009 berisi objek amendemen keamanan", () => {
    const sql = read("supabase/migrations/0009_gate3.sql");
    expect(sql).toContain("platform_audit_logs");
    expect(sql).toContain("transfer_workspace_ownership");
    expect(sql).toContain("guard_publish_transition");
    expect(sql).toContain("proof_upload_requested_at");
    expect(sql).toContain("kadesa_documents_select");
  });
});
