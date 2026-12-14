"use client";

import React, { useState } from "react";
import type { ChannelId } from "@/types/gridwatch";
import { useGridWatch } from "@/context/GridWatchContext";
import { formatDateTimeWIB } from "@/lib/format";
import {
  errorText,
  featuresApi,
  formatAmp,
  formatWattShort,
  KIND_LABEL,
  usePolling,
  type Band,
  type ChannelLearning,
  type LearningEvent,
} from "@/lib/features-api";
import { CurrentChart } from "./CurrentChart";
import { DownloadIcon } from "@/components/Icons";

const KIND_HELP: Record<ChannelLearning["kind"], string> = {
  single: "Satu kecepatan, misalnya lampu atau kipas tanpa pengatur.",
  multi: "Punya beberapa kecepatan. Coba setiap kecepatan sekitar 30–45 detik.",
  auto: "Sistem menentukan sendiri jumlah pola dari data.",
};

const primaryButton =
  "min-h-[40px] rounded-full bg-[#526B42] px-4 text-[13px] font-semibold text-[#F7F5EF] transition-opacity hover:opacity-95 disabled:opacity-50";
const secondaryButton =
  "min-h-[40px] rounded-full bg-[#F7F5EF] px-4 text-[13px] font-semibold text-[#242821] shadow-xs transition-colors hover:bg-white disabled:opacity-50";

function formatHours(hours: number) {
  if (hours < 1) return `${Math.round(hours * 60)} menit`;
  return `${hours.toLocaleString("id-ID", { maximumFractionDigits: 1 })} jam`;
}

function rangeText(band: Band, unit: (v: number) => string) {
  return `${unit(band.low)} – ${unit(band.high)}`;
}

function statusPill(info: ChannelLearning) {
  switch (info.status) {
    case "empty":
      return { text: "Belum dikalibrasi", cls: "bg-[#35462F]/10 text-[#35462F]" };
    case "calibrating":
      return { text: "Kalibrasi berjalan", cls: "bg-[#F5EBD2] text-[#78591C]" };
    case "failed":
      return { text: "Kalibrasi perlu diulang", cls: "bg-[#F9E3DE] text-[#B83220]" };
    default:
      return info.detection.open.some((k) => k !== "new_pattern" && k !== "observation")
        ? { text: "Ada penyimpangan", cls: "bg-[#F9E3DE] text-[#B83220]" }
        : { text: "Pengamatan aktif", cls: "bg-[#E3E9DA] text-[#35462F]" };
  }
}

export function DeviceLearningCard({ channelId, channelName }: { channelId: ChannelId; channelName: string }) {
  const { isSimulation } = useGridWatch();
  const { data, error, refresh } = usePolling(() => featuresApi.learning(channelId, 200), 3000);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [chooser, setChooser] = useState(false);
  const [kind, setKind] = useState<ChannelLearning["kind"]>("auto");
  const [confirming, setConfirming] = useState<string | null>(null);

  const info = data?.channels[String(channelId)];
  const events = (data?.events ?? []).filter((e) => e.channel === channelId);

  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(true);
    setNotice(null);
    try {
      await featuresApi.learningAction({ action, channel: channelId, ...extra });
      setChooser(false);
      setConfirming(null);
      await refresh();
    } catch (err) {
      setNotice(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (!info) {
    return (
      <Shell>
        <p className="mt-2 text-[13px] text-[#5E655A]">{error ? errorText(error) : "Memuat…"}</p>
      </Shell>
    );
  }

  const pill = statusPill(info);
  const showChooser = chooser || info.status === "empty";
  const bands = info.profile?.patterns.map((p) => p.current) ?? [];

  return (
    <Shell
      right={<span className={`rounded-full px-3 py-1 text-[12px] font-semibold ${pill.cls}`}>{pill.text}</span>}
    >
      {isSimulation && (
        <p className="mt-2 rounded-2xl bg-[#E4EEF1]/90 px-4 py-2.5 text-[12px] text-[#2F5A6A]">
          Mode Simulasi: pola, rentang, dan kejadian di kartu ini adalah data contoh, bukan hasil pembelajaran dari alat.
        </p>
      )}
      {info.message && info.status !== "empty" && <p className="mt-2 text-[13px] text-[#35462F]">{info.message}</p>}

      {showChooser && info.status !== "calibrating" && (
        <div className="mt-4 space-y-3">
          <p className="text-[13px] text-[#5E655A]">
            Nyalakan beban dalam kondisi normal. Website akan mengambil contoh arus dan daya selama 1–3 menit.
          </p>
          <div role="radiogroup" aria-label="Jenis beban" className="grid gap-2 sm:grid-cols-3">
            {(["single", "multi", "auto"] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => setKind(k)}
                className={`rounded-2xl border p-3 text-left transition-colors ${
                  kind === k ? "border-[#526B42] bg-[#E3E9DA]" : "border-[#35462F]/15 bg-[#F7F5EF]/70 hover:bg-[#F7F5EF]"
                }`}
              >
                <span className="block text-[14px] font-semibold text-[#242821]">{KIND_LABEL[k]}</span>
                <span className="mt-0.5 block text-[12px] text-[#5E655A]">{KIND_HELP[k]}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void act("start", { kind })} className={primaryButton}>
              Mulai kalibrasi
            </button>
            {info.status !== "empty" && (
              <button type="button" onClick={() => setChooser(false)} className={secondaryButton}>
                Batal
              </button>
            )}
          </div>
          {info.profile && (
            <p className="text-[12px] text-[#5E655A]">Profil sekarang disimpan dan bisa dikembalikan.</p>
          )}
        </div>
      )}

      {info.status === "calibrating" && info.calibration && (
        <div className="mt-4 space-y-3">
          <div className="flex items-baseline justify-between text-[13px]">
            <span className="font-semibold text-[#242821]">
              {KIND_LABEL[info.kind]} · {info.calibration.collected} dari {info.calibration.target} sampel
            </span>
            {info.calibration.preview.length > 0 && (
              <span className="tabular-nums text-[#5E655A]">Terlihat: {info.calibration.preview.map(formatAmp).join(" · ")}</span>
            )}
          </div>
          <Progress value={info.calibration.collected / info.calibration.target} />
          <p className="text-[12px] text-[#5E655A]">
            {info.kind === "single" ? "Biarkan beban menyala normal." : KIND_HELP[info.kind]} Sampel hanya diambil saat relay
            menyala, setelah 6 detik pertama.
          </p>
          <div className="flex flex-wrap gap-2">
            {info.calibration.canFinish && (
              <button type="button" disabled={busy} onClick={() => void act("finish")} className={primaryButton}>
                Selesai sekarang
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => void act("cancel")} className={secondaryButton}>
              Batalkan
            </button>
          </div>
        </div>
      )}

      {info.status === "failed" && (
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => setChooser(true)} className={primaryButton}>
            Ulangi kalibrasi
          </button>
          <button type="button" disabled={busy} onClick={() => void act("cancel")} className={secondaryButton}>
            Batalkan
          </button>
        </div>
      )}

      {info.status === "active" && info.profile && !chooser && (
        <ActiveView
          info={info}
          busy={busy}
          confirming={confirming}
          setConfirming={setConfirming}
          act={act}
          samples={data?.samples ?? []}
          bands={bands}
          events={events}
          channelName={channelName}
          channelId={channelId}
          onRelearn={() => {
            setKind(info.kind);
            setChooser(true);
          }}
        />
      )}

      {notice && (
        <p role="status" className="mt-3 rounded-xl bg-[#F5EBD2] px-3.5 py-2 text-[13px] text-[#5D4415]">
          {notice}
        </p>
      )}
    </Shell>
  );
}

function Shell({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="gw-glass-readable p-5 sm:p-6" aria-label="Pembelajaran perangkat">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-serif-display text-[21px] text-[#242821]">Pembelajaran Perangkat</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

function Progress({ value }: { value: number }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-[#35462F]/10">
      <div className="h-full rounded-full bg-[#526B42] transition-[width] duration-500" style={{ width: `${Math.min(100, value * 100)}%` }} />
    </div>
  );
}

function Stat({ label, value, note, tone }: { label: string; value: React.ReactNode; note?: React.ReactNode; tone?: "bad" }) {
  return (
    <div className="rounded-2xl border border-white/55 bg-[#F7F5EF]/75 p-3.5">
      <p className="text-[12px] font-medium text-[#5E655A]">{label}</p>
      <p className={`tabular-nums mt-0.5 text-[18px] font-bold ${tone === "bad" ? "text-[#B83220]" : "text-[#242821]"}`}>{value}</p>
      {note && <p className="mt-0.5 text-[12px] text-[#5E655A]">{note}</p>}
    </div>
  );
}

function ActiveView({
  info,
  busy,
  confirming,
  setConfirming,
  act,
  samples,
  bands,
  events,
  channelName,
  channelId,
  onRelearn,
}: {
  info: ChannelLearning;
  busy: boolean;
  confirming: string | null;
  setConfirming: (value: string | null) => void;
  act: (action: string, extra?: Record<string, unknown>) => Promise<void>;
  samples: { t: string; i: number; p: number; relay: boolean | null }[];
  bands: Band[];
  events: LearningEvent[];
  channelName: string;
  channelId: ChannelId;
  onRelearn: () => void;
}) {
  const profile = info.profile!;
  const last = info.detection.last;
  const obs = info.observation;
  const current = info.detection.currentPattern;
  const deviations = info.detection.window.reduce((a, b) => a + b, 0);

  return (
    <div className="mt-4 space-y-4">
      {info.offer && (
        <div className="rounded-2xl border border-[#D7B36A]/55 bg-[#F5EBD2]/90 p-4">
          <p className="text-[14px] font-semibold text-[#242821]">
            Arus bertahan di sekitar {formatAmp(info.offer.current.median)}
          </p>
          <p className="mt-1 text-[13px] text-[#5D4415]">
            Rentang {rangeText(info.offer.current, formatAmp)}, daya {rangeText(info.offer.power, formatWattShort)}. Simpan sebagai
            pola normal hanya jika ini memang kecepatan atau mode {channelName}, bukan gangguan.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {confirming === "offer" ? (
              <>
                <button type="button" disabled={busy} onClick={() => void act("accept_offer")} className={primaryButton}>
                  Ya, simpan sebagai normal
                </button>
                <button type="button" onClick={() => setConfirming(null)} className={secondaryButton}>
                  Kembali
                </button>
              </>
            ) : (
              <>
                <button type="button" onClick={() => setConfirming("offer")} className={primaryButton}>
                  Simpan pola
                </button>
                <button type="button" disabled={busy} onClick={() => void act("dismiss_offer")} className={secondaryButton}>
                  Bukan, abaikan
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Stat
          label="Bacaan terakhir"
          value={last ? formatAmp(last.i) : "—"}
          tone={last?.abnormal ? "bad" : undefined}
          note={last ? (last.abnormal ? "Di luar pola" : last.pattern !== null ? `Cocok pola ${last.pattern + 1}` : "Tidak dinilai") : "Menunggu data"}
        />
        <Stat
          label="5 bacaan terakhir"
          value={
            <span className="inline-flex gap-1.5 pt-1.5" aria-label={`${deviations} dari 5 menyimpang`}>
              {Array.from({ length: 5 }, (_, k) => {
                const flag = info.detection.window[k];
                return (
                  <span
                    key={k}
                    className={`h-3 w-3 rounded-full ${flag === undefined ? "bg-[#35462F]/12" : flag ? "bg-[#E8412C]" : "bg-[#526B42]"}`}
                  />
                );
              })}
            </span>
          }
          note={`Peringatan jika ${info.rules.windowTrigger} dari ${info.rules.windowSize} menyimpang`}
        />
        <Stat
          label="Pola sekarang"
          value={last?.abnormal ? "Tidak dikenali" : current !== null ? `Pola ${current + 1}` : "—"}
          tone={last?.abnormal ? "bad" : undefined}
          note={`${profile.patterns.length} pola dikenal · ${info.detection.switches} perpindahan`}
        />
        <Stat
          label="Pengamatan"
          value={obs ? formatHours(obs.hours) : "—"}
          note={obs ? `dari ${obs.targetHours} jam · ${obs.events} kejadian` : undefined}
        />
      </div>

      <CurrentChart samples={samples} bands={bands} />

      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] text-left text-[13px]">
          <thead>
            <tr className="border-b border-[#35462F]/15 text-[12px] font-semibold text-[#5E655A]">
              <th className="py-2 pr-3">Pola</th>
              <th className="py-2 pr-3">Median arus</th>
              <th className="py-2 pr-3">Rentang arus</th>
              <th className="py-2 pr-3">Rentang daya</th>
              <th className="py-2 text-right">Sampel</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#35462F]/10">
            {profile.patterns.map((p) => (
              <tr key={p.index} className={current === p.index ? "font-semibold text-[#242821]" : "text-[#242821]"}>
                <td className="py-2 pr-3">Pola {p.index + 1}</td>
                <td className="tabular-nums py-2 pr-3">{formatAmp(p.current.median)}</td>
                <td className="tabular-nums py-2 pr-3">{rangeText(p.current, formatAmp)}</td>
                <td className="tabular-nums py-2 pr-3">{rangeText(p.power, formatWattShort)}</td>
                <td className="tabular-nums py-2 text-right">{p.n}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-[12px] text-[#5E655A]">
          {KIND_LABEL[profile.patterns.length > 1 ? "multi" : info.kind]} · {profile.samples} sampel kalibrasi
          {profile.silhouette !== null && ` · Silhouette ${profile.silhouette.toLocaleString("id-ID", { maximumFractionDigits: 2 })}`} ·
          dibuat {formatDateTimeWIB(new Date(profile.createdAt).toISOString())}
        </p>
      </div>

      <div className="grid gap-2.5 md:grid-cols-2">
        <div className="rounded-2xl border border-white/55 bg-[#F7F5EF]/75 p-3.5 text-[13px]">
          <p className="font-semibold text-[#242821]">Lonjakan saat menyala</p>
          {info.startup.baseline ? (
            <p className="mt-1 text-[#35462F]">
              Normal {rangeText(info.startup.baseline, formatAmp)}
              {info.startup.last && (
                <>
                  {" "}
                  · terakhir <span className="tabular-nums font-semibold">{formatAmp(info.startup.last.peak)}</span>
                  {info.startup.last.durationMs !== null && `, ${info.startup.last.durationMs} ms`}
                </>
              )}
            </p>
          ) : (
            <p className="mt-1 text-[#5E655A]">
              {info.startup.examples} dari {info.startup.needed} contoh. Nyalakan dan matikan beban beberapa kali.
              {info.startup.last === null && " Butuh firmware yang mengirim data lonjakan."}
            </p>
          )}
        </div>
        {obs && (
          <div className="rounded-2xl border border-white/55 bg-[#F7F5EF]/75 p-3.5 text-[13px]">
            <p className="font-semibold text-[#242821]">Pengamatan {obs.targetHours} jam</p>
            <div className="mt-2">
              <Progress value={obs.hours / obs.targetHours} />
            </div>
            <p className="tabular-nums mt-1.5 text-[#5E655A]">
              {obs.normal.toLocaleString("id-ID")} bacaan normal · {obs.abnormal.toLocaleString("id-ID")} menyimpang. Waktu tanpa data tidak
              dihitung.
            </p>
          </div>
        )}
      </div>

      {obs?.done && (
        <ObservationReview info={info} busy={busy} act={act} confirming={confirming} setConfirming={setConfirming} />
      )}

      {events.length > 0 && (
        <div>
          <p className="text-[13px] font-semibold text-[#242821]">Kejadian terakhir</p>
          <ul className="mt-1.5 divide-y divide-[#35462F]/10">
            {events.slice(0, 5).map((e) => (
              <li key={e.id} className="flex flex-wrap items-start justify-between gap-2 py-2 text-[13px]">
                <span className="min-w-0 flex-1">
                  <span className={`font-semibold ${e.closedAt ? "text-[#5E655A]" : "text-[#242821]"}`}>{e.title}</span>
                  <span className="block text-[12px] text-[#5E655A]">{e.message}</span>
                </span>
                <span className="tabular-nums shrink-0 text-[12px] text-[#5E655A]">
                  {formatDateTimeWIB(e.openedAt)}
                  {!e.closedAt && " · aktif"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Explanation info={info} />

      <div className="flex flex-wrap gap-2 border-t border-[#35462F]/10 pt-4">
        <button type="button" onClick={() => downloadReport(info, events, channelName, channelId)} className={`${secondaryButton} inline-flex items-center gap-1.5`}>
          <DownloadIcon size={15} />
          Unduh hasil
        </button>
        {info.canRestore &&
          (confirming === "restore" ? (
            <button type="button" disabled={busy} onClick={() => void act("restore")} className={primaryButton}>
              Ya, kembalikan profil sebelumnya
            </button>
          ) : (
            <button type="button" onClick={() => setConfirming("restore")} className={secondaryButton}>
              Kembalikan profil sebelumnya
            </button>
          ))}
        <button type="button" onClick={onRelearn} className={secondaryButton}>
          Ganti beban / pelajari ulang
        </button>
      </div>
    </div>
  );
}

function ObservationReview({
  info,
  busy,
  act,
  confirming,
  setConfirming,
}: {
  info: ChannelLearning;
  busy: boolean;
  act: (action: string) => Promise<void>;
  confirming: string | null;
  setConfirming: (value: string | null) => void;
}) {
  const review = info.observation!.review;
  return (
    <div className="rounded-2xl border border-[#526B42]/30 bg-[#E3E9DA]/70 p-4 text-[13px]">
      <p className="font-semibold text-[#242821]">Hasil pengamatan siap ditinjau</p>
      <ul className="mt-2 space-y-1">
        {review.patterns.map((p) => {
          const old = info.profile!.patterns[p.index]!.current;
          return (
            <li key={p.index} className="tabular-nums text-[#35462F]">
              Pola {p.index + 1}: {rangeText(old, formatAmp)}
              {p.current ? ` → ${rangeText(p.current, formatAmp)}` : ""}
              <span className="text-[#5E655A]"> ({p.samples} sampel{p.reason ? `, ${p.reason.toLowerCase()}` : ""})</span>
            </li>
          );
        })}
      </ul>
      {review.ready && (
        <div className="mt-3 flex flex-wrap gap-2">
          {confirming === "observation" ? (
            <button type="button" disabled={busy} onClick={() => void act("apply_observation")} className={primaryButton}>
              Ya, perbarui rentang
            </button>
          ) : (
            <button type="button" onClick={() => setConfirming("observation")} className={primaryButton}>
              Perbarui rentang
            </button>
          )}
          <span className="self-center text-[12px] text-[#5E655A]">Profil lama tetap bisa dikembalikan.</span>
        </div>
      )}
    </div>
  );
}

function Explanation({ info }: { info: ChannelLearning }) {
  const p = info.profile!.patterns[0]!;
  const ma = (v: number) => (v * 1000).toLocaleString("id-ID", { maximumFractionDigits: 1 });
  return (
    <details className="rounded-2xl bg-[#F7F5EF]/70 p-3.5 text-[13px] text-[#35462F]">
      <summary className="cursor-pointer font-semibold text-[#242821]">Cara menghitung</summary>
      <div className="mt-2 space-y-2 leading-relaxed">
        <p>
          <strong>Rentang normal</strong> = median ± {info.rules.bandWidth} × skala. Skala = nilai terbesar dari{" "}
          {info.rules.relativeFloor * 100}% median, 1,4826 × MAD, dan 2 mA.
        </p>
        <p className="tabular-nums">
          Pola 1: median {ma(p.current.median)} mA, MAD {ma(p.current.mad)} mA → skala {ma(p.current.scale)} mA → rentang{" "}
          {ma(p.current.median)} ± {ma(p.current.scale * info.rules.bandWidth)} = {ma(p.current.low)}–{ma(p.current.high)} mA.
        </p>
        <p>
          <strong>Pengelompokan</strong>: K-Means 1 dimensi dicoba untuk 2–4 pola. Dipilih jika tiap pola punya minimal 5
          sampel, rentangnya tidak tumpang tindih, dan Silhouette ≥ {info.rules.minSilhouette.toLocaleString("id-ID")}.
        </p>
        <p>
          <strong>Peringatan</strong> muncul jika {info.rules.windowTrigger} dari {info.rules.windowSize} bacaan terakhir di luar
          semua rentang. Satu lonjakan sesaat diabaikan, gangguan putus-nyambung tetap tertangkap. 6 detik pertama setelah relay
          menyala tidak dinilai.
        </p>
        <p>
          <strong>Pergeseran pelan</strong> dibandingkan dengan acuan saat pola pertama disimpan, bukan dengan data terbaru.
          Profil tidak berubah tanpa persetujuan.
        </p>
      </div>
    </details>
  );
}

function downloadReport(info: ChannelLearning, events: LearningEvent[], channelName: string, channelId: ChannelId) {
  const profile = info.profile!;
  const lines = [
    `GridWatch · Hasil pembelajaran ${channelName} (Kanal ${channelId})`,
    `Diunduh: ${formatDateTimeWIB(new Date().toISOString())} WIB`,
    "",
    `Jenis beban : ${KIND_LABEL[info.kind]}`,
    `Profil dibuat: ${formatDateTimeWIB(new Date(profile.createdAt).toISOString())} WIB (${profile.source})`,
    `Sampel kalibrasi: ${profile.samples}`,
    `Silhouette  : ${profile.silhouette === null ? "tidak berlaku (1 pola)" : profile.silhouette}`,
    "",
    "Pola  Median arus  MAD     Skala   Rentang arus        Rentang daya",
    ...profile.patterns.map(
      (p) =>
        `${String(p.index + 1).padEnd(6)}${formatAmp(p.current.median).padEnd(13)}${formatAmp(p.current.mad).padEnd(8)}${formatAmp(p.current.scale).padEnd(8)}${rangeText(p.current, formatAmp).padEnd(20)}${rangeText(p.power, formatWattShort)}`,
    ),
    "",
    "Rumus: rentang = median ± 3 × skala, skala = max(5% median, 1,4826 × MAD, 2 mA).",
    "Peringatan pola jika 3 dari 5 bacaan terakhir di luar semua rentang.",
    "",
    info.startup.baseline
      ? `Lonjakan saat menyala: ${rangeText(info.startup.baseline, formatAmp)} (dari ${info.startup.needed} contoh)`
      : `Lonjakan saat menyala: ${info.startup.examples}/${info.startup.needed} contoh, acuan belum terbentuk`,
    info.observation
      ? `Pengamatan: ${info.observation.hours} dari ${info.observation.targetHours} jam, ${info.observation.normal} normal, ${info.observation.abnormal} menyimpang, ${info.observation.events} kejadian`
      : "Pengamatan: -",
    `Perpindahan pola: ${info.detection.switches}`,
    "",
    "Kejadian:",
    ...(events.length
      ? events.map((e) => `- ${formatDateTimeWIB(e.openedAt)} ${e.title}. ${e.message}${e.closedAt ? "" : " (masih aktif)"}`)
      : ["- tidak ada"]),
  ];
  const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `gridwatch-kanal-${channelId}-pembelajaran.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
