"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useGridWatch } from "@/context/GridWatchContext";
import { formatDateTimeWIB, formatWatts } from "@/lib/format";
import { errorText, featuresApi, usePolling, type Rule, type RuleConfig, type RuleKind } from "@/lib/features-api";
import { TimerControl } from "@/components/learning/TimerControl";
import type { ChannelId } from "@/types/gridwatch";

const IDS: ChannelId[] = [1, 2, 3, 4];

const KINDS: { value: Exclude<RuleKind, "timer">; label: string; help: string }[] = [
  { value: "schedule", label: "Jadwal harian", help: "Nyalakan, matikan, atau beri tahu pada jam tertentu (WIB)." },
  { value: "power", label: "Batas daya kanal", help: "Bertindak jika daya kanal melewati nilai selama 2 bacaan." },
  { value: "total", label: "Batas daya total", help: "Bertindak jika total 4 kanal melewati nilai selama 2 bacaan." },
  { value: "energy", label: "Energi harian", help: "Bertindak jika energi kanal hari ini melewati nilai. Reset pukul 00.00." },
  { value: "relay", label: "Antarkanal", help: "Saat satu kanal menyala, kanal lain ikut dinyalakan atau dimatikan." },
  { value: "shed", label: "Prioritas pemadaman", help: "Saat total melewati batas di Pengaturan, kanal ini boleh dimatikan otomatis." },
];

const field = "mt-1 w-full rounded-xl border border-[#35462F]/20 bg-white px-3 py-2 text-[14px] text-[#242821]";
const label = "block text-[12px] font-semibold text-[#35462F]";

export default function AutomationPage() {
  const { isSimulation, settings, channels, totalPowerW, connectionState } = useGridWatch();
  const { data, error, setData } = usePolling(() => featuresApi.rules(), 5000);
  const rules = data?.rules ?? [];
  const setRules = (next: Rule[]) => setData({ rules: next });
  const others = rules.filter((r) => r.config.kind !== "timer");

  return (
    <div className="space-y-4 sm:space-y-5">
      <div>
        <Link href="/devices" className="inline-flex min-h-[36px] items-center text-[13px] font-semibold text-[#526B42] hover:underline">
          Kembali ke Perangkat
        </Link>
        <p className="text-[11px] font-semibold tracking-[0.16em] text-gw-text-header-muted uppercase">OTOMATISASI</p>
        <h1 className="font-serif-display mt-0.5 text-[28px] leading-tight text-gw-text-header sm:text-[36px]">Timer & Aturan</h1>
        <p className="mt-1 text-[14px] text-gw-text-header-muted">
          Dijalankan server setiap data ESP32 masuk, jadi tetap berjalan saat website ditutup.
        </p>
      </div>

      {(
        <>
          {isSimulation ? (
            <p className="rounded-2xl bg-[#E4EEF1]/90 px-4 py-3 text-[13px] text-[#2F5A6A]">
              Mode Simulasi: aturan dan timer hanya disimpan di browser ini. Timer menghitung mundur, tetapi tidak mengubah relay.
            </p>
          ) : connectionState !== "online" && (
            <p className="rounded-2xl bg-[#F5EBD2]/90 px-4 py-3 text-[13px] text-[#5D4415]">
              ESP32 sedang offline. Aturan baru berjalan saat ESP32 kembali mengirim data.
            </p>
          )}

          <section className="gw-glass-readable p-5">
            <h2 className="font-serif-display text-[21px] text-[#242821]">Timer mati</h2>
            <ul className="mt-3 divide-y divide-[#35462F]/10">
              {IDS.map((id) => (
                <li key={id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-[14px] font-semibold text-[#242821]">{settings.channelNames[id]}</p>
                    <p className="text-[12px] text-[#5E655A]">
                      {channels[id - 1]?.relayOn ? "Menyala" : "Mati"} · {formatWatts(channels[id - 1]?.powerW)}
                    </p>
                  </div>
                  <TimerControl channelId={id} rules={rules} onChange={setRules} />
                </li>
              ))}
            </ul>
          </section>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <RuleForm names={settings.channelNames} totalLimit={settings.totalThresholdW} onSaved={setRules} />
            <PowerAdvice
              channels={channels.map((c) => ({ id: c.id, powerW: c.powerW, relayOn: c.relayOn }))}
              total={totalPowerW}
              limit={settings.totalThresholdW}
              names={settings.channelNames}
            />
          </div>

          <section className="gw-glass-readable p-5">
            <h2 className="font-serif-display text-[21px] text-[#242821]">Aturan aktif</h2>
            {error && !data ? (
              <p className="mt-2 text-[13px] text-[#5E655A]">{errorText(error)}</p>
            ) : others.length === 0 ? (
              <p className="mt-2 text-[13px] text-[#5E655A]">Belum ada aturan.</p>
            ) : (
              <ul className="mt-3 divide-y divide-[#35462F]/10">
                {others.map((rule) => (
                  <RuleRow key={rule.id} rule={rule} onChange={setRules} />
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function RuleRow({ rule, onChange }: { rule: Rule; onChange: (rules: Rule[]) => void }) {
  const [busy, setBusy] = useState(false);
  const status =
    rule.config.kind === "energy"
      ? `Hari ini ${((rule.state.wh ?? 0) as number).toLocaleString("id-ID", { maximumFractionDigits: 2 })} Wh`
      : rule.state.lastFired
        ? `Terakhir berjalan ${formatDateTimeWIB(new Date(rule.state.lastFired).toISOString())}`
        : "Belum pernah berjalan";
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div>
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
        className="min-h-[36px] rounded-full bg-[#F7F5EF] px-3.5 text-[13px] font-semibold text-[#242821] shadow-xs hover:bg-white"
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
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const info = KINDS.find((k) => k.value === kind)!;
  const actions: RuleConfig["action"][] =
    kind === "shed" ? ["off"] : kind === "relay" ? ["on", "off"] : kind === "schedule" ? ["on", "off", "notify"] : ["off", "notify"];
  const currentAction = actions.includes(action) ? action : actions[0]!;
  const unit = kind === "energy" ? "Wh" : "W";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const rule = { kind, target, source, action: currentAction, value: Number(value), time, priority };
    try {
      onSaved((await featuresApi.ruleAction({ action: "create", rule })).rules);
      setMessage({ ok: true, text: "Aturan disimpan." });
      setValue("");
    } catch (err) {
      setMessage({ ok: false, text: errorText(err) });
    }
  };

  return (
    <section className="gw-glass-readable p-5">
      <h2 className="font-serif-display text-[21px] text-[#242821]">Buat aturan</h2>
      <form onSubmit={submit} className="mt-3 space-y-3">
        <label className={label}>
          Jenis
          <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className={field}>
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
            <label className={label}>
              Saat kanal ini menyala
              <select value={source} onChange={(e) => setSource(Number(e.target.value) as ChannelId)} className={field}>
                {IDS.map((id) => (
                  <option key={id} value={id}>
                    {names[id]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {kind !== "total" || currentAction !== "notify" ? (
            <label className={label}>
              {kind === "relay" ? "Kanal yang diatur" : kind === "total" ? "Kanal yang dimatikan" : "Kanal"}
              <select value={target} onChange={(e) => setTarget(Number(e.target.value) as ChannelId)} className={field}>
                {IDS.filter((id) => kind !== "relay" || id !== source).map((id) => (
                  <option key={id} value={id}>
                    {names[id]}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {kind === "schedule" && (
            <label className={label}>
              Jam (WIB)
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} required className={field} />
            </label>
          )}
          {["power", "total", "energy"].includes(kind) && (
            <label className={label}>
              Melewati ({unit})
              <input type="number" min="0.001" step="0.001" value={value} onChange={(e) => setValue(e.target.value)} required className={field} />
            </label>
          )}
          {kind === "shed" && (
            <label className={label}>
              Prioritas
              <select value={priority} onChange={(e) => setPriority(Number(e.target.value) as 1 | 2 | 3)} className={field}>
                <option value={3}>3 · dimatikan lebih dulu</option>
                <option value={2}>2 · sedang</option>
                <option value={1}>1 · paling akhir</option>
              </select>
            </label>
          )}
          {actions.length > 1 && (
            <label className={label}>
              Tindakan
              <select value={currentAction} onChange={(e) => setAction(e.target.value as RuleConfig["action"])} className={field}>
                {actions.map((a) => (
                  <option key={a} value={a}>
                    {a === "on" ? "Nyalakan" : a === "off" ? "Matikan" : "Beri tahu saja"}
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
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="min-h-[42px] rounded-full bg-[#526B42] px-5 text-[14px] font-semibold text-[#F7F5EF]">
            Simpan aturan
          </button>
          {message && <span className={`text-[13px] ${message.ok ? "text-[#526B42]" : "text-[#B83220]"}`}>{message.text}</span>}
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
    () => channels.filter((c) => c.relayOn && (c.powerW ?? 0) > 0).sort((a, b) => (b.powerW ?? 0) - (a.powerW ?? 0)),
    [channels],
  );
  const over = total !== null && limit > 0 && total > limit;
  return (
    <section className="gw-glass-readable p-5">
      <h2 className="font-serif-display text-[21px] text-[#242821]">Saran pengurangan beban</h2>
      <p className="mt-1 text-[13px] text-[#5E655A]">
        Total sekarang <strong className="tabular-nums text-[#242821]">{formatWatts(total)}</strong>
        {limit > 0 && <> dari batas {formatWatts(limit)}</>}.
        {over ? " Total melewati batas." : ""}
      </p>
      {options.length === 0 ? (
        <p className="mt-3 text-[13px] text-[#5E655A]">Tidak ada beban yang sedang menyala.</p>
      ) : (
        <ul className="mt-3 divide-y divide-[#35462F]/10">
          {options.map((c) => {
            const after = (total ?? 0) - (c.powerW ?? 0);
            return (
              <li key={c.id} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                <span className="text-[#242821]">
                  Matikan <strong>{names[c.id]}</strong> ({formatWatts(c.powerW)})
                </span>
                <span className={`tabular-nums ${limit > 0 && after <= limit ? "font-semibold text-[#526B42]" : "text-[#5E655A]"}`}>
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
