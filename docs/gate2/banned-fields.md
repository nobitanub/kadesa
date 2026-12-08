# Banned-Field List — Kadesa Gate 2 (A5)

**Status:** mengikat Gate 2. Daftar ini adalah pelaksanaan T-12 (A5 Gate 1
§4.3 butir 1). Pelanggaran = migrasi/kode ditolak.

**Prinsip:** Kadesa adalah alat bantu pribadi calon/kepala desa + tim inti.
Sistem TIDAK BOLEH menyimpan, menghitung, atau menginferensi skor dukungan,
preferensi politik, atau atribut sensitif per individu — dalam bentuk apa pun,
dengan nama apa pun, di tabel apa pun (termasuk `jsonb`/`metadata` dan kolom
generik seperti `tags`, `notes`, `custom_fields`).

---

## 1. Field yang DILARANG (tidak boleh ada di skema/kode/API/export mana pun)

### 1.1 Skor / dukungan / preferensi politik (larangan mutlak, tanpa pengecualian)

| Field (snake_case) | Varian lain yang juga dilarang |
|---|---|
| `political_preference` | `politicalPreference`, `political_preference_id`, `preference_politik`, `preferensi_politik` |
| `support_score` | `supportScore`, `skor_dukungan`, `support_score_value`, `score_dukungan` |
| `support_level` | `supportLevel`, `level_dukungan`, `tingkat_dukungan` |
| `voting_intention` | `votingIntention`, `intensi_memilih`, `vote_intention`, `niat_pilih` |
| `political_leaning` | `politicalLeaning`, `kecenderungan_politik`, `leaning_politik`, `arah_politik` |
| `persuasion_score` | `persuasionScore`, `skor_persuasi`, `persuadability`, `skor_bujuk` |
| `psychographic_profile` | `psychographicProfile`, `profil_psikografis`, `psych_profile` |
| `segment_politik` | `political_segment`, `segmen_politik`, `campaign_segment`, `segmen_kampanye` |
| `political_opinion` | `politicalOpinion`, `opini_politik`, `political_views` |
| `turnout_likelihood` | `turnoutLikelihood`, `peluang_memilih`, `likely_voter`, `probabilitas_memilih` |
| `supporter` / `is_supporter` | `isSupporter`, `pendukung`, `status_pendukung`, `support_status` |
| `vote_choice` / `chosen_candidate` | `voteChoice`, `pilihan_pemilih`, `candidate_choice` |

### 1.2 Data pemilih / identitas kependudukan (larangan mutlak di MVP)

| Field | Alasan |
|---|---|
| `voter_id`, `voter_status`, `voter_list`, `daftar_pemilih` | Impor/scraping daftar pemilih dilarang (SECURITY_PRIVACY §2) |
| `nik`, `no_ktp`, `ktp_number` | Identitas kependudukan — tidak diperlukan untuk operasional workspace |
| `kk_number`, `no_kk` | Sama dengan di atas |
| `dpt_status`, `tps`, `tps_id` | Data pemungutan suara — di luar ruang lingkup Kadesa |

### 1.3 Atribut sensitif (larangan mutlak, KECUALI bila diwajibkan hukum)

| Field | Pengecualian |
|---|---|
| `religion`, `agama` | Hanya bila **diwajibkan hukum** — dan itu pun hanya lewat ADR + legal review selesai + keputusan nobi |
| `ethnicity`, `etnis`, `suku` | Sama dengan di atas |
| `health_status`, `riwayat_kesehatan`, `disability` | Tidak ada pengecualian di MVP |
| `sexual_orientation` | Tidak ada pengecualian di MVP |
| `union_membership` | Tidak ada pengecualian di MVP |
| `criminal_record` | Tidak ada pengecualian di MVP |

### 1.4 Pola generik yang juga dilarang bila dipakai untuk hal di atas

- Kolom `score`, `skor`, `rating`, `level`, `segment`, `cluster`, `profile`
  **yang nilainya mengukur orang per individu** dalam konteks politik/
  dukungan — penamaan generik tidak menghalalkan isinya. Reviewer wajib
  menanyakan "skor apa, atas siapa?" untuk tiap kolom `*score*` baru.
- Field di dalam `jsonb` (`metadata`, `settings`, `custom_fields`,
  `notification_prefs`, dst.) tunduk pada daftar yang sama — menyimpan
  `support_score` di dalam JSONB tetap pelanggaran.
- Kolom teks bebas (`notes`, `outcome_notes`, `biography`, `description`)
  **tidak dilarang sebagai kolom** (itu kolom operasional yang sah), tetapi
  sistem tidak boleh menghitung/mengagregasi inferensi politik dari isinya
  (lihat §5).

---

## 2. Field yang TIDAK dilarang (agar tidak terjadi over-blocking)

| Field | Alasan sah |
|---|---|
| `display_name`, `public_name`, `biography` | Profil calon — data yang memang ditampilkan (bukan skor) |
| `public_email`, `public_phone` | Kontak publik calon (bukan kontak warga) |
| `program_id`, `category`, `status`, `priority` | Data operasional program/tugas/agenda |
| `owner_user_id`, `assignee_user_id`, `uploaded_by` | Penugasan/jejak kerja tim inti (bukan profiling warga) |
| `consent_status`, `consented_at`, `withdrawn_at` | **Hanya** di konteks `resident_contacts` yang gated — dan tabel itu TIDAK DIBUAT di Gate 2 |
| `support_channel`, `dukungan_teknis`, `customer_support` | Frasa "dukungan" non-politik (bantuan teknis) — lihat `forbidden-words.txt` soal pengecualian sempit |

---

## 3. Aturan lint migrasi + grep CI

### 3.1 Lint migrasi (pemilik: A4)

- Setiap migrasi SQL yang menambah kolom (`ADD COLUMN`) atau membuat tabel
  (`CREATE TABLE`) diperiksa otomatis terhadap pola §3.3.
- Migrasi yang mengandung pola terlarang **ditolak** (exit non-zero, CI merah).
- Pengecualian hanya lewat ADR + legal review + keputusan nobi — dan
  pengecualian itu sendiri harus tercatat di file ini sebagai amandemen
  (tanggal + nomor ADR + penandatangan).

### 3.2 Grep CI (pemilik: A3/A10)

- Dijalankan tiap PR dan tiap rilis, atas: `supabase/migrations/*.sql`,
  `**/*.ts`, `**/*.tsx`, `**/*.json` (termasuk seed), string UI.
- Satu hit pola HARD FAIL = CI merah.
- Daftar pengecualian hanya boleh ditambah lewat PR yang di-review A5/A10
  dengan alasan tertulis.

### 3.3 Pola grep (regex, case-insensitive)

```regex
# Skor / dukungan / preferensi politik
political[_-]?preference|preferensi[_-]?politik
support[_-]?score|skor[_-]?dukungan
support[_-]?level|level[_-]?dukungan|tingkat[_-]?dukungan
voting[_-]?intention|vote[_-]?intention|intensi[_-]?memilih
political[_-]?leaning|kecenderungan[_-]?politik|leaning[_-]?politik
persuasion[_-]?score|skor[_-]?persuasi|persuadability
psychographic|psikografis
segment[_-]?politik|political[_-]?segment|campaign[_-]?segment|segmen[_-]?kampanye
political[_-]?opinion|opini[_-]?politik
turnout[_-]?likelihood|likely[_-]?voter|peluang[_-]?memilih
is[_-]?supporter|status[_-]?pendukung|support[_-]?status
vote[_-]?choice|chosen[_-]?candidate|pilihan[_-]?pemilih

# Data pemilih / identitas kependudukan
voter[_-]?id|voter[_-]?status|voter[_-]?list|daftar[_-]?pemilih
\bnik\b|no[_-]?ktp|ktp[_-]?number
kk[_-]?number|no[_-]?kk
\bdpt\b|tps[_-]?id

# Atribut sensitif (peringatan keras; pengecualian hanya via ADR + legal review)
religion|\bagama\b|ethnicity|\betnis\b|\bsuku\b
health[_-]?status|riwayat[_-]?kesehatan
sexual[_-]?orientation
```

Catatan regex: `\bnik\b` ditulis dengan word-boundary agar tidak menangkap
kata sah yang mengandung "nik" (mis. `teknik`, `unik`). Tinjau pola tiap
kali ada false positive — perbaiki polanya, jangan hapus pemeriksaannya.

### 3.3b Pola tambahan untuk JSONB / kolom generik

```regex
# Menangkap skor politik yang disembunyikan di dalam JSONB / custom fields
"support_score"|"political_preference"|"voting_intention"
custom_fields.*support|metadata.*political
```

---

## 4. Code-review checklist "data pribadi & politik"

Tiap PR yang menyentuh field data pribadi, skema, export, laporan, atau
pencarian wajib dijawab penulis PR + diperiksa reviewer kedua:

1. Apakah field ini mengumpulkan **data baru** tentang seseorang? Data apa,
   dari siapa, untuk tujuan operasional apa, dengan dasar apa?
2. Apakah field/algoritma ini **menginferensi opini politik atau atribut
   sensitif** (langsung atau tidak langsung, termasuk lewat agregasi)?
3. Apakah field/laporan/pencarian ini **bisa dipakai untuk microtargeting**
   (memilih orang berdasarkan profil politik/dukungan)?

Bila jawaban (2) atau (3) adalah "ya" atau "mungkin" — PR ditolak sampai
desain diubah atau ada ADR + legal review yang mengizinkannya.

---

## 5. Teks bebas pengguna (bukan sensor)

- Pengguna bisa menulis opini politik di catatan (`outcome_notes`,
  `biography`, dokumen). Sistem **tidak menyensor** catatan pribadi pengguna.
- Tetapi sistem **tidak boleh**: menghitung skor dari teks itu, mengagregasi
  teks itu menjadi metrik dukungan, menampilkannya sebagai insight politik,
  atau mengekspornya sebagai daftar target.
- Pengingat UI singkat di field catatan hasil/agenda: agar tidak mencatat
  opini politik / dukungan individu warga (panduan, bukan pemblokiran).

---

## 6. Gate aktivasi `resident_contacts`

Fitur ini **TIDAK BOLEH** diaktifkan oleh migrasi biasa. Syarat aktivasi
(semua harus terpenuhi):

1. Legal review selesai (pertanyaan L-10, L-18 terjawab).
2. ADR yang menyetujui aktivasi.
3. Keputusan eksplisit nobi.
4. RLS paling ketat (hanya peran bernama eksplisit).
5. Audit setiap akses.
6. Retensi + alur penghapusan ditetapkan.
7. Larangan ekspor kontak warga (§5 `gate2-security.md` T-13) tetap berlaku.

Default: **tetap nonaktif di MVP dan pasca-MVP sampai syarat itu terpenuhi.**
Di Gate 2: tabel tidak dibuat, tidak ada migrasi, tidak ada UI, tidak ada API.

---

## 7. Amandemen

| Tanggal | Perubahan | ADR / dasar |
|---|---|---|
| 2026-12-08 | Daftar awal (Gate 2, A5) | A5 Gate 1 §4.3 (T-12) |
| — | — | — |
