"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useGridWatch } from "@/context/GridWatchContext";
import { formatDateTimeWIB } from "@/lib/format";
import { sendBrowserNotification } from "@/lib/notifications";
import { errorText, featuresApi, usePolling, type LearningEvent } from "@/lib/features-api";
import { AlertIcon } from "@/components/Icons";

const SEVERITY = {
  critical: { label: "Kritis", row: "border-[#E8412C]/40 bg-[#F9E3DE]/90", badge: "bg-[#E8412C] text-white", icon: "bg-[#E8412C]/15 text-[#B83220]" },
  warning: { label: "Peringatan", row: "border-[#D7B36A]/55 bg-[#F5EBD2]/90", badge: "bg-[#D7B36A] text-[#242821]", icon: "bg-[#D7B36A]/25 text-[#78591C]" },
  info: { label: "Info", row: "border-[#7FA8B8]/40 bg-[#E4EEF1]/90", badge: "bg-[#7FA8B8] text-white", icon: "bg-[#7FA8B8]/20 text-[#2F5A6A]" },
} as const;

/** Kejadian dari pembelajaran perangkat dan otomatisasi (diproses server). Ditampilkan di halaman Peringatan. */
export function PatternEvents() {
  const { settings } = useGridWatch();
  const { data, error, refresh } = usePolling(() => featuresApi.learning(), 5000);
  const [busy, setBusy] = useState(false);

  const events = data?.events ?? [];
  const name = (channel: number) => (channel ? settings.channelNames[channel as 1 | 2 | 3 | 4] || `Kanal ${channel}` : "Sistem");
  const act = async (action: string, id?: string) => {
    setBusy(true);
    try {
      await featuresApi.learningAction({ action, id });
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="gw-glass-readable p-5" aria-label="Peringatan pola perangkat">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-serif-display text-[21px] text-[#242821]">Pola Perangkat & Otomatisasi</h2>
          <p className="mt-0.5 text-[13px] text-[#5E655A]">Diproses server, tetap berjalan saat website ditutup.</p>
        </div>
        {events.some((e) => e.closedAt || e.readAt) && (
          <button type="button" disabled={busy} onClick={() => void act("hide_closed")} className="text-[13px] font-medium text-[#5E655A] hover:text-[#242821]">
            Bersihkan selesai
          </button>
        )}
      </div>
      {error && !data ? (
        <p className="text-[13px] text-[#5E655A]">{errorText(error)}</p>
      ) : events.length === 0 ? (
        <div className="rounded-2xl bg-[#F7F5EF]/70 px-5 py-8 text-center">
          <p className="text-[15px] font-semibold text-[#242821]">Belum ada kejadian.</p>
          <p className="mt-1 text-[13px] text-[#5E655A]">
            Kalibrasi kanal di halaman{" "}
            <Link href="/devices" className="font-semibold text-[#526B42] hover:underline">
              Perangkat
            </Link>{" "}
            agar penyimpangan pola bisa dikenali.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {events.slice(0, 30).map((e) => {
            const style = SEVERITY[e.severity];
            const done = Boolean(e.closedAt || e.readAt);
            return (
              <li key={e.id} className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center ${done ? "border-[#35462F]/10 bg-[#F7F5EF]/60 opacity-75" : style.row}`}>
                <div className="flex items-start gap-3">
                  <span className={`mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${style.icon}`}>
                    <AlertIcon size={18} />
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[15px] font-semibold text-[#242821]">{e.title}</p>
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${done ? "bg-[#E3E9DA] text-[#35462F]" : style.badge}`}>
                        {e.closedAt ? "Selesai" : e.readAt ? "Dibaca" : style.label}
                      </span>
                    </div>
                    <p className="mt-1 text-[13px] text-[#35462F]">{e.message}</p>
                    <p className="tabular-nums mt-1 text-[12px] text-[#5E655A]">
                      {name(e.channel)} · {formatDateTimeWIB(e.openedAt)}
                      {e.channel > 0 && (
                        <>
                          {" · "}
                          <Link href={`/devices/${e.channel}`} className="font-semibold text-[#526B42] hover:underline">
                            Lihat kanal
                          </Link>
                        </>
                      )}
                    </p>
                  </div>
                </div>
                {!done && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void act("read", e.id)}
                    className="min-h-[40px] shrink-0 self-start rounded-full bg-[#F7F5EF] px-4 text-[13px] font-semibold text-[#242821] shadow-xs transition-colors hover:bg-white sm:self-center"
                  >
                    Tandai dibaca
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Memunculkan toast dan notifikasi browser untuk kejadian server yang baru. Dipasang sekali di AppShell. */
export function LearningNotifier() {
  const { isSimulation, authStatus, settings, pushToast } = useGridWatch();
  const enabled = !isSimulation && authStatus === "authenticated";
  const { data } = usePolling(() => featuresApi.learning(), 10000, enabled);
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!data) return;
    const open = data.events.filter((e: LearningEvent) => !e.closedAt && !e.readAt);
    if (seen.current === null) {
      seen.current = new Set(data.events.map((e) => e.id));
      return;
    }
    for (const event of open) {
      if (seen.current.has(event.id)) continue;
      seen.current.add(event.id);
      const where = event.channel ? settings.channelNames[event.channel as 1 | 2 | 3 | 4] : "Sistem";
      pushToast({
        tone: event.severity === "critical" ? "critical" : event.severity === "warning" ? "warning" : "info",
        title: `${where}: ${event.title}`,
        body: event.message,
        href: "/alerts",
      });
      if (settings.notificationsEnabled && event.severity !== "info") {
        void sendBrowserNotification({ title: `GridWatch: ${event.title}`, body: event.message, tag: `gridwatch-learning-${event.id}`, url: "/alerts" });
      }
    }
  }, [data, pushToast, settings.channelNames, settings.notificationsEnabled]);

  return null;
}
