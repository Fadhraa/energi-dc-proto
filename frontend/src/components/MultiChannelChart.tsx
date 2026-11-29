"use client";

import React, { useMemo, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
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

interface MultiChannelChartProps {
  data: PowerPoint[];
  timeRange: TimeRange;
  onRangeChange: (range: TimeRange) => void;
  channelNames: Record<ChannelId, string>;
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
  height = 250,
}: MultiChannelChartProps) {
  const [hidden, setHidden] = useState<Partial<Record<ChannelId, boolean>>>({});

  const toggleLine = (id: ChannelId) => {
    setHidden((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const yMax = useMemo(() => {
    let peak = 50;
    for (const pt of data) {
      if (!hidden[1] && pt.ch1W > peak) peak = pt.ch1W;
      if (!hidden[2] && pt.ch2W > peak) peak = pt.ch2W;
      if (!hidden[3] && pt.ch3W > peak) peak = pt.ch3W;
      if (!hidden[4] && pt.ch4W > peak) peak = pt.ch4W;
    }
    const step = peak > 100 ? 50 : 10;
    return Math.ceil((peak * 1.12) / step) * step;
  }, [data, hidden]);

  return (
    <section
      aria-label="Grafik penggunaan daya 4 kanal"
      className="gw-glass-kpi flex flex-col justify-between p-5 sm:p-6"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-gw-text-glass">
            <ChartBarIcon size={24} />
          </span>
          <h2 className="font-serif-display text-[21px] leading-tight text-gw-text-glass sm:text-[24px]">
            Riwayat Penggunaan 4 Kanal (W)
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

      {/* Clickable Legend Pills */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {CHANNELS_META.map(({ id }) => {
          const isHidden = Boolean(hidden[id]);
          const color = CHANNEL_LINE_COLORS[id];
          return (
            <button
              key={id}
              type="button"
              aria-pressed={!isHidden}
              onClick={() => toggleLine(id)}
              className={`inline-flex min-h-[32px] items-center gap-2 rounded-full border px-3 py-1 text-[12px] font-semibold transition-opacity ${
                isHidden
                  ? "border-white/30 bg-[#F7F5EF]/35 text-[#5E655A] opacity-55"
                  : "border-white/65 bg-[#F7F5EF]/80 text-[#242821]"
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
      ) : (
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
                        {label} WIB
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
              {CHANNELS_META.map(({ id, dataKey }) =>
                hidden[id] ? null : (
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
                )
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
});
