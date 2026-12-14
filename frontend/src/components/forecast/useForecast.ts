"use client";

import { useEffect, useRef, useState } from "react";
import { computeForecast, type ForecastBundle } from "@/lib/forecast";
import { secondsIntoDayWIB } from "@/lib/energy-analysis";
import type { EnergyResponse } from "@/lib/features-api";

/**
 * Menghitung prediksi dari data energi harian. Perhitungan memakan beberapa detik untuk histori panjang,
 * jadi dijalankan setelah halaman tampil dan hanya diulang saat data berganti atau tiap 15 menit.
 */
export function useForecastBundle(data: EnergyResponse | null) {
  const [bundle, setBundle] = useState<ForecastBundle | null>(null);
  const [computing, setComputing] = useState(false);
  const keyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!data) return;
    const key = `${data.today}|${data.days.length}|${Math.floor(Date.now() / 900_000)}`;
    if (keyRef.current === key) return;
    setComputing(true);
    const id = setTimeout(() => {
      const now = Date.now();
      setBundle(computeForecast({ rows: data.days, today: data.today, secondsIntoToday: secondsIntoDayWIB(now), now }));
      keyRef.current = key;
      setComputing(false);
    }, 40);
    return () => clearTimeout(id);
  }, [data]);

  return { bundle, computing };
}
