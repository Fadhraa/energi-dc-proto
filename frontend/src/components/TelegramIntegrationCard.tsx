"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  createTelegramPairingLink,
  disconnectTelegram,
  fetchTelegramStatus,
  sendTelegramTest,
  UnauthorizedError,
  type TelegramStatus,
} from "@/lib/api";
import { formatDateTimeWIB } from "@/lib/format";
import { AlertIcon, CheckCircleIcon, TelegramIcon } from "@/components/Icons";

export function TelegramIntegrationCard() {
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pairingUrl, setPairingUrl] = useState<string | null>(null);
  const [pairingExpiresAt, setPairingExpiresAt] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const loadStatus = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await fetchTelegramStatus();
      setStatus(data);
      if (data.connected) {
        setPairingUrl(null);
        setPairingExpiresAt(null);
      }
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        window.location.replace("/login");
        return;
      }
      if (!silent) {
        setFeedback({ tone: "error", text: "Gagal memuat status integrasi Telegram." });
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus(false);
  }, [loadStatus]);

  // Poll status every 3s while user is completing pairing in Telegram
  useEffect(() => {
    if (!pairingUrl || status?.connected) return;
    const interval = setInterval(() => {
      if (pairingExpiresAt && Date.now() >= pairingExpiresAt) {
        setPairingUrl(null);
        setPairingExpiresAt(null);
        setFeedback({
          tone: "error",
          text: "Link pairing telah kedaluwarsa. Klik tombol hubungkan lagi untuk membuat link baru.",
        });
        return;
      }
      void loadStatus(true);
    }, 3000);
    return () => clearInterval(interval);
  }, [pairingUrl, pairingExpiresAt, status?.connected, loadStatus]);

  async function handleConnect() {
    setBusy(true);
    setFeedback(null);
    try {
      const link = await createTelegramPairingLink();
      setPairingUrl(link.url);
      setPairingExpiresAt(Date.now() + link.expires_in * 1000);
      window.open(link.url, "_blank", "noopener,noreferrer");
      setFeedback({
        tone: "ok",
        text: "Link pairing dibuat. Tekan tombol START di Telegram untuk menyelesaikan koneksi.",
      });
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        window.location.replace("/login");
        return;
      }
      const msg =
        err instanceof Error && err.message === "konfigurasi_telegram_belum_lengkap"
          ? "Server belum memiliki konfigurasi TELEGRAM_BOT_TOKEN / TELEGRAM_WEBHOOK_SECRET."
          : "Gagal membuat link pairing Telegram. Coba lagi.";
      setFeedback({ tone: "error", text: msg });
    } finally {
      setBusy(false);
    }
  }

  async function handleTest() {
    setBusy(true);
    setFeedback(null);
    try {
      await sendTelegramTest();
      setFeedback({ tone: "ok", text: "Pesan tes berhasil dikirim ke Telegram kamu." });
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        window.location.replace("/login");
        return;
      }
      setFeedback({ tone: "error", text: "Gagal mengirim pesan tes ke Telegram." });
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect() {
    setBusy(true);
    setFeedback(null);
    try {
      await disconnectTelegram();
      setPairingUrl(null);
      setPairingExpiresAt(null);
      setStatus((prev) =>
        prev
          ? { ...prev, connected: false, telegramUsername: null, displayName: null, linkedAt: null }
          : null,
      );
      setFeedback({ tone: "ok", text: "Koneksi Telegram berhasil diputuskan." });
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        window.location.replace("/login");
        return;
      }
      setFeedback({ tone: "error", text: "Gagal memutuskan koneksi Telegram." });
    } finally {
      setBusy(false);
    }
  }

  const connected = status?.connected === true;
  const accountLabel = status?.telegramUsername
    ? `@${status.telegramUsername}`
    : status?.displayName || "Akun Telegram";

  return (
    <section className="gw-glass-readable p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[16px] font-semibold text-[#242821]">Integrasi Telegram Bot</h2>
        {status?.botUsername && (
          <span className="rounded-full bg-[#35462F]/10 px-3 py-1 text-[12px] font-medium text-[#35462F]">
            @{status.botUsername}
          </span>
        )}
      </div>

      <div className="mt-4 flex flex-col items-center text-center">
        <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#229ED9] text-white shadow-xs">
          <TelegramIcon size={21} />
        </span>

        <p className="mt-2.5 text-[13px] font-medium text-[#5E655A]">Status Notifikasi</p>

        {loading ? (
          <p className="mt-1 text-[16px] font-semibold text-[#5E655A]">Memeriksa status...</p>
        ) : connected ? (
          <>
            <div className="mt-1 inline-flex items-center gap-1.5 text-[18px] font-semibold text-[#3F6212]">
              <CheckCircleIcon size={19} />
              <span>Terhubung</span>
            </div>
            <p className="mt-1 max-w-md text-[13px] text-[#5E655A]">
              Peringatan daya otomatis dikirim ke <strong className="text-[#242821]">{accountLabel}</strong>
              {status?.linkedAt ? ` · Terhubung sejak ${formatDateTimeWIB(status.linkedAt)}` : ""}.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleTest()}
                className="min-h-[44px] rounded-full bg-[#526B42] px-5 text-[13px] font-semibold text-[#F7F5EF] transition-opacity hover:opacity-95 disabled:opacity-60"
              >
                {busy ? "Memproses..." : "Kirim Tes Telegram"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDisconnect()}
                className="min-h-[44px] rounded-full border border-[#B83220]/30 bg-[#F9E3DE]/60 px-5 text-[13px] font-semibold text-[#B83220] transition-colors hover:bg-[#F9E3DE] disabled:opacity-60"
              >
                Putuskan Koneksi
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="mt-1 inline-flex items-center gap-1.5 text-[18px] font-semibold text-[#B45309]">
              <AlertIcon size={19} />
              <span>Belum Terhubung</span>
            </div>
            <p className="mt-1 max-w-md text-[13px] text-[#5E655A]">
              Untuk mendapatkan peringatan daya langsung di Telegram secara real-time, hubungkan akun Anda melalui link pairing sekali pakai.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={busy || status?.configured === false}
                onClick={() => void handleConnect()}
                className="min-h-[44px] rounded-full bg-[#526B42] px-6 text-[13px] font-semibold text-[#F7F5EF] shadow-xs transition-opacity hover:opacity-95 disabled:opacity-50"
              >
                {busy ? "Menyiapkan Link..." : "Hubungkan ke Telegram Bot"}
              </button>
              {pairingUrl && (
                <a
                  href={pairingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center rounded-full border border-[#35462F]/25 bg-[#F7F5EF] px-4 text-[13px] font-semibold text-[#242821] transition-colors hover:bg-white"
                >
                  Buka Telegram Lagi
                </a>
              )}
            </div>
            {status?.configured === false && (
              <p className="mt-2 text-[12px] text-[#B83220]">
                Variabel Telegram backend (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`) belum lengkap.
              </p>
            )}
            {pairingUrl && (
              <p className="mt-2 text-[12px] text-[#5E655A]">
                Menunggu Anda menekan tombol <strong>START</strong> di Telegram... Status akan otomatis diperbarui.
              </p>
            )}
          </>
        )}

        {feedback && (
          <p
            className={`mt-3 rounded-xl px-3.5 py-2 text-[12.5px] font-medium ${
              feedback.tone === "ok"
                ? "bg-[#E3E9DA] text-[#35462F]"
                : "bg-[#F9E3DE] text-[#B83220]"
            }`}
          >
            {feedback.text}
          </p>
        )}
      </div>
    </section>
  );
}
