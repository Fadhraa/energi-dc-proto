"use client";

import React from "react";
import type { ForecastBundle, PeriodResult } from "@/lib/forecast";
import { MODEL_INFO } from "@/lib/forecast";
import { formatEnergy } from "@/lib/energy-analysis";
import { formatDateTimeWIB } from "@/lib/format";
import type { ForecastLogRow } from "@/lib/features-api";

const num = (v: number | null | undefined, digits = 3) =>
  v === null || v === undefined || !Number.isFinite(v) ? "—" : v.toLocaleString("id-ID", { minimumFractionDigits: digits, maximumFractionDigits: digits });

function dateText(day: string | null) {
  return day ? new Date(`${day}T00:00:00Z`).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—";
}

const th = "py-2 pr-3 text-[12px] font-semibold text-[#5E655A]";

export function ForecastDetail({
  result,
  bundle,
  isSimulation,
  stored,
}: {
  result: PeriodResult;
  bundle: ForecastBundle;
  isSimulation: boolean;
  /** Prediksi tersimpan beserta aktualnya (mode live). */
  stored: { row: ForecastLogRow; actual: number | null }[] | null;
}) {
  const chosen = result.models.find((m) => m.chosen)?.metrics ?? null;
  const unit = result.period === "tomorrow" ? "per hari" : "per bulan";
  const monthly = result.period !== "tomorrow";

  return (
    <details className="gw-glass-readable group p-5">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-semibold text-[#242821]">
        <span className="font-serif-display text-[21px] font-normal">Detail Prediksi</span>
        <span className="text-[13px] font-semibold text-[#526B42] group-open:hidden">Buka</span>
        <span className="hidden text-[13px] font-semibold text-[#526B42] group-open:inline">Tutup</span>
      </summary>

      <div className="mt-4 space-y-5">
        {isSimulation && (
          <p className="rounded-2xl bg-[#E4EEF1]/90 px-4 py-3 text-[13px] text-[#2F5A6A]">
            Evaluasi ini dihitung pada histori simulasi buatan, jadi hanya memperlihatkan cara kerja metode. Ini bukan akurasi perangkat GridWatch.
          </p>
        )}

        <dl className="grid grid-cols-1 gap-x-8 gap-y-2.5 text-[13px] sm:grid-cols-2">
          {[
            ["Metode", `${result.modelLabel} (${result.model ? MODEL_INFO[result.model].family : "—"})`],
            ["Jumlah data historis", `${result.days} hari lengkap`],
            ["Periode data latih", `${dateText(result.trainFrom)} – ${dateText(result.trainTo)}`],
            ["Pembaruan terakhir", formatDateTimeWIB(new Date(bundle.generatedAt).toISOString())],
            ["MAE", chosen ? `${formatEnergy(chosen.mae)} ${unit}` : "Belum tersedia"],
            ["RMSE", chosen ? `${formatEnergy(chosen.rmse)} ${unit}` : "Belum tersedia"],
            ["R²", chosen ? num(chosen.r2) : "Belum tersedia"],
            ["Titik uji walk-forward", chosen ? String(chosen.n) : "0"],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 border-b border-[#35462F]/10 pb-1.5">
              <dt className="text-[#5E655A]">{k}</dt>
              <dd className="text-right font-semibold text-[#242821]">{v}</dd>
            </div>
          ))}
        </dl>
        {result.note && <p className="text-[13px] text-[#78591C]">{result.note}</p>}

        <div>
          <h3 className="text-[14px] font-semibold text-[#242821]">Perbandingan metode</h3>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-[#35462F]/15">
                  <th className={th}>Metode</th>
                  <th className={`${th} text-right`}>Data min.</th>
                  <th className={`${th} text-right`}>Uji</th>
                  <th className={`${th} text-right`}>MAE</th>
                  <th className={`${th} text-right`}>RMSE</th>
                  <th className={`${th} text-right`}>R²</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#35462F]/10">
                {result.models.map((m) => (
                  <tr key={m.id} className={m.chosen ? "bg-[#E3E9DA]/70" : ""}>
                    <td className="py-2 pr-3 text-[#242821]">
                      {m.label}
                      {m.chosen && <span className="ml-2 rounded-full bg-[#526B42] px-2 py-0.5 text-[11px] font-semibold text-[#F7F5EF]">dipakai</span>}
                    </td>
                    <td className="tabular-nums py-2 pr-3 text-right">{m.minDays} hari</td>
                    {m.eligible && m.metrics ? (
                      <>
                        <td className="tabular-nums py-2 pr-3 text-right">{m.metrics.n}</td>
                        <td className="tabular-nums py-2 pr-3 text-right">{formatEnergy(m.metrics.mae)}</td>
                        <td className="tabular-nums py-2 pr-3 text-right">{formatEnergy(m.metrics.rmse)}</td>
                        <td className="tabular-nums py-2 pr-3 text-right">{num(m.metrics.r2)}</td>
                      </>
                    ) : (
                      <td colSpan={4} className="py-2 pr-3 text-right text-[#5E655A]">
                        {m.eligible ? "Belum ada hasil uji" : `Butuh ${m.minDays} hari data`}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[12px] text-[#5E655A]">
            Model dipilih dari MAE terkecil pada walk-forward. Model yang lebih rumit hanya menggantikan yang sederhana jika MAE-nya lebih baik lebih dari 3%.
            Random Forest dan Gradient Boosting adalah implementasi sendiri, bukan pustaka XGBoost.
          </p>
        </div>

        <div>
          <h3 className="text-[14px] font-semibold text-[#242821]">Prediksi vs aktual</h3>
          {result.backtest.length === 0 ? (
            <p className="mt-2 text-[13px] text-[#5E655A]">Belum ada hasil uji untuk periode ini.</p>
          ) : (
            <div className="mt-2 overflow-x-auto">
              <p className="mb-1 text-[12px] text-[#5E655A]">{result.backtestLabel}</p>
              <table className="w-full min-w-[420px] text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[#35462F]/15">
                    <th className={th}>{monthly ? "Dari tanggal → bulan" : "Tanggal"}</th>
                    <th className={`${th} text-right`}>Prediksi</th>
                    <th className={`${th} text-right`}>Aktual</th>
                    <th className={`${th} text-right`}>Selisih</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#35462F]/10">
                  {result.backtest.map((r) => {
                    const diff = r.predicted - r.actual;
                    return (
                      <tr key={r.label}>
                        <td className="py-1.5 pr-3 text-[#242821]">{r.label}</td>
                        <td className="tabular-nums py-1.5 pr-3 text-right">{formatEnergy(r.predicted)}</td>
                        <td className="tabular-nums py-1.5 pr-3 text-right">{formatEnergy(r.actual)}</td>
                        <td className="tabular-nums py-1.5 text-right text-[#35462F]">
                          {diff >= 0 ? "+" : "−"}
                          {formatEnergy(Math.abs(diff))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div>
          <h3 className="text-[14px] font-semibold text-[#242821]">Prediksi yang pernah disimpan</h3>
          {isSimulation ? (
            <p className="mt-2 text-[13px] text-[#5E655A]">Mode Simulasi tidak menyimpan prediksi. Di mode live, tiap prediksi disimpan dengan tanggal pembuatannya.</p>
          ) : !stored || stored.length === 0 ? (
            <p className="mt-2 text-[13px] text-[#5E655A]">Belum ada. Prediksi mulai tersimpan saat halaman ini dibuka dan akan dibandingkan dengan aktual setelah periodenya selesai.</p>
          ) : (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[480px] text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[#35462F]/15">
                    <th className={th}>Dibuat</th>
                    <th className={th}>Target</th>
                    <th className={`${th} text-right`}>Prediksi</th>
                    <th className={`${th} text-right`}>Aktual</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#35462F]/10">
                  {stored.slice(0, 8).map(({ row, actual }) => (
                    <tr key={`${row.kind}${row.target}${row.created_on}`}>
                      <td className="py-1.5 pr-3 text-[#242821]">{dateText(row.created_on)}</td>
                      <td className="py-1.5 pr-3">{row.target}</td>
                      <td className="tabular-nums py-1.5 pr-3 text-right">{formatEnergy(row.predicted_kwh)}</td>
                      <td className="tabular-nums py-1.5 text-right">{actual === null ? "Belum selesai" : formatEnergy(actual)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </details>
  );
}
