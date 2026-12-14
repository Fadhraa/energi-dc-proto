"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useGridWatch } from "@/context/GridWatchContext";
import { formatRupiah } from "@/lib/format";
import { formatEnergy, secondsIntoDayWIB } from "@/lib/energy-analysis";
import {
  errorText,
  featuresApi,
  type ForecastLogRow,
  usePolling,
} from "@/lib/features-api";
import {
  actualForTarget,
  addDays,
  budgetLimit,
  budgetStatus,
  buildSeries,
  monthEndPlan,
  type PeriodKey,
  type PeriodResult,
  percentChange,
  savingPlan,
  daysInMonth,
} from "@/lib/forecast";
import { ForecastChart } from "@/components/forecast/ForecastChart";
import { ForecastDetail } from "@/components/forecast/ForecastDetail";
import { SavingPlan } from "@/components/forecast/SavingPlan";
import { useForecastBundle } from "@/components/forecast/useForecast";

const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: "tomorrow", label: "Besok" },
  { key: "monthEnd", label: "Akhir bulan ini" },
  { key: "nextMonth", label: "Bulan depan" },
];

const KIND: Record<PeriodKey, ForecastLogRow["kind"]> = {
  tomorrow: "tomorrow",
  monthEnd: "month_end",
  nextMonth: "next_month",
};

const STATUS = {
  ok: { text: "Dalam anggaran", cls: "bg-[#E3E9DA] text-[#35462F]" },
  near: { text: "Mendekati batas", cls: "bg-[#F5EBD2] text-[#78591C]" },
  over: { text: "Melebihi anggaran", cls: "bg-[#F9E3DE] text-[#B83220]" },
  none: { text: "Anggaran belum diatur", cls: "bg-[#35462F]/10 text-[#35462F]" },
} as const;

function monthName(month: string) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("id-ID", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function dateName(day: string) {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
}

export function ForecastSection({
  onOpenBudget,
}: {
  onOpenBudget: () => void;
}) {
  const { isSimulation, settings, channels } = useGridWatch();
  const { data, error } = usePolling(() => featuresApi.energy(540), 300_000);
  const { data: logData } = usePolling(() => featuresApi.forecastLog(), 300_000);
  const { bundle, computing } = useForecastBundle(data);
  const [period, setPeriod] = useState<PeriodKey>("tomorrow");

  const budget = data?.budget ?? null;
  const tariff = settings.tariffPerKwh;
  const result: PeriodResult | null = bundle ? bundle[period] : null;

  // Simpan prediksi dan kirim peringatan anggaran (server mencegah notifikasi ganda). Hanya di mode live.
  useEffect(() => {
    if (isSimulation || !bundle || !data) return;
    const { tomorrow, monthEnd, nextMonth } = bundle;
    const rows = (
      [
        [tomorrow, "tomorrow", addDays(bundle.today, 1)],
        [monthEnd, "month_end", monthEnd.extra.month],
        [nextMonth, "next_month", nextMonth.extra.month],
      ] as const
    )
      .filter(
        ([r, , target]) => r.status === "ok" && r.kwh !== null && r.model && target
      )
      .map(([r, kind, target]) => ({
        kind,
        target: target as string,
        model: r.model as string,
        predicted_kwh: r.kwh as number,
        detail: { mae: r.mae, tested: r.tested },
      }));
    if (rows.length === 0) return;
    const limit =
      budget?.monthlyKwh && budget.monthlyKwh > 0 ? budget.monthlyKwh : null;
    const over =
      limit !== null && monthEnd.status === "ok" && (monthEnd.kwh ?? 0) > limit;
    const key = `${bundle.today}|${over}|${Math.floor(Date.now() / 21_600_000)}`;
    try {
      if (sessionStorage.getItem("gw.forecast.sent") === key) return;
      sessionStorage.setItem("gw.forecast.sent", key);
    } catch {
      /* penyimpanan tidak tersedia, server tetap mencegah duplikasi */
    }
    void featuresApi
      .forecastSave({
        rows,
        over,
        month: monthEnd.extra.month,
        predictedKwh: monthEnd.kwh ?? undefined,
        budgetKwh: limit ?? undefined,
      })
      .catch(() => undefined);
  }, [bundle, data, budget, isSimulation]);

  const info = useMemo(
    () =>
      data ? buildSeries(data.days, data.today, secondsIntoDayWIB()).info : null,
    [data]
  );
  const stored = useMemo(() => {
    if (!logData || !info || !data) return null;
    return logData.log
      .filter((r) => r.kind === KIND[period])
      .map((row) => ({
        row,
        actual: actualForTarget(row.kind, row.target, info, data.today),
      }));
  }, [logData, info, data, period]);

  const limit = result ? budgetLimit(period, budget) : null;
  const status = result?.kwh != null ? budgetStatus(result.kwh, limit) : null;
  const cost = result?.kwh != null && tariff ? result.kwh * tariff : null;
  const change =
    result?.kwh != null && result.baseline
      ? percentChange(result.kwh, result.baseline.value)
      : null;
  const plan =
    result?.kwh != null && period === "monthEnd"
      ? monthEndPlan(result, limit, secondsIntoDayWIB())
      : null;

  const savings = useMemo(() => {
    if (
      !result ||
      result.status !== "ok" ||
      result.kwh === null ||
      limit === null ||
      !bundle
    ) {
      return null;
    }
    const month = result.extra.month;
    const days =
      period === "tomorrow"
        ? 1
        : period === "monthEnd"
          ? (plan?.timeLeft ?? 1)
          : month
            ? daysInMonth(month)
            : 30;
    const built = savingPlan({
      kwh: result.kwh,
      limit,
      days,
      channelAverage: bundle.channelAverage,
      powerW: channels.map((c) => c.powerW),
      tariff,
    });
    return built ? { plan: built, days } : null;
  }, [result, limit, bundle, period, plan, channels, tariff]);

  const title =
    period === "tomorrow" && bundle
      ? dateName(addDays(bundle.today, 1))
      : period === "monthEnd" && result?.extra.month
        ? `Total sampai akhir ${monthName(result.extra.month)}`
        : period === "nextMonth" && result?.extra.month
          ? `Total ${monthName(result.extra.month)}`
          : "";
  const unitText = period === "tomorrow" ? "per hari" : "per bulan";

  return (
    <div className="space-y-4 sm:space-y-5">
      {isSimulation && (
        <p className="rounded-2xl bg-[#E4EEF1]/90 px-4 py-3 text-[13px] text-[#2F5A6A]">
          Mode Simulasi: histori 540 hari di sini dibuat otomatis dan terpisah dari data perangkat. Prediksinya dihitung oleh algoritma yang sama dengan mode live.
        </p>
      )}

      <div
        role="tablist"
        aria-label="Periode prediksi"
        className="inline-flex max-w-full flex-wrap rounded-full bg-[#35462F]/12 p-1"
      >
        {PERIODS.map((p) => (
          <button
            key={p.key}
            type="button"
            role="tab"
            aria-selected={period === p.key}
            onClick={() => setPeriod(p.key)}
            className={`min-h-[38px] rounded-full px-4 text-[13px] font-semibold transition-colors sm:px-5 sm:text-[14px] ${
              period === p.key
                ? "bg-[#F7F5EF] text-[#242821] shadow-xs"
                : "text-[#F7F5EF]/90 hover:text-white"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {!bundle || !result ? (
        <section className="gw-glass-readable p-5 text-[14px] text-[#5E655A]">
          {error
            ? errorText(error)
            : computing || !data
              ? "Menghitung prediksi dari histori…"
              : "Memuat…"}
        </section>
      ) : result.status === "collecting" ? (
        <section className="gw-glass-readable p-5">
          <h2 className="font-serif-display text-[21px] text-[#242821]">
            Mengumpulkan data
          </h2>
          <p className="mt-1 text-[14px] text-[#242821]">
            Baru ada <strong>{result.collecting!.have}</strong> dari{" "}
            <strong>{result.collecting!.need}</strong> hari lengkap yang dibutuhkan.
          </p>
          <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-[#35462F]/10">
            <div
              className="h-full rounded-full bg-[#526B42]"
              style={{
                width: `${Math.min(100, (result.collecting!.have / result.collecting!.need) * 100)}%`,
              }}
            />
          </div>
          <p className="mt-3 text-[13px] text-[#5E655A]">
            Hari dihitung lengkap jika perangkat mengirim data minimal 95% sehari. Hari yang terputus tidak dianggap nol dan tidak ikut dipakai.
          </p>
        </section>
      ) : (
        <>
          <section className="gw-glass-readable p-5">
            <p className="text-[13px] font-medium text-[#5E655A]">{title}</p>

            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-4 lg:grid-cols-4">
              <div>
                <dt className="text-[12px] text-[#5E655A]">Prediksi energi</dt>
                <dd className="tabular-nums text-[26px] font-bold leading-tight text-[#242821]">
                  {formatEnergy(result.kwh)}
                </dd>
                <dd className="text-[12px] text-[#5E655A]">{unitText}</dd>
              </div>
              <div>
                <dt className="text-[12px] text-[#5E655A]">Estimasi biaya</dt>
                <dd className="tabular-nums text-[26px] font-bold leading-tight text-[#242821]">
                  {cost === null ? "—" : formatRupiah(cost)}
                </dd>
                <dd className="text-[12px] text-[#5E655A]">
                  {tariff ? `Tarif ${formatRupiah(tariff)}/kWh` : "Tarif belum diatur"}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] text-[#5E655A]">Perubahan</dt>
                <dd
                  className={`tabular-nums text-[26px] font-bold leading-tight ${
                    change !== null && change > 0
                      ? "text-[#B83220]"
                      : "text-[#242821]"
                  }`}
                >
                  {change === null
                    ? "—"
                    : `${change >= 0 ? "+" : "−"}${Math.abs(change).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%`}
                </dd>
                <dd className="text-[12px] text-[#5E655A]">
                  {result.baseline
                    ? `dari ${result.baseline.label}`
                    : "Pembanding belum ada"}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] text-[#5E655A]">Status anggaran</dt>
                <dd className="mt-1.5">
                  <span
                    className={`inline-block rounded-full px-3 py-1 text-[13px] font-semibold ${STATUS[status?.kind ?? "none"].cls}`}
                  >
                    {STATUS[status?.kind ?? "none"].text}
                  </span>
                </dd>
                <dd className="mt-1 text-[12px] text-[#5E655A]">
                  {status?.ratio != null && limit !== null ? (
                    `${Math.round(status.ratio * 100)}% dari ${formatEnergy(limit)}`
                  ) : (
                    <button
                      type="button"
                      onClick={onOpenBudget}
                      className="font-semibold text-[#526B42] hover:underline"
                    >
                      Atur anggaran
                    </button>
                  )}
                </dd>
              </div>
            </dl>

            <div className="mt-5">
              <ForecastChart
                points={result.chart}
                budget={period === "monthEnd" ? limit : (budget?.dailyKwh ?? null)}
                budgetLabel={
                  period === "monthEnd" ? "Anggaran bulanan" : "Anggaran harian"
                }
              />
            </div>

            <p className="mt-3 text-[13px] text-[#35462F]">
              Metode: <strong>{result.modelLabel}</strong>
              {result.mae !== null && result.tested
                ? ` · kesalahan khas ± ${formatEnergy(result.mae)} ${unitText} pada uji walk-forward`
                : " · belum teruji pada data ini"}
              .{result.note ? ` ${result.note}` : ""}
            </p>

            {period === "monthEnd" && (
              <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-[#35462F]/12 pt-4 text-[13px] lg:grid-cols-4">
                {[
                  ["Aktual bulan berjalan", formatEnergy(result.extra.actualToDate)],
                  [
                    "Sisa anggaran",
                    plan
                      ? plan.remaining >= 0
                        ? formatEnergy(plan.remaining)
                        : `Habis, lebih ${formatEnergy(-plan.remaining)}`
                      : "—",
                  ],
                  [
                    "Potensi melebihi",
                    plan
                      ? plan.potentialExcess > 0
                        ? formatEnergy(plan.potentialExcess)
                        : "Tidak ada"
                      : "—",
                  ],
                  [
                    "Target harian agar sesuai",
                    plan
                      ? plan.remaining > 0
                        ? `${formatEnergy(plan.targetPerDay)} per hari`
                        : "Anggaran sudah habis"
                      : "—",
                  ],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-[#5E655A]">{k}</dt>
                    <dd className="tabular-nums mt-0.5 text-[15px] font-semibold text-[#242821]">
                      {v}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {(result.extra.estimatedMissingDays ?? 0) > 0 &&
              period === "monthEnd" && (
                <p className="mt-3 text-[12px] text-[#78591C]">
                  {result.extra.estimatedMissingDays} hari bulan ini datanya tidak lengkap. Bagian yang tidak terekam diperkirakan dari rata-rata 7 hari, bukan dianggap nol.
                </p>
              )}
            {period === "nextMonth" && limit !== null && (
              <p className="mt-4 border-t border-[#35462F]/12 pt-4 text-[13px] text-[#242821]">
                {(result.kwh ?? 0) > limit ? (
                  <>
                    Potensi melebihi anggaran bulanan:{" "}
                    <strong className="tabular-nums">
                      {formatEnergy((result.kwh ?? 0) - limit)}
                    </strong>
                    {tariff ? (
                      <> ({formatRupiah(((result.kwh ?? 0) - limit) * tariff)})</>
                    ) : null}
                    .
                  </>
                ) : (
                  <>
                    Sisa anggaran bulanan jika prediksi tepat:{" "}
                    <strong className="tabular-nums">
                      {formatEnergy(limit - (result.kwh ?? 0))}
                    </strong>
                    .
                  </>
                )}
              </p>
            )}
          </section>

          {savings && result.kwh !== null && (
            <SavingPlan
              plan={savings.plan}
              kwh={result.kwh}
              names={settings.channelNames}
              powerW={channels.map((c) => c.powerW)}
              tariff={tariff}
              simulationDays={savings.days}
              periodText={
                period === "tomorrow"
                  ? "besok"
                  : period === "monthEnd"
                    ? "akhir bulan ini"
                    : "bulan depan"
              }
            />
          )}

          <ForecastDetail
            result={result}
            bundle={bundle}
            isSimulation={isSimulation}
            stored={stored}
          />
        </>
      )}
    </div>
  );
}
