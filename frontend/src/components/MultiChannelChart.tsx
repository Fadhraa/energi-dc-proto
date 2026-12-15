"use client";

import React, { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ChannelId, PowerPoint, TimeRange } from "@/types/gridwatch";
import { formatWatts } from "@/lib/format";
import { ChartBarIcon } from "./Icons";

export const CHANNEL_LINE_COLORS: Record<ChannelId, string> = {
  1: "#526B42", // Forest (Kanal 1)
  2: "#5B8FA3", // Info Blue (Kanal 2)
  3: "#C99A3B", // Warm Gold (Kanal 3)
  4: "#8FA876", // Sage (Kanal 4)
};

type ViewMode = "total" | "all" | ChannelId;

interface MultiChannelChartProps {
  data: PowerPoint[];
  timeRange: TimeRange;
  onRangeChange: (range: TimeRange) => void;
  channelNames: Record<ChannelId, string>;
  totalThresholdW?: number;
  channelThresholds?: Record<ChannelId, number>;
  height?: number;
}

const RANGE_OPTIONS: Array<{ value: TimeRange; label: string }> = [
  { value: "today", label: "Hari Ini" },
  { value: "7d", label: "7 Hari" },
  { value: "30d", label: "30 Hari" },
];

const CHANNELS_META: Array<{ id: ChannelId; dataKey: keyof PowerPoint }> = [
  { id: 1, dataKey: "ch1W" },
  { id: 2, dataKey: "ch2W" },
  { id: 3, dataKey: "ch3W" },
  { id: 4, dataKey: "ch4W" },
];

export const MultiChannelChart = React.memo(function MultiChannelChart({
  data,
  timeRange,
  onRangeChange,
  channelNames,
  totalThresholdW,
  channelThresholds,
  height = 260,
}: MultiChannelChartProps) {
  const [viewMode, setViewMode] = useState<ViewMode>("total");

  const activeThreshold = useMemo(() => {
    if (viewMode === "total") return totalThresholdW;
    if (viewMode === "all") return undefined;
    return channelThresholds?.[viewMode];
  }, [viewMode, totalThresholdW, channelThresholds]);

  const singleConfig = useMemo(() => {
    if (viewMode === "total") {
      return {
        dataKey: "totalW" as keyof PowerPoint,
        label: "Total Daya",
        color: "#526B42",
        gradientId: "gwHistoryTotalFill",
      };
    }
    if (viewMode !== "all") {
      const meta = CHANNELS_META.find((c) => c.id === viewMode)!;
      return {
        dataKey: meta.dataKey,
        label: `K${viewMode}: ${channelNames[viewMode]}`,
        color: CHANNEL_LINE_COLORS[viewMode],
        gradientId: `gwHistoryCh${viewMode}Fill`,
      };
    }
    return null;
  }, [viewMode, channelNames]);

  const yMax = useMemo(() => {
    let peak = 50;
    if (viewMode === "total") {
      for (const pt of data) {
        if (pt.totalW > peak) peak = pt.totalW;
      }
      if (activeThreshold && activeThreshold > peak) peak = activeThreshold;
    } else if (viewMode === "all") {
      for (const pt of data) {
        if (pt.ch1W > peak) peak = pt.ch1W;
        if (pt.ch2W > peak) peak = pt.ch2W;
        if (pt.ch3W > peak) peak = pt.ch3W;
        if (pt.ch4W > peak) peak = pt.ch4W;
      }
    } else {
      const key = CHANNELS_META.find((c) => c.id === viewMode)!.dataKey;
      for (const pt of data) {
        const val = Number(pt[key] ?? 0);
        if (val > peak) peak = val;
      }
      if (activeThreshold && activeThreshold > peak) peak = activeThreshold;
    }
    const step = peak > 100 ? 50 : 10;
    return Math.ceil((peak * 1.12) / step) * step;
  }, [data, viewMode, activeThreshold]);

  const title =
    viewMode === "total"
      ? "Penggunaan Daya Keseluruhan (W)"
      : viewMode === "all"
        ? "Perbandingan Daya 4 Kanal (W)"
        : `Penggunaan Daya — K${viewMode}: ${channelNames[viewMode]} (W)`;

  return (
    <section
      aria-label={title}
      className="gw-glass-kpi flex flex-col justify-between p-5 sm:p-6"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-gw-text-glass">
            <ChartBarIcon size={24} />
          </span>
          <h2 className="font-serif-display text-[21px] leading-tight text-gw-text-glass sm:text-[24px]">
            {title}
          </h2>
        </div>

        <div
          role="tablist"
          aria-label="Pilih rentang waktu grafik"
          className="inline-flex items-center rounded-full bg-[#35462F]/12 p-1"
        >
          {RANGE_OPTIONS.map((opt) => {
            const active = timeRange === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onRangeChange(opt.value)}
                className={`min-h-[36px] rounded-full px-3.5 text-[13px] font-medium transition-colors duration-200 ${
                  active
                    ? "bg-[#F7F5EF] text-[#242821] shadow-xs"
                    : "text-[#35462F] hover:bg-[#F7F5EF]/45"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Mode & Channel Selector Pills */}
      <div
        role="tablist"
        aria-label="Pilih tampilan daya keseluruhan atau kanal"
        className="mb-3 flex flex-wrap items-center gap-2"
      >
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === "total"}
          onClick={() => setViewMode("total")}
          className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3.5 py-1 text-[12px] font-semibold transition-colors ${
            viewMode === "total"
              ? "border-[#526B42] bg-[#526B42] text-[#F7F5EF] shadow-xs"
              : "border-white/55 bg-[#F7F5EF]/60 text-[#35462F] hover:bg-[#F7F5EF]/85"
          }`}
        >
          Total Daya
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={viewMode === "all"}
          onClick={() => setViewMode("all")}
          className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3.5 py-1 text-[12px] font-semibold transition-colors ${
            viewMode === "all"
              ? "border-[#526B42] bg-[#526B42] text-[#F7F5EF] shadow-xs"
              : "border-white/55 bg-[#F7F5EF]/60 text-[#35462F] hover:bg-[#F7F5EF]/85"
          }`}
        >
          Semua 4 Kanal
        </button>

        {CHANNELS_META.map(({ id }) => {
          const active = viewMode === id;
          const color = CHANNEL_LINE_COLORS[id];
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setViewMode(id)}
              className={`inline-flex min-h-[32px] items-center gap-2 rounded-full border px-3 py-1 text-[12px] font-semibold transition-colors ${
                active
                  ? "border-[#35462F]/40 bg-[#F7F5EF] text-[#242821] shadow-xs ring-1 ring-[#526B42]/35"
                  : "border-white/45 bg-[#F7F5EF]/55 text-[#35462F] hover:bg-[#F7F5EF]/80"
              }`}
            >
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: color }}
              />
              <span>
                K{id}: {channelNames[id]}
              </span>
            </button>
          );
        })}
      </div>

      {data.length === 0 ? (
        <div className="flex h-[220px] flex-col items-center justify-center rounded-2xl bg-[#F7F5EF]/55 px-4 text-center">
          <p className="text-[15px] font-medium text-[#35462F]">
            Belum ada data untuk periode ini.
          </p>
          <p className="mt-1 text-[13px] text-[#5E655A]">
            Pilih rentang waktu lain atau aktifkan Mode Simulasi di Pengaturan.
          </p>
        </div>
      ) : viewMode === "all" ? (
        <div className="w-full" style={{ height }}>
          <ResponsiveContainer
            width="100%"
            height="100%"
            minHeight={height}
            debounce={80}
          >
            <LineChart
              data={data}
              margin={{ top: 10, right: 12, left: -12, bottom: 4 }}
            >
              <CartesianGrid
                strokeDasharray="3 4"
                vertical={false}
                stroke="rgba(53, 70, 47, 0.14)"
              />
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                tick={{ fill: "#35462F", fontSize: 12 }}
                minTickGap={22}
              />
              <YAxis
                domain={[0, yMax]}
                axisLine={false}
                tickLine={false}
                tick={{ fill: "#35462F", fontSize: 12 }}
                width={48}
              />
              <Tooltip
                content={({ active, payload, label }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  return (
                    <div className="min-w-[175px] rounded-2xl border border-white/75 bg-[#F7F5EF]/95 px-3.5 py-2.5 shadow-md">
                      <p className="mb-1.5 text-[12px] font-semibold text-[#5E655A]">
                        {timeRange === "today" ? `${label} WIB` : label}
                      </p>
                      <ul className="space-y-1 text-[13px]">
                        {payload.map((entry) => (
                          <li
                            key={String(entry.dataKey)}
                            className="flex items-center justify-between gap-4"
                          >
                            <span className="flex items-center gap-2 text-[#242821]">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: entry.color }}
                              />
                              <span>{entry.name}</span>
                            </span>
                            <strong className="tabular-nums text-[#242821]">
                              {formatWatts(Number(entry.value ?? 0))}
                            </strong>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                }}
              />
              {CHANNELS_META.map(({ id, dataKey }) => (
                <Line
                  key={id}
                  type="monotone"
                  dataKey={dataKey}
                  name={channelNames[id]}
                  stroke={CHANNEL_LINE_COLORS[id]}
                  strokeWidth={2.25}
                  dot={false}
                  activeDot={{
                    r: 4.5,
                    fill: "#F7F5EF",
                    stroke: CHANNEL_LINE_COLORS[id],
                    strokeWidth: 2,
                  }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="w-full" style={{ height }}>
          <ResponsiveContainer
            width="100%"
            height="100%"
            minHeight={height}
            debounce={60}
          >
            <AreaChart
              data={data}
              margin={{ top: 14, right: 12, left: -12, bottom: 4 }}
            >
              <defs>
                <linearGradient
                  id={singleConfig!.gradientId}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop
                    offset="5%"
                    stopColor={singleConfig!.color}
                    stopOpacity={0.34}
                  />
                  <stop
                    offset="95%"
                    stopColor={singleConfig!.color}
                    stopOpacity={0.04}
                  />
                </linearGradient>
              </defs>
              <CartesianGrid
                strokeDasharray="3 4"
                vertical={false}
                stroke="rgba(53, 70, 47, 0.14)"
              />
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                tick={{ fill: "#35462F", fontSize: 12 }}
                minTickGap={22}
              />
              <YAxis
                domain={[0, yMax]}
                axisLine={false}
                tickLine={false}
                tick={{ fill: "#35462F", fontSize: 12 }}
                width={48}
              />
              <Tooltip
                content={({ active, payload, label }) => {
                  if (!active || !payload || !payload.length) return null;
                  const val = Number(payload[0].value ?? 0);
                  const overLimit =
                    activeThreshold && activeThreshold > 0 && val > activeThreshold;
                  return (
                    <div className="rounded-2xl border border-white/75 bg-[#F7F5EF]/95 px-3.5 py-2 shadow-md backdrop-blur-md">
                      <p className="text-[12px] font-medium text-[#5E655A]">
                        {timeRange === "today" ? `${label} WIB` : label} · {singleConfig!.label}
                      </p>
                      <p
                        className={`tabular-nums text-[15px] font-semibold ${
                          overLimit ? "text-[#B83220]" : "text-[#242821]"
                        }`}
                      >
                        {formatWatts(val)}
                      </p>
                      {overLimit && (
                        <p className="text-[11px] font-medium text-[#B83220]">
                          Melewati batas {formatWatts(activeThreshold)}
                        </p>
                      )}
                    </div>
                  );
                }}
              />
              {activeThreshold && activeThreshold > 0 && (
                <ReferenceLine
                  y={activeThreshold}
                  stroke="#C4963D"
                  strokeDasharray="5 5"
                  strokeWidth={1.5}
                  label={{
                    value: `Batas ${formatWatts(activeThreshold)}`,
                    position: "insideTopRight",
                    fill: "#6F531D",
                    fontSize: 11,
                    fontWeight: 600,
                  }}
                />
              )}
              <Area
                type="monotone"
                dataKey={singleConfig!.dataKey}
                stroke={singleConfig!.color}
                strokeWidth={2.5}
                fill={`url(#${singleConfig!.gradientId})`}
                activeDot={{
                  r: 5.5,
                  fill: "#F7F5EF",
                  stroke: singleConfig!.color,
                  strokeWidth: 2.5,
                }}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
});
