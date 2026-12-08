import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";

/**
 * Halaman root: arahkan berdasarkan sesi.
 * Ada sesi -> dashboard; belum -> login (S01).
 */
export default async function HomePage() {
  const user = await getCurrentUser();
  redirect(user ? "/dashboard" : "/login");
}
