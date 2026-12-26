import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "OceanX HR", template: "%s · OceanX HR" },
  description: "Your People. In Good Hands. HR, leave, attendance and payroll for the Maldives.",
  appleWebApp: { capable: true, title: "OceanX HR", statusBarStyle: "black-translucent" },
};
export const viewport: Viewport = { themeColor: "#0a2746", viewportFit: "cover" };

// Light theme by default; dark only if the user chose it.
const themeScript = `try{var t=localStorage.getItem("procure-theme");if(t==="dark")document.documentElement.dataset.theme="dark"}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>{children}</body>
    </html>
  );
}
