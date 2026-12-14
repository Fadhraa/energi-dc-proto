"use client";

import React, { useMemo, useState } from "react";
import { formatDateTimeWIB, formatWatts } from "@/lib/format";
import {
  errorText,
  featuresApi,
  type FeatureError,
  type Rule,
  type RuleConfig,
  type RuleKind,
} from "@/lib/features-api";
import { TimerControl } from "@/components/learning/TimerControl";
import { CHANNEL_LINE_COLORS } from "@/components/MultiChannelChart";
import { ClockIcon, SettingsIcon } from "@/components/Icons";
import type { ChannelId, ChannelReading, ConnectionState } from "@/types/gridwatch";

const IDS: ChannelId[] = [1, 2, 3, 4];

const KINDS: { value: Exclude<RuleKind, "timer">; label: string; help: string }[] = [
  { value: "schedule", label: "Jadwal harian", help: "Nyalakan, matikan, atau beri tahu pada jam tertentu (WIB)." },
  { value: "power", label: "Batas daya kanal", help: "Bertindak jika daya kanal melewati nilai selama 2 bacaan." },
  { value: "total", label: "Batas daya total", help: "Bertindak jika total 4 kanal melewati nilai selama 2 bacaan." },
  { value: "energy", label: "Energi harian", help: "Bertindak jika energi kanal hari ini melewati nilai. Reset pukul 00.00." },
  { value: "relay", label: "Antarkanal", help: "Saat satu kanal menyala, kanal lain ikut dinyalakan atau dimatikan." },
  { value: "shed", label: "Prioritas pemadaman", help: "Saat total melewati batas di Pengaturan, kanal ini boleh dimatikan otomatis." },
];

const fieldClass =
  "mt-1 w-full rounded-xl border border-[#35462F]/20 bg-white px-3 py-2 text-[14px] text-[#242821]";
const labelClass = "block text-[12px] font-semibold text-[#35462F]";

interface DevicesAutomationSectionProps {
  rules: Rule[];
  hasLoaded: boolean;
  error: FeatureError | null;
  onRulesChange: (next: Rule[]) => void;
  channels: ChannelReading[];
  channelNames: Record<ChannelId, string>;
  totalPowerW: number | null;
  totalThresholdW: number;
  isSimulation: boolean;
  connectionState: ConnectionState;
  controlLocked: boolean;
}

export function DevicesAutomationSection({
  rules,
  hasLoaded,
  error,
  onRulesChange,
  channels,
  channelNames,
  totalPowerW,
  totalThresholdW,
  isSimulation,
  connectionState,
  controlLocked,
}: DevicesAutomationSectionProps) {
  const activeTimersCount = rules.filter((r) => r.config.kind === "timer" && r.state.due).length;
  const otherRules = rules.filter((r) => r.config.kind !== "timer");

  return (
    <div className="space-y-4 sm:space-y-5">
      {isSimulation ? (
        <p className="rounded-2xl bg-[#E4EEF1]/90 px-4 py-3 text-[13px] text-[#2F5A6A]">
          Mode Simulasi: timer dan aturan hanya disimpan di browser ini. Timer menghitung mundur, tetapi tidak mengubah relay fisik.
        </p>
      ) : (
        connectionState !== "online" && (
          <p className="rounded-2xl bg-[#F5EBD2]/90 px-4 py-3 text-[13px] text-[#5D4415]">
            ESP32 sedang offline. Timer dan aturan tetap tersimpan dan otomatis berjalan saat ESP32 kembali mengirim data.
          </p>
        )
      )}

      {/* 1. Timer Mati Otomatis (2x2 grid aligned with channel cards) */}
      <section aria-label="Timer mati otomatis" className="gw-glass-readable p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#E3E9DA] text-[#526B42]">
                <ClockIcon size={17} />
              </span>
              <h2 className="text-[17px] font-semibold tracking-tight text-gw-text-card">
                Timer Mati Otomatis
              </h2>
            </div>
            <p className="mt-1.5 text-[13px] text-gw-text-muted">
              Matikan kanal otomatis setelah durasi tertentu. Diproses server sehingga tetap berjalan saat website ditutup.
            </p>
          </div>
          {activeTimersCount > 0 && (
            <span className="tabular-nums rounded-full bg-[#E3E9DA] px-3 py-1 text-[12px] font-semibold text-[#35462F]">
              {activeTimersCount} timer aktif
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {IDS.map((id) => {
            const ch = channels[id - 1];
            const isOn = Boolean(ch?.relayOn);
            return (
              <div
                key={id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-white/55 bg-[#F7F5EF]/75 p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: CHANNEL_LINE_COLORS[id] }}
                      />
                      <span className="text-[11px] font-semibold tracking-wide text-[#526B42] uppercase">
                        Kanal {id}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[15px] font-semibold text-gw-text-card">
                      {channelNames[id]}
                    </p>
                  </div>

                  <span
                    className={`tabular-nums shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                      isOn
                        ? "bg-[#E3E9DA] text-[#35462F]"
                        : "bg-[#EAE6DC] text-[#5E655A]"
                    }`}
                  >
                    {isOn ? `Menyala · ${formatWatts(ch?.powerW)}` : "Mati"}
                  </span>
                </div>

                <TimerControl
                  channelId={id}
                  rules={rules}
                  onChange={onRulesChange}
                  disabled={controlLocked}
                />
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. Buat Aturan (kiri) + Aturan Aktif & Saran Pengurangan Beban (kanan) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div id="buat-aturan" className="lg:col-span-6">
          <RuleForm
            names={channelNames}
            totalLimit={totalThresholdW}
            onSaved={onRulesChange}
          />
        </div>

        <div className="space-y-4 lg:col-span-6">
          <section aria-label="Aturan aktif" className="gw-glass-readable p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-serif-display text-[21px] text-[#242821]">
                Aturan Aktif
              </h2>
              <span className="tabular-nums rounded-full bg-[#F7F5EF]/85 px-2.5 py-0.5 text-[12px] font-semibold text-[#5E655A]">
                {otherRules.length}
              </span>
            </div>
            {error && !hasLoaded ? (
              <p className="mt-2.5 text-[13px] text-[#5E655A]">{errorText(error)}</p>
            ) : otherRules.length === 0 ? (
              <p className="mt-2.5 rounded-xl bg-[#F7F5EF]/70 px-4 py-3 text-[13px] text-[#5E655A]">
                Belum ada aturan otomatis. Buat jadwal harian, batas daya, atau prioritas pemadaman di panel sebelah.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-[#35462F]/10">
                {otherRules.map((rule) => (
                  <RuleRow key={rule.id} rule={rule} onChange={onRulesChange} />
                ))}
              </ul>
            )}
          </section>

          <PowerAdvice
            channels={channels.map((c) => ({
              id: c.id,
              powerW: c.powerW,
              relayOn: c.relayOn,
            }))}
            total={totalPowerW}
            limit={totalThresholdW}
            names={channelNames}
          />
        </div>
      </div>
    </div>
  );
}

function RuleRow({
  rule,
  onChange,
}: {
  rule: Rule;
  onChange: (rules: Rule[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const status =
    rule.config.kind === "energy"
      ? `Hari ini ${((rule.state.wh ?? 0) as number).toLocaleString("id-ID", { maximumFractionDigits: 2 })} Wh`
      : rule.state.lastFired
        ? `Terakhir berjalan ${formatDateTimeWIB(new Date(rule.state.lastFired).toISOString())}`
        : "Belum pernah berjalan";

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-medium text-[#242821]">{rule.text}</p>
        <p className="text-[12px] text-[#5E655A]">{status}</p>
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            onChange((await featuresApi.ruleAction({ action: "delete", id: rule.id })).rules);
          } finally {
            setBusy(false);
          }
        }}
        className="min-h-[36px] shrink-0 rounded-full bg-[#F7F5EF] px-3.5 text-[13px] font-semibold text-[#242821] shadow-xs transition-colors hover:bg-white disabled:opacity-50"
      >
        Hapus
      </button>
    </li>
  );
}

function RuleForm({
  names,
  totalLimit,
  onSaved,
}: {
  names: Record<ChannelId, string>;
  totalLimit: number;
  onSaved: (rules: Rule[]) => void;
}) {
  const [kind, setKind] = useState<Exclude<RuleKind, "timer">>("schedule");
  const [target, setTarget] = useState<ChannelId>(1);
  const [source, setSource] = useState<ChannelId>(2);
  const [action, setAction] = useState<RuleConfig["action"]>("off");
  const [value, setValue] = useState("");
  const [time, setTime] = useState("22:00");
  const [priority, setPriority] = useState<1 | 2 | 3>(3);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const info = KINDS.find((k) => k.value === kind)!;
  const actions: RuleConfig["action"][] =
    kind === "shed"
      ? ["off"]
      : kind === "relay"
        ? ["on", "off"]
        : kind === "schedule"
          ? ["on", "off", "notify"]
          : ["off", "notify"];
  const currentAction = actions.includes(action) ? action : actions[0]!;
  const unit = kind === "energy" ? "Wh" : "W";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const rule = {
      kind,
      target,
      source,
      action: currentAction,
      value: Number(value),
      time,
      priority,
    };
    try {
      onSaved((await featuresApi.ruleAction({ action: "create", rule })).rules);
      setMessage({ ok: true, text: "Aturan disimpan." });
      setValue("");
    } catch (err) {
      setMessage({ ok: false, text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Buat aturan otomatis" className="gw-glass-readable h-full p-5 sm:p-6">
      <div className="flex items-center gap-2.5">
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#E3E9DA] text-[#526B42]">
          <SettingsIcon size={17} />
        </span>
        <h2 className="font-serif-display text-[21px] text-[#242821]">
          Buat Aturan Otomatis
        </h2>
      </div>

      <form onSubmit={submit} className="mt-4 space-y-3.5">
        <label className={labelClass}>
          Jenis Aturan
          <select
            value={kind}
            onChange={(e) => {
              const nextKind = e.target.value as typeof kind;
              setKind(nextKind);
              if (nextKind === "relay" && target === source) {
                const fallback = IDS.find((id) => id !== source) ?? 1;
                setTarget(fallback);
              }
            }}
            className={fieldClass}
          >
            {KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        <p className="text-[12px] text-[#5E655A]">{info.help}</p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {kind === "relay" && (
            <label className={labelClass}>
              Saat kanal ini menyala
              <select
                value={source}
                onChange={(e) => {
                  const nextSource = Number(e.target.value) as ChannelId;
                  setSource(nextSource);
                  if (target === nextSource) {
                    const fallback = IDS.find((id) => id !== nextSource) ?? 1;
                    setTarget(fallback);
                  }
                }}
                className={fieldClass}
              >
                {IDS.map((id) => (
                  <option key={id} value={id}>
                    {names[id]}
                  </option>
                ))}
              </select>
            </label>
          )}

          {kind !== "total" || currentAction !== "notify" ? (
            <label className={labelClass}>
              {kind === "relay"
                ? "Kanal yang diatur"
                : kind === "total"
                  ? "Kanal yang dimatikan"
                  : "Kanal"}
              <select
                value={target}
                onChange={(e) => setTarget(Number(e.target.value) as ChannelId)}
                className={fieldClass}
              >
                {IDS.filter((id) => kind !== "relay" || id !== source).map((id) => (
                  <option key={id} value={id}>
                    {names[id]}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {kind === "schedule" && (
            <label className={labelClass}>
              Jam (WIB)
              <input
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                required
                className={fieldClass}
              />
            </label>
          )}

          {["power", "total", "energy"].includes(kind) && (
            <label className={labelClass}>
              Melewati ({unit})
              <input
                type="number"
                min="0.001"
                step="0.001"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                required
                className={fieldClass}
              />
            </label>
          )}

          {kind === "shed" && (
            <label className={labelClass}>
              Prioritas
              <select
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value) as 1 | 2 | 3)}
                className={fieldClass}
              >
                <option value={3}>3 · dimatikan lebih dulu</option>
                <option value={2}>2 · sedang</option>
                <option value={1}>1 · paling akhir</option>
              </select>
            </label>
          )}

          {actions.length > 1 && (
            <label className={labelClass}>
              Tindakan
              <select
                value={currentAction}
                onChange={(e) => setAction(e.target.value as RuleConfig["action"])}
                className={fieldClass}
              >
                {actions.map((a) => (
                  <option key={a} value={a}>
                    {a === "on"
                      ? "Nyalakan"
                      : a === "off"
                        ? "Matikan"
                        : "Beri tahu saja"}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {kind === "shed" && (
          <p className="text-[12px] text-[#5E655A]">
            Batas total sekarang {totalLimit > 0 ? formatWatts(totalLimit) : "belum diatur"}. Ubah di Pengaturan.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] rounded-full bg-[#526B42] px-6 text-[14px] font-semibold text-[#F7F5EF] transition-opacity hover:opacity-95 disabled:opacity-50"
          >
            Simpan Aturan
          </button>
          {message && (
            <span
              role="status"
              className={`text-[13px] font-medium ${message.ok ? "text-[#526B42]" : "text-[#B83220]"}`}
            >
              {message.text}
            </span>
          )}
        </div>
      </form>
    </section>
  );
}

function PowerAdvice({
  channels,
  total,
  limit,
  names,
}: {
  channels: { id: ChannelId; powerW: number | null; relayOn: boolean }[];
  total: number | null;
  limit: number;
  names: Record<ChannelId, string>;
}) {
  const options = useMemo(
    () =>
      channels
        .filter((c) => c.relayOn && (c.powerW ?? 0) > 0)
        .sort((a, b) => (b.powerW ?? 0) - (a.powerW ?? 0)),
    [channels]
  );
  const over = total !== null && limit > 0 && total > limit;

  return (
    <section aria-label="Saran pengurangan beban" className="gw-glass-readable p-5 sm:p-6">
      <h2 className="font-serif-display text-[21px] text-[#242821]">
        Saran Pengurangan Beban
      </h2>
      <p className="mt-1 text-[13px] text-[#5E655A]">
        Total sekarang{" "}
        <strong className="tabular-nums text-[#242821]">
          {formatWatts(total)}
        </strong>
        {limit > 0 && <> dari batas {formatWatts(limit)}</>}.
        {over ? (
          <span className="font-semibold text-[#B83220]">
            {" "}
            Total melewati batas.
          </span>
        ) : null}
      </p>
      {options.length === 0 ? (
        <p className="mt-3 rounded-xl bg-[#F7F5EF]/70 px-4 py-3 text-[13px] text-[#5E655A]">
          Tidak ada beban yang sedang menyala.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-[#35462F]/10">
          {options.map((c) => {
            const after = (total ?? 0) - (c.powerW ?? 0);
            return (
              <li
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[13px]"
              >
                <span className="text-[#242821]">
                  Matikan <strong>{names[c.id]}</strong> ({formatWatts(c.powerW)})
                </span>
                <span
                  className={`tabular-nums ${
                    limit > 0 && after <= limit
                      ? "font-semibold text-[#526B42]"
                      : "text-[#5E655A]"
                  }`}
                >
                  total menjadi {formatWatts(after)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
