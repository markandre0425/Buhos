-- Philippine Residential Construction Ops PWA (Buhos)
-- All money values are integer centavos (100 = ₱1.00).
-- All percentages & multipliers are integer basis points (1000 = 10.00%, 10000 = 1.00x).

PRAGMA foreign_keys = ON;

-- 1. Core & Auth
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  manager_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  build_mode TEXT NOT NULL DEFAULT 'turnkey' CHECK (build_mode IN ('turnkey', 'self_managed')),
  share_materials_with_owner INTEGER NOT NULL DEFAULT 0 CHECK (share_materials_with_owner IN (0, 1)),
  share_payroll_with_owner INTEGER NOT NULL DEFAULT 0 CHECK (share_payroll_with_owner IN (0, 1)),
  contract_amount_centavos INTEGER NOT NULL DEFAULT 0 CHECK (contract_amount_centavos >= 0),
  downpayment_pct_bps INTEGER NOT NULL DEFAULT 2000 CHECK (downpayment_pct_bps >= 0 AND downpayment_pct_bps <= 10000),
  downpayment_paid_centavos INTEGER NOT NULL DEFAULT 0 CHECK (downpayment_paid_centavos >= 0),
  retention_pct_bps INTEGER NOT NULL DEFAULT 1000 CHECK (retention_pct_bps >= 0 AND retention_pct_bps <= 10000),
  default_cutoff_mode TEXT NOT NULL DEFAULT 'mon_sat' CHECK (default_cutoff_mode IN ('mon_sat', 'mon_sun')),
  sunday_multiplier_bps INTEGER NOT NULL DEFAULT 10000 CHECK (sunday_multiplier_bps >= 10000),
  foreman_token_hash TEXT NOT NULL UNIQUE,
  foreman_pin_hash TEXT,
  owner_token_hash TEXT NOT NULL UNIQUE,
  owner_pin_hash TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'archived')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS pin_attempts (
  rate_key TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 2. Module 3 Milestones (defined before M1/M2 so foreign keys resolve cleanly)
CREATE TABLE IF NOT EXISTS milestones (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL,
  name TEXT NOT NULL,
  weight_bps INTEGER NOT NULL CHECK (weight_bps >= 0 AND weight_bps <= 10000),
  accomplished_bps INTEGER NOT NULL DEFAULT 0 CHECK (accomplished_bps >= 0 AND accomplished_bps <= 10000),
  material_budget_centavos INTEGER NOT NULL DEFAULT 0 CHECK (material_budget_centavos >= 0),
  labor_budget_centavos INTEGER NOT NULL DEFAULT 0 CHECK (labor_budget_centavos >= 0),
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'active', 'completed'))
);

-- 3. Module 1: Hardware Canvass, BOM & DR Receiving
CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  delivery_fee_centavos INTEGER NOT NULL DEFAULT 0 CHECK (delivery_fee_centavos >= 0),
  free_delivery_threshold_centavos INTEGER CHECK (free_delivery_threshold_centavos IS NULL OR free_delivery_threshold_centavos >= 0)
);

CREATE TABLE IF NOT EXISTS bom_items (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  milestone_id TEXT NOT NULL REFERENCES milestones(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  quantity REAL NOT NULL CHECK (quantity > 0),
  estimated_unit_centavos INTEGER NOT NULL DEFAULT 0 CHECK (estimated_unit_centavos >= 0),
  status TEXT NOT NULL DEFAULT 'canvassing' CHECK (status IN ('canvassing', 'po_approved', 'partially_received', 'received'))
);

CREATE TABLE IF NOT EXISTS supplier_quotes (
  id TEXT PRIMARY KEY,
  bom_item_id TEXT NOT NULL REFERENCES bom_items(id) ON DELETE CASCADE,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  unit_price_centavos INTEGER NOT NULL CHECK (unit_price_centavos >= 0),
  is_selected INTEGER NOT NULL DEFAULT 0 CHECK (is_selected IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (bom_item_id, supplier_id)
);

CREATE TABLE IF NOT EXISTS delivery_receipts (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  bom_item_id TEXT NOT NULL REFERENCES bom_items(id) ON DELETE RESTRICT,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  milestone_id TEXT NOT NULL REFERENCES milestones(id) ON DELETE RESTRICT,
  dr_number TEXT NOT NULL DEFAULT '',
  qty_received REAL NOT NULL CHECK (qty_received > 0),
  unit_price_centavos INTEGER NOT NULL CHECK (unit_price_centavos >= 0),
  total_centavos INTEGER NOT NULL CHECK (total_centavos >= 0),
  photo_r2_key TEXT,
  received_by_role TEXT NOT NULL CHECK (received_by_role IN ('manager', 'foreman')),
  idempotency_key TEXT UNIQUE,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 4. Module 2: Weekly Sueldo, Attendance & Vale
CREATE TABLE IF NOT EXISTS workers (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  trade TEXT NOT NULL,
  daily_rate_centavos INTEGER NOT NULL CHECK (daily_rate_centavos >= 0),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS payroll_runs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  sunday_multiplier_bps INTEGER NOT NULL DEFAULT 10000,
  total_gross_centavos INTEGER NOT NULL DEFAULT 0,
  total_vale_centavos INTEGER NOT NULL DEFAULT 0,
  total_net_centavos INTEGER NOT NULL DEFAULT 0,
  atm_breakdown_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'finalized')),
  finalized_at TEXT
);

CREATE TABLE IF NOT EXISTS attendance_logs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  worker_id TEXT NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  milestone_id TEXT NOT NULL REFERENCES milestones(id) ON DELETE RESTRICT,
  payroll_run_id TEXT REFERENCES payroll_runs(id) ON DELETE SET NULL,
  work_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('full', 'half', 'ot', 'absent')),
  ot_hours REAL NOT NULL DEFAULT 0 CHECK (ot_hours >= 0),
  idempotency_key TEXT UNIQUE,
  logged_by_role TEXT NOT NULL CHECK (logged_by_role IN ('manager', 'foreman')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (worker_id, work_date)
);

CREATE TABLE IF NOT EXISTS vale_entries (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  worker_id TEXT NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  payroll_run_id TEXT REFERENCES payroll_runs(id) ON DELETE SET NULL,
  vale_date TEXT NOT NULL,
  amount_centavos INTEGER NOT NULL CHECK (amount_centavos > 0),
  note TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT UNIQUE,
  logged_by_role TEXT NOT NULL CHECK (logged_by_role IN ('manager', 'foreman')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS payroll_run_items (
  id TEXT PRIMARY KEY,
  payroll_run_id TEXT NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
  worker_id TEXT NOT NULL REFERENCES workers(id) ON DELETE RESTRICT,
  days_worked REAL NOT NULL DEFAULT 0,
  sunday_days REAL NOT NULL DEFAULT 0,
  ot_hours REAL NOT NULL DEFAULT 0,
  daily_rate_centavos INTEGER NOT NULL DEFAULT 0,
  gross_centavos INTEGER NOT NULL DEFAULT 0,
  vale_deducted_centavos INTEGER NOT NULL DEFAULT 0,
  vale_carryover_centavos INTEGER NOT NULL DEFAULT 0,
  net_centavos INTEGER NOT NULL DEFAULT 0
);

-- 5. Module 3: Site Photos, Change Orders, Progress Billings, Payment Proofs & Unified Ledger
CREATE TABLE IF NOT EXISTS site_photos (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  milestone_id TEXT NOT NULL REFERENCES milestones(id) ON DELETE RESTRICT,
  caption TEXT NOT NULL DEFAULT '',
  r2_key TEXT NOT NULL,
  taken_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  uploaded_by_role TEXT NOT NULL CHECK (uploaded_by_role IN ('manager', 'foreman')),
  idempotency_key TEXT UNIQUE
);

CREATE TABLE IF NOT EXISTS progress_billings (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  billing_number INTEGER NOT NULL,
  accomplished_bps_snapshot INTEGER NOT NULL,
  gross_accomplished_centavos INTEGER NOT NULL,
  dp_recoupment_centavos INTEGER NOT NULL,
  retention_centavos INTEGER NOT NULL,
  prev_billings_centavos INTEGER NOT NULL,
  change_orders_centavos INTEGER NOT NULL,
  net_collectible_centavos INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'issued', 'approved', 'paid')),
  issued_at TEXT,
  approved_at TEXT,
  UNIQUE (project_id, billing_number)
);

CREATE TABLE IF NOT EXISTS change_orders (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  milestone_id TEXT REFERENCES milestones(id) ON DELETE SET NULL,
  billed_in_progress_billing_id TEXT REFERENCES progress_billings(id) ON DELETE SET NULL,
  co_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  base_cost_centavos INTEGER NOT NULL CHECK (base_cost_centavos >= 0),
  markup_bps INTEGER NOT NULL DEFAULT 1500 CHECK (markup_bps >= 0),
  total_centavos INTEGER NOT NULL CHECK (total_centavos >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  approved_at TEXT,
  UNIQUE (project_id, co_number)
);

CREATE TABLE IF NOT EXISTS payment_proofs (
  id TEXT PRIMARY KEY,
  progress_billing_id TEXT NOT NULL REFERENCES progress_billings(id) ON DELETE CASCADE,
  method TEXT NOT NULL CHECK (method IN ('bank_transfer', 'gcash', 'check', 'cash')),
  reference_no TEXT NOT NULL DEFAULT '',
  amount_centavos INTEGER NOT NULL CHECK (amount_centavos > 0),
  photo_r2_key TEXT,
  uploaded_by_role TEXT NOT NULL CHECK (uploaded_by_role IN ('manager', 'owner')),
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  milestone_id TEXT REFERENCES milestones(id) ON DELETE SET NULL,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('material_actual', 'labor_actual', 'owner_payment', 'retention_release')),
  source_table TEXT NOT NULL,
  source_id TEXT NOT NULL,
  amount_centavos INTEGER NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  entry_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_milestones_project ON milestones(project_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_bom_project ON bom_items(project_id, milestone_id);
CREATE INDEX IF NOT EXISTS idx_dr_project ON delivery_receipts(project_id, milestone_id);
CREATE INDEX IF NOT EXISTS idx_attendance_project_date ON attendance_logs(project_id, work_date);
CREATE INDEX IF NOT EXISTS idx_vale_project ON vale_entries(project_id, worker_id);
CREATE INDEX IF NOT EXISTS idx_ledger_project_type ON ledger_entries(project_id, entry_type, milestone_id);
