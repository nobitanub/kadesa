# Gate 2 — DevOps (A10)

Tanggal: 2026-12-08
Tugas: repo GitHub + CI dasar. Bukan deploy Vercel (Gate 6), bukan MVP
lengkap (Gate 3). Scaffold aplikasi dibuat A6 di
`~/workspace/kades-study/gate2/frontend/scaffold/` dan digabung A0 nanti —
tidak disentuh di sini.

## 1. Repo GitHub — GAGAL DIBUAT (blocker, butuh persetujuan/aksi parent)

- Target: `nobitanub/kadesa`, URL rencana: https://github.com/nobitanub/kadesa
- Visibilitas yang diminta: **publik** (`private: false`) — sesuai instruksi
  tugas (default dokumen = publik). Dokumen Gate 1/KADES sendiri tidak
  menetapkan visibilitas repo secara eksplisit (pencarian grep atas
  `ARCHITECTURE.md`, `IMPLEMENTATION_ROADMAP.md`, paket Gate 1 tidak
  menemukan ketentuan visibilitas repo); repo produksi nobi sebelumnya di
  org `nobitanub` juga publik.
- Alat: GitHub MCP (`/opt/hatch/bin/github`, status `connected`,
  akun default `nobitanubi`, `create_repository` tersedia).
  `gh` CLI tidak login (`gh auth status`: "You are not logged into any
  GitHub hosts"), jadi tidak dipakai.
- Verifikasi awal: `search_repositories` query `kadesa org:nobitanub` →
  `total_count: 0` (repo belum ada).

### Percobaan 1 — `create_repository`

- Argumen: `{"name":"kadesa","organization":"nobitanub","description":"Kadesa — aplikasi personal calon/kepala desa + tim inti (Modul Calon MVP). Next.js + TypeScript + Supabase, PWA, offline-first.","private":false,"autoInit":false}`
- Hasil: **gagal, bukan karena akses** — tool call didispatch lalu service
  restart saat berjalan ("This tool call was dispatched but did not
  complete: the service restarted while it was running").
- Verifikasi sesudahnya: search ulang → `total_count: 0`. Repo TIDAK
  terbentuk. Tidak ada approval pending saat itu.

### Percobaan 2 (retry sekali, karena gagalnya transient, bukan 403)

- Argumen sama seperti percobaan 1.
- Hasil: **gagal — approval kedaluwarsa, aksi TIDAK dilakukan.**
  Pesan persis:
  > `Error: {"error":"approval_expired","approval_id":"connector-attempt-d3b9780b352d4fffac6550454f59551d6c6a4c6d42387fad9e790fdc1aa4c53b","tool_call_id":"call_01a252f2fb3d764ba05a57534a60d259","message_id":"01a252f0-824d-74c6-bc3c-cc153ba0f86b","agent_id":"d5317db2-6d53-4149-b5e4-8fc3726f1281","run_id":null,"connector":"github","method":"mcp.write","message":"egress approval timed out for this invocation. The action was not performed. The approval card may remain available for future work."}`
- Verifikasi sesudahnya: search ulang → `total_count: 0`; `list_pending`
  → kosong (tidak ada approval pending lagi).
- **Tidak di-retry lagi** — sesuai instruksi: bagian yang belum disetujui
  tidak diulang kecuali pengguna meminta mencoba lagi.

### Yang dibutuhkan untuk lanjut

1. Parent/pengguna menyetujui ulang aksi `create_repository` untuk
   `nobitanub/kadesa` (publik) saat A10/parent menjalankannya lagi, ATAU
2. Repo dibuat via browser GitHub oleh parent/nobi (org `nobitanub`),
   lalu A10 menghubungkan remote dan push.
3. Catatan: ini BUKAN error 403 "Resource not accessible by integration"
   seperti kasus kasol-beta 2026-12-06 — tidak ada bukti App GitHub belum
   terinstal di org; kegagalannya adalah restart service + approval
   kedaluwarsa. Jangan simpulkan instalasi App sebagai penyebab sebelum
   percobaan dengan approval yang dijawab.

## 2. Working copy lokal — SELESAI

- Lokasi: `~/workspace/kadesa-repo/`
- `git init -b main` (git 2.43.0), branch `main`.
- Remote `origin`: **BELUM ditambahkan** — repo GitHub belum ada, jadi
  tidak ada remote yang bisa dihubungkan/diverifikasi.
- Commit lokal (belum push — tidak ada remote):
  - `a8d5de9` — `chore(gate2): repo dasar — README, LICENSE MIT, .gitignore, .env.example, CI dasar` (root commit, 5 file, 159 baris)
  - File: `.env.example`, `.github/workflows/ci.yml`, `.gitignore`,
    `LICENSE`, `README.md`
- Pemeriksaan secret: grep pola secret/key/token/URL Supabase atas seluruh
  working copy → tidak ditemukan. `.env.example` hanya berisi nama variabel
  tanpa nilai. Tidak ada file `.env*` berisi nilai asli, tidak ada
  secret/key/password/token di file mana pun.

## 3. CI dasar — SELESAI (file lokal, belum berjalan di GitHub)

- File: `~/workspace/kadesa-repo/.github/workflows/ci.yml`
- Trigger: push + pull request ke `main`.
- Job `checks` (ubuntu-latest, Node 22): checkout → setup-node → bila
  `package.json` ada: `npm ci`, `npm run typecheck --if-present`,
  `npm run lint --if-present`, `npm run test --if-present`; bila belum ada
  (scaffold Gate 2 belum digabung): lolos sebagai pemeriksaan repo dasar
  (`README.md`/`LICENSE`/`.gitignore` ada).
- TANPA deploy Vercel, TANPA secret di workflow.

## 4. Yang TIDAK dilakukan (sesuai larangan)

- Tidak deploy Vercel; tidak ubah Space dashboard; tidak tulis secret;
  tidak commit/push scaffold aplikasi (tugas A6, digabung A0 nanti);
  tidak ubah file di luar `~/workspace/kadesa-repo/` dan
  `~/workspace/kades-study/gate2/devops/` (file ini).

## 5. Langkah berikutnya (untuk A0)

1. Setujui/ulangi pembuatan repo `nobitanub/kadesa` (publik) — atau buat
   via browser — lalu beri tahu A10.
2. A10 kemudian: `git remote add origin https://github.com/nobitanub/kadesa.git`,
   verifikasi remote, `git push -u origin main` (commit `a8d5de9`), dan
   konfirmasi CI berjalan di GitHub.
3. Bila repo akhirnya dibuat privat (bukan publik), catat alasannya di sini
   dan beri tahu A0 — visibilitas saat ini belum bisa dilaporkan karena
   repo belum ada.
