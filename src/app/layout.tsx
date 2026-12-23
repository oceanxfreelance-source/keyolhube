import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "OceanX HR", template: "%s · OceanX HR" },
  description: "Your People. In Good Hands. HR, leave, attendance and payroll for the Maldives.",
};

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
