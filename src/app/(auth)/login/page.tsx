import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/modules/auth/login-form";
import { authProviderKind } from "@/lib/auth/config";
import { getSessionUser } from "@/lib/auth/current-user";

export const metadata: Metadata = { title: "Sign in" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function LoginPage({ searchParams }: Props) {
  const p = await searchParams;
  const next = typeof p.next === "string" ? p.next : null;
  if (await getSessionUser()) redirect(next && /^\/(?!\/)/.test(next) ? next : "/executive-summary");
  const notice = p.signedOut ? "You have been signed out." : p.expired ? "Your session has ended. Sign in again." : p.error === "link" ? "The link is invalid or has expired." : null;
  return <LoginForm next={next} notice={notice} localMode={authProviderKind() === "local"} />;
}
