// Klien untuk fitur yang diproses server: Device Learning, otomatisasi, dan analisis energi.
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useGridWatch } from "@/context/GridWatchContext";
import type { ChannelId } from "@/types/gridwatch";
import { featuresDemo } from "./features-demo";

export interface Band {
  median: number;
  mad: number;
  scale: number;
  low: number;
  high: number;
}

export interface LearningEvent {
  id: string;
  channel: number;
  kind: string;
  severity: "info" | "warning" | "critical";
  title: string;
  message: string;
  details: Record<string, unknown>;
  openedAt: string;
  lastSeenAt: string;
  closedAt: string | null;
  readAt: string | null;
}

export interface ObservationReview {
  ready: boolean;
  reason: string | null;
  patterns: {
    index: number;
    samples: number;
    accepted: boolean;
    reason: string | null;
    current: Band | null;
  }[];
}

export interface ChannelLearning {
  status: "empty" | "calibrating" | "active" | "failed";
  kind: "single" | "multi" | "auto";
  message: string | null;
  calibration: {
    startedAt: number;
    collected: number;
    target: number;
    canFinish: boolean;
    preview: number[];
  } | null;
  profile: {
    createdAt: number;
    source: "calibration" | "new_pattern" | "observation" | "restore";
    samples: number;
    silhouette: number | null;
    patterns: { index: number; current: Band; power: Band; anchor: Band; n: number }[];
  } | null;
  canRestore: boolean;
  offer: { current: Band; power: Band; at: number } | null;
  detection: {
    window: number[];
    currentPattern: number | null;
    switches: number;
    last: { t: number; i: number; p: number; pattern: number | null; abnormal: boolean } | null;
    open: string[];
  };
  startup: {
    examples: number;
    needed: number;
    baseline: Band | null;
    last: { peak: number; durationMs: number | null; t: number } | null;
  };
  observation: {
    startedAt: number;
    hours: number;
    targetHours: number;
    normal: number;
    abnormal: number;
    events: number;
    done: boolean;
    review: ObservationReview;
  } | null;
  rules: {
    bandWidth: number;
    relativeFloor: number;
    windowSize: number;
    windowTrigger: number;
    minSilhouette: number;
    startupSkipMs: number;
  };
  serverTime: number;
  updatedAt: string;
}

export interface LearningResponse {
  serverTime: string;
  channels: Record<string, ChannelLearning>;
  events: LearningEvent[];
  samples: { t: string; i: number; p: number; relay: boolean | null }[];
}

export type RuleKind = "timer" | "schedule" | "power" | "total" | "energy" | "relay" | "shed";

export interface RuleConfig {
  kind: RuleKind;
  target: ChannelId;
  source: ChannelId;
  action: "on" | "off" | "notify";
  value: number;
  time: string;
  priority: 1 | 2 | 3;
}

export interface Rule {
  id: string;
  config: RuleConfig;
  state: { due?: number; wh?: number; lastFired?: number; day?: string };
  text: string;
}

export interface EnergyResponse {
  timezone: string;
  today: string;
  days: { day: string; channel: number; kwh: number; covered_s: number }[];
  budget: { dailyKwh: number | null; monthlyKwh: number | null } | null;
}

export interface ForecastLogRow {
  kind: "tomorrow" | "month_end" | "next_month";
  target: string;
  created_on: string;
  created_at: string;
  model: string;
  predicted_kwh: number;
  detail: Record<string, unknown>;
}

export interface ForecastSaveBody {
  rows: { kind: ForecastLogRow["kind"]; target: string; model: string; predicted_kwh: number; detail?: Record<string, unknown> }[];
  over: boolean;
  month?: string;
  predictedKwh?: number;
  budgetKwh?: number;
}

export class FeatureError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}

const MESSAGES: Record<string, string> = {
  fitur_belum_dipasang: "Jalankan fitur-tambahan.sql di database terlebih dahulu.",
  tidak_ada_tawaran: "Tawaran pola sudah tidak berlaku.",
  tidak_ada_profil_sebelumnya: "Belum ada profil sebelumnya.",
  sampel_belum_cukup: "Sampel belum cukup.",
  pola_belum_terpisah: "Pola belum terpisah dengan jelas. Coba semua kecepatan lebih lama.",
  pengamatan_belum_selesai: "Pengamatan belum selesai.",
  tidak_ada_pola_yang_layak: "Belum ada pola yang layak diperbarui.",
  tidak_sedang_kalibrasi: "Kanal ini tidak sedang kalibrasi.",
  sedang_diproses_coba_lagi: "Server sedang memproses data. Coba lagi.",
  maksimal_32_aturan: "Maksimal 32 aturan.",
  timer_tidak_ditemukan: "Timer sudah selesai atau dihapus.",
  payload_tidak_valid: "Isian belum benar.",
  server_tidak_terjangkau: "Server tidak dapat dijangkau.",
  demo_tidak_tersedia: "Aksi ini hanya tersedia dengan server dan ESP32.",
  demo_relay_mati: "Nyalakan kanal ini dulu agar ada arus yang bisa dipelajari.",
  endpoint_tidak_ditemukan: "Backend belum mendukung fitur ini. Pastikan backend terbaru sudah berjalan.",
};

export function errorText(error: unknown): string {
  if (error instanceof FeatureError) return MESSAGES[error.code] || `Gagal (${error.code}).`;
  return "Server tidak dapat dijangkau.";
}

async function request<T>(path: string, method: "GET" | "POST" | "PUT" = "GET", body?: unknown): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`/api/backend/${path}`, {
      method,
      headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    });
    if (res.status === 401) {
      window.location.replace("/login");
      throw new FeatureError(401, "tidak_diizinkan");
    }
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new FeatureError(res.status, data.error || `http_${res.status}`);
    return data;
  } catch (error) {
    if (error instanceof FeatureError) throw error;
    throw new FeatureError(503, "server_tidak_terjangkau");
  } finally {
    clearTimeout(timer);
  }
}

// Di Mode Simulasi, semua pemanggilan dialihkan ke server tiruan di browser (features-demo.ts).
let demoMode = false;
export function setFeaturesDemo(value: boolean) {
  demoMode = value;
}

const live = {
  learning: (channel?: ChannelId, limit = 200) =>
    request<LearningResponse>(`learning${channel ? `?channel=${channel}&limit=${limit}` : ""}`),
  learningAction: (body: { action: string; channel?: ChannelId; kind?: string; id?: string }) =>
    request<{ ok: true; channel?: ChannelLearning }>("learning", "POST", body),
  rules: () => request<{ rules: Rule[] }>("automation"),
  ruleAction: (body: Record<string, unknown>) => request<{ rules: Rule[] }>("automation", "POST", body),
  energy: (days = 62) => request<EnergyResponse>(`energy?days=${days}`),
  saveBudget: (budget: { dailyKwh: number | null; monthlyKwh: number | null }) =>
    request<{ budget: EnergyResponse["budget"] }>("energy", "PUT", budget),
  forecastLog: () => request<{ log: ForecastLogRow[] }>("forecast"),
  forecastSave: (body: ForecastSaveBody) => request<{ saved: number }>("forecast", "POST", body),
};

export const featuresApi: typeof live = {
  learning: async (...a) => (demoMode ? featuresDemo.learning(...a) : live.learning(...a)),
  learningAction: async (b) => (demoMode ? featuresDemo.learningAction(b) : live.learningAction(b)),
  rules: async () => (demoMode ? featuresDemo.rules() : live.rules()),
  ruleAction: async (b) => (demoMode ? featuresDemo.ruleAction(b) : live.ruleAction(b)),
  energy: async (...a) => (demoMode ? featuresDemo.energy(...a) : live.energy(...a)),
  saveBudget: async (b) => (demoMode ? featuresDemo.saveBudget(b) : live.saveBudget(b)),
  forecastLog: async () => (demoMode ? featuresDemo.forecastLog() : live.forecastLog()),
  forecastSave: async (b) => (demoMode ? featuresDemo.forecastSave(b) : live.forecastSave(b)),
};

/** Mengambil data berkala. Berhenti saat tab tidak terlihat supaya tidak membebani server. */
export function usePolling<T>(load: () => Promise<T>, intervalMs: number, enabled = true) {
  const { isSimulation } = useGridWatch();
  setFeaturesDemo(isSimulation);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<FeatureError | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;

  const refresh = useCallback(async () => {
    try {
      const next = await loadRef.current();
      setData(next);
      setError(null);
      return next;
    } catch (err) {
      setError(err instanceof FeatureError ? err : new FeatureError(503, "server_tidak_terjangkau"));
      return null;
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    setData(null);
    void refresh();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, intervalMs);
    return () => clearInterval(id);
  }, [enabled, intervalMs, refresh, isSimulation]);

  return { data, error, refresh, setData };
}

export function formatAmp(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  if (Math.abs(value) < 1) return `${Math.round(value * 1000)} mA`;
  return `${value.toLocaleString("id-ID", { maximumFractionDigits: 2 })} A`;
}

export function formatWattShort(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${value.toLocaleString("id-ID", { maximumFractionDigits: value < 10 ? 2 : 1 })} W`;
}

export const KIND_LABEL: Record<ChannelLearning["kind"], string> = {
  single: "Satu mode",
  multi: "Beberapa mode",
  auto: "Otomatis",
};
