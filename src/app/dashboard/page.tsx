import type { Metadata } from "next";
import { Suspense } from "react";
import { Dashboard } from "./Dashboard";

export const metadata: Metadata = { title: "My booth", robots: { index: false } };
export default function Page() {
  return <Suspense><Dashboard /></Suspense>;
}
