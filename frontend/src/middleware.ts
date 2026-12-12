import { NextResponse, type NextRequest } from "next/server";
import {
  getAuthSecret,
  NO_STORE_HEADERS,
  SESSION_COOKIE_NAME,
  unsealSessionCookie,
} from "./lib/session-cookie";
import { isProtectedRoute } from "./lib/redirect";

function applyNoStore(response: NextResponse): NextResponse {
  for (const [key, value] of Object.entries(NO_STORE_HEADERS)) {
    response.headers.set(key, value);
  }
  return response;
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isProtected = isProtectedRoute(pathname);

  if (pathname === "/login") {
    return applyNoStore(NextResponse.next());
  }

  if (!isProtected) {
    return NextResponse.next();
  }

  const secret = getAuthSecret();
  const cookieValue = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await unsealSessionCookie(cookieValue, secret);

  if (!session) {
    const loginUrl = new URL("/login", request.url);
    const nextPath = `${pathname}${search}`;
    if (nextPath && nextPath !== "/dashboard") {
      loginUrl.searchParams.set("next", nextPath);
    }
    const redirect = NextResponse.redirect(loginUrl, 307);
    redirect.cookies.set(SESSION_COOKIE_NAME, "", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: process.env.NODE_ENV === "production",
      maxAge: 0,
    });
    return applyNoStore(redirect);
  }

  return applyNoStore(NextResponse.next());
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/devices/:path*",
    "/history/:path*",
    "/alerts/:path*",
    "/settings/:path*",
    "/login",
  ],
};
