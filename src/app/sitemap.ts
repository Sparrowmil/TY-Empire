import type { MetadataRoute } from "next";
import { CATALOGUE_CATEGORIES } from "@/lib/constants";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  const staticRoutes = [
    "",
    "/shop",
    "/import-for-me",
    "/how-it-works",
    "/about",
    "/contact",
    "/policies/privacy",
    "/policies/terms",
    "/policies/returns",
    "/policies/shipping",
  ];

  return [
    ...staticRoutes.map((route) => ({
      url: `${baseUrl}${route}`,
      changeFrequency: "weekly" as const,
      priority: route === "" ? 1 : 0.7,
    })),
    ...CATALOGUE_CATEGORIES.map((cat) => ({
      url: `${baseUrl}/shop/${cat.slug}`,
      changeFrequency: "weekly" as const,
      priority: 0.6,
    })),
  ];
}
