import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/modules/auth/password-forms";
import { authProviderKind } from "@/lib/auth/config";

export const metadata: Metadata = { title: "Reset password" };

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm localMode={authProviderKind() === "local"} />;
}
