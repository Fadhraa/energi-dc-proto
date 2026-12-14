"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useGridWatch } from "@/context/GridWatchContext";
import type { GridWatchSettings } from "@/types/gridwatch";
import { PLN_TARIFF_PRESETS } from "@/lib/simulation";
import { formatWatts } from "@/lib/format";
import { BellIcon, DownloadIcon } from "@/components/Icons";
import { ToggleSwitch } from "@/components/ToggleSwitch";

export default function SettingsPage() {
  const {
    settings,
    updateSettings,
    resetSettings,
    connectionState,
    refreshNow,
    notificationPermission,
    enableNotifications,
    canInstallPwa,
    isPwaInstalled,
    promptInstallPwa,
  } = useGridWatch();

  const [form, setForm] = useState<GridWatchSettings>(settings);
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    () =>
      PLN_TARIFF_PRESETS.find(
        (p) => Math.abs(p.ratePerKwh - settings.tariffPerKwh) < 0.01
      )?.id ?? "r1-1300"
  );
  const [savedBanner, setSavedBanner] = useState(false);

  useEffect(() => {
    const matchedPreset = PLN_TARIFF_PRESETS.find(
      (p) => Math.abs(p.ratePerKwh - settings.tariffPerKwh) < 0.01
    );
    const activePreset =
      matchedPreset ??
      PLN_TARIFF_PRESETS.find((p) => p.id === "r1-1300") ??
      PLN_TARIFF_PRESETS[0];

    setForm({
      ...settings,
      tariffPerKwh: activePreset.ratePerKwh,
    });
    setSelectedPresetId((prevId) => {
      const currentPreset = PLN_TARIFF_PRESETS.find((p) => p.id === prevId);
      if (
        currentPreset &&
        Math.abs(currentPreset.ratePerKwh - activePreset.ratePerKwh) < 0.01
      ) {
        return prevId;
      }
      return activePreset.id;
    });
  }, [settings]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings(form);
    setSavedBanner(true);
    setTimeout(() => setSavedBanner(false), 3000);
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <div>
        <p className="text-[11px] font-semibold tracking-[0.16em] text-gw-text-header-muted uppercase">
          PENGATURAN
        </p>
        <h1 className="font-serif-display mt-0.5 text-[28px] leading-tight text-gw-text-header sm:text-[36px]">
          Batas Daya, Notifikasi & PWA
        </h1>
        <p className="mt-1 text-[14px] text-gw-text-header-muted">
          Sesuaikan batas total daya, jeda notifikasi, tarif estimasi, dan
          sumber data backend.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5">
        {/* Power Threshold & Notification Settings */}
        <section className="gw-glass-readable p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-serif-display text-[22px] text-[#242821]">
                Batas Daya & Notifikasi
              </h2>
              <p className="text-[13px] text-[#5E655A]">
                Atur batas total daya rumah (mendukung desimal 0,1 W). Untuk
                mengatur nama & batas tiap kanal, buka{" "}
                <Link
                  href="/devices?tab=config"
                  className="font-semibold text-[#526B42] hover:underline"
                >
                  halaman Perangkat →
                </Link>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-medium text-[#242821]">
                Notifikasi Otomatis
              </span>
              <ToggleSwitch
                checked={form.notificationsEnabled}
                label="Aktifkan notifikasi otomatis saat batas daya terlampaui"
                onChange={() =>
                  setForm((prev) => ({
                    ...prev,
                    notificationsEnabled: !prev.notificationsEnabled,
                  }))
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="total-threshold"
                className="block text-[13px] font-semibold text-[#35462F]"
              >
                Batas Total Daya (W)
              </label>
              <input
                id="total-threshold"
                type="number"
                min="0.1"
                step="0.1"
                value={form.totalThresholdW}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    totalThresholdW: Math.max(0.1, Number(e.target.value) || 0),
                  }))
                }
                className="mt-1.5 w-full rounded-xl border border-[#35462F]/20 bg-[#F7F5EF] px-3.5 py-2.5 text-[14px] text-[#242821]"
              />
              <p className="mt-1 text-[12px] text-[#5E655A]">
                Contoh: 600 W untuk demo rumah, atau 15 W untuk miniatur 12V DC.
              </p>
            </div>

            <div>
              <label
                htmlFor="cooldown-sec"
                className="block text-[13px] font-semibold text-[#35462F]"
              >
                Jeda Anti-Spam Notifikasi (detik)
              </label>
              <input
                id="cooldown-sec"
                type="number"
                min="5"
                max="3600"
                step="5"
                value={form.cooldownSeconds}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    cooldownSeconds: Math.max(5, Number(e.target.value) || 30),
                  }))
                }
                className="mt-1.5 w-full rounded-xl border border-[#35462F]/20 bg-[#F7F5EF] px-3.5 py-2.5 text-[14px] text-[#242821]"
              />
              <p className="mt-1 text-[12px] text-[#5E655A]">
                Mencegah notifikasi berulang terus-menerus saat daya berfluktuasi.
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5 rounded-2xl bg-[#F7F5EF]/80 p-3.5">
            <BellIcon size={18} className="text-[#526B42]" />
            <span className="flex-1 text-[13px] text-[#242821]">
              Status izin browser:{" "}
              <strong>
                {notificationPermission === "granted"
                  ? "Diizinkan"
                  : notificationPermission === "denied"
                    ? "Diblokir (ubah di izin situs browser)"
                    : notificationPermission === "unsupported"
                      ? "Tidak didukung"
                      : "Belum diminta"}
              </strong>
            </span>
            {notificationPermission !== "granted" &&
              notificationPermission !== "unsupported" && (
                <button
                  type="button"
                  onClick={() => void enableNotifications()}
                  className="min-h-[38px] rounded-full bg-[#526B42] px-4 text-[13px] font-semibold text-[#F7F5EF]"
                >
                  Aktifkan Notifikasi
                </button>
              )}
          </div>
        </section>

        {/* Data Source & Tariff */}
        <section className="gw-glass-readable p-5 sm:p-6">
          <h2 className="font-serif-display text-[22px] text-[#242821]">
            Sumber Data Backend & Tarif Estimasi
          </h2>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="data-source"
                className="block text-[13px] font-semibold text-[#35462F]"
              >
                Mode Sumber Data
              </label>
              <select
                id="data-source"
                value={form.dataSource}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    dataSource: e.target.value as GridWatchSettings["dataSource"],
                  }))
                }
                className="mt-1.5 w-full rounded-xl border border-[#35462F]/20 bg-[#F7F5EF] px-3.5 py-2.5 text-[14px] text-[#242821]"
              >
                <option value="auto">
                  Otomatis (Live API jika tersedia, fallback Simulasi)
                </option>
                <option value="simulation">Selalu Mode Simulasi (Demo)</option>
                <option value="live">Selalu Live API Backend</option>
              </select>
              <p className="mt-1 text-[12px] text-[#5E655A]">
                Status saat ini: <strong>{connectionState}</strong>
              </p>
            </div>

            <div>
              <p className="block text-[13px] font-semibold text-[#35462F]">
                Koneksi Proxy Backend
              </p>
              <div className="mt-1.5 rounded-xl border border-[#35462F]/15 bg-[#F7F5EF]/80 px-3.5 py-2.5 text-[13px] text-[#242821]">
                Proxy API Server-Side Aktif (
                <code className="font-mono text-[12px]">/api/backend/*</code>)
              </div>
              <p className="mt-1 text-[12px] text-[#5E655A]">
                Target backend dikunci di server menggunakan cookie sesi{" "}
                <code>HttpOnly</code> demi keamanan.
              </p>
            </div>

            <div>
              <label
                htmlFor="pln-tariff-preset"
                className="block text-[13px] font-semibold text-[#35462F]"
              >
                Golongan Tarif PLN (Permen ESDM 7/2024)
              </label>
              <select
                id="pln-tariff-preset"
                value={selectedPresetId}
                onChange={(e) => {
                  const chosen = PLN_TARIFF_PRESETS.find(
                    (p) => p.id === e.target.value
                  );
                  if (chosen) {
                    setSelectedPresetId(chosen.id);
                    setForm((prev) => ({
                      ...prev,
                      tariffPerKwh: chosen.ratePerKwh,
                    }));
                  }
                }}
                className="mt-1.5 w-full rounded-xl border border-[#35462F]/20 bg-[#F7F5EF] px-3.5 py-2.5 text-[14px] text-[#242821]"
              >
                {PLN_TARIFF_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[12px] text-[#5E655A]">
                Mengacu pada tarif resmi PLN rumah tangga Tegangan Rendah (R-1/R-2/R-3).
              </p>
            </div>

            <div>
              <p className="block text-[13px] font-semibold text-[#35462F]">
                Tarif Listrik (Rp per kWh)
              </p>
              <div
                aria-label="Tarif listrik resmi PLN per kWh"
                className="mt-1.5 flex items-center justify-between rounded-xl border border-[#35462F]/15 bg-[#F7F5EF]/80 px-3.5 py-2.5 text-[14px] text-[#242821]"
              >
                <span className="font-semibold">
                  Rp{" "}
                  {form.tariffPerKwh.toLocaleString("id-ID", {
                    minimumFractionDigits: form.tariffPerKwh % 1 === 0 ? 0 : 2,
                    maximumFractionDigits: 2,
                  })}
                  /kWh
                </span>
                <span className="rounded-full bg-[#E3E9DA] px-2.5 py-0.5 text-[11px] font-semibold text-[#35462F]">
                  Standar PLN
                </span>
              </div>
              <p className="mt-1 text-[12px] text-[#5E655A]">
                Otomatis mengikuti golongan PLN yang dipilih. Estimasi biaya = Energi Hari Ini (kWh) × Tarif (belum termasuk PPJ daerah).
              </p>
            </div>
          </div>
        </section>

        {/* Dedicated Save / Action Bubble for All Settings */}
        <section
          aria-label="Simpan seluruh pengaturan"
          className="gw-glass-readable p-4 sm:px-6 sm:py-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[13px] text-[#5E655A]">
              Simpan semua perubahan batas daya, label kanal, sumber data, dan
              tarif estimasi sekaligus.
            </p>
            <div className="flex flex-wrap items-center gap-2.5 sm:shrink-0">
              <button
                type="submit"
                className="min-h-[44px] rounded-full bg-[#526B42] px-6 text-[14px] font-semibold text-[#F7F5EF] transition-opacity hover:opacity-95"
              >
                Simpan Semua Pengaturan
              </button>
              <button
                type="button"
                onClick={() => void refreshNow()}
                className="min-h-[44px] rounded-full border border-[#35462F]/25 bg-[#F7F5EF] px-4 text-[13px] font-semibold text-[#242821]"
              >
                Segarkan Data
              </button>
              <button
                type="button"
                onClick={resetSettings}
                className="min-h-[44px] rounded-full px-4 text-[13px] font-semibold text-[#8E2618] hover:bg-[#F9E3DE]"
              >
                Reset Default
              </button>
            </div>
          </div>

          {savedBanner && (
            <p
              role="status"
              className="mt-3 rounded-xl bg-[#E3E9DA] px-3.5 py-2 text-[13px] font-medium text-[#35462F]"
            >
              Seluruh pengaturan berhasil disimpan. Batas total aktif:{" "}
              {formatWatts(form.totalThresholdW)}.
            </p>
          )}
        </section>
      </form>

      {/* PWA Installation Card */}
      <section className="gw-glass-readable flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center sm:p-6">
        <div>
          <h2 className="font-serif-display text-[22px] text-[#242821]">
            Aplikasi Web Progresif (PWA)
          </h2>
          <p className="mt-1 text-[13px] text-[#5E655A]">
            {isPwaInstalled
              ? "GridWatch sudah berjalan dalam mode aplikasi terpasang (standalone)."
              : canInstallPwa
                ? "Browser Anda mendukung instalasi langsung. Klik tombol di kanan untuk memasang ke layar utama."
                : "Buka menu browser Anda lalu pilih 'Install app' atau 'Add to Home Screen' untuk memasang GridWatch."}
          </p>
        </div>

        {canInstallPwa && (
          <button
            type="button"
            onClick={() => void promptInstallPwa()}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2 self-start rounded-full bg-[#526B42] px-5 text-[14px] font-semibold text-[#F7F5EF] sm:self-auto"
          >
            <DownloadIcon size={17} />
            <span>Install GridWatch</span>
          </button>
        )}
      </section>
    </div>
  );
}
