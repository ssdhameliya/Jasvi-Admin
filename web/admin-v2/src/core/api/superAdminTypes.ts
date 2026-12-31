/**
 * Exact Spring Boot response contracts for Super Admin Client Registry,
 * Inbound Leads, Plans, Commercial Settings, Workstations, Remote Access & Telemetry.
 *
 * NOTE: Raw SQL endpoints (/clients, /plans, /leads, /workstations, /users) return snake_case keys.
 * Record/Map.of endpoints (/stats, /commercial-settings, /remote-access/*, /system/telemetry) return camelCase.
 */

export interface RegistryClientRow {
  id: number;
  company_name?: string;
  company_code?: string;
  machine_id?: string;
  contact_person?: string;
  phone?: string;
  email?: string;
  tier?: string;
  max_users?: number;
  annual_fee?: number;
  issued_at?: string;
  valid_until?: string;
  status?: string;
  license_payload_enc?: string;
  notes?: string;
  row_version?: number;
  remote_url?: string;
  last_heartbeat_at?: string;
  client_version?: string;
  active_users_count?: number;
  today_total_seconds?: number;
  today_users_count?: number;
  features?: string;
  is_purchased?: boolean;
  deployment_mode?: string;
  allowed_deployment_modes?: string;
  url_pinned?: boolean;
  registered_users_count?: number;
  pending_registrations_count?: number;
  active_machines_count?: number;
  local_machines_count?: number;
  shared_machines_count?: number;
  active_machine_ids_summary?: string;
}

export interface RegistryStatsDto {
  totalClients?: number;
  activeClients?: number;
  expiringClients?: number;
  arr?: number;
}

export interface RegistryLeadRow {
  id: number;
  company_name?: string;
  contact_person?: string;
  phone?: string;
  email?: string;
  machine_id?: string;
  requested_tier?: string;
  requested_days?: number;
  utr_reference?: string;
  payment_amount?: number;
  remote_url?: string;
  notes?: string;
  status?: string;
  rejection_reason?: string;
  created_at?: string;
  reviewed_at?: string;
}

export interface RegistryPlanRow {
  id?: number;
  tier_code?: string;
  plan_name?: string;
  max_users?: number;
  annual_fee?: number;
  validity_days?: number;
  features?: string;
  display_order?: number;
  is_active?: boolean;
}

export interface CommercialSettingsDto {
  supportPhone?: string;
  supportEmail?: string;
  issuerBrand?: string;
  upiVpa?: string;
  payeeName?: string;
  gstRate?: number;
  whatsappTemplateLead?: string;
  whatsappTemplateIssued?: string;
  superAdminEmail?: string;
  superAdminWhatsapp?: string;
  serverPublicUrl?: string;
  oracleProdUrl?: string;
  oracleUatUrl?: string;
  signingKeyConfigured?: boolean;
  signingKeySource?: string;
  signingKeyEditable?: boolean;
  signingKeyStorageHint?: string;
  pqcSigningKeyConfigured?: boolean;
  pqcSigningKeyEditable?: boolean;
  pqcAlgorithm?: string;
}

export interface ClientUserActivityRow {
  id?: number;
  machine_id?: string;
  username: string;
  role_code?: string;
  work_date?: string;
  first_login_today?: string;
  last_logout_today?: string;
  last_heartbeat?: string;
  total_seconds_today?: number;
  is_active_now?: boolean | number;
  days_active?: number;
  session_count?: number;
  is_locked?: boolean | number;
  is_user_active?: boolean | number;
}

export interface WorkstationRow {
  id?: number;
  company_code?: string;
  company_name?: string;
  machine_id: string;
  client_platform?: string;
  client_version?: string;
  last_ip?: string;
  last_username?: string;
  last_role?: string;
  deployment_mode?: string;
  status?: string;
  last_seen_at?: string;
  active_now_count?: number;
}

export interface CompanyWorkstationsDto {
  success?: boolean;
  companyCode?: string;
  companyName?: string;
  tier?: string;
  maxUsers?: number;
  activeCount?: number;
  workstations?: WorkstationRow[];
}

export interface RemoteAccessStatusDto {
  status?: string;
  active?: boolean;
  url?: string;
  liveUrl?: string;
  uptimeSeconds?: number;
  port?: number;
  startedAt?: string;
  error?: string;
}

export interface ServerTelemetryDto {
  environment?: string;
  serverIp?: string;
  totalRamBytes?: number;
  availableRamBytes?: number;
  ramUsagePercent?: number;
  totalDiskBytes?: number;
  freeDiskBytes?: number;
  diskUsagePercent?: number;
  status?: string;
  timestamp?: string;
  jvmHeapUsedBytes?: number;
  jvmHeapMaxBytes?: number;
  swapTotalBytes?: number;
  swapFreeBytes?: number;
  processMemorySummary?: string;
}
