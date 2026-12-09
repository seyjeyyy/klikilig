"use client";
import { useParams } from "next/navigation";
import { Booth } from "@/components/booth/Booth";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function BoothRoute() {
  const { roomId } = useParams<{ roomId: string }>();
  if (!UUID.test(roomId)) return <p className="p-10 text-center">This booth link isn’t valid.</p>;
  return <Booth roomId={roomId} />;
}
