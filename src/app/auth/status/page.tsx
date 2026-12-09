import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthStatus } from "./AuthStatus";

export const metadata: Metadata = { title: "Email confirmation", robots: { index: false } };
export default function Page() {
  return <Suspense><AuthStatus /></Suspense>;
}
