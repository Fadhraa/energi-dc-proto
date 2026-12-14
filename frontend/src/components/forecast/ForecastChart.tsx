"use client";

import React, { useMemo } from "react";
import { CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ChartPoint } from "@/lib/forecast";

/** Garis solid = data aktual, garis putus-putus = prediksi. Satuan otomatis Wh atau kWh mengikuti besar nilainya. */
export function ForecastChart({
  points,
  budget,
  budgetLabel,
  height = 260,
}: {
  points: ChartPoint[];
  budget: number | null;
  budgetLabel: string;
  height?: number;
}) {
  const { data, unit, factor } = useMemo(() => {
    const top = Math.max(...points.flatMap((p) => [p.actual ?? 0, p.forecast ?? 0]), budget ?? 0, 0);
    const wh = top < 1;
    const factor = wh ? 1000 : 1;
    return {
      unit: wh ? "Wh" : "kWh",
      factor,
      data: points.map((p) => ({
        label: `${p.day.slice(8, 10)}/${p.day.slice(5, 7)}`,
        actual: p.actual === null ? null : p.actual * factor,
        forecast: p.forecast === null ? null : p.forecast * factor,
      })),
    };
  }, [points, budget]);

  if (data.length === 0) return null;
  const fmt = (v: number) => v.toLocaleString("id-ID", { maximumFractionDigits: v < 10 ? 2 : v < 100 ? 1 : 0 });

  return (
    <div>
      <div style={{ height }} aria-label="Grafik konsumsi aktual dan prediksi">
        <ResponsiveContainer width="100%" height="100%" debounce={60}>
          <ComposedChart data={data} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 4" vertical={false} stroke="rgba(53, 70, 47, 0.14)" />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#5E655A" }} tickLine={false} axisLine={false} minTickGap={22} />
            <YAxis tick={{ fontSize: 11, fill: "#5E655A" }} tickLine={false} axisLine={false} width={48} tickFormatter={fmt} />
            <Tooltip
              formatter={(value: number, key: string) => [`${fmt(value)} ${unit}`, key === "actual" ? "Aktual" : "Prediksi"]}
              contentStyle={{ borderRadius: 12, border: "1px solid rgba(53,70,47,0.15)", fontSize: 12 }}
            />
            {budget !== null && (
              <ReferenceLine
                y={budget * factor}
                stroke="#E8412C"
                strokeDasharray="2 4"
                label={{ value: budgetLabel, fontSize: 11, fill: "#B83220", position: "insideTopLeft" }}
              />
            )}
            <Line type="monotone" dataKey="actual" stroke="#35462F" strokeWidth={2.2} dot={false} connectNulls={false} isAnimationActive={false} />
            <Line
              type="monotone"
              dataKey="forecast"
              stroke="#B8872E"
              strokeWidth={2.2}
              strokeDasharray="6 5"
              dot={false}
              connectNulls={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-[#35462F]">
        <span className="inline-flex items-center gap-2">
          <svg width="26" height="6" aria-hidden="true"><line x1="0" y1="3" x2="26" y2="3" stroke="#35462F" strokeWidth="2.2" /></svg>
          Aktual
        </span>
        <span className="inline-flex items-center gap-2">
          <svg width="26" height="6" aria-hidden="true"><line x1="0" y1="3" x2="26" y2="3" stroke="#B8872E" strokeWidth="2.2" strokeDasharray="6 5" /></svg>
          Prediksi
        </span>
        <span className="ml-auto text-[#5E655A]">Satuan: {unit}</span>
      </div>
    </div>
  );
}
