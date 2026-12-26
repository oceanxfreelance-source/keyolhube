import type { MetadataRoute } from "next";

// Lets staff add OceanX HR to their phone's home screen and open it full-screen like an app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "OceanX HR",
    short_name: "OceanX HR",
    description: "Attendance, leave, payslips and HR for Maldivian workplaces.",
    start_url: "/start",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0a2746",
    theme_color: "#0a2746",
    icons: [
      { src: "/icon-192", sizes: "192x192", type: "image/png" },
      { src: "/icon-512", sizes: "512x512", type: "image/png" },
      { src: "/icon-512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
