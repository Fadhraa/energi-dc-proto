"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowRightIcon,
  EyeIcon,
  EyeOffIcon,
  LeafLogoIcon,
  LockIcon,
} from "@/components/Icons";
import { checkAuthSession, loginWithCredentials } from "@/lib/api";
import { safeNextPath } from "@/lib/redirect";

function LoginForm() {
  const searchParams = useSearchParams();
  const nextPath = safeNextPath(searchParams.get("next"));

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [checkingExisting, setCheckingExisting] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void checkAuthSession().then((res) => {
      if (cancelled) return;
      if (res.authenticated) {
        window.location.replace(nextPath);
        return;
      }
      setCheckingExisting(false);
    });
    return () => {
      cancelled = true;
    };
  }, [nextPath]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMessage(null);

    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      setErrorMessage("Masukkan username dan password Anda.");
      return;
    }

    setSubmitting(true);
    const result = await loginWithCredentials(trimmedUser, password);
    if (!result.ok) {
      setErrorMessage(result.message);
      setSubmitting(false);
      return;
    }

    window.location.replace(nextPath);
  };

  return (
    <div className="relative flex min-h-[100dvh] w-full items-center justify-center overflow-x-clip px-4 py-10">
      <div
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
        style={{ transform: "translateZ(0)" }}
      >
        <img
          src="/images/bg-interior.jpg"
          alt=""
          width={1600}
          height={900}
          decoding="async"
          fetchPriority="high"
          className="h-full w-full object-cover object-center"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(125deg, rgba(66,82,55,0.44) 0%, rgba(247,245,239,0.22) 55%, rgba(247,245,239,0.34) 100%)",
          }}
        />
      </div>

      <div className="w-full max-w-[420px] space-y-5">
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-2.5 text-[#F7F5EF] drop-shadow-xs"
          >
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-[#526B42] text-[#F7F5EF] shadow-xs">
              <LeafLogoIcon size={22} className="text-[#F7F5EF]" />
            </span>
            <span className="font-serif-display text-[26px] tracking-tight">
              GridWatch
            </span>
          </Link>

          <Link
            href="/"
            className="gw-pill-glass inline-flex min-h-[38px] items-center px-3.5 text-[12px] font-semibold text-[#242821] hover:bg-white"
          >
            Beranda
          </Link>
        </div>

        <section className="gw-glass-readable p-6 sm:p-7">
          <div className="mb-5 flex items-start gap-3">
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E3E9DA] text-[#526B42]">
              <LockIcon size={20} />
            </span>
            <div>
              <p className="text-[11px] font-semibold tracking-[0.16em] text-[#526B42] uppercase">
                AKSES TERPROTEKSI
              </p>
              <h1 className="font-serif-display mt-0.5 text-[28px] leading-tight text-[#242821]">
                Masuk ke Dashboard
              </h1>
            </div>
          </div>

          <p className="mb-5 text-[13px] leading-relaxed text-[#5E655A]">
            Gunakan akun administrator untuk memantau 4 kanal energi dan
            mengontrol relay secara aman.
          </p>

          {checkingExisting ? (
            <div className="py-8 text-center text-[13px] font-medium text-[#5E655A]">
              Memeriksa sesi aktif...
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div>
                <label
                  htmlFor="login-username"
                  className="block text-[13px] font-semibold text-[#35462F]"
                >
                  Username
                </label>
                <input
                  id="login-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Masukkan username"
                  className="mt-1.5 w-full rounded-xl border border-[#35462F]/20 bg-[#F7F5EF] px-3.5 py-2.5 text-[14px] text-[#242821] outline-none focus:border-[#526B42] focus:ring-2 focus:ring-[#526B42]/20"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-[13px] font-semibold text-[#35462F]"
                >
                  Password
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan password"
                    className="w-full rounded-xl border border-[#35462F]/20 bg-[#F7F5EF] py-2.5 pr-11 pl-3.5 text-[14px] text-[#242821] outline-none focus:border-[#526B42] focus:ring-2 focus:ring-[#526B42]/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={
                      showPassword ? "Sembunyikan password" : "Lihat password"
                    }
                    className="absolute top-1/2 right-2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[#5E655A] hover:bg-black/5 hover:text-[#242821]"
                  >
                    {showPassword ? <EyeOffIcon size={17} /> : <EyeIcon size={17} />}
                  </button>
                </div>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#E8412C]/35 bg-[#F9E3DE] px-3.5 py-2.5 text-[13px] font-medium text-[#8E2618]"
                >
                  {errorMessage}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#526B42] px-5 text-[14px] font-semibold text-[#F7F5EF] shadow-xs transition-opacity hover:opacity-95 disabled:opacity-60"
              >
                <span>{submitting ? "Memverifikasi..." : "Masuk"}</span>
                {!submitting && <ArrowRightIcon size={16} />}
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#F7F5EF] text-[14px] text-[#5E655A]">
          Memuat halaman masuk...
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
