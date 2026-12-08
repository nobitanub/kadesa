import { describe, expect, it } from "vitest";
import { loginSchema, requestResetSchema } from "@/lib/validations/auth";
import { createWorkspaceSchema, inviteMemberSchema } from "@/lib/validations/workspace";
import { isOverdue, programProgress } from "@/modules/candidate/types";
import { toWorkspaceSlug } from "@/modules/workspace/slug";
import { hasCapability } from "@/lib/permissions/roles";

describe("validasi auth (Zod = sumber kebenaran)", () => {
  it("login menolak email tidak valid", () => {
    expect(loginSchema.safeParse({ email: "bukan-email", password: "x" }).success).toBe(false);
  });
  it("login menerima email + kata sandi", () => {
    expect(loginSchema.safeParse({ email: "a@b.id", password: "rahasia123" }).success).toBe(true);
  });
  it("reset menolak email kosong", () => {
    expect(requestResetSchema.safeParse({ email: "" }).success).toBe(false);
  });
});

describe("validasi workspace", () => {
  it("nama workspace minimal 3 karakter", () => {
    expect(createWorkspaceSchema.safeParse({ name: "AB" }).success).toBe(false);
    expect(createWorkspaceSchema.safeParse({ name: "Desa Sukamaju" }).success).toBe(true);
  });
  it("desa opsional, maksimal 80 karakter", () => {
    expect(createWorkspaceSchema.safeParse({ name: "Desa Sukamaju" }).success).toBe(true);
    expect(createWorkspaceSchema.safeParse({ name: "Desa Sukamaju", desa: "Sukamaju" }).success).toBe(true);
    expect(createWorkspaceSchema.safeParse({ name: "Desa Sukamaju", desa: "x".repeat(81) }).success).toBe(false);
  });
});

describe("undangan anggota (F-13, A5 C-4)", () => {
  it("peran admin TIDAK dapat diundang", () => {
    expect(inviteMemberSchema.safeParse({ email: "a@b.id", role: "admin" }).success).toBe(false);
  });
  it("peran owner TIDAK dapat diundang", () => {
    expect(inviteMemberSchema.safeParse({ email: "a@b.id", role: "owner" }).success).toBe(false);
  });
  it("editor/coordinator/member/auditor dapat diundang", () => {
    for (const role of ["editor", "coordinator", "member", "auditor"]) {
      expect(inviteMemberSchema.safeParse({ email: "a@b.id", role }).success).toBe(true);
    }
  });
});

describe("slug workspace (F-01)", () => {
  it("huruf kecil, spasi menjadi tanda hubung", () => {
    expect(toWorkspaceSlug("Desa Sukamaju")).toBe("desa-sukamaju");
    expect(toWorkspaceSlug("  Desa   Sukamaju  ")).toBe("desa-sukamaju");
  });
  it("diakritik dilucuti, karakter lain dibuang", () => {
    expect(toWorkspaceSlug("Desa Sukamaju!")).toBe("desa-sukamaju");
    expect(toWorkspaceSlug("Kédesà")).toBe("kedesa");
  });
  it("nama tanpa karakter valid jatuh ke 'workspace'", () => {
    expect(toWorkspaceSlug("!!!")).toBe("workspace");
    expect(toWorkspaceSlug("")).toBe("workspace");
  });
  it("maksimal 60 karakter tanpa tanda hubung di ujung", () => {
    const slug = toWorkspaceSlug("a".repeat(70));
    expect(slug).toBe("a".repeat(60));
    expect(toWorkspaceSlug("a".repeat(59) + " !")).toBe("a".repeat(59));
  });
});

describe("rumus kanonik (Gate 1 §1.4)", () => {
  it("terlambat = due_at < hari ini (WIB), bukan <=", () => {
    // 2026-12-08 10.00 WIB sebagai "sekarang".
    const now = new Date("2026-12-08T03:00:00Z");
    expect(isOverdue("2026-12-07T10:00:00+07:00", now)).toBe(true);
    expect(isOverdue("2026-12-08T10:00:00+07:00", now)).toBe(false);
    expect(isOverdue("2026-12-09T10:00:00+07:00", now)).toBe(false);
  });
  it("progres program = selesai ÷ bukan-dibatalkan", () => {
    expect(programProgress(2, 8)).toBe(0.25);
    expect(programProgress(0, 0)).toBe(0);
  });
});

describe("matriks peran (G1-R05)", () => {
  it("hanya Owner yang punya capability billing & aktivasi modul", () => {
    expect(hasCapability("owner", "billing")).toBe(true);
    expect(hasCapability("admin", "billing")).toBe(false);
    expect(hasCapability("owner", "activateModule")).toBe(true);
    expect(hasCapability("admin", "activateModule")).toBe(false);
  });
  it("auditor read-only: hanya boleh export", () => {
    expect(hasCapability("auditor", "exportReport")).toBe(true);
    expect(hasCapability("auditor", "manageTasks")).toBe(false);
  });
  it("member tidak boleh export (Gate 1 §4.2)", () => {
    expect(hasCapability("member", "exportReport")).toBe(false);
  });
});
