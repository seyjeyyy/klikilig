import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/env";

export default function robots(): MetadataRoute.Robots {
  const base = siteOrigin();
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/room/", "/invite/", "/dashboard", "/profile", "/strips", "/settings", "/api/", "/auth/", "/reset-password"] },
    sitemap: `${base}/sitemap.xml`,
  };
}
