-- ============================================================================
-- Kadesa — Gate 2 — Migrasi 0004: Billing & langganan (PEMBAYARAN MANUAL)
-- ============================================================================
-- Urutan   : 0004 dari 0006. Prasyarat: 0001–0003 sudah jalan.
-- Sumber   : Gate 1 §3.1 (13 tabel billing, G1-R17), DATA_MODEL.md §8,
--            BILLING_SUBSCRIPTION_SPEC.md v1.0, G1-Q1 yang DIPILIH nobi
--            2026-12-08: (d) MANUAL — transfer + verifikasi manual oleh
--            owner, TANPA provider otomatis di MVP.
-- Konsekuensi mode MANUAL (mengikat):
--   * TIDAK ada integrasi provider pembayaran, TIDAK ada webhook provider,
--     TIDAK ada auto-charge. Tabel payment_webhook_events tetap dibuat
--     (bagian dari 13 tabel) untuk masa depan, tetapi di mode manual TIDAK
--     ada baris yang ditulis oleh webhook; verifikasi pembayaran dicatat di
--     subscription_payments (verification_status) + subscription_audit_logs.
--   * Status pembayaran hanya berubah dari (a) rekonsiliasi manual
--     sudah diverifikasi oleh admin/owner (dual-control, T-14) atau (b) webhook
--     provider bila kelak ada provider — bukan dari redirect browser.
--   * Semua nominal = BIGINT rupiah (IDR). Snapshot harga kontrak immutable.
--   * subscription, invoice, payment, installment punya status independen.
-- Catatan  : RLS + policy disertakan dalam migrasi yang sama (ADR 0004).
--            Penulisan finansial (checkout, verifikasi, refund) adalah
--            operasi server-only: tidak ada policy INSERT/UPDATE untuk peran
--            aplikasi kecuali consent auto-renew oleh Owner (lihat bawah).
--            Server Action memakai service-role key di sisi server.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- subscription_plans — katalog paket (locked, BILLING_SPEC §2).
-- ----------------------------------------------------------------------------
create table if not exists public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  module_type text not null check (module_type in ('candidate', 'village_governance')),
  plan_code text not null unique,
  plan_name text not null,
  duration_months int not null check (duration_months > 0),
  billing_frequency text not null default 'upfront'
    check (billing_frequency in ('upfront', 'installment')),
  currency text not null default 'IDR',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_subscription_plans_updated_at
  before update on public.subscription_plans
  for each row execute function public.set_updated_at();

alter table public.subscription_plans enable row level security;
-- Katalog harga boleh dibaca publik (untuk halaman harga/checkout).
create policy subscription_plans_select on public.subscription_plans
  for select using (true);
-- Terbit/ubah katalog: admin server-only (tidak ada policy tulis).

-- ----------------------------------------------------------------------------
-- subscription_price_versions — snapshot harga immutable per versi.
-- Perubahan katalog hanya memengaruhi checkout baru (BILLING_SPEC §2).
-- ----------------------------------------------------------------------------
create table if not exists public.subscription_price_versions (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.subscription_plans (id),
  version_number int not null,
  total_amount bigint not null check (total_amount >= 0),
  installment_amount bigint,
  installment_count int not null default 1 check (installment_count >= 1),
  currency text not null default 'IDR',
  features jsonb not null default '{}'::jsonb,
  effective_from timestamptz not null default now(),
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  unique (plan_id, version_number)
);
-- Hanya satu versi current per plan (partial unique index).
create unique index if not exists uq_price_version_current_per_plan
  on public.subscription_price_versions (plan_id) where is_current = true;

alter table public.subscription_price_versions enable row level security;
create policy subscription_price_versions_select on public.subscription_price_versions
  for select using (true);

-- ----------------------------------------------------------------------------
-- subscriptions — kontrak langganan (DATA_MODEL.md §8: seluruh field wajib).
-- ----------------------------------------------------------------------------
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  module_type text not null check (module_type in ('candidate', 'village_governance')),
  plan_id uuid not null references public.subscription_plans (id),
  plan_code_snapshot text not null,
  plan_name_snapshot text not null,
  duration_months int not null check (duration_months > 0),
  contract_starts_at timestamptz,
  contract_ends_at timestamptz,
  status text not null default 'pending_payment'
    check (status in ('pending_payment', 'scheduled', 'active', 'grace_period',
                      'past_due', 'suspended', 'expired', 'cancelled', 'archived')),
  billing_frequency text not null default 'upfront'
    check (billing_frequency in ('upfront', 'installment')),
  contract_amount bigint not null check (contract_amount >= 0),
  installment_amount bigint,
  installment_count int not null default 1 check (installment_count >= 1),
  currency text not null default 'IDR',
  price_version_id uuid references public.subscription_price_versions (id),
  renewal_mode text not null default 'manual'
    check (renewal_mode in ('manual', 'automatic')),
  auto_renew_enabled boolean not null default false,
  auto_renew_consent_at timestamptz,
  terms_version text not null default 'v1.0',
  grace_period_days int not null default 7 check (grace_period_days >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (contract_ends_at is null or contract_starts_at is null or contract_ends_at > contract_starts_at),
  -- Candidate tidak pernah auto-renew (BILLING_SPEC §4).
  check (module_type <> 'candidate' or auto_renew_enabled = false)
);
create index if not exists idx_subscriptions_ws on public.subscriptions (workspace_id, status);
create index if not exists idx_subscriptions_user on public.subscriptions (user_id, status);
create trigger trg_subscriptions_updated_at
  before update on public.subscriptions
  for each row execute function public.set_updated_at();

alter table public.subscriptions enable row level security;
-- Baca: Owner workspace, atau anggota dengan capability billing (T-3).
-- Anggota tim biasa TIDAK melihat info billing.
create policy subscriptions_select on public.subscriptions
  for select using (public.has_billing_access(workspace_id));
-- Tulis: server-only (checkout / rekonsiliasi / job). Tidak ada policy tulis
-- untuk peran aplikasi.

-- ----------------------------------------------------------------------------
-- subscription_invoices — header invoice (status independen dari subscription).
-- ----------------------------------------------------------------------------
create table if not exists public.subscription_invoices (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  invoice_number text not null unique,
  amount bigint not null check (amount >= 0),
  currency text not null default 'IDR',
  status text not null default 'draft'
    check (status in ('draft', 'pending', 'paid', 'failed', 'void', 'refunded', 'partially_refunded', 'overdue')),
  due_at timestamptz,
  paid_at timestamptz,
  period_starts_at timestamptz,
  period_ends_at timestamptz,
  -- Jejak manual: nomor referensi transfer yang dicantumkan pelanggan.
  manual_reference text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_subscription_invoices_sub on public.subscription_invoices (subscription_id, created_at desc);
create index if not exists idx_subscription_invoices_ws on public.subscription_invoices (workspace_id, status);
create trigger trg_subscription_invoices_updated_at
  before update on public.subscription_invoices
  for each row execute function public.set_updated_at();

alter table public.subscription_invoices enable row level security;
create policy subscription_invoices_select on public.subscription_invoices
  for select using (public.has_billing_access(workspace_id));

-- ----------------------------------------------------------------------------
-- subscription_installments — jadwal cicilan (Governance 12x).
-- Unique (subscription_id, installment_number) mencegah duplikat.
-- ----------------------------------------------------------------------------
create table if not exists public.subscription_installments (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  installment_number int not null check (installment_number >= 1),
  invoice_id uuid references public.subscription_invoices (id) on delete set null,
  amount bigint not null check (amount >= 0),
  currency text not null default 'IDR',
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'failed', 'overdue', 'waived', 'refunded')),
  due_at timestamptz not null,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (subscription_id, installment_number)
);
create index if not exists idx_subscription_installments_sub on public.subscription_installments (subscription_id, installment_number);
create trigger trg_subscription_installments_updated_at
  before update on public.subscription_installments
  for each row execute function public.set_updated_at();

alter table public.subscription_installments enable row level security;
create policy subscription_installments_select on public.subscription_installments
  for select using (public.has_billing_access(workspace_id));

-- ----------------------------------------------------------------------------
-- subscription_payments — pembayaran YANG SUDAH DIVERIFIKASI (mode manual).
-- payment_method default 'manual_transfer'. Bukti bayar disimpan sebagai
-- path objek di bucket privat kadesa-payment-proofs (bukan file mentah di DB).
-- verification_status: pending → verified / rejected (verifikasi manual,
-- dual-control T-14: verified_by dicatat; Server Action menegakkan bahwa
-- pemverifikasi bukan pencatat pembayaran yang sama bila memungkinkan).
-- provider_transaction_id dibiarkan NULL di mode manual; kolom dipertahankan
-- untuk masa depan (unique bila terisi — duplikat provider dicegah).
-- ----------------------------------------------------------------------------
create table if not exists public.subscription_payments (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  invoice_id uuid references public.subscription_invoices (id) on delete set null,
  installment_id uuid references public.subscription_installments (id) on delete set null,
  amount bigint not null check (amount > 0),
  currency text not null default 'IDR',
  payment_method text not null default 'manual_transfer'
    check (payment_method in ('manual_transfer', 'provider')),
  transfer_reference text,
  proof_storage_path text,
  verification_status text not null default 'pending'
    check (verification_status in ('pending', 'verified', 'rejected')),
  verified_by uuid,
  verified_at timestamptz,
  verification_notes text,
  recorded_by uuid,
  provider_transaction_id text,
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists uq_payments_provider_txn
  on public.subscription_payments (provider_transaction_id)
  where provider_transaction_id is not null;
create index if not exists idx_subscription_payments_sub on public.subscription_payments (subscription_id, created_at desc);
create trigger trg_subscription_payments_updated_at
  before update on public.subscription_payments
  for each row execute function public.set_updated_at();

alter table public.subscription_payments enable row level security;
create policy subscription_payments_select on public.subscription_payments
  for select using (public.has_billing_access(workspace_id));

-- ----------------------------------------------------------------------------
-- payment_webhook_events — envelope event provider (DITUNDA di mode manual).
-- Tabel dibuat sesuai daftar 13 tabel; di mode manual TIDAK ADA penulis.
-- Bila kelak ada provider: ingestion server-only, idempotency key unik,
-- signature_valid wajib dicek sebelum memproses; jangan simpan secret.
-- ----------------------------------------------------------------------------
create table if not exists public.payment_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_event_id text not null,
  idempotency_key text not null unique,
  payload jsonb not null default '{}'::jsonb,
  signature_valid boolean,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (provider, provider_event_id)
);

alter table public.payment_webhook_events enable row level security;
-- Tidak ada policy untuk peran aplikasi sama sekali (server-only total).

-- ----------------------------------------------------------------------------
-- subscription_renewal_consents — consent auto-renew (opt-in eksplisit).
-- Candidate: tidak ada auto-renew, jadi tidak ada consent Candidate yang valid.
-- ----------------------------------------------------------------------------
create table if not exists public.subscription_renewal_consents (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  actor_user_id uuid not null,
  consent_at timestamptz not null default now(),
  terms_version text not null,
  price_version_id uuid references public.subscription_price_versions (id),
  renewal_amount bigint not null check (renewal_amount >= 0),
  currency text not null default 'IDR',
  billing_method_reference text,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_renewal_consents_sub on public.subscription_renewal_consents (subscription_id, consent_at desc);

alter table public.subscription_renewal_consents enable row level security;
create policy subscription_renewal_consents_select on public.subscription_renewal_consents
  for select using (public.has_billing_access(workspace_id));
-- Consent dicatat oleh Owner sendiri (opt-in eksplisit, tidak prechecked).
create policy subscription_renewal_consents_insert on public.subscription_renewal_consents
  for insert with check (
    public.is_workspace_owner(workspace_id) and actor_user_id = auth.uid()
  );
-- Pencabutan (revoke) oleh Owner: hanya boleh mengisi revoked_at.
create policy subscription_renewal_consents_update on public.subscription_renewal_consents
  for update using (public.is_workspace_owner(workspace_id))
  with check (public.is_workspace_owner(workspace_id));

-- ----------------------------------------------------------------------------
-- subscription_events — riwayat lifecycle langganan (append-only).
-- ----------------------------------------------------------------------------
create table if not exists public.subscription_events (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  event_type text not null,
  actor_user_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_subscription_events_sub on public.subscription_events (subscription_id, created_at desc);

alter table public.subscription_events enable row level security;
create policy subscription_events_select on public.subscription_events
  for select using (public.has_billing_access(workspace_id));
create trigger trg_subscription_events_immutable
  before update or delete on public.subscription_events
  for each row execute function public.forbid_audit_mutation();

-- ----------------------------------------------------------------------------
-- module_entitlements — hak akses modul dari langganan yang valid.
-- Satu modul tidak pernah memberi hak ke modul lain (BILLING_SPEC §7).
-- ----------------------------------------------------------------------------
create table if not exists public.module_entitlements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  module_key text not null references public.modules (key),
  subscription_id uuid references public.subscriptions (id) on delete set null,
  status text not null default 'active'
    check (status in ('active', 'suspended', 'expired', 'revoked')),
  features jsonb not null default '{}'::jsonb,
  granted_at timestamptz not null default now(),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, module_key)
);
create trigger trg_module_entitlements_updated_at
  before update on public.module_entitlements
  for each row execute function public.set_updated_at();

alter table public.module_entitlements enable row level security;
create policy module_entitlements_select on public.module_entitlements
  for select using (public.is_active_member(workspace_id));

-- ----------------------------------------------------------------------------
-- subscription_refunds — permintaan & hasil refund (jejak eksplisit).
-- ----------------------------------------------------------------------------
create table if not exists public.subscription_refunds (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  payment_id uuid references public.subscription_payments (id) on delete set null,
  amount bigint not null check (amount > 0),
  currency text not null default 'IDR',
  reason text,
  status text not null default 'requested'
    check (status in ('requested', 'approved', 'rejected', 'completed', 'failed')),
  requested_by uuid,
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_subscription_refunds_updated_at
  before update on public.subscription_refunds
  for each row execute function public.set_updated_at();

alter table public.subscription_refunds enable row level security;
create policy subscription_refunds_select on public.subscription_refunds
  for select using (public.has_billing_access(workspace_id));

-- ----------------------------------------------------------------------------
-- subscription_addons — add-on opsional masa depan (belum wajib saat launch).
-- ----------------------------------------------------------------------------
create table if not exists public.subscription_addons (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  addon_code text not null,
  addon_name text not null,
  amount bigint not null check (amount >= 0),
  currency text not null default 'IDR',
  status text not null default 'active'
    check (status in ('active', 'cancelled', 'expired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_subscription_addons_updated_at
  before update on public.subscription_addons
  for each row execute function public.set_updated_at();

alter table public.subscription_addons enable row level security;
create policy subscription_addons_select on public.subscription_addons
  for select using (public.has_billing_access(workspace_id));

-- ----------------------------------------------------------------------------
-- subscription_audit_logs — jejak audit kontrak & keuangan (append-only).
-- Mencatat checkout, snapshot harga, consent, verifikasi manual, suspensi,
-- refund, dan penyesuaian admin (BILLING_SPEC §12).
-- ----------------------------------------------------------------------------
create table if not exists public.subscription_audit_logs (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid references public.subscriptions (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  actor_user_id uuid,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_subscription_audit_logs_ws on public.subscription_audit_logs (workspace_id, created_at desc);

alter table public.subscription_audit_logs enable row level security;
create policy subscription_audit_logs_select on public.subscription_audit_logs
  for select using (public.has_billing_access(workspace_id));
create trigger trg_subscription_audit_logs_immutable
  before update or delete on public.subscription_audit_logs
  for each row execute function public.forbid_audit_mutation();

-- ----------------------------------------------------------------------------
-- Seed katalog harga TERKUNCI (BILLING_SPEC §2) + versi harga v1.
-- Ini data katalog platform (bukan data demo pengguna); aman diulang.
-- Nominal dalam rupiah (BIGINT). Candidate: tanpa auto-renew.
-- ----------------------------------------------------------------------------
insert into public.subscription_plans
  (module_type, plan_code, plan_name, duration_months, billing_frequency, currency, is_active)
values
  ('candidate', 'candidate-3m',  'Candidate Starter',           3,  'upfront',     'IDR', true),
  ('candidate', 'candidate-6m',  'Candidate Standard',          6,  'upfront',     'IDR', true),
  ('candidate', 'candidate-9m',  'Candidate Extended',          9,  'upfront',     'IDR', true),
  ('candidate', 'candidate-12m', 'Candidate Full Preparation', 12,  'upfront',     'IDR', true),
  ('village_governance', 'governance-12m-upfront',     'Village Governance Annual', 12, 'upfront',     'IDR', true),
  ('village_governance', 'governance-12m-installment',  'Village Governance Annual Cicilan', 12, 'installment', 'IDR', true),
  ('candidate', 'candidate-ext-1m', 'Candidate Extension 1 Bulan', 1, 'upfront', 'IDR', true),
  ('candidate', 'candidate-ext-3m', 'Candidate Extension 3 Bulan', 3, 'upfront', 'IDR', true),
  ('candidate', 'candidate-ext-6m', 'Candidate Extension 6 Bulan', 6, 'upfront', 'IDR', true)
on conflict (plan_code) do nothing;

insert into public.subscription_price_versions
  (plan_id, version_number, total_amount, installment_amount, installment_count, currency, is_current)
select p.id, 1,
  case p.plan_code
    when 'candidate-3m'  then 899000
    when 'candidate-6m'  then 1490000
    when 'candidate-9m'  then 1990000
    when 'candidate-12m' then 2390000
    when 'governance-12m-upfront'    then 3600000
    when 'governance-12m-installment' then 4200000
    when 'candidate-ext-1m' then 199000
    when 'candidate-ext-3m' then 499000
    when 'candidate-ext-6m' then 899000
  end,
  case p.plan_code when 'governance-12m-installment' then 350000 else null end,
  case p.plan_code when 'governance-12m-installment' then 12 else 1 end,
  'IDR', true
from public.subscription_plans p
on conflict (plan_id, version_number) do nothing;

-- ============================================================================
-- Akhir 0004. Tabel billing: subscription_plans,
-- subscription_price_versions, subscriptions, subscription_invoices,
-- subscription_installments, subscription_payments, payment_webhook_events,
-- subscription_renewal_consents, subscription_events, module_entitlements,
-- subscription_refunds, subscription_addons, subscription_audit_logs
-- (13 tabel). Total kumulatif: 29 tabel.
-- Lanjut: 0005_rls_storage.sql
-- ============================================================================
