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
  ChannelTypeIcon,
  ClockIcon,
  SettingsIcon,
  SlidersIcon,
  WifiIcon,
  WifiOffIcon,
} from "@/components/Icons";
import { ToggleSwitch } from "@/components/ToggleSwitch";
import { CHANNEL_LINE_COLORS } from "@/components/MultiChannelChart";
import { DevicesAutomationSection } from "@/components/learning/DevicesAutomationSection";
import { formatCountdown } from "@/components/learning/TimerControl";
import { featuresApi, usePolling, type Rule } from "@/lib/features-api";

const CHANNEL_IDS: ChannelId[] = [1, 2, 3, 4];

interface ChannelConfigFormProps {
  channelNames: Record<ChannelId, string>;
  channelThresholds: Record<ChannelId, number>;
  onSaveAll: (next: {
    channelNames: Record<ChannelId, string>;
    channelThresholds: Record<ChannelId, number>;
  }) => void;
}

// Isolated with React.memo so typing never re-renders the 4-line chart and 3s telemetry ticks never reset/re-render inputs
const AllChannelConfigForm = React.memo(function AllChannelConfigForm({
  channelNames,
  channelThresholds,
  onSaveAll,
}: ChannelConfigFormProps) {
  const [nameDrafts, setNameDrafts] = useState<Record<ChannelId, string>>({
    1: channelNames[1],
    2: channelNames[2],
    3: channelNames[3],
    4: channelNames[4],
  });
  const [limitDrafts, setLimitDrafts] = useState<Record<ChannelId, string>>({
    1: String(channelThresholds[1]),
    2: String(channelThresholds[2]),
    3: String(channelThresholds[3]),
    4: String(channelThresholds[4]),
  });
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setNameDrafts({
      1: channelNames[1],
      2: channelNames[2],
      3: channelNames[3],
      4: channelNames[4],
    });
  }, [channelNames]);

  useEffect(() => {
    setLimitDrafts({
      1: String(channelThresholds[1]),
      2: String(channelThresholds[2]),
      3: String(channelThresholds[3]),
      4: String(channelThresholds[4]),
    });
  }, [channelThresholds]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nextNames: Record<ChannelId, string> = { ...channelNames };
    const nextThresholds: Record<ChannelId, number> = { ...channelThresholds };
    for (const id of CHANNEL_IDS) {
      const cleanedName = nameDrafts[id].trim();
      if (cleanedName.length > 0) {
        nextNames[id] = cleanedName;
      }
      const val = Number(limitDrafts[id]);
      if (!Number.isNaN(val) && val > 0) {
        nextThresholds[id] = val;
      }
    }
    onSaveAll({ channelNames: nextNames, channelThresholds: nextThresholds });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2600);
  };

  return (
    <section
      aria-label="Atur nama dan batas daya perangkat"
      className="gw-glass-readable p-5 sm:p-6"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#E3E9DA] text-[#526B42]">
              <SettingsIcon size={17} />
            </span>
            <h2 className="text-[17px] font-semibold tracking-tight text-gw-text-card">
              Atur Nama & Batas Daya Perangkat
            </h2>
          </div>
          <p className="mt-1.5 text-[13px] text-gw-text-muted">
            Ubah nama beban/ruangan dan batas maksimal daya (Watt) tiap kanal
            untuk notifikasi otomatis (mendukung desimal 0,1 W).
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {CHANNEL_IDS.map((id) => (
            <div
              key={id}
              className="rounded-2xl border border-white/55 bg-[#F7F5EF]/75 p-4"
            >
              <div className="mb-3 flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: CHANNEL_LINE_COLORS[id] }}
                />
                <span className="text-[12px] font-semibold tracking-wide text-[#526B42] uppercase">
                  Kanal {id}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_132px]">
                <div>
                  <label
                    htmlFor={`device-name-${id}`}
                    className="block text-[12px] font-medium text-gw-text-muted"
                  >
                    Nama Perangkat
                  </label>
                  <input
                    id={`device-name-${id}`}
                    type="text"
                    maxLength={40}
                    value={nameDrafts[id]}
                    onChange={(e) =>
                      setNameDrafts((prev) => ({ ...prev, [id]: e.target.value }))
                    }
                    className="mt-1 w-full rounded-xl border border-[#35462F]/20 bg-white px-3 py-2 text-[14px] font-medium text-gw-text-card"
                  />
                </div>

                <div>
                  <label
                    htmlFor={`device-limit-${id}`}
                    className="block text-[12px] font-medium text-gw-text-muted"
                  >
                    Batas Daya
                  </label>
                  <div className="mt-1 flex items-center gap-1.5">
                    <input
                      id={`device-limit-${id}`}
                      type="number"
                      min="0.1"
                      step="0.1"
                      value={limitDrafts[id]}
                      onChange={(e) =>
                        setLimitDrafts((prev) => ({
                          ...prev,
                          [id]: e.target.value,
                        }))
                      }
                      className="tabular-nums w-full rounded-xl border border-[#35462F]/20 bg-white px-3 py-2 text-right text-[14px] font-semibold text-gw-text-card"
                    />
                    <span className="text-[12px] font-semibold text-gw-text-muted">
                      W
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="submit"
            className="min-h-[44px] rounded-full bg-[#526B42] px-6 text-[14px] font-semibold text-[#F7F5EF] transition-opacity hover:opacity-95"
          >
            Simpan Pengaturan Perangkat
          </button>

          {savedNotice && (
            <p
              role="status"
              className="rounded-xl bg-[#E3E9DA] px-3.5 py-2 text-[13px] font-medium text-[#35462F]"
            >
              Nama dan batas daya keempat perangkat berhasil disimpan.
            </p>
          )}
        </div>
      </form>
    </section>
  );
});

type DevicesTab = "automation" | "config";

export default function DevicesPage() {
  const {
    channels,
    totalPowerW,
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

  const [activeTab, setActiveTab] = useState<DevicesTab>("automation");
  const { data: rulesData, error: rulesError, setData: setRulesData } = usePolling(
    () => featuresApi.rules(),
    5000
  );
  const rules = rulesData?.rules ?? [];
  const setRules = useCallback(
    (next: Rule[]) => setRulesData({ rules: next }),
    [setRulesData]
  );

  const hasActiveTimers = rules.some(
    (r) => r.config.kind === "timer" && Boolean(r.state.due)
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!hasActiveTimers) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [hasActiveTimers]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("tab") === "config") {
      setActiveTab("config");
    } else if (params.get("tab") === "automation") {
      setActiveTab("automation");
    }
  }, []);

  const selectTab = useCallback((next: DevicesTab) => {
    setActiveTab(next);
    if (typeof window === "undefined") return;
    const url = next === "config" ? "/devices?tab=config" : "/devices";
    window.history.replaceState(null, "", url);
  }, []);

  const controlLocked = !isSimulation && connectionState !== "online";
  const allOn = activeChannelsCount === channels.length;

  const handleSaveAllChannelConfig = useCallback(
    (next: {
      channelNames: Record<ChannelId, string>;
      channelThresholds: Record<ChannelId, number>;
    }) => {
      updateSettings(next);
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
            Pantau keempat kanal secara real-time, kontrol relay, pasang timer
            atau aturan otomatis, dan kelola konfigurasi perangkat.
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
          const activeTimer = rules.find(
            (r) =>
              r.config.kind === "timer" &&
              r.config.target === ch.id &&
              Boolean(r.state.due)
          );
          const timerLeftMs = activeTimer?.state.due
            ? activeTimer.state.due - nowMs
            : null;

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

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <Link
                    href={`/devices/${ch.id}`}
                    className="inline-flex min-h-[32px] items-center text-[13px] font-semibold text-[#526B42] hover:underline"
                  >
                    Detail & latih pola →
                  </Link>
                  {timerLeftMs !== null && (
                    <button
                      type="button"
                      onClick={() => selectTab("automation")}
                      title="Lihat timer aktif"
                      className="tabular-nums inline-flex items-center gap-1 rounded-full bg-[#E3E9DA] px-2.5 py-1 text-[11px] font-semibold text-[#35462F] transition-colors hover:bg-[#D4DFC6]"
                    >
                      <ClockIcon size={12} />
                      <span>
                        {timerLeftMs > 0 ? formatCountdown(timerLeftMs) : "…"}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </section>

      {/* Segmented Tabs: Timer & Otomatisasi | Nama & Batas Daya */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div
          role="tablist"
          aria-label="Menu pengaturan dan otomatisasi perangkat"
          className="gw-pill-glass inline-flex max-w-full flex-wrap items-center gap-1.5 p-1.5"
        >
          <button
            type="button"
            role="tab"
            id="tab-automation"
            aria-selected={activeTab === "automation"}
            aria-controls="panel-automation"
            onClick={() => selectTab("automation")}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 text-[13px] font-semibold transition-all sm:text-[14px] ${
              activeTab === "automation"
                ? "bg-[#526B42] text-[#F7F5EF] shadow-xs"
                : "text-[#35462F] hover:bg-white/50"
            }`}
          >
            <ClockIcon size={16} />
            <span>Timer & Otomatisasi</span>
            {rules.length > 0 && (
              <span
                className={`tabular-nums rounded-full px-2 py-0.5 text-[11px] font-bold ${
                  activeTab === "automation"
                    ? "bg-white/20 text-[#F7F5EF]"
                    : "bg-[#E3E9DA] text-[#35462F]"
                }`}
              >
                {rules.length}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            id="tab-config"
            aria-selected={activeTab === "config"}
            aria-controls="panel-config"
            onClick={() => selectTab("config")}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 text-[13px] font-semibold transition-all sm:text-[14px] ${
              activeTab === "config"
                ? "bg-[#526B42] text-[#F7F5EF] shadow-xs"
                : "text-[#35462F] hover:bg-white/50"
            }`}
          >
            <SlidersIcon size={16} />
            <span>Nama & Batas Daya</span>
          </button>
        </div>
      </div>

      {/* Tab Panels */}
      {activeTab === "automation" ? (
        <div
          role="tabpanel"
          id="panel-automation"
          aria-labelledby="tab-automation"
        >
          <DevicesAutomationSection
            rules={rules}
            hasLoaded={rulesData !== null}
            error={rulesError}
            onRulesChange={setRules}
            channels={channels}
            channelNames={settings.channelNames}
            totalPowerW={totalPowerW}
            totalThresholdW={settings.totalThresholdW}
            isSimulation={isSimulation}
            connectionState={connectionState}
            controlLocked={controlLocked}
          />
        </div>
      ) : (
        <div role="tabpanel" id="panel-config" aria-labelledby="tab-config">
          <AllChannelConfigForm
            channelNames={settings.channelNames}
            channelThresholds={settings.channelThresholds}
            onSaveAll={handleSaveAllChannelConfig}
          />
        </div>
      )}
    </div>
  );
}
