import type { Metadata } from "next";
import { ResetPasswordForm } from "@/components/modules/auth/password-forms";

export const metadata: Metadata = { title: "Choose a new password" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** Local provider: ?token=… from the reset link. Supabase: the recovery link already signed the user in. */
export default async function ResetPasswordPage({ searchParams }: Props) {
  const p = await searchParams;
  return <ResetPasswordForm token={typeof p.token === "string" ? p.token : null} />;
}
