/** Wire formats from the supplied FRONTEND_API_CONTRACT.md. */
export type ChannelId = 1 | 2 | 3 | 4;
export type RelayTarget = `relay${ChannelId}`;
export type CommandTarget = 'led' | RelayTarget;
export type Commands = Record<CommandTarget, boolean>;
export type RelayReports = Partial<Record<RelayTarget, boolean>>;
export type HistoryRange = 'today' | 'yesterday' | '7d' | '30d';

export interface ChannelInput {
  ch: ChannelId;
  v: number;
  i: number;
  p: number;
  temperature_c: number | null;
  /** Puncak arus dan lama lonjakan saat relay baru menyala (firmware baru). */
  startup?: { peak_a: number; duration_ms: number | null } | null;
}

/** Normalized internally; the legacy input may omit optional report fields. */
export interface IngestPayload {
  kanal: ChannelInput[];
  led_on: boolean;
  relay_on: RelayReports;
  rssi: number | null;
  uptime_s: number | null;
}

export interface Measurement {
  created_at: string;
  channel: ChannelId;
  voltage_v: number;
  current_a: number;
  power_w: number;
  temperature_c?: number | null;
  relay_on?: boolean | null;
}

export interface DeviceStatus {
  online: boolean;
  last_seen?: string;
  led_on?: boolean;
  rssi?: number | null;
  uptime_s?: number | null;
}

export interface MeasurementResponse {
  server_time: string;
  status: DeviceStatus;
  perintah: Commands;
  data: Measurement[];
}

export interface CommandRequest { target: CommandTarget; nilai: boolean }
export interface CommandResponse { ok: true; perintah: Commands }
export interface SessionUser { username: string; role: 'admin' }
export interface LoginResponse { token: string; expires_in: 43200; user: SessionUser }

export interface SharedSettings {
  totalThresholdW: number;
  tariffPerKwh: number;
  cooldownSeconds: number;
  channelNames: Record<ChannelId, string>;
  channelThresholds: Record<ChannelId, number>;
}

export type BackendEnv = Record<string, string | undefined>;
export type RpcName = 'dc_health' | 'dc_ingest' | 'dc_command' | 'dc_snapshot' |
  'dc_history' | 'dc_settings' | 'dc_set_settings' | 'dc_alerts' |
  'dc_alert_action' | 'dc_activities' |
  'dc_upsert_user' | 'dc_user_for_login' | 'dc_record_login_attempt' |
  'dc_create_session' | 'dc_verify_session' | 'dc_revoke_session' |
  'dc_telegram_status' | 'dc_telegram_create_link' | 'dc_telegram_complete_link' |
  'dc_telegram_disconnect' | 'dc_telegram_pending_notifications' | 'dc_telegram_mark_notified' |
  'dc_engine_load' | 'dc_engine_save' | 'dc_learning' | 'dc_learning_set' | 'dc_learning_event_action' |
  'dc_learning_mark_notified' | 'dc_rule_change' | 'dc_daily_energy' | 'dc_extra' | 'dc_forecast_save' | 'dc_forecast_log';
export interface Database {
  rpc(name: RpcName, params?: Record<string, unknown>): Promise<unknown>;
}

export type RequestHandler = (request: Request) => Promise<Response>;
export interface AppOptions {
  env?: BackendEnv;
  db?: Database;
  now?: () => number;
  logger?: Pick<Console, 'error'>;
  delay?: (milliseconds: number) => Promise<void>;
  telegramFetch?: typeof fetch;
}
