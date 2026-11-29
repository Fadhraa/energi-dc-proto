"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useGridWatchShell } from "@/context/GridWatchContext";
import {
  ActivityWaveIcon,
  ArrowRightIcon,
  BellIcon,
  BoltIcon,
  ChartBarIcon,
  CheckCircleIcon,
  CloseIcon,
  CloudUploadIcon,
  CpuIcon,
  DatabaseIcon,
  DownloadIcon,
  LayersIcon,
  LeafLogoIcon,
  MenuIcon,
  MonitorIcon,
  PlayOutlineIcon,
  PowerSwitchIcon,
  SlidersIcon,
  ToggleOutlineIcon,
  WifiIcon,
} from "@/components/Icons";

const HERO_BARS = [
  { label: "00", h: 16, accent: false },
  { label: "", h: 22, accent: false },
  { label: "03", h: 30, accent: false },
  { label: "", h: 24, accent: false },
  { label: "06", h: 36, accent: false },
  { label: "", h: 48, accent: false },
  { label: "09", h: 58, accent: false },
  { label: "", h: 40, accent: false },
  { label: "12", h: 28, accent: false },
  { label: "", h: 46, accent: false },
  { label: "15", h: 86, accent: true },
  { label: "", h: 64, accent: false },
  { label: "18", h: 52, accent: false },
  { label: "21", h: 38, accent: false },
];

const FEATURES = [
  {
    icon: ActivityWaveIcon,
    title: "Monitoring Real-time",
    desc: "Pantau tegangan, arus, daya, dan energi setiap kanal secara langsung.",
  },
  {
    icon: ToggleOutlineIcon,
    title: "Kontrol Perangkat",
    desc: "Nyalakan atau matikan beban listrik dari mana saja melalui internet.",
  },
  {
    icon: ChartBarIcon,
    title: "Riwayat & Analisis",
    desc: "Lihat histori penggunaan harian, mingguan, dan tren konsumsi rumah.",
  },
  {
    icon: BellIcon,
    title: "Peringatan Otomatis",
    desc: "Terima notifikasi PWA saat penggunaan daya melebihi batas aman.",
  },
];

const WORKFLOW_STEPS = [
  { icon: WifiIcon, title: "Baca Data Sensor", sub: "(INA219)" },
  { icon: CloudUploadIcon, title: "Kirim ke Server", sub: "(Vercel API)" },
  {
    icon: DatabaseIcon,
    title: "Simpan ke Database",
    sub: "(Supabase PostgreSQL)",
  },
  { icon: MonitorIcon, title: "Tampilkan di Dashboard", sub: "(PWA)" },
  { icon: SlidersIcon, title: "Kontrol Perangkat", sub: "(Relay)" },
];

const BENEFITS = [
  "Pantau konsumsi energi dan estimasi biaya harian lebih terukur.",
  "Dirancang rapi untuk miniatur rumah modern dan perangkat IoT.",
  "Akses cepat dari browser desktop maupun smartphone, kapan saja.",
];

export default function LandingPage() {
  const { canInstallPwa, promptInstallPwa } = useGridWatchShell();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showInstallHint, setShowInstallHint] = useState(false);

  const handleInstallClick = async () => {
    if (canInstallPwa) {
      await promptInstallPwa();
      return;
    }
    setShowInstallHint((prev) => !prev);
  };

  return (
    <div className="min-h-[100dvh] bg-[#F7F5EF] text-[#242821]">
      {/* Sticky Top Navbar */}
      <header className="sticky top-0 z-40 border-b border-[#242821]/8 bg-[#F7F5EF]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1160px] items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <Link
            href="#beranda"
            className="flex min-h-[44px] items-center gap-2.5 text-[#242821]"
          >
            <LeafLogoIcon size={28} className="text-[#6E835E]" />
            <span className="font-serif-display text-[23px] tracking-tight">
              GridWatch
            </span>
          </Link>

          <nav
            aria-label="Navigasi landing page"
            className="hidden items-center gap-7 text-[14px] font-medium text-[#4A5245] md:flex"
          >
            <a
              href="#beranda"
              className="border-b-2 border-[#D14A34] pb-0.5 font-semibold text-[#242821]"
            >
              Beranda
            </a>
            <a
              href="#fitur"
              className="transition-colors hover:text-[#242821]"
            >
              Fitur
            </a>
            <a
              href="#cara-kerja"
              className="transition-colors hover:text-[#242821]"
            >
              Cara Kerja
            </a>
            <Link
              href="/dashboard"
              className="transition-colors hover:text-[#242821]"
            >
              Dashboard
            </Link>
            <a
              href="#tentang"
              className="transition-colors hover:text-[#242821]"
            >
              Tentang
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <Link
              href="/dashboard"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#D14A34] px-4 text-[13px] font-semibold text-[#F7F5EF] shadow-xs transition-colors hover:bg-[#BC3F2B] sm:px-5 sm:text-[14px]"
            >
              <span>Coba GridWatch</span>
              <ArrowRightIcon size={15} />
            </Link>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? "Tutup menu" : "Buka menu"}
              className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-full border border-[#242821]/12 text-[#242821] md:hidden"
            >
              {mobileMenuOpen ? <CloseIcon size={18} /> : <MenuIcon size={20} />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Menu */}
        {mobileMenuOpen && (
          <nav
            aria-label="Menu mobile"
            className="border-t border-[#242821]/8 bg-[#F7F5EF] px-4 py-3 md:hidden"
          >
            <div className="flex flex-col gap-1 text-[15px] font-medium text-[#242821]">
              <a
                href="#beranda"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-xl px-3 py-2.5 hover:bg-[#EAE7DC]"
              >
                Beranda
              </a>
              <a
                href="#fitur"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-xl px-3 py-2.5 hover:bg-[#EAE7DC]"
              >
                Fitur
              </a>
              <a
                href="#cara-kerja"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-xl px-3 py-2.5 hover:bg-[#EAE7DC]"
              >
                Cara Kerja
              </a>
              <Link
                href="/dashboard"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-xl px-3 py-2.5 font-semibold text-[#526B42] hover:bg-[#EAE7DC]"
              >
                Dashboard
              </Link>
              <a
                href="#tentang"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-xl px-3 py-2.5 hover:bg-[#EAE7DC]"
              >
                Tentang
              </a>
            </div>
          </nav>
        )}
      </header>

      <main className="mx-auto max-w-[1160px] space-y-16 px-4 pt-5 pb-16 sm:space-y-20 sm:px-6 sm:pt-7">
        {/* 1. HERO SECTION */}
        <section
          id="beranda"
          aria-label="Pengenalan GridWatch"
          className="grid grid-cols-1 overflow-hidden rounded-[28px] bg-[#7A8C6C] shadow-[0_20px_50px_rgba(36,40,33,0.1)] lg:grid-cols-12"
        >
          {/* Left Sage Editorial Column */}
          <div className="relative flex flex-col justify-between p-7 sm:p-10 lg:col-span-6 lg:p-12">
            {/* Subtle botanical line motif */}
            <svg
              aria-hidden="true"
              viewBox="0 0 120 120"
              fill="none"
              className="pointer-events-none absolute top-4 right-4 h-28 w-28 text-[#F7F5EF]/15"
            >
              <path
                d="M20 100C30 60 64 26 105 18C98 58 66 90 20 100Z"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <path
                d="M24 96L86 34"
                stroke="currentColor"
                strokeWidth="1.2"
              />
            </svg>

            <div>
              <p className="text-[11px] font-semibold tracking-[0.18em] text-[#E5ECE0] uppercase">
                SMART HOME ENERGY MONITORING
              </p>
              <h1 className="font-serif-display mt-3 text-[36px] leading-[1.08] text-[#F7F5EF] sm:text-[48px]">
                Pantau &amp; Kelola
                <br />
                Energi Rumah
                <br />
                Secara <em className="italic">Cerdas.</em>
              </h1>
              <p className="mt-4 max-w-md text-[15px] leading-relaxed text-[#EFF3EA]">
                GridWatch membantu memantau konsumsi listrik, mengontrol
                perangkat, dan menjaga efisiensi energi rumah modern Anda kapan
                saja, di mana saja.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link
                  href="/dashboard"
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-full bg-[#D14A34] px-6 text-[14px] font-semibold text-[#F7F5EF] shadow-sm transition-colors hover:bg-[#BC3F2B]"
                >
                  <span>Mulai Sekarang</span>
                  <ArrowRightIcon size={16} />
                </Link>
                <a
                  href="#preview-dashboard"
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-full border border-[#F7F5EF]/55 px-6 text-[14px] font-semibold text-[#F7F5EF] transition-colors hover:bg-white/12"
                >
                  <PlayOutlineIcon size={15} />
                  <span>Lihat Demo</span>
                </a>
              </div>
            </div>

            <div className="mt-9 grid grid-cols-3 gap-3 border-t border-white/20 pt-5 text-[#F7F5EF]">
              <div className="flex items-center gap-2">
                <BoltIcon size={18} className="shrink-0 text-[#E5ECE0]" />
                <span className="text-[12px] leading-tight font-medium">
                  4 Kanal
                  <br />
                  Monitoring
                </span>
              </div>
              <div className="flex items-center gap-2">
                <WifiIcon size={18} className="shrink-0 text-[#E5ECE0]" />
                <span className="text-[12px] leading-tight font-medium">
                  Akses
                  <br />
                  Dari Mana Saja
                </span>
              </div>
              <div className="flex items-center gap-2">
                <ChartBarIcon size={18} className="shrink-0 text-[#E5ECE0]" />
                <span className="text-[12px] leading-tight font-medium">
                  Riwayat
                  <br />
                  Penggunaan
                </span>
              </div>
            </div>
          </div>

          {/* Right Interior Photo + Floating Usage Card */}
          <div className="relative flex min-h-[320px] items-center justify-center p-6 sm:min-h-[380px] sm:p-10 lg:col-span-6">
            <img
              src="/images/bg-interior.jpg"
              alt="Interior ruang tamu rumah modern dengan pencahayaan hangat"
              width={1600}
              height={900}
              fetchPriority="high"
              className="absolute inset-0 h-full w-full object-cover object-right"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-r from-[#7A8C6C]/35 via-transparent to-transparent"
            />

            {/* Floating Solid Cream Metric Preview Card */}
            <div className="relative z-10 w-full max-w-[340px] rounded-[22px] border border-white/80 bg-[#F7F5EF]/95 p-5 shadow-[0_20px_48px_rgba(31,41,26,0.22)] sm:p-6">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[14px] font-semibold text-[#242821]">
                  Penggunaan Hari Ini
                </p>
                <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#526B42]">
                  <span className="h-2 w-2 rounded-full bg-[#526B42]" />
                  Online
                </span>
              </div>

              <div className="mt-2.5 flex items-baseline gap-2.5">
                <p className="tabular-nums text-[28px] font-bold tracking-tight text-[#242821]">
                  2,48 kWh
                </p>
                <span className="rounded-full bg-[#E3E9DA] px-2.5 py-0.5 text-[12px] font-semibold text-[#35462F]">
                  ↓ -12%
                </span>
              </div>
              <p className="mt-0.5 text-[12px] text-[#5E655A]">
                Lebih hemat dari kemarin (contoh tampilan)
              </p>

              <div
                className="mt-5 flex h-[86px] items-end justify-between gap-1.5"
                aria-hidden="true"
              >
                {HERO_BARS.map((bar, idx) => (
                  <div
                    key={idx}
                    className="flex flex-1 flex-col items-center justify-end gap-1.5"
                  >
                    <div
                      className={`w-full max-w-[12px] rounded-t-sm ${
                        bar.accent ? "bg-[#7A8C6C]" : "bg-[#B7C3AA]"
                      }`}
                      style={{ height: `${Math.round((bar.h / 100) * 68)}px` }}
                    />
                    <span className="h-3 text-[9px] font-medium text-[#5E655A]">
                      {bar.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 2. FITUR UTAMA */}
        <section
          id="fitur"
          aria-label="Fitur Utama"
          className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12"
        >
          <div className="lg:col-span-4 lg:border-r lg:border-[#242821]/10 lg:pr-8">
            <p className="text-[11px] font-semibold tracking-[0.16em] text-[#5E655A] uppercase">
              FITUR UTAMA
            </p>
            <h2 className="font-serif-display mt-2 text-[30px] leading-[1.15] text-[#242821] sm:text-[34px]">
              Solusi Lengkap Monitoring Energi{" "}
              <em className="italic text-[#526B42]">Rumah Modern.</em>
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:col-span-8 lg:grid-cols-4">
            {FEATURES.map((feat) => {
              const Icon = feat.icon;
              return (
                <article key={feat.title} className="space-y-2.5">
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EAE8DE] text-[#526B42]">
                    <Icon size={21} />
                  </span>
                  <h3 className="text-[15px] font-semibold text-[#242821]">
                    {feat.title}
                  </h3>
                  <p className="text-[13px] leading-relaxed text-[#5E655A]">
                    {feat.desc}
                  </p>
                </article>
              );
            })}
          </div>
        </section>

        {/* 3. SISTEM GRIDWATCH — HARDWARE BOX */}
        <section
          aria-label="Sistem Hardware GridWatch"
          className="grid grid-cols-1 overflow-hidden rounded-[28px] bg-[#EFECE3] lg:grid-cols-12"
        >
          <div className="relative min-h-[240px] sm:min-h-[280px] lg:col-span-5">
            <img
              src="/images/hardware-box.jpg"
              alt="Perangkat hub pintar GridWatch berbasis ESP32 di atas meja kayu"
              width={1024}
              height={640}
              loading="lazy"
              className="h-full w-full object-cover object-center"
            />
          </div>

          <div className="flex flex-col justify-center p-7 sm:p-10 lg:col-span-7">
            <p className="text-[11px] font-semibold tracking-[0.16em] text-[#5E655A] uppercase">
              SISTEM GRIDWATCH
            </p>
            <h2 className="font-serif-display mt-2 text-[30px] leading-tight text-[#242821] sm:text-[36px]">
              Satu Perangkat, Empat Kanal.
            </h2>
            <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-[#5E655A]">
              GridWatch menggunakan 1 unit ESP32 dengan 4 sensor INA219 untuk
              memantau konsumsi daya di empat beban perangkat sekaligus, lengkap
              dengan kontrol relay dan tampilan layar TFT.
            </p>

            <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="flex items-center gap-2 rounded-xl border border-[#242821]/8 bg-[#F7F5EF] px-3.5 py-2.5 text-[13px] font-semibold text-[#242821]">
                <CpuIcon size={17} className="shrink-0 text-[#526B42]" />
                <span>ESP32</span>
              </div>
              <div className="flex items-center gap-2 rounded-xl border border-[#242821]/8 bg-[#F7F5EF] px-3.5 py-2.5 text-[13px] font-semibold text-[#242821]">
                <LayersIcon size={17} className="shrink-0 text-[#526B42]" />
                <span>4× INA219</span>
              </div>
              <div className="flex items-center gap-2 rounded-xl border border-[#242821]/8 bg-[#F7F5EF] px-3.5 py-2.5 text-[13px] font-semibold text-[#242821]">
                <PowerSwitchIcon size={17} className="shrink-0 text-[#526B42]" />
                <span>4× Relay</span>
              </div>
              <div className="flex items-center gap-2 rounded-xl border border-[#242821]/8 bg-[#F7F5EF] px-3.5 py-2.5 text-[13px] font-semibold text-[#242821]">
                <MonitorIcon size={17} className="shrink-0 text-[#526B42]" />
                <span>TFT Display</span>
              </div>
            </div>
          </div>
        </section>

        {/* 4. DASHBOARD PREVIEW (LAPTOP + SMARTPHONE MOCKUP) */}
        <section
          id="preview-dashboard"
          aria-label="Pratinjau Dashboard Desktop dan Mobile"
          className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12"
        >
          <div className="lg:col-span-4">
            <p className="text-[11px] font-semibold tracking-[0.16em] text-[#5E655A] uppercase">
              DASHBOARD
            </p>
            <h2 className="font-serif-display mt-2 text-[30px] leading-[1.15] text-[#242821] sm:text-[36px]">
              Pantau Semua dalam Satu Tampilan.
            </h2>
            <p className="mt-3 text-[15px] leading-relaxed text-[#5E655A]">
              Akses dashboard GridWatch melalui browser desktop atau pasang
              sebagai aplikasi di smartphone (PWA) untuk pemantauan dan kontrol
              yang lebih praktis.
            </p>
            <div className="mt-6">
              <Link
                href="/dashboard"
                className="inline-flex min-h-[46px] items-center gap-2 rounded-full bg-[#D14A34] px-6 text-[14px] font-semibold text-[#F7F5EF] shadow-xs transition-colors hover:bg-[#BC3F2B]"
              >
                <span>Lihat Dashboard</span>
                <ArrowRightIcon size={16} />
              </Link>
            </div>
          </div>

          {/* Crafted Crisp Laptop + Phone UI Preview */}
          <div className="lg:col-span-8">
            <div className="relative overflow-hidden rounded-[28px] bg-[#E7E5DA] px-5 pt-7 pb-6 sm:px-8 sm:pt-9 sm:pb-8">
              <div className="relative mx-auto flex max-w-[640px] items-end justify-center">
                {/* Laptop Frame */}
                <div className="w-full max-w-[500px] sm:mr-14">
                  <div className="overflow-hidden rounded-t-[16px] border-[6px] border-[#262A24] bg-[#F7F5EF] shadow-lg">
                    <div className="grid grid-cols-12">
                      {/* Mini Sidebar */}
                      <div className="col-span-3 hidden bg-[#6F8262] p-3 text-[#F7F5EF] sm:block">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                          <LeafLogoIcon size={13} className="text-[#F7F5EF]" />
                          <span className="font-serif-display">GridWatch</span>
                        </div>
                        <div className="mt-3 space-y-1 text-[9px]">
                          <div className="rounded-md bg-[#F7F5EF] px-2 py-1 font-semibold text-[#35462F]">
                            Dashboard
                          </div>
                          <div className="px-2 py-1 text-[#F7F5EF]/80">
                            Perangkat
                          </div>
                          <div className="px-2 py-1 text-[#F7F5EF]/80">
                            Riwayat
                          </div>
                          <div className="px-2 py-1 text-[#F7F5EF]/80">
                            Pengaturan
                          </div>
                        </div>
                      </div>

                      {/* Mini Dashboard Content */}
                      <div className="col-span-12 p-3.5 sm:col-span-9 sm:p-4">
                        <p className="font-serif-display text-[14px] text-[#242821]">
                          Halo, <em className="italic">Rumah Modern</em>
                        </p>
                        <div className="mt-2.5 grid grid-cols-3 gap-2">
                          <div className="rounded-xl border border-[#242821]/8 bg-white p-2">
                            <p className="text-[8px] text-[#5E655A]">
                              Total Daya
                            </p>
                            <p className="tabular-nums text-[12px] font-bold text-[#242821]">
                              542 W
                            </p>
                          </div>
                          <div className="rounded-xl border border-[#242821]/8 bg-white p-2">
                            <p className="text-[8px] text-[#5E655A]">
                              Energi Hari Ini
                            </p>
                            <p className="tabular-nums text-[12px] font-bold text-[#242821]">
                              2,48 kWh
                            </p>
                          </div>
                          <div className="rounded-xl border border-[#242821]/8 bg-white p-2">
                            <p className="text-[8px] text-[#5E655A]">
                              Kanal Aktif
                            </p>
                            <p className="tabular-nums text-[12px] font-bold text-[#242821]">
                              3 / 4
                            </p>
                          </div>
                        </div>

                        {/* Mini Smooth SVG Chart */}
                        <div className="mt-2.5 rounded-xl border border-[#242821]/8 bg-white p-2.5">
                          <p className="text-[9px] font-semibold text-[#242821]">
                            Penggunaan Daya (W)
                          </p>
                          <svg
                            viewBox="0 0 240 72"
                            className="mt-1.5 h-[62px] w-full"
                            aria-hidden="true"
                          >
                            <defs>
                              <linearGradient
                                id="landingMiniFill"
                                x1="0"
                                y1="0"
                                x2="0"
                                y2="1"
                              >
                                <stop
                                  offset="0%"
                                  stopColor="#7A8C6C"
                                  stopOpacity="0.35"
                                />
                                <stop
                                  offset="100%"
                                  stopColor="#7A8C6C"
                                  stopOpacity="0.02"
                                />
                              </linearGradient>
                            </defs>
                            <path
                              d="M0 54 Q30 46 55 48 T115 36 T175 20 T240 28 L240 72 L0 72 Z"
                              fill="url(#landingMiniFill)"
                            />
                            <path
                              d="M0 54 Q30 46 55 48 T115 36 T175 20 T240 28"
                              fill="none"
                              stroke="#526B42"
                              strokeWidth="2.2"
                            />
                            <circle
                              cx="175"
                              cy="20"
                              r="3.2"
                              fill="#F7F5EF"
                              stroke="#526B42"
                              strokeWidth="2"
                            />
                          </svg>
                        </div>
                      </div>
                    </div>
                  </div>
                  {/* Laptop Base Lip */}
                  <div className="mx-[-4%] h-2.5 rounded-b-full bg-gradient-to-b from-[#D2D4CE] to-[#B7BAB2]" />
                </div>

                {/* Overlapping Smartphone Frame */}
                <div className="hidden w-[158px] shrink-0 overflow-hidden rounded-[24px] border-[5px] border-[#262A24] bg-[#F7F5EF] p-3 shadow-xl sm:absolute sm:right-0 sm:bottom-0 sm:block">
                  <div className="mb-2 flex items-center justify-center gap-1 text-[10px] font-semibold text-[#242821]">
                    <LeafLogoIcon size={12} className="text-[#526B42]" />
                    <span className="font-serif-display">GridWatch</span>
                  </div>
                  <div className="space-y-1.5">
                    {[
                      { ch: "Kanal 1", w: "120 W", on: true },
                      { ch: "Kanal 2", w: "86 W", on: true },
                      { ch: "Kanal 3", w: "336 W", on: true },
                      { ch: "Kanal 4", w: "0 W", on: false },
                    ].map((row) => (
                      <div
                        key={row.ch}
                        className="flex items-center justify-between rounded-xl border border-[#242821]/8 bg-white px-2 py-1.5"
                      >
                        <div>
                          <p className="text-[8px] text-[#5E655A]">{row.ch}</p>
                          <p className="tabular-nums text-[10px] font-bold text-[#242821]">
                            {row.w}
                          </p>
                        </div>
                        <span
                          className={`inline-flex h-4 w-7 items-center rounded-full p-0.5 ${
                            row.on ? "justify-end bg-[#5E7A4B]" : "bg-[#D6D2C8]"
                          }`}
                        >
                          <span className="h-3 w-3 rounded-full bg-white" />
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 5. CARA KERJA */}
        <section
          id="cara-kerja"
          aria-label="Cara Kerja GridWatch"
          className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12"
        >
          <div className="lg:col-span-4">
            <p className="text-[11px] font-semibold tracking-[0.16em] text-[#5E655A] uppercase">
              CARA KERJA
            </p>
            <h2 className="font-serif-display mt-2 text-[30px] leading-[1.15] text-[#242821] sm:text-[34px]">
              Proses yang Sederhana, Hasil yang Maksimal.
            </h2>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:col-span-8 lg:grid-cols-5">
            {WORKFLOW_STEPS.map((step, index) => {
              const Icon = step.icon;
              return (
                <div
                  key={step.title}
                  className="relative flex flex-col items-center rounded-2xl border border-[#242821]/8 bg-[#EFECE3]/75 px-3 py-4 text-center"
                >
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#F7F5EF] text-[#526B42] shadow-2xs">
                    <Icon size={19} />
                  </span>
                  <p className="mt-2.5 text-[12px] font-semibold leading-snug text-[#242821]">
                    {step.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#5E655A]">
                    {step.sub}
                  </p>
                  {index < WORKFLOW_STEPS.length - 1 && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 -right-2.5 z-10 hidden -translate-y-1/2 text-[#526B42] lg:inline-flex"
                    >
                      <ArrowRightIcon size={14} />
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* 6. MANFAAT GRIDWATCH / TENTANG */}
        <section
          id="tentang"
          aria-label="Manfaat GridWatch"
          className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12"
        >
          <div className="overflow-hidden rounded-[24px] lg:col-span-6">
            <img
              src="/images/bg-interior.jpg"
              alt="Suasana ruang keluarga rumah modern dengan pencahayaan hangat"
              width={1600}
              height={900}
              loading="lazy"
              className="aspect-[16/10] w-full object-cover object-[80%_center]"
            />
          </div>

          <div className="lg:col-span-6 lg:pl-4">
            <p className="text-[11px] font-semibold tracking-[0.16em] text-[#5E655A] uppercase">
              MANFAAT GRIDWATCH
            </p>
            <h2 className="font-serif-display mt-2 text-[30px] leading-[1.15] text-[#242821] sm:text-[36px]">
              Rumah Lebih Efisien, Nyaman, dan{" "}
              <em className="italic text-[#526B42]">Terkontrol.</em>
            </h2>

            <ul className="mt-5 space-y-3">
              {BENEFITS.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-3 text-[15px] text-[#35462F]"
                >
                  <CheckCircleIcon
                    size={19}
                    className="mt-0.5 shrink-0 text-[#526B42]"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 7. PWA INSTALL BANNER */}
        <section
          aria-label="Pasang Aplikasi PWA GridWatch"
          className="rounded-[24px] bg-[#7A8C6C] px-6 py-6 text-[#F7F5EF] sm:px-8 sm:py-7"
        >
          <div className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-center">
            <div className="flex items-center gap-4">
              <span className="inline-flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl bg-[#F7F5EF] text-[#526B42] shadow-xs">
                <LeafLogoIcon size={28} className="text-[#526B42]" />
              </span>
              <div>
                <h2 className="font-serif-display text-[22px] leading-snug sm:text-[26px]">
                  Pasang GridWatch di Smartphone Anda.
                </h2>
                <p className="mt-0.5 text-[14px] text-[#EFF3EA]">
                  Gunakan GridWatch sebagai aplikasi (PWA) tanpa perlu install
                  dari Play Store.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleInstallClick()}
              className="inline-flex min-h-[46px] shrink-0 items-center gap-2 rounded-full bg-[#F7F5EF] px-6 text-[14px] font-semibold text-[#242821] shadow-xs transition-colors hover:bg-white"
            >
              <DownloadIcon size={17} className="text-[#526B42]" />
              <span>Pasang Sekarang</span>
            </button>
          </div>

          {showInstallHint && (
            <p
              role="status"
              className="mt-4 rounded-xl bg-black/15 px-4 py-2.5 text-[13px] text-[#F7F5EF]"
            >
              Untuk memasang manual: di Chrome/Edge klik ikon{" "}
              <strong>Install app</strong> pada address bar atau menu browser,
              dan di Safari iOS pilih <strong>Share → Add to Home Screen</strong>.
            </p>
          )}
        </section>
      </main>

      {/* 8. EDITORIAL FOOTER */}
      <footer className="border-t border-[#242821]/10 bg-[#F7F5EF]">
        <div className="mx-auto flex max-w-[1160px] flex-col items-start justify-between gap-4 px-4 py-8 sm:flex-row sm:items-center sm:px-6">
          <div className="flex flex-wrap items-center gap-4">
            <Link
              href="#beranda"
              className="flex items-center gap-2 text-[#242821]"
            >
              <LeafLogoIcon size={24} className="text-[#6E835E]" />
              <span className="font-serif-display text-[21px]">GridWatch</span>
            </Link>
            <span className="hidden h-5 w-px bg-[#242821]/15 sm:inline-block" />
            <p className="text-[12px] leading-snug text-[#5E655A]">
              Smart Energy Monitoring
              <br className="hidden sm:inline" /> for Modern Home
            </p>
          </div>

          <nav
            aria-label="Navigasi footer"
            className="flex flex-wrap items-center gap-5 text-[13px] font-medium text-[#5E655A]"
          >
            <a href="#beranda" className="hover:text-[#242821]">
              Beranda
            </a>
            <a href="#fitur" className="hover:text-[#242821]">
              Fitur
            </a>
            <a href="#cara-kerja" className="hover:text-[#242821]">
              Cara Kerja
            </a>
            <Link href="/dashboard" className="font-semibold text-[#526B42] hover:underline">
              Dashboard
            </Link>
            <a href="#tentang" className="hover:text-[#242821]">
              Tentang
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
