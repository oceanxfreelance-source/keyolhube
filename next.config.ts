import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" }, // camera: the in-app office QR scanner
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'" + (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""),
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  // The bundled Thaana font is read from disk when a Dhivehi letter is made.
  outputFileTracingIncludes: { "/api/orgs/[org]/employees/[id]/service-letter": ["./src/assets/fonts/**"] },
  poweredByHeader: false,
  serverExternalPackages: ["pg", "ws", "@neondatabase/serverless"],
  experimental: { serverActions: { bodySizeLimit: "4.5mb" } },
  // Old addresses forward to the HR address (the payroll scheduler is left alone so it keeps running).
  async redirects() {
    const oldHosts = ["oceanx-procure.vercel.app", "oceanx-procure-oceanx1.vercel.app", "oceanx-hr.vercel.app"];
    return oldHosts.map((host) => ({
      source: "/:path((?!api/cron).*)",
      has: [{ type: "host" as const, value: host }],
      destination: "https://hr.oceanx.app/:path",
      permanent: true,
    }));
  },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
