"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useGridWatch } from "@/context/GridWatchContext";
import { CHANNEL_LINE_COLORS } from "@/components/MultiChannelChart";
import { formatRupiah } from "@/lib/format";
import { errorText, featuresApi, usePolling } from "@/lib/features-api";
import {
  analyzeEnergy,
  formatEnergy,
  PROJECTION_MIN_DAYS,
  secondsIntoDayWIB,
} from "@/lib/energy-analysis";
import type { ChannelId } from "@/types/gridwatch";

const IDS: ChannelId[] = [1, 2, 3, 4];

function percent(part: number, whole: number) {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

export function EnergyAnalysisSection() {
  const { isSimulation, settings, channels } = useGridWatch();
  const { data, error, refresh } = usePolling(() => featuresApi.energy(62), 60000);
  const analysis = useMemo(
    () => (data ? analyzeEnergy(data.days, data.today, secondsIntoDayWIB()) : null),
    [data]
  );
  const name = (id: ChannelId) => settings.channelNames[id];
  const cost = (kwh: number | null) =>
    kwh === null || !settings.tariffPerKwh ? null : kwh * settings.tariffPerKwh;

  return (
    <div className="space-y-4 sm:space-y-5">
      {isSimulation && (
        <p className="rounded-2xl bg-[#E4EEF1]/90 px-4 py-3 text-[13px] text-[#2F5A6A]">
          Mode Simulasi: angka energi di tab ini adalah data contoh yang dibuat dari daya contoh dashboard, bukan hasil pengukuran.
        </p>
      )}

      {!analysis ? (
        <section className="gw-glass-readable p-5 text-[14px] text-[#5E655A]">
          {error ? errorText(error) : "Memuat analisis energi…"}
        </section>
      ) : (
        <>
          <Budget
            today={analysis.today.total}
            month={analysis.monthKwh}
            budget={data!.budget}
            onSaved={() => void refresh()}
            cost={cost}
          />

          <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Kpi
              label="Hari ini"
              value={formatEnergy(analysis.today.total)}
              note={formatRupiah(cost(analysis.today.total))}
            />
            <Kpi
              label="Bulan ini"
              value={formatEnergy(analysis.monthKwh)}
              note={formatRupiah(cost(analysis.monthKwh))}
            />
            <Kpi
              label="Perkiraan akhir bulan"
              value={
                analysis.projection.ready
                  ? formatEnergy(analysis.projection.kwh)
                  : "Belum cukup data"
              }
              note={
                analysis.projection.ready
                  ? `Perkiraan dari rata-rata ${PROJECTION_MIN_DAYS} hari lengkap · ${formatRupiah(cost(analysis.projection.kwh))}`
                  : `${analysis.projection.basis} dari ${PROJECTION_MIN_DAYS} hari lengkap (data ≥ 95% sehari)`
              }
            />
          </section>

          <DailyChart
            analysis={analysis}
            names={settings.channelNames}
            dailyBudget={data!.budget?.dailyKwh ?? null}
          />

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="gw-glass-readable p-5">
              <h2 className="font-serif-display text-[21px] text-[#242821]">
                Peringkat beban bulan ini
              </h2>
              <ul className="mt-3 space-y-2.5">
                {[...IDS]
                  .sort((a, b) => analysis.monthPerChannel[b] - analysis.monthPerChannel[a])
                  .map((id) => {
                    const share = percent(analysis.monthPerChannel[id], analysis.monthKwh);
                    return (
                      <li key={id}>
                        <div className="flex items-baseline justify-between text-[13px]">
                          <span className="font-semibold text-[#242821]">{name(id)}</span>
                          <span className="tabular-nums text-[#35462F]">
                            {formatEnergy(analysis.monthPerChannel[id])} · {share}%
                          </span>
                        </div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#35462F]/10">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${share}%`,
                              backgroundColor: CHANNEL_LINE_COLORS[id],
                            }}
                          />
                        </div>
                      </li>
                    );
                  })}
              </ul>
            </section>
            <Comparison analysis={analysis} name={name} />
          </div>

          <SavingSimulator
            channels={channels}
            name={name}
            tariff={settings.tariffPerKwh}
          />
        </>
      )}
    </div>
  );
}

function Kpi({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="gw-glass-readable p-5">
      <p className="text-[13px] font-medium text-[#5E655A]">{label}</p>
      <p className="tabular-nums mt-1 text-[26px] font-bold text-[#242821]">{value}</p>
      {note && <p className="mt-1 text-[12px] text-[#5E655A]">{note}</p>}
    </div>
  );
}

function Budget({
  today,
  month,
  budget,
  onSaved,
  cost,
}: {
  today: number;
  month: number;
  budget: { dailyKwh: number | null; monthlyKwh: number | null } | null;
  onSaved: () => void;
  cost: (kwh: number | null) => number | null;
}) {
  const [editing, setEditing] = useState(false);
  const [daily, setDaily] = useState("");
  const [monthly, setMonthly] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    setDaily(budget?.dailyKwh ? String(budget.dailyKwh * 1000) : "");
    setMonthly(budget?.monthlyKwh ? String(budget.monthlyKwh * 1000) : "");
  }, [budget]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const toKwh = (v: string) => (v.trim() === "" ? null : Number(v) / 1000);
    try {
      await featuresApi.saveBudget({
        dailyKwh: toKwh(daily),
        monthlyKwh: toKwh(monthly),
      });
      setEditing(false);
      setMessage(null);
      onSaved();
    } catch (err) {
      setMessage(errorText(err));
    }
  };

  const bar = (used: number, limit: number | null | undefined, label: string) => {
    if (!limit) return null;
    const ratio = used / limit;
    return (
      <div>
        <div className="flex items-baseline justify-between text-[13px]">
          <span className="font-semibold text-[#242821]">{label}</span>
          <span
            className={`tabular-nums ${
              ratio > 1 ? "font-semibold text-[#B83220]" : "text-[#35462F]"
            }`}
          >
            {formatEnergy(used)} dari {formatEnergy(limit)} ({Math.round(ratio * 100)}%)
          </span>
        </div>
        <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-[#35462F]/10">
          <div
            className={`h-full rounded-full ${
              ratio > 1
                ? "bg-[#E8412C]"
                : ratio > 0.8
                  ? "bg-[#D7B36A]"
                  : "bg-[#526B42]"
            }`}
            style={{ width: `${Math.min(100, ratio * 100)}%` }}
          />
        </div>
      </div>
    );
  };

  return (
    <section id="anggaran-energi" className="gw-glass-readable p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-serif-display text-[21px] text-[#242821]">
          Anggaran energi
        </h2>
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className="text-[13px] font-semibold text-[#526B42] hover:underline"
        >
          {editing ? "Tutup" : "Atur anggaran"}
        </button>
      </div>
      {editing ? (
        <form onSubmit={save} className="mt-3 flex flex-wrap items-end gap-3">
          {[
            ["Harian (Wh)", daily, setDaily],
            ["Bulanan (Wh)", monthly, setMonthly],
          ].map(([label, value, set]) => (
            <label
              key={label as string}
              className="min-w-[150px] flex-1 text-[12px] font-semibold text-[#35462F]"
            >
              {label as string}
              <input
                type="number"
                min="0"
                step="0.1"
                value={value as string}
                onChange={(e) => (set as (v: string) => void)(e.target.value)}
                placeholder="Kosongkan jika tidak dipakai"
                className="mt-1 w-full rounded-xl border border-[#35462F]/20 bg-white px-3 py-2 text-[14px] font-medium text-[#242821]"
              />
            </label>
          ))}
          <button
            type="submit"
            className="min-h-[42px] rounded-full bg-[#526B42] px-5 text-[14px] font-semibold text-[#F7F5EF]"
          >
            Simpan
          </button>
          {message && <p className="w-full text-[13px] text-[#B83220]">{message}</p>}
        </form>
      ) : !budget?.dailyKwh && !budget?.monthlyKwh ? (
        <p className="mt-2 text-[13px] text-[#5E655A]">
          Belum ada anggaran. Atur target harian atau bulanan untuk memantau pemakaian.
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          {bar(today, budget?.dailyKwh, "Hari ini")}
          {bar(month, budget?.monthlyKwh, "Bulan ini")}
          {budget?.monthlyKwh && cost(budget.monthlyKwh) !== null && (
            <p className="text-[12px] text-[#5E655A]">
              Anggaran bulanan setara {formatRupiah(cost(budget.monthlyKwh))}.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function DailyChart({
  analysis,
  names,
  dailyBudget,
}: {
  analysis: ReturnType<typeof analyzeEnergy>;
  names: Record<ChannelId, string>;
  dailyBudget: number | null;
}) {
  const data = analysis.days.slice(-30).map((d) => ({
    label: `${d.day.slice(8, 10)}/${d.day.slice(5, 7)}`,
    1: d.perChannel[1] * 1000,
    2: d.perChannel[2] * 1000,
    3: d.perChannel[3] * 1000,
    4: d.perChannel[4] * 1000,
  }));
  return (
    <section className="gw-glass-kpi p-5 sm:p-6">
      <h2 className="font-serif-display text-[21px] text-gw-text-glass sm:text-[24px]">
        Energi harian 30 hari (Wh)
      </h2>
      <div className="mt-4 h-[240px]">
        <ResponsiveContainer width="100%" height="100%" debounce={60}>
          <BarChart data={data} margin={{ top: 8, right: 10, left: -10, bottom: 0 }}>
            <CartesianGrid
              strokeDasharray="3 4"
              vertical={false}
              stroke="rgba(53, 70, 47, 0.14)"
            />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 11, fill: "#5E655A" }}
              tickLine={false}
              axisLine={false}
              minTickGap={16}
            />
            <YAxis
              tick={{ fontSize: 11, fill: "#5E655A" }}
              tickLine={false}
              axisLine={false}
              width={56}
            />
            <Tooltip
              formatter={(value: number, key: string) => [
                `${value.toLocaleString("id-ID", { maximumFractionDigits: 2 })} Wh`,
                names[Number(key) as ChannelId],
              ]}
              contentStyle={{
                borderRadius: 12,
                border: "1px solid rgba(53,70,47,0.15)",
                fontSize: 12,
              }}
            />
            {IDS.map((id) => (
              <Bar
                key={id}
                dataKey={String(id)}
                stackId="day"
                fill={CHANNEL_LINE_COLORS[id]}
                isAnimationActive={false}
              />
            ))}
            {dailyBudget && (
              <ReferenceLine
                y={dailyBudget * 1000}
                stroke="#E8412C"
                strokeDasharray="5 4"
                label={{
                  value: "Anggaran",
                  fontSize: 11,
                  fill: "#B83220",
                  position: "insideTopRight",
                }}
              />
            )}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[#35462F]">
        {IDS.map((id) => (
          <span key={id} className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: CHANNEL_LINE_COLORS[id] }}
            />
            {names[id]}
          </span>
        ))}
      </div>
    </section>
  );
}

function Comparison({
  analysis,
  name,
}: {
  analysis: ReturnType<typeof analyzeEnergy>;
  name: (id: ChannelId) => string;
}) {
  const { last7, prev7 } = analysis;
  const diff = last7.total - prev7.total;
  const contributors = IDS.map((id) => ({ id, change: last7[id] - prev7[id] })).sort(
    (a, b) => Math.abs(b.change) - Math.abs(a.change)
  );
  const top = contributors[0]!;
  return (
    <section className="gw-glass-readable p-5">
      <h2 className="font-serif-display text-[21px] text-[#242821]">
        7 hari terakhir vs sebelumnya
      </h2>
      {prev7.total === 0 ? (
        <p className="mt-2 text-[13px] text-[#5E655A]">
          Perbandingan muncul setelah ada data 14 hari.
        </p>
      ) : (
        <>
          <p className="mt-2 text-[14px] text-[#242821]">
            Pemakaian {diff >= 0 ? "naik" : "turun"}{" "}
            <strong className="tabular-nums">{formatEnergy(Math.abs(diff))}</strong> (
            {percent(Math.abs(diff), prev7.total)}%).
            {Math.abs(top.change) > 0 && (
              <>
                {" "}
                Perubahan terbesar dari <strong>{name(top.id)}</strong> (
                {top.change >= 0 ? "+" : "−"}
                {formatEnergy(Math.abs(top.change))}).
              </>
            )}
          </p>
          <table className="mt-3 w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-[#35462F]/15 text-[12px] font-semibold text-[#5E655A]">
                <th className="py-2 pr-2">Beban</th>
                <th className="py-2 pr-2 text-right">Sebelumnya</th>
                <th className="py-2 pr-2 text-right">7 hari terakhir</th>
                <th className="py-2 text-right">Selisih</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#35462F]/10">
              {IDS.map((id) => {
                const change = last7[id] - prev7[id];
                return (
                  <tr key={id}>
                    <td className="py-2 pr-2 text-[#242821]">{name(id)}</td>
                    <td className="tabular-nums py-2 pr-2 text-right">
                      {formatEnergy(prev7[id])}
                    </td>
                    <td className="tabular-nums py-2 pr-2 text-right">
                      {formatEnergy(last7[id])}
                    </td>
                    <td
                      className={`tabular-nums py-2 text-right ${
                        change > 0 ? "text-[#B83220]" : "text-[#526B42]"
                      }`}
                    >
                      {change >= 0 ? "+" : "−"}
                      {formatEnergy(Math.abs(change))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

function SavingSimulator({
  channels,
  name,
  tariff,
}: {
  channels: { id: ChannelId; powerW: number | null }[];
  name: (id: ChannelId) => string;
  tariff: number;
}) {
  const [channel, setChannel] = useState<ChannelId>(1);
  const [hours, setHours] = useState("2");
  const live = channels.find((c) => c.id === channel)?.powerW ?? 0;
  const [watts, setWatts] = useState("");
  const power = watts.trim() === "" ? live : Number(watts);
  const wh = Math.max(0, power) * Math.max(0, Number(hours) || 0);
  const monthKwh = (wh * 30) / 1000;

  return (
    <section className="gw-glass-readable p-5">
      <h2 className="font-serif-display text-[21px] text-[#242821]">
        Simulasi penghematan
      </h2>
      <p className="mt-1 text-[13px] text-[#5E655A]">
        Energi hemat = daya × jam yang dikurangi. Daya diambil dari bacaan terakhir kanal.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="min-w-[160px] flex-1 text-[12px] font-semibold text-[#35462F]">
          Beban
          <select
            value={channel}
            onChange={(e) => {
              setChannel(Number(e.target.value) as ChannelId);
              setWatts("");
            }}
            className="mt-1 w-full rounded-xl border border-[#35462F]/20 bg-white px-3 py-2 text-[14px] text-[#242821]"
          >
            {IDS.map((id) => (
              <option key={id} value={id}>
                {name(id)}
              </option>
            ))}
          </select>
        </label>
        <label className="w-[130px] text-[12px] font-semibold text-[#35462F]">
          Daya (W)
          <input
            type="number"
            min="0"
            step="0.01"
            value={watts}
            placeholder={live.toLocaleString("id-ID", { maximumFractionDigits: 2 })}
            onChange={(e) => setWatts(e.target.value)}
            className="mt-1 w-full rounded-xl border border-[#35462F]/20 bg-white px-3 py-2 text-[14px] text-[#242821]"
          />
        </label>
        <label className="w-[150px] text-[12px] font-semibold text-[#35462F]">
          Dikurangi (jam/hari)
          <input
            type="number"
            min="0"
            max="24"
            step="0.5"
            value={hours}
            onChange={(e) => setHours(e.target.value)}
            className="mt-1 w-full rounded-xl border border-[#35462F]/20 bg-white px-3 py-2 text-[14px] text-[#242821]"
          />
        </label>
      </div>
      <p className="tabular-nums mt-3 text-[14px] text-[#242821]">
        {power.toLocaleString("id-ID", { maximumFractionDigits: 2 })} W × {hours || 0} jam ={" "}
        <strong>{formatEnergy(wh / 1000)} per hari</strong>, sekitar{" "}
        <strong>{formatEnergy(monthKwh)}</strong> per 30 hari
        {tariff > 0 && <> ({formatRupiah(monthKwh * tariff)})</>}.
      </p>
    </section>
  );
}
