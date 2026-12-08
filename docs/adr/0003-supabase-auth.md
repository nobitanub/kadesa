# ADR 0003 — Autentikasi Nyata Supabase Auth

- Status: Disetujui (Gate 1, 2026-12-08); DIAMENDEMEN oleh keputusan nobi 2026-12-08 (G1-R18).
- Keputusan: Autentikasi nyata Supabase Auth; sakelar peran demo ditolak total. `workspace_id`/role/actor tidak pernah dipercaya dari payload client.
- Amandemen (G1-R18): Penyimpanan lokal sebagai lapisan data offline-first DITAHANKAN + auto-sinkron ke Supabase (lihat ADR 0010). Yang tetap ditolak total adalah penyimpanan lokal sebagai pengganti autentikasi/peran.
