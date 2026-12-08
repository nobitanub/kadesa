import { describe, expect, it } from "vitest";
import {
  evaluateEntitlement,
  isSetupAllowed,
  SETUP_ALLOWLIST,
} from "@/lib/entitlements/guard";
import { approverScopeAllowed, DUAL_CONTROL_THRESHOLD_IDR } from "@/lib/entitlements/operator";

describe("evaluateEntitlement — matriks guard (ADR 0012)", () => {
  const now = new Date("2026-12-08T05:00:00Z");

  it("fail-closed tanpa baris modul", () => {
    expect(evaluateEntitlement({ now }).reason).toBe("no_module_row");
    expect(evaluateEntitlement({ now }).hasEntitlement).toBe(false);
  });

  it("modul tidak aktif → module_not_active", () => {
    expect(
      evaluateEntitlement({ moduleStatus: "draft", now }).reason,
    ).toBe("module_not_active");
  });

  it("modul aktif tanpa entitlement → no_entitlement", () => {
    expect(
      evaluateEntitlement({ moduleStatus: "active", now }).reason,
    ).toBe("no_entitlement");
  });

  it("entitlement pending → entitlement_not_active", () => {
    expect(
      evaluateEntitlement({
        moduleStatus: "active",
        entitlementStatus: "pending",
        now,
      }).reason,
    ).toBe("entitlement_not_active");
  });

  it("entitlement lewat expires_at → expired", () => {
    expect(
      evaluateEntitlement({
        moduleStatus: "active",
        entitlementStatus: "active",
        expiresAt: "2026-12-07T00:00:00Z",
        now,
      }).reason,
    ).toBe("expired");
  });

  it("aktif + belum kedaluwarsa → active", () => {
    expect(
      evaluateEntitlement({
        moduleStatus: "active",
        entitlementStatus: "active",
        expiresAt: "2027-03-08T00:00:00Z",
        now,
      }),
    ).toEqual({ hasEntitlement: true, reason: "active" });
  });

  it("aktif tanpa expires_at → active (tanpa batas)", () => {
    expect(
      evaluateEntitlement({
        moduleStatus: "active",
        entitlementStatus: "active",
        now,
      }).hasEntitlement,
    ).toBe(true);
  });
});

describe("SETUP_ALLOWLIST (G2-Q1)", () => {
  it("setup wizard + billing + baca diizinkan tanpa entitlement", () => {
    for (const action of [
      "createWorkspace",
      "setActiveWorkspace",
      "createManualCheckout",
      "createPaymentProofUploadUrl",
      "exportOperationalReport",
    ]) {
      expect(isSetupAllowed(action)).toBe(true);
    }
    expect(SETUP_ALLOWLIST.size).toBeGreaterThan(0);
  });

  it("tulis operasional TIDAK di allowlist", () => {
    for (const action of ["createTask", "createProgram", "createEvent", "publishCandidateProfile"]) {
      expect(isSetupAllowed(action)).toBe(false);
    }
  });
});

describe("approverScopeAllowed — dual-control ambang Rp1.000.000", () => {
  it("ambang tepat 1.000.000", () => {
    expect(DUAL_CONTROL_THRESHOLD_IDR).toBe(1_000_000);
  });

  it("di bawah ambang: verify atau approve boleh", () => {
    expect(approverScopeAllowed(899_000, "billing_verify")).toBe(true);
    expect(approverScopeAllowed(899_000, "billing_approve")).toBe(true);
  });

  it("di atas ambang: hanya approve", () => {
    expect(approverScopeAllowed(1_490_000, "billing_verify")).toBe(false);
    expect(approverScopeAllowed(1_490_000, "billing_approve")).toBe(true);
  });

  it("tepat di ambang: hanya approve", () => {
    expect(approverScopeAllowed(1_000_000, "billing_verify")).toBe(false);
    expect(approverScopeAllowed(1_000_000, "billing_approve")).toBe(true);
  });
});
