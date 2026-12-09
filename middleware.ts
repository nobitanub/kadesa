import { type NextRequest, NextResponse } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

/**
 * Middleware: refresh sesi Supabase Auth (cookie-based SSR, A5 T-7)
 * dan jaga rute aplikasi.
 *  - /(app) tanpa sesi -> /login
 *  - /login & /reset-password dengan sesi -> /dashboard
 */
export async function middleware(request: NextRequest) {
  const { response, user } = await updateSession(request);
  const { pathname } = request.nextUrl;

  const isAppRoute =
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/agenda") ||
    pathname.startsWith("/tugas") ||
    pathname.startsWith("/program") ||
    pathname.startsWith("/dokumen") ||
    pathname.startsWith("/tim") ||
    pathname.startsWith("/laporan") ||
    pathname.startsWith("/pengaturan") ||
    pathname.startsWith("/workspace") ||
    pathname.startsWith("/profil") ||
    pathname.startsWith("/visi-misi") ||
    pathname.startsWith("/notifikasi") ||
    pathname.startsWith("/sinkronisasi") ||
    pathname.startsWith("/billing") ||
    pathname.startsWith("/operator") ||
    pathname.startsWith("/ganti-kata-sandi");

  const isAuthRoute =
    pathname === "/login" || pathname.startsWith("/reset-password");

  if (isAppRoute && !user) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  if (isAuthRoute && user) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|api/health|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
