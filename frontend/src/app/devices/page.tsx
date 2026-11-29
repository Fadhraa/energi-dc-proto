"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useGridWatch } from "@/context/GridWatchContext";
import type { ChannelId } from "@/types/gridwatch";
import {
  formatCurrent,
  formatDateTimeWIB,
  formatUptime,
  formatVoltage,
  formatWatts,
} from "@/lib/format";
import {
  ArrowRightIcon,
  ChannelTypeIcon,
  ClockIcon,
  SettingsIcon,
  WifiIcon,
  WifiOffIcon,
} from "@/components/Icons";
import { ToggleSwitch } from "@/components/ToggleSwitch";
import {
  CHANNEL_LINE_COLORS,
  MultiChannelChart,
} from "@/components/MultiChannelChart";

const CHANNEL_IDS: ChannelId[] = [1, 2, 3, 4];

interface ThresholdsFormProps {
  channelNames: Record<ChannelId, string>;
  channelThresholds: Record<ChannelId, number>;
  onSaveAll: (nextThresholds: Record<ChannelId, number>) => void;
}

// Isolated with React.memo so typing never re-renders the 4-line chart and 3s telemetry ticks never reset/re-render inputs
const AllChannelThresholdsForm = React.memo(function AllChannelThresholdsForm({
  channelNames,
  channelThresholds,
  onSaveAll,
}: ThresholdsFormProps) {
  const [drafts, setDrafts] = useState<Record<ChannelId, string>>({
    1: String(channelThresholds[1]),
    2: String(channelThresholds[2]),
    3: String(channelThresholds[3]),
    4: String(channelThresholds[4]),
  });
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setDrafts({
      1: String(channelThresholds[1]),
      2: String(channelThresholds[2]),
      3: String(channelThresholds[3]),
      4: String(channelThresholds[4]),
    });
  }, [channelThresholds]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed: Record<ChannelId, number> = { ...channelThresholds };
    for (const id of CHANNEL_IDS) {
      const val = Number(drafts[id]);
      if (!Number.isNaN(val) && val > 0) {
        parsed[id] = val;
      }
    }
    onSaveAll(parsed);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2600);
  };

  return (
    <section
      aria-label="Atur batas daya semua perangkat"
      className="gw-glass-readable flex h-full flex-col justify-between p-5 sm:p-6"
    >
      <div>
        <div className="mb-3 flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#E3E9DA] text-[#526B42]">
            <SettingsIcon size={17} />
          </span>
          <h2 className="text-[17px] font-semibold tracking-tight text-gw-text-card">
            Atur Batas Daya Perangkat
          </h2>
        </div>

        <p className="mb-4 text-[13px] text-gw-text-muted">
          Tentukan batas maksimal daya (Watt) tiap kanal untuk notifikasi
          otomatis (mendukung desimal 0,1 W).
        </p>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-1 flex-col justify-between gap-4">
        <div className="space-y-2.5">
          {CHANNEL_IDS.map((id) => (
            <div
              key={id}
              className="flex items-center justify-between gap-3 rounded-2xl border border-white/55 bg-[#F7F5EF]/70 px-3.5 py-2.5"
            >
              <label
                htmlFor={`device-limit-${id}`}
                className="flex min-w-0 flex-1 items-center gap-2.5"
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: CHANNEL_LINE_COLORS[id] }}
                />
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-semibold text-gw-text-card">
                    {channelNames[id]}
                  </span>
                  <span className="block text-[11px] text-gw-text-muted">
                    Kanal {id}
                  </span>
                </span>
              </label>

              <div className="flex shrink-0 items-center gap-1.5">
                <input
                  id={`device-limit-${id}`}
                  type="number"
                  min="0.1"
                  step="0.1"
                  value={drafts[id]}
                  onChange={(e) =>
                    setDrafts((prev) => ({ ...prev, [id]: e.target.value }))
                  }
                  className="tabular-nums w-24 rounded-xl border border-[#35462F]/20 bg-white px-3 py-1.5 text-right text-[14px] font-semibold text-gw-text-card sm:w-28"
                />
                <span className="text-[12px] font-semibold text-gw-text-muted">
                  W
                </span>
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-2.5 pt-1">
          <button
            type="submit"
            className="min-h-[44px] w-full rounded-full bg-[#526B42] px-5 text-[14px] font-semibold text-[#F7F5EF] transition-opacity hover:opacity-95"
          >
            Simpan Semua Batas
          </button>

          {savedNotice && (
            <p
              role="status"
              className="rounded-xl bg-[#E3E9DA] px-3.5 py-2 text-center text-[13px] font-medium text-[#35462F]"
            >
              Batas daya keempat perangkat berhasil disimpan.
            </p>
          )}
        </div>
      </form>
    </section>
  );
});

export default function DevicesPage() {
  const {
    channels,
    chartSeries,
    timeRange,
    setTimeRange,
    activities,
    deviceStatus,
    connectionState,
    isSimulation,
    lastSyncedAt,
    toggleChannel,
    toggleAllChannels,
    activeChannelsCount,
    settings,
    updateSettings,
  } = useGridWatch();

  const controlLocked = !isSimulation && connectionState !== "online";
  const allOn = activeChannelsCount === channels.length;

  const handleSaveAllThresholds = useCallback(
    (nextThresholds: Record<ChannelId, number>) => {
      updateSettings({ channelThresholds: nextThresholds });
    },
    [updateSettings]
  );

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.16em] text-gw-text-header-muted uppercase">
            PERANGKAT & KANAL
          </p>
          <h1 className="font-serif-display mt-0.5 text-[28px] leading-tight text-gw-text-header sm:text-[36px]">
            Pemantauan & Kontrol Kanal
          </h1>
          <p className="mt-1 text-[14px] text-gw-text-header-muted">
            Pantau keempat kanal sekaligus, bandingkan tren grafiknya, dan atur
            batas daya dalam satu halaman.
          </p>
        </div>

        <div className="gw-pill-glass inline-flex items-center gap-3 self-start px-4 py-1.5 sm:self-auto">
          <span className="text-[13px] font-semibold text-[#35462F]">
            Semua Kanal ({activeChannelsCount}/4)
          </span>
          <ToggleSwitch
            checked={allOn}
            disabled={controlLocked}
            label={allOn ? "Matikan semua kanal" : "Nyalakan semua kanal"}
            onChange={() => void toggleAllChannels(!allOn)}
          />
        </div>
      </div>

      {/* Slim ESP32 Hardware Status Strip */}
      <section
        aria-label="Status node ESP32"
        className="gw-glass-readable flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5"
      >
        <div className="flex items-center gap-2.5">
          <span
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
              deviceStatus.online
                ? "bg-[#E3E9DA] text-[#526B42]"
                : "bg-[#F9E3DE] text-[#B83220]"
            }`}
          >
            {deviceStatus.online ? (
              <WifiIcon size={17} />
            ) : (
              <WifiOffIcon size={17} />
            )}
          </span>
          <div className="text-[13px]">
            <span className="font-semibold text-gw-text-card">
              Node ESP32 Utama
            </span>
            <span className="mx-1.5 text-gw-text-muted">·</span>
            <span className="text-gw-text-muted">
              {isSimulation
                ? "Mode Simulasi aktif"
                : deviceStatus.online
                  ? `Online · ${formatDateTimeWIB(lastSyncedAt)}`
                  : `Offline · ${formatDateTimeWIB(deviceStatus.lastSeen)}`}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <span className="rounded-full bg-[#F7F5EF]/85 px-3 py-1 text-gw-text-muted">
            Wi-Fi:{" "}
            <strong className="tabular-nums text-gw-text-card">
              {deviceStatus.rssi !== null ? `${deviceStatus.rssi} dBm` : "--"}
            </strong>
          </span>
          <span className="rounded-full bg-[#F7F5EF]/85 px-3 py-1 text-gw-text-muted">
            Uptime:{" "}
            <strong className="tabular-nums text-gw-text-card">
              {formatUptime(deviceStatus.uptimeS)}
            </strong>
          </span>
        </div>
      </section>

      {/* Row 1: 4 Compact Channel Cards */}
      <section
        aria-label="Ringkasan 4 kanal"
        className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4"
      >
        {channels.map((ch) => {
          const overLimit =
            ch.powerW !== null && ch.thresholdW > 0 && ch.powerW > ch.thresholdW;
          const pct =
            ch.powerW !== null && ch.thresholdW > 0
              ? Math.min(100, Math.round((ch.powerW / ch.thresholdW) * 100))
              : 0;
          const lineColor = CHANNEL_LINE_COLORS[ch.id];

          return (
            <article
              key={ch.id}
              className="gw-glass-readable flex flex-col justify-between p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-2.5">
                  <span
                    className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                      overLimit
                        ? "bg-[#F9E3DE] text-[#B83220]"
                        : ch.relayOn
                          ? "bg-[#E3E9DA] text-[#526B42]"
                          : "bg-[#EAE6DC] text-[#7A756A]"
                    }`}
                  >
                    <ChannelTypeIcon kind={ch.icon} size={20} />
                  </span>
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-gw-text-muted uppercase">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: lineColor }}
                      />
                      <span>Kanal {ch.id}</span>
                    </p>
                    <h2 className="truncate text-[15px] font-semibold text-gw-text-card sm:text-[16px]">
                      {ch.name}
                    </h2>
                  </div>
                </div>

                <div className="-mt-1 -mr-1 shrink-0">
                  <ToggleSwitch
                    checked={ch.relayOn}
                    pending={ch.commandState === "pending"}
                    disabled={controlLocked}
                    label={`Kontrol Kanal ${ch.id} ${ch.name}`}
                    onChange={() => void toggleChannel(ch.id)}
                  />
                </div>
              </div>

              <div className="mt-3">
                <div className="flex items-baseline justify-between gap-2">
                  <p
                    className={`font-serif-display tabular-nums text-[24px] leading-tight sm:text-[28px] ${
                      overLimit ? "text-[#B83220]" : "text-gw-text-card"
                    }`}
                  >
                    {formatWatts(ch.powerW)}
                  </p>
                  <span className="tabular-nums text-[11px] font-medium text-gw-text-muted">
                    / {formatWatts(ch.thresholdW)}
                  </span>
                </div>

                <p className="tabular-nums mt-1 text-[12px] text-gw-text-muted">
                  {formatVoltage(ch.voltageV)} · {formatCurrent(ch.currentA)}
                </p>

                <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#35462F]/12">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: overLimit ? "#E8412C" : lineColor,
                    }}
                  />
                </div>
              </div>
            </article>
          );
        })}
      </section>

      {/* Row 2: Unified 4-Line Power History Chart */}
      <MultiChannelChart
        data={chartSeries}
        timeRange={timeRange}
        onRangeChange={setTimeRange}
        channelNames={settings.channelNames}
        height={250}
      />

      {/* Row 3: Left = All-Device Threshold Form, Right = Combined Activity Log */}
      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-2">
        <AllChannelThresholdsForm
          channelNames={settings.channelNames}
          channelThresholds={settings.channelThresholds}
          onSaveAll={handleSaveAllThresholds}
        />

        <section
          aria-label="Riwayat Aktivitas Semua Kanal"
          className="gw-glass-readable flex h-full flex-col p-5 sm:p-6"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#E3E9DA] text-[#526B42]">
                <ClockIcon size={17} />
              </span>
              <h2 className="text-[17px] font-semibold tracking-tight text-gw-text-card">
                Riwayat Aktivitas
              </h2>
            </div>
            <Link
              href="/history"
              className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#526B42] hover:underline"
            >
              Lihat Semua
              <ArrowRightIcon size={14} />
            </Link>
          </div>

          <p className="mb-4 text-[13px] text-gw-text-muted">
            Catatan jam penyalaan, pemadaman, dan peringatan batas daya dari
            keempat kanal secara real-time.
          </p>

          <div className="flex-1 rounded-[18px] border border-white/55 bg-[#F7F5EF]/55 px-4 py-2">
            {activities.length === 0 ? (
              <div className="flex h-full min-h-[160px] flex-col items-center justify-center text-center">
                <p className="text-[14px] font-medium text-gw-text-card">
                  Belum ada aktivitas tercatat hari ini.
                </p>
                <p className="mt-1 text-[12px] text-gw-text-muted">
                  Nyalakan atau matikan salah satu kanal di atas untuk mencatat
                  waktu aktivitas otomatis.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[#35462F]/10">
                {activities.slice(0, 6).map((act) => (
                  <li
                    key={act.id}
                    className="flex items-center justify-between gap-3 py-2.5 text-[13px]"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor:
                            act.tone === "critical"
                              ? "#E8412C"
                              : act.tone === "warning"
                                ? "#D7B36A"
                                : act.channelId
                                  ? CHANNEL_LINE_COLORS[act.channelId]
                                  : "#526B42",
                        }}
                      />
                      <span className="truncate font-medium text-gw-text-card">
                        {act.message}
                      </span>
                    </span>
                    <span className="tabular-nums shrink-0 text-[12px] text-gw-text-muted">
                      {formatDateTimeWIB(act.occurredAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
