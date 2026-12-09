import { describe, expect, it } from "vitest";
import {
  isValidUsername,
  loginIdentifierToEmail,
  normalizeUsername,
  syntheticEmailForUsername,
} from "@/lib/auth/username";
import { generateTemporaryPassword } from "@/lib/auth/temp-password";

describe("username anggota", () => {
  it("menerima huruf kecil/angka/titik/underscore 3–30 karakter", () => {
    for (const u of ["budi", "budi.santoso", "budi_01", "a1b", "x".repeat(30)]) {
      expect(isValidUsername(u)).toBe(true);
    }
  });

  it("menolak spasi, @, awalan simbol, terlalu pendek/panjang", () => {
    for (const u of ["ab", "budi santoso", "budi@desa", ".budi", "_budi", "x".repeat(31), ""]) {
      expect(isValidUsername(u)).toBe(false);
    }
  });

  it("normalisasi trim + huruf kecil", () => {
    expect(normalizeUsername("  Budi.Santoso ")).toBe("budi.santoso");
  });

  it("email sintetis internal dari username", () => {
    expect(syntheticEmailForUsername("Budi")).toBe("budi@anggota.kadesa.test");
  });

  it("identifier login: email tetap email, username jadi email sintetis", () => {
    expect(loginIdentifierToEmail("Owner@Email.com")).toBe("owner@email.com");
    expect(loginIdentifierToEmail("budi.santoso")).toBe(
      "budi.santoso@anggota.kadesa.test",
    );
  });
});

describe("kata sandi sementara", () => {
  it("format kata-4angka-kata yang gampang dibaca", () => {
    for (let i = 0; i < 50; i += 1) {
      expect(generateTemporaryPassword()).toMatch(/^[a-z]+-\d{4}-[a-z]+$/);
    }
  });

  it("deterministik dengan sumber acak suntikan, dua kata berbeda", () => {
    // rand selalu 0 -> kata pertama sama, kata kedua digeser satu.
    const pw = generateTemporaryPassword(() => 0);
    const [first, digits, second] = pw.split("-");
    expect(first).not.toBe(second);
    expect(digits).toBe("1000");
  });

  it("angka selalu 1000–9999", () => {
    const pw = generateTemporaryPassword((max) => max - 1);
    expect(pw.split("-")[1]).toBe("9999");
  });
});
