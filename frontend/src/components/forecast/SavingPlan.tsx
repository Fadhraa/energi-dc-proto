"use client";

import React, { useState } from "react";
import { type SavingPlan as Plan, simulateSaving } from "@/lib/forecast";
import { formatEnergy } from "@/lib/energy-analysis";
import { formatRupiah } from "@/lib/format";
import type { ChannelId } from "@/types/gridwatch";

const field = "mt-1 w-full rounded-xl border border-[#35462F]/20 bg-white px-3 py-2 text-[14px] text-[#242821]";

/** Muncul hanya jika prediksi melebihi anggaran. Semua angka berasal dari prediksi dan pemakaian aktual 30 hari terakhir. */
export function SavingPlan({
  plan,
  kwh,
  names,
  powerW,
  tariff,
  simulationDays,
  periodText,
}: {
  plan: Plan;
  kwh: number;
  names: Record<ChannelId, string>;
  powerW: readonly (number | null | undefined)[];
  tariff: number;
  /** Berapa hari penghematan berlaku pada periode yang dipilih. */
  simulationDays: number;
  periodText: string;
}) {
  const name = (c: number) => names[c as ChannelId] ?? `Kanal ${c}`;
  const top = plan.contributors[0];
  const [channel, setChannel] = useState<number>(top?.channel ?? 1);
  const [hours, setHours] = useState("1");
  const [watts, setWatts] = useState<string>("");

  const wattsValue = Number(watts) > 0 ? Number(watts) : (powerW[channel - 1] ?? 0) > 5 ? powerW[channel - 1]! : 0;
  const hoursValue = Number(hours) > 0 ? Number(hours) : 0;
  const sim = simulateSaving({ kwh, watts: wattsValue, hoursPerDay: hoursValue, days: simulationDays });

  return (
    <section className="gw-glass-readable p-5" aria-label="Rencana penghematan">
      <h2 className="font-serif-display text-[21px] text-[#242821]">Penghematan</h2>
      <p className="mt-1 text-[14px] text-[#242821]">
        Prediksi {periodText} melebihi anggaran sekitar <strong className="tabular-nums">{formatEnergy(plan.excessKwh)}</strong>
        {plan.excessRupiah !== null && tariff > 0 && (
          <>
            {" "}
            (<strong className="tabular-nums">{formatRupiah(plan.excessRupiah)}</strong>)
          </>
        )}
        .
      </p>

      <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-2xl bg-[#F7F5EF]/80 p-3.5">
          <dt className="text-[12px] text-[#5E655A]">Target pengurangan</dt>
          <dd className="tabular-nums text-[18px] font-bold text-[#242821]">{formatEnergy(plan.cutPerDay)} per hari</dd>
        </div>
        <div className="rounded-2xl bg-[#F7F5EF]/80 p-3.5">
          <dt className="text-[12px] text-[#5E655A]">Beban terbesar (30 hari terakhir)</dt>
          <dd className="text-[18px] font-bold text-[#242821]">
            {top ? `${name(top.channel)} · ${Math.round(top.share * 100)}%` : "—"}
          </dd>
        </div>
      </dl>

      {plan.suggestions.length > 0 && (
        <ul className="mt-3 space-y-1.5 text-[14px] text-[#242821]">
          {plan.suggestions.map((s) => (
            <li key={s.channel}>
              · Kurangi <strong>{name(s.channel)}</strong> sekitar {Math.round(s.percent)}% ({formatEnergy(s.cutKwhPerDay)} per hari
              {s.hours !== null && `, setara ± ${s.hours.toLocaleString("id-ID", { maximumFractionDigits: 1 })} jam pemakaian`}).
            </li>
          ))}
          {plan.notEnough && (
            <li className="text-[#78591C]">· Mengurangi perangkat saja belum cukup menutup kelebihan. Pertimbangkan menyesuaikan anggaran.</li>
          )}
        </ul>
      )}

      <div className="mt-4 border-t border-[#35462F]/12 pt-4">
        <h3 className="text-[14px] font-semibold text-[#242821]">Simulasi pengurangan durasi</h3>
        <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="text-[12px] font-semibold text-[#35462F]">
            Perangkat
            <select value={channel} onChange={(e) => { setChannel(Number(e.target.value)); setWatts(""); }} className={field}>
              {([1, 2, 3, 4] as const).map((c) => (
                <option key={c} value={c}>
                  {name(c)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-[12px] font-semibold text-[#35462F]">
            Daya (W)
            <input type="number" min="0" step="1" value={watts} placeholder={String(Math.round(wattsValue))} onChange={(e) => setWatts(e.target.value)} className={field} />
          </label>
          <label className="text-[12px] font-semibold text-[#35462F]">
            Dikurangi (jam/hari)
            <input type="number" min="0" step="0.5" value={hours} onChange={(e) => setHours(e.target.value)} className={field} />
          </label>
        </div>
        <p className="mt-3 text-[13px] text-[#242821]">
          {wattsValue > 0 ? (
            <>
              {Math.round(wattsValue)} W × {hoursValue.toLocaleString("id-ID")} jam × {simulationDays.toLocaleString("id-ID", { maximumFractionDigits: 1 })} hari ={" "}
              <strong className="tabular-nums">{formatEnergy(sim.savedKwh)}</strong> hemat
              {tariff > 0 && <> ({formatRupiah(sim.savedKwh * tariff)})</>}. Prediksi menjadi{" "}
              <strong className="tabular-nums">{formatEnergy(sim.newKwh)}</strong>.
            </>
          ) : (
            "Isi daya perangkat untuk melihat simulasinya. Daya diambil dari bacaan terakhir kanal jika perangkat sedang menyala."
          )}
        </p>
      </div>
    </section>
  );
}
