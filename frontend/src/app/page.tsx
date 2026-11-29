"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useGridWatchShell } from "@/context/GridWatchContext";
import { Reveal } from "@/components/Reveal";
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

function BotanicalFlowerWatermark({ className = "" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 240 240"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
    >
      {/* Graceful Arched Stem */}
      <path
        d="M226 16C166 46 116 94 74 162"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      {/* Paired Botanical Leaves */}
      <path
        d="M186 40C166 31 147 36 137 51C156 59 175 55 186 40Z"
        stroke="currentColor"
        strokeWidth="1.25"
      />
      <path
        d="M156 64C136 55 117 60 107 75C126 83 145 79 156 64Z"
        stroke="currentColor"
        strokeWidth="1.25"
      />
      <path
        d="M192 47C200 66 196 86 180 96C171 78 175 58 192 47Z"
        stroke="currentColor"
        strokeWidth="1.25"
      />
      <path
        d="M134 102C142 121 138 141 122 151C113 133 117 113 134 102Z"
        stroke="currentColor"
        strokeWidth="1.25"
      />
      {/* Primary Delicate 5-Petal Blossom at Tip */}
      <g transform="translate(70 166)" stroke="currentColor" strokeWidth="1.25">
        <path d="M0 -4C-6 -14 -4 -26 0 -30C4 -26 6 -14 0 -4Z" />
        <path d="M4 -2C14 -8 26 -5 30 0C25 5 14 6 4 -2Z" />
        <path d="M3 4C11 13 10 25 5 29C0 25 -2 13 3 4Z" />
        <path d="M-3 4C-12 12 -23 11 -27 6C-23 0 -12 -1 -3 4Z" />
        <path d="M-4 -2C-15 -7 -22 -17 -19 -23C-12 -22 -5 -13 -4 -2Z" />
        <circle cx="0" cy="0" r="4" />
      </g>
      {/* Secondary Small Blossom on Upper Branch */}
      <path
        d="M158 63C172 68 186 78 194 94"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <g
        transform="translate(198 102) scale(0.65)"
        stroke="currentColor"
        strokeWidth="1.4"
      >
        <path d="M0 -4C-6 -14 -4 -26 0 -30C4 -26 6 -14 0 -4Z" />
        <path d="M4 -2C14 -8 26 -5 30 0C25 5 14 6 4 -2Z" />
        <path d="M3 4C11 13 10 25 5 29C0 25 -2 13 3 4Z" />
        <path d="M-3 4C-12 12 -23 11 -27 6C-23 0 -12 -1 -3 4Z" />
        <path d="M-4 -2C-15 -7 -22 -17 -19 -23C-12 -22 -5 -13 -4 -2Z" />
        <circle cx="0" cy="0" r="4" />
      </g>
      {/* Tiny Floral Bud */}
      <path
        d="M112 114C102 104 94 100 84 100C86 110 96 118 112 114Z"
        stroke="currentColor"
        strokeWidth="1.2"
      />
    </svg>
  );
}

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
    <div className="min-h-[100dvh] w-full overflow-x-clip bg-[#F7F5EF] text-[#242821]">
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
          <div className="relative z-10 flex flex-col justify-between overflow-hidden px-7 py-10 sm:px-11 sm:py-11 lg:col-span-6 lg:px-12 lg:py-12">
            {/* Organic Paper Grain Overlay & Subtle Editorial Architectural Hairlines */}
            <div
              aria-hidden="true"
              className="gw-paper-grain pointer-events-none absolute inset-0 z-0"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-0"
            >
              {/* Vertical editorial framing hairline */}
              <div className="absolute top-0 bottom-0 left-7 hidden w-px bg-white/[0.14] sm:block" />
              {/* Top & bottom horizontal framing hairlines */}
              <div className="absolute top-6 right-0 left-0 h-px bg-white/[0.12]" />
              <div className="absolute right-0 bottom-6 left-0 h-px bg-white/[0.12]" />
            </div>

            {/* Top-Right & Bottom-Right Mirrored Delicate Botanical Flower Line-Art Watermarks */}
            <BotanicalFlowerWatermark className="pointer-events-none absolute -top-5 -right-5 z-0 h-52 w-52 select-none text-[#F7F5EF]/[0.15] sm:h-[220px] sm:w-[220px]" />
            <BotanicalFlowerWatermark className="pointer-events-none absolute -right-5 -bottom-5 z-0 h-52 w-52 -scale-y-100 select-none text-[#F7F5EF]/[0.15] sm:h-[220px] sm:w-[220px]" />

            <div className="relative z-10 pt-2">
              <div
                className="gw-hero-enter flex items-center gap-2.5"
                style={{ animationDelay: "40ms" }}
              >
                <span
                  aria-hidden="true"
                  className="inline-block h-[1.5px] w-5 bg-[#F7F5EF]/75"
                />
                <p className="text-[11px] font-semibold tracking-[0.18em] text-[#E5ECE0] uppercase">
                  SMART HOME ENERGY MONITORING
                </p>
              </div>
              <h1
                className="gw-hero-enter font-serif-display mt-3.5 text-[36px] leading-[1.08] text-[#F7F5EF] sm:text-[48px]"
                style={{ animationDelay: "110ms" }}
              >
                Pantau &amp; Kelola
                <br />
                Energi Rumah
                <br />
                Secara{" "}
                <span className="relative inline-block pr-1 italic">
                  Cerdas.
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 180 14"
                    fill="none"
                    preserveAspectRatio="none"
                    className="pointer-events-none absolute -bottom-1.5 left-0 h-3 w-full"
                  >
                    <path
                      d="M3 10.5C48 4 128 3.2 177 8.5"
                      stroke="#D14A34"
                      strokeWidth="3.6"
                      strokeLinecap="round"
                      className="gw-draw-underline"
                    />
                  </svg>
                </span>
              </h1>
              <p
                className="gw-hero-enter mt-5 max-w-md text-[15px] leading-relaxed text-[#EFF3EA]"
                style={{ animationDelay: "200ms" }}
              >
                GridWatch membantu memantau konsumsi listrik, mengontrol
                perangkat, dan menjaga efisiensi energi rumah modern Anda kapan
                saja, di mana saja.
              </p>

              <div
                className="gw-hero-enter mt-7 flex flex-wrap items-center gap-3"
                style={{ animationDelay: "280ms" }}
              >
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

            <div
              className="gw-hero-enter relative z-10 mt-9 grid grid-cols-3 gap-3 border-t border-white/20 pt-5 text-[#F7F5EF]"
              style={{ animationDelay: "360ms" }}
            >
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

            {/* Floating Solid Cream Metric Preview Card */}
            <div
              className="gw-hero-enter relative z-10 w-full max-w-[340px] rounded-[22px] border border-white/80 bg-[#F7F5EF]/95 p-5 shadow-[0_20px_48px_rgba(31,41,26,0.22)] sm:p-6"
              style={{ animationDelay: "220ms" }}
            >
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
                      className={`gw-bar-grow w-full max-w-[12px] rounded-t-sm ${
                        bar.accent ? "bg-[#7A8C6C]" : "bg-[#B7C3AA]"
                      }`}
                      style={{
                        height: `${Math.round((bar.h / 100) * 68)}px`,
                        animationDelay: `${360 + idx * 35}ms`,
                      }}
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
          <Reveal
            variant="left"
            className="lg:col-span-4 lg:border-r lg:border-[#242821]/10 lg:pr-8"
          >
            <p className="text-[11px] font-semibold tracking-[0.16em] text-[#5E655A] uppercase">
              FITUR UTAMA
            </p>
            <h2 className="font-serif-display mt-2 text-[30px] leading-[1.15] text-[#242821] sm:text-[34px]">
              Solusi Lengkap Monitoring Energi{" "}
              <em className="italic text-[#526B42]">Rumah Modern.</em>
            </h2>
          </Reveal>

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:col-span-8 lg:grid-cols-4">
            {FEATURES.map((feat, idx) => {
              const Icon = feat.icon;
              return (
                <Reveal key={feat.title} delayMs={idx * 80}>
                  <article className="space-y-2.5">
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
                </Reveal>
              );
            })}
          </div>
        </section>

        {/* 3. SISTEM GRIDWATCH — HARDWARE BOX */}
        <Reveal variant="scale">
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
        </Reveal>

        {/* 4. DASHBOARD PREVIEW (LAPTOP + SMARTPHONE MOCKUP) */}
        <section
          id="preview-dashboard"
          aria-label="Pratinjau Dashboard Desktop dan Mobile"
          className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12"
        >
          <Reveal variant="left" className="lg:col-span-4">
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
          </Reveal>

          {/* Crafted Crisp Laptop + Phone UI Preview */}
          <div className="lg:col-span-8">
            <div className="relative overflow-hidden rounded-[28px] bg-[#E7E5DA] px-5 pt-7 pb-6 sm:px-8 sm:pt-9 sm:pb-8">
              <div className="relative mx-auto flex max-w-[640px] items-end justify-center">
                {/* Laptop Frame with Real Dashboard Screenshot */}
                <Reveal
                  variant="scale"
                  delayMs={80}
                  className="w-full max-w-[540px] sm:mr-14"
                >
                  <div className="overflow-hidden rounded-t-[16px] border-[6px] border-[#262A24] bg-[#262A24] shadow-lg">
                    <img
                      src="/images/dashboard-preview.jpg"
                      alt="Pratinjau tampilan Dashboard GridWatch di layar laptop"
                      width={1024}
                      height={492}
                      loading="lazy"
                      className="block h-auto w-full object-cover"
                    />
                  </div>
                  {/* Laptop Base Lip */}
                  <div className="mx-[-4%] h-2.5 rounded-b-full bg-gradient-to-b from-[#D2D4CE] to-[#B7BAB2]" />
                </Reveal>

                {/* Overlapping Smartphone Frame with Real Mobile Dashboard Screenshot */}
                <Reveal
                  variant="right"
                  delayMs={220}
                  className="hidden w-[168px] shrink-0 overflow-hidden rounded-[22px] border-[5px] border-[#262A24] bg-[#262A24] shadow-xl sm:absolute sm:right-0 sm:bottom-0 sm:block"
                >
                  <img
                    src="/images/dashboard-mobile-preview.jpg"
                    alt="Pratinjau tampilan Dashboard GridWatch di layar smartphone"
                    width={480}
                    height={595}
                    loading="lazy"
                    className="block h-auto w-full object-cover"
                  />
                </Reveal>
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
          <Reveal variant="left" className="lg:col-span-4">
            <p className="text-[11px] font-semibold tracking-[0.16em] text-[#5E655A] uppercase">
              CARA KERJA
            </p>
            <h2 className="font-serif-display mt-2 text-[30px] leading-[1.15] text-[#242821] sm:text-[34px]">
              Proses yang Sederhana, Hasil yang Maksimal.
            </h2>
          </Reveal>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:col-span-8 lg:grid-cols-5">
            {WORKFLOW_STEPS.map((step, index) => {
              const Icon = step.icon;
              return (
                <Reveal key={step.title} delayMs={index * 75} className="h-full">
                  <div className="relative flex h-full flex-col items-center rounded-2xl border border-[#242821]/8 bg-[#EFECE3]/75 px-3 py-4 text-center">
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
                </Reveal>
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
          <Reveal
            variant="left"
            className="overflow-hidden rounded-[24px] lg:col-span-6"
          >
            <img
              src="/images/manfaat-interior.jpg"
              alt="Suasana ruang keluarga rumah modern dengan pencahayaan hangat"
              width={1200}
              height={400}
              loading="lazy"
              className="aspect-[16/9] w-full object-cover object-center"
            />
          </Reveal>

          <Reveal variant="right" delayMs={100} className="lg:col-span-6 lg:pl-4">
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
          </Reveal>
        </section>

        {/* 7. PWA INSTALL BANNER */}
        <Reveal variant="scale">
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
        </Reveal>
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
