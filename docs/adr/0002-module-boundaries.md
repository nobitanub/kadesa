# ADR 0002 — Batas Modul Ditegakkan lewat Struktur Folder + Aturan Impor CI

- Status: Disetujui (Gate 1, 2026-12-08).
- Konteks: `actions.ts` prototipe tumbuh tanpa pemisahan domain yang tegas; yang rapuh adalah batas *di dalam* monolit, bukan arsitektur layanan.
- Keputusan: Batas modul ditegakkan lewat struktur folder + aturan impor CI, bukan dokumen. UI hanya boleh mengimpor Server Action; service satu domain dilarang mengimpor service domain lain. Penegakan: ESLint boundaries + `scripts/check-boundaries.mjs` + grep CI.
- Konsekuensi: Pelanggaran batas gagal di CI; pengecualian hanya via ADR baru.
