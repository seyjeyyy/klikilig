"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AuthShell, Notice } from "@/components/AuthShell";
import { ResendConfirmation } from "@/components/ResendConfirmation";
import { parseIntent } from "@/lib/safe-next";

/** Recovery states for email links. Never claims success unless it is known. */
export function AuthStatus() {
  const params = useSearchParams();
  const state = params.get("state");
  const rawIntent = params.get("intent");
  const isRecovery = rawIntent === "recovery";
  const intent = parseIntent(rawIntent);

  if (isRecovery) {
    return (
      <AuthShell title="This reset link didn’t work">
        <Notice tone="error">{state === "expired" ? "The link has expired or was already used." : "We couldn’t verify this reset link."}</Notice>
        <Link href="/forgot-password" className="btn btn-primary w-full">Send a new reset link</Link>
      </AuthShell>
    );
  }

  const title = state === "expired" ? "This confirmation link has expired" : state === "invalid" ? "This confirmation link didn’t work" : "We couldn’t confirm your email here";
  const body = state === "expired"
    ? "Confirmation links work once and expire after a while. If you already confirmed, just log in. Otherwise, send yourself a fresh link."
    : state === "invalid"
      ? "The link may have been used already or copied incompletely. If you already confirmed, log in. Otherwise, request a new link."
      : "We can’t tell whether your email was confirmed from this browser. Try logging in — if your email still needs confirming, we’ll let you send a new link.";

  return (
    <AuthShell title={title}>
      <p className="mb-5 text-ink-soft">{body}</p>
      {intent === "invite" && <Notice>Your invitation is still waiting. After you log in, open the original invitation link again if it doesn’t appear.</Notice>}
      <Link href={`/login?intent=${intent}`} className="btn btn-primary mb-6 w-full">Log in</Link>
      <h2 className="mb-2 text-xl">Need a new confirmation email?</h2>
      <ResendConfirmation intent={intent} />
    </AuthShell>
  );
}
