import type { Metadata } from "next";
import { Suspense } from "react";
import { CreateRoom } from "./CreateRoom";

export const metadata: Metadata = { title: "Create a room", robots: { index: false } };
export default function Page() {
  return <Suspense><CreateRoom /></Suspense>;
}
