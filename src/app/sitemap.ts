import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/env";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteOrigin();
  return ["", "/how-it-works", "/create", "/signup", "/login", "/privacy", "/terms"].map((p) => ({ url: `${base}${p}`, changeFrequency: "monthly", priority: p === "" ? 1 : 0.6 }));
}
