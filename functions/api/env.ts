export interface Env {
  DB: D1Database;
  PHOTOS?: R2Bucket;
  SESSION_SECRET?: string;
  ALLOW_REGISTRATION?: string;
  INVITE_CODE?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
}

export type Role = 'manager' | 'foreman' | 'owner';

export interface AuthContext {
  role: Role;
  userId?: string;
  projectId?: string;
  tokenVersion?: string; // 16-char prefix of active token hash for instant revocation
}

export interface ProjectRow {
  id: string;
  manager_id: string;
  name: string;
  location: string;
  build_mode: 'turnkey' | 'self_managed';
  share_materials_with_owner: number;
  share_payroll_with_owner: number;
  contract_amount_centavos: number;
  downpayment_pct_bps: number;
  downpayment_paid_centavos: number;
  retention_pct_bps: number;
  default_cutoff_mode: 'mon_sat' | 'mon_sun';
  sunday_multiplier_bps: number;
  foreman_token_hash: string;
  foreman_pin_hash: string | null;
  owner_token_hash: string;
  owner_pin_hash: string | null;
  status: 'active' | 'completed' | 'archived';
  created_at: string;
}
