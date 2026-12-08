import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { isSuperAdmin, sessionUser } from "@/auth/session";
import { Admin } from "@/components/admin";

export default async function AdminPage() {
  const userId = sessionUser((await headers()).get("cookie"));
  if (!userId) redirect("/login");
  if (!isSuperAdmin(userId)) redirect("/");
  return <Admin />;
}
