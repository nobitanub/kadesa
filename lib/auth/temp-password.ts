import { randomInt } from "node:crypto";

/**
 * Kata sandi sementara anggota: dua kata Indonesia yang gampang
 * dibaca/diketik pengguna gaptek + 4 angka, mis. "sawah-4821-pagi".
 * Hanya berlaku sampai login pertama (wajib ganti), login dibatasi
 * rate limit, dan kata sandi tidak pernah disimpan di DB/log/audit —
 * hanya ditampilkan sekali ke pembuat akun.
 */
const WORDS = [
  "sawah", "pagi", "desa", "kuda", "batu", "daun", "sungai", "gunung",
  "pasar", "rumah", "jalan", "pohon", "bunga", "kopi", "gula", "beras",
  "ayam", "ikan", "kambing", "sapi", "hujan", "angin", "bulan", "bintang",
  "matahari", "tanah", "air", "api", "kayu", "besi", "emas", "perak",
  "hijau", "biru", "merah", "putih", "hitam", "kuning", "besar", "kecil",
  "baru", "lama", "cepat", "kuat", "sehat", "ramai", "tenang", "cerah",
] as const;

/** Sumber acak dapat disuntik untuk tes; default crypto randomInt. */
export type RandomIntFn = (maxExclusive: number) => number;

export function generateTemporaryPassword(
  rand: RandomIntFn = (max) => randomInt(max),
): string {
  const first = WORDS[rand(WORDS.length)];
  let second = WORDS[rand(WORDS.length)];
  if (second === first) {
    second = WORDS[(WORDS.indexOf(second) + 1) % WORDS.length];
  }
  const digits = String(1000 + rand(9000));
  return `${first}-${digits}-${second}`;
}
