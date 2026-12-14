"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useGridWatch } from "@/context/GridWatchContext";
import { formatDateTimeWIB, formatKwh, formatWatts } from "@/lib/format";
import {
  ActivityWaveIcon,
  ChartBarIcon,
  DownloadIcon,
  LayersIcon,
  SlidersIcon,
} from "@/components/Icons";
import { MultiChannelChart } from "@/components/MultiChannelChart";
import { EnergyAnalysisSection } from "@/components/history/EnergyAnalysisSection";
import { ForecastSection } from "@/components/history/ForecastSection";

type HistoryMainTab = "overview" | "analysis" | "forecast";

export default function HistoryPage() {
  const {
    chartSeries,
    timeRange,
    setTimeRange,
    activities,
    channels,
    settings,
  } = useGridWatch();

  const [mainTab, setMainTab] = useState<HistoryMainTab>("overview");
  const [tableTab, setTableTab] = useState<"readings" | "activities">(
    "readings"
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const t = params.get("tab");
    if (t === "analysis" || t === "forecast" || t === "overview") {
      setMainTab(t);
    }
  }, []);

  const selectMainTab = useCallback((next: HistoryMainTab) => {
    setMainTab(next);
    if (typeof window === "undefined") return;
    const url = next === "overview" ? "/history" : `/history?tab=${next}`;
    window.history.replaceState(null, "", url);
  }, []);

  const exportCsv = () => {
    const headers = [
      "Waktu (WIB)",
      "Total Daya (W)",
      `${channels[0]?.name || "Kanal 1"} (W)`,
      `${channels[1]?.name || "Kanal 2"} (W)`,
      `${channels[2]?.name || "Kanal 3"} (W)`,
      `${channels[3]?.name || "Kanal 4"} (W)`,
      "Energi (kWh)",
    ];

    const rows = chartSeries.map((pt) => [
      pt.label,
      pt.totalW,
      pt.ch1W,
      pt.ch2W,
      pt.ch3W,
      pt.ch4W,
      pt.energyKwh,
    ]);

    const csvBody = [headers, ...rows]
      .map((line) => line.map((cell) => `"${String(cell)}"`).join(","))
      .join("\n");

    const blob = new Blob([`\uFEFF${csvBody}`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `gridwatch-riwayat-${timeRange}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header + Contextual Action Button */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.16em] text-gw-text-header-muted uppercase">
            RIWAYAT ENERGI
          </p>
          <h1 className="font-serif-display mt-0.5 text-[28px] leading-tight text-gw-text-header sm:text-[36px]">
            Riwayat, Analisis & Prediksi
          </h1>
          <p className="mt-1 text-[14px] text-gw-text-header-muted">
            Pantau grafik daya, kelola anggaran energi, dan lihat prediksi
            konsumsi dalam zona waktu WIB.
          </p>
        </div>

        <div className="flex shrink-0 items-center self-start sm:self-auto">
          {mainTab === "overview" ? (
            <button
              type="button"
              onClick={exportCsv}
              disabled={chartSeries.length === 0}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#526B42] px-5 text-[14px] font-semibold text-[#F7F5EF] shadow-xs transition-opacity hover:opacity-95 disabled:opacity-50"
            >
              <DownloadIcon size={17} />
              <span>Unduh CSV</span>
            </button>
          ) : mainTab === "analysis" ? (
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#526B42] px-5 text-[14px] font-semibold text-[#F7F5EF] shadow-xs transition-opacity hover:opacity-95"
            >
              <DownloadIcon size={17} />
              <span>Cetak / Simpan PDF</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => selectMainTab("analysis")}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#F7F5EF] px-5 text-[14px] font-semibold text-[#242821] shadow-xs transition-colors hover:bg-white"
            >
              <SlidersIcon size={16} />
              <span>Atur Anggaran</span>
            </button>
          )}
        </div>
      </div>

      {/* Main 3-Tab Segmented Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Bagian riwayat energi"
          className="gw-pill-glass inline-flex max-w-full flex-wrap items-center gap-1.5 p-1.5"
        >
          <button
            type="button"
            role="tab"
            id="tab-history-overview"
            aria-selected={mainTab === "overview"}
            aria-controls="panel-history-overview"
            onClick={() => selectMainTab("overview")}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 text-[13px] font-semibold transition-all sm:text-[14px] ${
              mainTab === "overview"
                ? "bg-[#526B42] text-[#F7F5EF] shadow-xs"
                : "text-[#35462F] hover:bg-white/50"
            }`}
          >
            <ChartBarIcon size={16} />
            <span>Grafik & Log</span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-history-analysis"
            aria-selected={mainTab === "analysis"}
            aria-controls="panel-history-analysis"
            onClick={() => selectMainTab("analysis")}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 text-[13px] font-semibold transition-all sm:text-[14px] ${
              mainTab === "analysis"
                ? "bg-[#526B42] text-[#F7F5EF] shadow-xs"
                : "text-[#35462F] hover:bg-white/50"
            }`}
          >
            <LayersIcon size={16} />
            <span>Analisis & Anggaran</span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-history-forecast"
            aria-selected={mainTab === "forecast"}
            aria-controls="panel-history-forecast"
            onClick={() => selectMainTab("forecast")}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 text-[13px] font-semibold transition-all sm:text-[14px] ${
              mainTab === "forecast"
                ? "bg-[#526B42] text-[#F7F5EF] shadow-xs"
                : "text-[#35462F] hover:bg-white/50"
            }`}
          >
            <ActivityWaveIcon size={16} />
            <span>Prediksi Energi</span>
          </button>
        </div>
      </div>

      {/* Tab Panels (Lazy Mounted) */}
      {mainTab === "overview" ? (
        <div
          role="tabpanel"
          id="panel-history-overview"
          aria-labelledby="tab-history-overview"
          className="space-y-4 sm:space-y-5"
        >
          <MultiChannelChart
            data={chartSeries}
            timeRange={timeRange}
            onRangeChange={setTimeRange}
            channelNames={settings.channelNames}
            totalThresholdW={settings.totalThresholdW}
            channelThresholds={settings.channelThresholds}
            height={260}
          />

          <section className="gw-glass-readable p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Jenis tabel riwayat"
                className="inline-flex rounded-full bg-[#35462F]/10 p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tableTab === "readings"}
                  onClick={() => setTableTab("readings")}
                  className={`min-h-[38px] rounded-full px-4 text-[13px] font-semibold transition-colors ${
                    tableTab === "readings"
                      ? "bg-[#F7F5EF] text-[#242821] shadow-xs"
                      : "text-[#5E655A] hover:text-[#242821]"
                  }`}
                >
                  Data Pengukuran ({chartSeries.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tableTab === "activities"}
                  onClick={() => setTableTab("activities")}
                  className={`min-h-[38px] rounded-full px-4 text-[13px] font-semibold transition-colors ${
                    tableTab === "activities"
                      ? "bg-[#F7F5EF] text-[#242821] shadow-xs"
                      : "text-[#5E655A] hover:text-[#242821]"
                  }`}
                >
                  Log Aktivitas ({activities.length})
                </button>
              </div>
            </div>

            {tableTab === "readings" ? (
              chartSeries.length === 0 ? (
                <p className="py-8 text-center text-[14px] text-[#5E655A]">
                  Belum ada data pengukuran untuk periode ini.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[540px] text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-[#35462F]/15 text-[12px] font-semibold text-[#5E655A]">
                        <th className="py-2.5 pr-3">Waktu (WIB)</th>
                        <th className="py-2.5 pr-3">Total Daya</th>
                        <th className="py-2.5 pr-3">{channels[0]?.name}</th>
                        <th className="py-2.5 pr-3">{channels[1]?.name}</th>
                        <th className="py-2.5 pr-3">{channels[2]?.name}</th>
                        <th className="py-2.5 pr-3">{channels[3]?.name}</th>
                        <th className="py-2.5 text-right">Energi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#35462F]/10">
                      {[...chartSeries].reverse().map((row, idx) => (
                        <tr
                          key={`${row.label}-${idx}`}
                          className="text-[#242821]"
                        >
                          <td className="tabular-nums py-2.5 pr-3 font-medium">
                            {row.label}
                          </td>
                          <td className="tabular-nums py-2.5 pr-3 font-semibold text-[#35462F]">
                            {formatWatts(row.totalW)}
                          </td>
                          <td className="tabular-nums py-2.5 pr-3">
                            {formatWatts(row.ch1W)}
                          </td>
                          <td className="tabular-nums py-2.5 pr-3">
                            {formatWatts(row.ch2W)}
                          </td>
                          <td className="tabular-nums py-2.5 pr-3">
                            {formatWatts(row.ch3W)}
                          </td>
                          <td className="tabular-nums py-2.5 pr-3">
                            {formatWatts(row.ch4W)}
                          </td>
                          <td className="tabular-nums py-2.5 text-right text-[#5E655A]">
                            {formatKwh(row.energyKwh)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : activities.length === 0 ? (
              <p className="py-8 text-center text-[14px] text-[#5E655A]">
                Belum ada log aktivitas tercatat.
              </p>
            ) : (
              <ul className="divide-y divide-[#35462F]/10">
                {activities.map((act) => (
                  <li
                    key={act.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-3 text-[14px]"
                  >
                    <span className="flex items-center gap-2.5 text-[#242821]">
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                          act.tone === "critical"
                            ? "bg-[#E8412C]"
                            : act.tone === "warning"
                              ? "bg-[#D7B36A]"
                              : act.tone === "info"
                                ? "bg-[#7FA8B8]"
                                : "bg-[#526B42]"
                        }`}
                      />
                      <span>{act.message}</span>
                    </span>
                    <span className="tabular-nums text-[12px] text-[#5E655A]">
                      {formatDateTimeWIB(act.occurredAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : mainTab === "analysis" ? (
        <div
          role="tabpanel"
          id="panel-history-analysis"
          aria-labelledby="tab-history-analysis"
        >
          <EnergyAnalysisSection />
        </div>
      ) : (
        <div
          role="tabpanel"
          id="panel-history-forecast"
          aria-labelledby="tab-history-forecast"
        >
          <ForecastSection onOpenBudget={() => selectMainTab("analysis")} />
        </div>
      )}
    </div>
  );
}
