export const PROTECTED_PREFIXES = [
  "/dashboard",
  "/devices",
  "/history",
  "/alerts",
  "/settings",
] as const;

export function isProtectedRoute(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function safeNextPath(raw: string | null | undefined): string {
  if (!raw || typeof raw !== "string") return "/dashboard";
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    /[\u0000-\u0020\u007f\\]/.test(trimmed)
  ) {
    return "/dashboard";
  }
  try {
    const parsed = new URL(trimmed, "https://gridwatch.local");
    if (parsed.origin !== "https://gridwatch.local") return "/dashboard";
    if (parsed.pathname === "/login" || parsed.pathname.startsWith("/login/")) {
      return "/dashboard";
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/dashboard";
  }
}
