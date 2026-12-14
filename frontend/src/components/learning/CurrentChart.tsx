"use client";

import React, { useMemo } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatTimeWIB } from "@/lib/format";
import type { Band } from "@/lib/features-api";

interface Props {
  samples: { t: string; i: number; relay: boolean | null }[];
  bands: Band[];
  height?: number;
}

const BAND_FILLS = ["#9CAF88", "#7FA8B8", "#D7B36A", "#B9A3C9"];

/** Arus (mA) terhadap waktu. Pita hijau = rentang normal tiap pola, titik merah = di luar semua rentang arus. */
export function CurrentChart({ samples, bands, height = 220 }: Props) {
  const data = useMemo(
    () =>
      samples.map((s) => {
        const mA = Math.round(s.i * 1000 * 10) / 10;
        const outside =
          bands.length > 0 && s.i >= 0.005 && !bands.some((b) => s.i >= b.low && s.i <= b.high);
        return { label: formatTimeWIB(s.t), mA, outside: outside ? mA : null };
      }),
    [samples, bands],
  );

  if (data.length === 0) {
    return (
      <div className="flex h-[180px] items-center justify-center rounded-2xl bg-[#F7F5EF]/70 text-[13px] text-[#5E655A]">
        Belum ada data arus dari kanal ini.
      </div>
    );
  }

  const top = Math.max(...data.map((d) => d.mA), ...bands.map((b) => b.high * 1000), 10);
  const yMax = Math.ceil((top * 1.1) / 10) * 10;

  return (
    <div style={{ height }} aria-label="Grafik arus dan rentang normal">
      <ResponsiveContainer width="100%" height="100%" debounce={60}>
        <LineChart data={data} margin={{ top: 8, right: 10, left: -14, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 4" vertical={false} stroke="rgba(53, 70, 47, 0.14)" />
          {bands.map((band, idx) => (
            <ReferenceArea
              key={idx}
              y1={band.low * 1000}
              y2={band.high * 1000}
              fill={BAND_FILLS[idx % BAND_FILLS.length]}
              fillOpacity={0.22}
              stroke="none"
              ifOverflow="extendDomain"
            />
          ))}
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fill: "#5E655A" }}
            tickLine={false}
            axisLine={false}
            minTickGap={42}
          />
          <YAxis
            domain={[0, yMax]}
            tick={{ fontSize: 11, fill: "#5E655A" }}
            tickLine={false}
            axisLine={false}
            unit=" mA"
            width={70}
          />
          <Tooltip
            formatter={(value: number, name: string) => [`${value} mA`, name === "outside" ? "Di luar rentang" : "Arus"]}
            labelFormatter={(label) => `${label} WIB`}
            contentStyle={{ borderRadius: 12, border: "1px solid rgba(53,70,47,0.15)", fontSize: 12 }}
          />
          <Line type="monotone" dataKey="mA" stroke="#35462F" strokeWidth={1.8} dot={false} isAnimationActive={false} />
          <Line
            dataKey="outside"
            stroke="none"
            dot={{ r: data.length > 120 ? 2.2 : 3.5, fill: "#E8412C", stroke: "#F7F5EF", strokeWidth: data.length > 120 ? 0 : 1 }}
            activeDot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
