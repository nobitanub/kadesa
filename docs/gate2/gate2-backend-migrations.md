# Gate 2 — Rencana Migrasi Supabase (pendukung `gate2-backend.md`)

**Proyek:** Kadesa v2.1 — Gate 2
**Target:** Supabase proyek "nobi Project" (ref `bfwtjoznirrnkkpzunzo`,
region Tokyo ap-northeast-1) — **proyek yang sudah ada; jangan buat baru.**
**Status:** Rencana + sketsa DDL. **Tidak ada migrasi yang dijalankan di sini.**
Migrasi dijalankan berurutan oleh implementasi Gate 2 (Supabase CLI /
dashboard SQL), masing-masing dalam satu transaksi, dengan RLS + policy
dalam migrasi yang sama (ADR 0004).

## Urutan migrasi

| # | File | Isi |
|---|---|---|
| 0001 | `0001_platform.sql` | `modules`, `profiles`, `workspaces`, `memberships`, `invitations`, `platform_admins` + enum peran/status + RLS dasar |
| 0002 | `0002_candidate_domain.sql` | `candidate_profiles`, `vision_mission_items`, `programs`, `events`, `tasks`, `task_status_history`, `documents` + enum + kolom `version` (sinkron) + `is_seed`/`deleted_at` (K-1/K-2) + delta T-2–T-8 |
| 0003 | `0003_audit_notifications.sql` | `audit_logs`, `notifications`, `module_audit_events`, `workspace_modules` |
| 0004 | `0004_rls_storage.sql` | RLS enablement + policies semua tabel tenant + Storage buckets (`documents`, `payment-proofs`) + policies Storage |
| 0005 | `0005_seed_dev.sql` | Seed sintetis **dev/staging saja** (berlabel demo, `is_seed=true`, tanggal relatif `workspaces.created_at`); **tidak dijalankan di produksi** (G1-R15) |
| 0006 | `0006_billing_manual.sql` | 11 tabel billing manual (§4.4 `gate2-backend.md`); `payment_webhook_events` + `subscription_addons` **tidak dibuat** (ditunda) |
| 0007 | `0007_sync_foundations.sql` | `sync_operations`, `sync_conflicts` + indeks watermark pull |

## Konvensi

- UUID PK (`gen_random_uuid()`), `created_at`/`updated_at timestamptz
  default now()`; `updated_at` dirawat trigger `set_updated_at()`.
- Semua timestamp UTC; zona tampil di aplikasi (`Asia/Jakarta`).
- Semua tabel tenant punya `workspace_id uuid NOT NULL` (kecuali `modules`,
  `profiles`, `platform_admins`).
- Uang = `BIGINT` rupiah. Enum = `text CHECK` (bukan tipe enum Postgres —
  supaya perubahan nilai tidak butuh `ALTER TYPE` yang mengunci; keputusan
  desain Gate 2, konsisten dengan DATA_MODEL yang menulis status sebagai
  `text`).
- Setiap migrasi: `BEGIN; …; COMMIT;` + catatan di `audit_logs`? — tidak,
  migrasi dicatat di `supabase_migrations.schema_migrations` (bawaan).

## 0001 — Platform

```sql
-- Enum (CHECK text)
-- memberships.role: owner/admin/editor/coordinator/member/auditor
-- memberships.status: active/suspended
-- invitations.status: pending/accepted/expired/revoked
-- modules.availability: planned/available
-- workspace_modules.status: available/active/suspended/archived

CREATE TABLE modules (
  key text PRIMARY KEY,                 -- 'candidate' | 'governance'
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  availability text NOT NULL DEFAULT 'planned'
    CHECK (availability IN ('planned','available'))
);
INSERT INTO modules (key, name, availability) VALUES
  ('candidate', 'Modul Calon', 'available'),
  ('governance', 'Modul Kepala Desa', 'planned');  -- DORMAN

CREATE TABLE profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL,
  avatar_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 3 AND 80),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  village_name text NOT NULL,
  district_name text,
  regency_name text,
  province_name text,
  timezone text NOT NULL DEFAULT 'Asia/Jakarta',
  notification_prefs jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner','admin','editor','coordinator','member','auditor')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, user_id)
);
CREATE INDEX memberships_user_status_idx ON memberships (user_id, status);

CREATE TABLE invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (char_length(email) <= 100),
  role text NOT NULL CHECK (role IN ('admin','editor','coordinator','member','auditor')), -- BUKAN owner
  token_hash text NOT NULL,              -- SHA-256; TIDAK BOLEH di-SELECT peran aplikasi (T-9)
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','expired','revoked')),
  expires_at timestamptz NOT NULL,       -- now + 7 hari
  accepted_at timestamptz,
  revoked_at timestamptz,
  invited_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, email)           -- satu undangan aktif per email; filter partial di aplikasi
);
CREATE INDEX invitations_workspace_status_idx ON invitations (workspace_id, status);

-- Peran platform (operator billing) — tambahan Gate 2, di luar DATA_MODEL v2.1
CREATE TABLE platform_admins (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('billing_verify','billing_approve','price_publish','platform_admin')),
  granted_by uuid NOT NULL REFERENCES auth.users(id),
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  PRIMARY KEY (user_id, scope)
);
-- Baris pertama dibuat MANUAL via SQL langsung (bukan aksi aplikasi).
```

**Fungsi verifikasi undangan** (agar `token_hash` tidak di-SELECT peran
aplikasi — A5 T-9):

```sql
CREATE OR REPLACE FUNCTION verify_invitation(p_invitation_id uuid, p_token_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE v_ok boolean;
BEGIN
  SELECT (token_hash = p_token_hash AND status = 'pending' AND expires_at > now())
    INTO v_ok FROM invitations WHERE id = p_invitation_id;
  RETURN COALESCE(v_ok, false);
END $$;
-- REVOKE EXECUTE dari authenticated; hanya service-role / aksi server yang memanggil.
```

## 0002 — Domain Calon

```sql
CREATE TABLE candidate_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL UNIQUE REFERENCES workspaces(id) ON DELETE CASCADE,
  public_name text NOT NULL CHECK (char_length(public_name) BETWEEN 3 AND 80),
  biography text NOT NULL CHECK (char_length(biography) BETWEEN 20 AND 500),
  photo_path text,                        -- nullable, TANPA UI upload di MVP (G1-R03)
  public_email text CHECK (public_email IS NULL OR char_length(public_email) <= 100),
  public_phone text,                      -- 9-15 digit, divalidasi Zod
  public_slug text NOT NULL UNIQUE CHECK (public_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  slug_is_manual boolean NOT NULL DEFAULT false,   -- T-5
  publication_status text NOT NULL DEFAULT 'draft' CHECK (publication_status IN ('draft','published')),
  published_at timestamptz,               -- T-3
  version int NOT NULL DEFAULT 1,         -- sinkron (§5.3)
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE vision_mission_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('vision','mission')),
  title text NOT NULL,
  body text NOT NULL,
  sort_order int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  published_at timestamptz,               -- T-3
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- T-2: tepat 1 visi per workspace
CREATE UNIQUE INDEX vision_one_per_workspace
  ON vision_mission_items (workspace_id) WHERE kind = 'vision';
-- Aturan aplikasi: title = 'Visi' untuk baris visi (T-2).

-- Kategori program (8 nilai kanonik, T-6)
CREATE TABLE programs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 120),
  description text CHECK (description IS NULL OR char_length(description) <= 5000),
  category text NOT NULL CHECK (category IN (
    'Infrastruktur','Ekonomi & UMKM','Kesehatan','Pendidikan',
    'Sosial & Keagamaan','Lingkungan','Pemuda & Olahraga','Lainnya')),
  status text NOT NULL DEFAULT 'idea' CHECK (status IN (
    'idea','planned','active','paused','completed','archived')),
  owner_user_id uuid REFERENCES auth.users(id),
  start_date date,
  end_date date,
  is_seed boolean NOT NULL DEFAULT false,          -- K-1
  deleted_at timestamptz,                           -- K-2 (soft-delete; arsip = status, bukan ini)
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);
CREATE INDEX programs_ws_status_idx ON programs (workspace_id, status, start_date);

CREATE TABLE events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 120),
  description text CHECK (description IS NULL OR char_length(description) <= 5000),
  location_text text CHECK (location_text IS NULL OR char_length(location_text) <= 200),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','confirmed','completed','cancelled')),
  owner_user_id uuid REFERENCES auth.users(id),    -- nullable (T-7)
  program_id uuid REFERENCES programs(id),         -- nullable (G1-R06)
  participants jsonb NOT NULL DEFAULT '[]'::jsonb, -- array user_id (T-8)
  notes text CHECK (notes IS NULL OR char_length(notes) <= 5000),  -- T-8
  outcome_notes text CHECK (outcome_notes IS NULL OR char_length(outcome_notes) <= 5000),
  is_seed boolean NOT NULL DEFAULT false,
  deleted_at timestamptz,
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX events_ws_starts_idx ON events (workspace_id, starts_at);

CREATE TABLE tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 120),
  description text CHECK (description IS NULL OR char_length(description) <= 5000),
  status text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','in_progress','blocked','done','cancelled')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  assignee_user_id uuid REFERENCES auth.users(id),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  due_at timestamptz,
  program_id uuid REFERENCES programs(id),
  event_id uuid REFERENCES events(id),
  is_seed boolean NOT NULL DEFAULT false,
  deleted_at timestamptz,
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tasks_ws_status_due_idx ON tasks (workspace_id, status, due_at);
CREATE INDEX tasks_ws_assignee_idx ON tasks (workspace_id, assignee_user_id, status);

CREATE TABLE task_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  from_status text CHECK (from_status IS NULL OR from_status IN ('todo','in_progress','blocked','done','cancelled')),
  to_status text NOT NULL CHECK (to_status IN ('todo','in_progress','blocked','done','cancelled')),
  changed_by uuid NOT NULL REFERENCES auth.users(id),
  changed_at timestamptz NOT NULL DEFAULT now()
);

-- Kategori dokumen (6 nilai kanonik, T-6); visibility default private (G1-R08)
CREATE TABLE documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 120),
  category text NOT NULL CHECK (category IN (
    'Identitas','Visi-misi','Program','Agenda/Notulen','Surat','Lainnya')),
  storage_path text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  file_hash text,                              -- sha256, nullable (T-8)
  note text CHECK (note IS NULL OR char_length(note) <= 500),  -- T-8
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','team','public')),
  uploaded_by uuid NOT NULL REFERENCES auth.users(id),
  is_seed boolean NOT NULL DEFAULT false,
  deleted_at timestamptz,
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX documents_ws_created_idx ON documents (workspace_id, created_at DESC);
```

## 0003 — Audit, notifikasi, modul workspace

```sql
CREATE TABLE workspace_modules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  module_key text NOT NULL REFERENCES modules(key),
  status text NOT NULL CHECK (status IN ('available','active','suspended','archived')),
  activated_by uuid REFERENCES auth.users(id),
  activated_at timestamptz,
  suspended_by uuid REFERENCES auth.users(id),
  suspended_at timestamptz,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,   -- allowlist saja
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, module_key)
);

CREATE TABLE module_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  module_key text NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES auth.users(id),
  event_type text NOT NULL CHECK (event_type IN (
    'activation','deactivation','suspension','reactivation','role_assignment','data_copy')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,    -- allowlist, tanpa secret
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES auth.users(id),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,    -- allowlist; tanpa secret/data pribadi lengkap
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_ws_created_idx ON audit_logs (workspace_id, created_at DESC);

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  recipient_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type text NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  body text NOT NULL CHECK (char_length(body) <= 1000),
  read_at timestamptz,                            -- NULL = belum dibaca (G1-R13)
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_recipient_idx ON notifications (recipient_user_id, read_at, created_at DESC);
```

## 0004 — RLS + Storage

```sql
-- Aktifkan RLS di SEMUA tabel tenant:
ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE module_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE candidate_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE vision_mission_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE events ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_admins ENABLE ROW LEVEL SECURITY;  -- tanpa policy untuk authenticated = tolak semua

-- Pola policy (ditulis lengkap per tabel saat implementasi; intent di sini):
-- Helper: is_active_member(ws uuid) -> bool — SECURITY DEFINER, memeriksa
--   memberships WHERE workspace_id = ws AND user_id = auth.uid() AND status = 'active'.
-- Helper: member_role(ws uuid) -> text — peran pemanggil di workspace itu.
-- SELECT: USING (is_active_member(workspace_id)) — untuk semua tabel tenant.
-- INSERT/UPDATE/DELETE: USING (is_active_member(workspace_id) AND <cek peran sesuai matriks §2.1>)
--   — RLS adalah defense-in-depth; otorisasi utama tetap di Server Action (§0.1).
-- Pengecualian yang dicatat:
--   * invitations.token_hash: TIDAK ADA policy SELECT untuk authenticated;
--     hanya fungsi verify_invitation (SECURITY DEFINER) yang membaca kolom itu.
--   * task_status_history / module_audit_events / audit_logs: INSERT hanya
--     via service-role/aksi server (peran aplikasi: tanpa policy INSERT).
--   * audit_logs: tanpa policy UPDATE/DELETE untuk peran aplikasi (append-only).
--   * documents: SELECT menambahkan syarat visibilitas (private -> uploader
--     atau Owner/Admin; team -> anggota aktif; public -> ditahan: policy
--     memperlakukan 'public' seperti 'team' sampai S20 diputuskan).
--   * notifications: SELECT/UPDATE USING (recipient_user_id = auth.uid());
--     UPDATE hanya boleh mengubah read_at (dipaksa lewat trigger/check
--     di aksi server — RLS tidak membedakan kolom, jadi aksi server yang
--     menegakkan).
--   * profiles: SELECT USING (id = auth.uid() OR ada workspace bersama);
--     UPDATE USING (id = auth.uid()).
--   * workspaces: UPDATE USING (is_active_member(id) AND member_role(id) IN ('owner','admin')).

-- Storage buckets (via Supabase dashboard/SQL):
--   documents (private), payment-proofs (private).
--   Policy Storage: path prefix workspace_id/... ; akses hanya dengan
--   signed URL + cek keanggotaan server-side (lihat gate2-backend.md §6.7/§4.10).
--   Larangan: tidak ada policy SELECT publik; tidak ada upload anonim.
```

**Catatan RLS vs aplikasi:** RLS memastikan isolasi tenant bahkan bila ada
bug di lapisan aplikasi; RLS TIDAK menggantikan guard kapabilitas
(`requireCapability`) — keduanya wajib (defense-in-depth, ADR 0004).

## 0005 — Seed dev/staging saja

- Data sintetis baru, berlabel demo, komposisi sama dengan seed v1.1 Space
  (program/agenda/tugas/dokumen contoh), semua `is_seed=true`, tanggal
  relatif terhadap `workspaces.created_at`.
- Dijalankan **hanya** di proyek dev/staging (atau workspace demo terpisah
  bila nobi meminta — G1-Q4). **Tidak pernah di proyek produksi**
  (G1-R15/R16). Seed bersifat idempotent (hanya isi yang kosong — M-6).
- Seed produksi = TIDAK ADA (produksi mulai kosong + panduan 3 langkah).

## 0006 — Billing manual (11 tabel)

```sql
CREATE TABLE subscription_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module_type text NOT NULL CHECK (module_type IN ('candidate','village_governance')),
  plan_code text NOT NULL UNIQUE,          -- mis. 'candidate-3m'
  plan_name text NOT NULL,
  duration_months int NOT NULL CHECK (duration_months > 0),
  currency text NOT NULL DEFAULT 'IDR',
  is_active boolean NOT NULL DEFAULT true, -- katalog aktif (bukan harga)
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE subscription_price_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL REFERENCES subscription_plans(id),
  total_amount bigint NOT NULL CHECK (total_amount > 0),       -- rupiah integer
  installment_amount bigint,                                   -- per cicilan (Governance)
  installment_count int,                                       -- 12 (Governance)
  currency text NOT NULL DEFAULT 'IDR',
  terms_version text NOT NULL,                                  -- versi syarat yang berlaku
  features jsonb NOT NULL DEFAULT '{}'::jsonb,                  -- snapshot fitur
  is_published boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  published_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
  -- IMMUTABLE setelah published: tanpa policy UPDATE untuk peran aplikasi;
  -- perubahan harga = baris baru.
);

CREATE TABLE subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id),              -- customer/pembeli
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  module_type text NOT NULL CHECK (module_type IN ('candidate','village_governance')),
  plan_id uuid NOT NULL REFERENCES subscription_plans(id),
  plan_code_snapshot text NOT NULL,                            -- immutable
  plan_name_snapshot text NOT NULL,
  duration_months int NOT NULL,
  contract_starts_at timestamptz,                              -- diisi saat aktivasi
  contract_ends_at timestamptz,                                -- starts_at + duration
  status text NOT NULL DEFAULT 'pending_payment' CHECK (status IN (
    'pending_payment','scheduled','active','grace_period','past_due',
    'suspended','expired','cancelled','archived')),
  billing_frequency text NOT NULL CHECK (billing_frequency IN ('upfront','installment')),
  contract_amount bigint NOT NULL CHECK (contract_amount > 0),
  installment_amount bigint,
  installment_count int,
  currency text NOT NULL DEFAULT 'IDR',
  price_version_id uuid NOT NULL REFERENCES subscription_price_versions(id),
  renewal_mode text NOT NULL DEFAULT 'manual' CHECK (renewal_mode IN ('manual','automatic')),
  auto_renew_enabled boolean NOT NULL DEFAULT false,
  auto_renew_consent_at timestamptz,
  terms_version text NOT NULL,
  grace_period_days int NOT NULL DEFAULT 7,
  payment_method text NOT NULL DEFAULT 'manual_transfer' CHECK (payment_method IN ('manual_transfer')),
  idempotency_key text NOT NULL UNIQUE,
  manual_payment_instructions_version text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE subscription_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  invoice_number text NOT NULL UNIQUE,                         -- KD-YYYYMM-XXXX
  amount bigint NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'IDR',
  due_at timestamptz NOT NULL,
  payment_window_ends_at timestamptz NOT NULL,                 -- batas bayar manual
  status text NOT NULL DEFAULT 'pending' CHECK (status IN (
    'draft','pending','paid','failed','void','refunded','partially_refunded','overdue')),
  paid_at timestamptz,
  void_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE subscription_installments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  installment_number int NOT NULL CHECK (installment_number BETWEEN 1 AND 12),
  invoice_id uuid REFERENCES subscription_invoices(id),
  amount bigint NOT NULL CHECK (amount > 0),
  due_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN (
    'pending','paid','failed','overdue','waived','refunded')),
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (subscription_id, installment_number)
);

CREATE TABLE subscription_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL REFERENCES subscription_invoices(id) ON DELETE CASCADE,
  amount bigint NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'IDR',
  method text NOT NULL DEFAULT 'manual_transfer' CHECK (method IN ('manual_transfer')),
  proof_storage_path text,                                     -- bucket payment-proofs
  proof_uploaded_at timestamptz,
  bank_reference_note text CHECK (bank_reference_note IS NULL OR char_length(bank_reference_note) <= 200),
  verification_status text NOT NULL DEFAULT 'pending_verification' CHECK (
    verification_status IN ('pending_verification','verified','rejected')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','rejected')),
  verified_by uuid REFERENCES auth.users(id),
  verified_at timestamptz,
  approved_by uuid REFERENCES auth.users(id),
  approved_at timestamptz,
  rejection_reason text CHECK (rejection_reason IS NULL OR rejection_reason IN (
    'amount_mismatch','proof_unreadable','no_matching_transfer','duplicate_payment','other')),
  rejection_note text CHECK (rejection_note IS NULL OR char_length(rejection_note) <= 500),
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (verified_by IS NULL OR verified_by <> approved_by OR approved_by IS NULL)  -- dual-control (T-14)
);

CREATE TABLE subscription_renewal_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  actor_user_id uuid NOT NULL REFERENCES auth.users(id),
  consented_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  terms_version text NOT NULL,
  price_version_id uuid REFERENCES subscription_price_versions(id),
  renewal_amount bigint,
  billing_method_ref text,      -- di MVP manual: 'manual_transfer' (tanpa token pembayaran)
  cancellation_cutoff_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE subscription_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  actor_user_id uuid REFERENCES auth.users(id),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE module_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  module_key text NOT NULL,
  subscription_id uuid NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  feature_key text NOT NULL DEFAULT 'full_access',
  granted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  UNIQUE (workspace_id, module_key, subscription_id, feature_key)
);

CREATE TABLE subscription_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  invoice_id uuid REFERENCES subscription_invoices(id),
  requested_by uuid NOT NULL REFERENCES auth.users(id),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 1000),
  amount bigint NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','approved','rejected','processed')),
  processed_by uuid REFERENCES auth.users(id),
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE subscription_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES subscriptions(id),
  invoice_id uuid REFERENCES subscription_invoices(id),
  payment_id uuid REFERENCES subscription_payments(id),
  actor_user_id uuid REFERENCES auth.users(id),
  action text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sub_audit_ws_created_idx ON subscription_audit_logs (workspace_id, created_at DESC);
```

**Ditunda (tidak dibuat di Gate 2):** `payment_webhook_events` (menunggu
provider), `subscription_addons` (menunggu add-on pertama). Skema keduanya
sudah dirancang di BILLING_SPEC §10; dibuat saat dibutuhkan, tanpa mengubah
tabel di atas.

## 0007 — Fondasi sinkron

```sql
CREATE TABLE sync_operations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  op_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id),
  entity_type text NOT NULL CHECK (entity_type IN (
    'task','event','program','document_meta','vision_mission_item','candidate_profile')),
  entity_id uuid,
  operation text NOT NULL CHECK (operation IN ('create','update','change_status','cancel','archive')),
  result text NOT NULL CHECK (result IN ('applied','conflicted','rejected')),
  result_detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, op_id)
);
CREATE INDEX sync_ops_ws_created_idx ON sync_operations (workspace_id, created_at DESC);

CREATE TABLE sync_conflicts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  client_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  server_version int NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN (
    'open','resolved_keep_server','resolved_keep_client','resolved_merged')),
  resolved_by uuid REFERENCES auth.users(id),
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sync_conflicts_ws_status_idx ON sync_conflicts (workspace_id, status, created_at DESC);

-- Watermark pull memakai updated_at + id (indeks sudah ada di 0002:
-- tasks/events/programs/documents memakai (workspace_id, updated_at) —
-- tambahkan bila belum tercakup):
CREATE INDEX tasks_ws_updated_idx ON tasks (workspace_id, updated_at, id);
CREATE INDEX events_ws_updated_idx ON events (workspace_id, updated_at, id);
CREATE INDEX programs_ws_updated_idx ON programs (workspace_id, updated_at, id);
CREATE INDEX documents_ws_updated_idx ON documents (workspace_id, updated_at, id);
```

## Uji migrasi (Gate 2, sebelum dianggap selesai)

1. Migrasi 0001–0007 berjalan berurutan di proyek Supabase **test/staging**
   (bukan produksi) tanpa error; rollback (down) tersedia per file.
2. RLS: kasus uji §7 `gate2-backend.md` (lintas-workspace, eskalasi peran,
   Auditor read-only, dokumen `public` tidak bocor, `token_hash` tidak
   bisa di-SELECT, service-role tidak di bundle).
3. `subscription_price_versions` immutable setelah publish (UPDATE ditolak
   peran aplikasi).
4. Dual-control: `verified_by = approved_by` ditolak (CHECK + aksi server).
5. `vision_one_per_workspace` menolak visi kedua.
6. Seed 0005 hanya jalan di dev/staging; produksi tetap kosong.
