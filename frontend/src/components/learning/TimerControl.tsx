"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useGridWatch } from "@/context/GridWatchContext";
import type { ChannelId } from "@/types/gridwatch";
import { errorText, featuresApi, usePolling, type Rule } from "@/lib/features-api";

export function formatCountdown(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

/** Timer "matikan setelah N menit" untuk satu kanal. Dijalankan server, jadi tetap berjalan saat website ditutup. */
export function TimerControl({
  channelId,
  rules,
  onChange,
  disabled,
}: {
  channelId: ChannelId;
  rules: Rule[];
  onChange: (rules: Rule[]) => void;
  disabled?: boolean;
}) {
  const timer = rules.find((r) => r.config.kind === "timer" && r.config.target === channelId);
  const [minutes, setMinutes] = useState("15");
  const [now, setNow] = useState(() => Date.now());
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!timer?.state.due) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [timer?.state.due]);

  const run = async (body: Record<string, unknown>) => {
    setBusy(true);
    setMessage(null);
    try {
      onChange((await featuresApi.ruleAction(body)).rules);
    } catch (err) {
      setMessage(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (timer?.state.due) {
    const left = timer.state.due - now;
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="tabular-nums rounded-full bg-[#E3E9DA] px-3 py-1.5 text-[13px] font-semibold text-[#35462F]">
          {left > 0 ? `Mati dalam ${formatCountdown(left)}` : "Menunggu data ESP32…"}
        </span>
        <button type="button" disabled={busy} onClick={() => void run({ action: "extend", id: timer.id, minutes: 5 })} className="min-h-[36px] rounded-full bg-[#F7F5EF] px-3.5 text-[13px] font-semibold text-[#242821] shadow-xs hover:bg-white">
          +5 menit
        </button>
        <button type="button" disabled={busy} onClick={() => void run({ action: "delete", id: timer.id })} className="min-h-[36px] px-2 text-[13px] font-medium text-[#5E655A] hover:text-[#242821]">
          Batalkan
        </button>
        {message && <span className="text-[12px] text-[#B83220]">{message}</span>}
      </div>
    );
  }

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void run({ action: "create", rule: { kind: "timer", target: channelId, action: "off", value: Number(minutes) } });
      }}
    >
      <select
        aria-label="Lama timer"
        value={minutes}
        onChange={(e) => setMinutes(e.target.value)}
        className="min-h-[36px] rounded-xl border border-[#35462F]/20 bg-white px-2.5 text-[13px] text-[#242821]"
      >
        {[5, 15, 30, 60, 120].map((m) => (
          <option key={m} value={m}>
            {m < 60 ? `${m} menit` : `${m / 60} jam`}
          </option>
        ))}
      </select>
      <button type="submit" disabled={busy || disabled} className="min-h-[36px] rounded-full bg-[#526B42] px-3.5 text-[13px] font-semibold text-[#F7F5EF] disabled:opacity-50">
        Mulai timer
      </button>
      {message && <span className="text-[12px] text-[#B83220]">{message}</span>}
    </form>
  );
}

/** Kartu kecil di halaman kanal: timer + tautan ke halaman otomatisasi. */
export function ChannelTimerCard({ channelId, disabled }: { channelId: ChannelId; disabled?: boolean }) {
  const { data, setData } = usePolling(() => featuresApi.rules(), 5000);
  const rules = data?.rules ?? [];
  const related = rules.filter((r) => r.config.kind !== "timer" && (r.config.target === channelId || r.config.source === channelId));
  return (
    <section className="gw-glass-readable p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-serif-display text-[21px] text-[#242821]">Timer & Otomatisasi</h2>
        <Link href="/devices#buat-aturan" className="text-[13px] font-semibold text-[#526B42] hover:underline">
          Atur aturan
        </Link>
      </div>
      <div className="mt-3">
        <TimerControl channelId={channelId} rules={rules} onChange={(next) => setData({ rules: next })} disabled={disabled} />
      </div>
      {related.length > 0 && (
        <ul className="mt-3 space-y-1 text-[13px] text-[#35462F]">
          {related.map((r) => (
            <li key={r.id}>· {r.text}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
