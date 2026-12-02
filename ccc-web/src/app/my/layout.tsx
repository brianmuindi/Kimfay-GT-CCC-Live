import type { Metadata, Viewport } from "next";

// MyGTApp: installable on phones (home-screen icon, full screen). Full install needs HTTPS; on the office http address,
// iPhone "Add to Home Screen" and Android "Add to home screen" still give an icon that opens it.
export const metadata: Metadata = {
  title: "MyGTApp",
  description: "Your active customers, LPPC, route adherence and productivity",
  manifest: "/mygt.webmanifest",
  appleWebApp: { capable: true, title: "MyGTApp", statusBarStyle: "default" },
  icons: { icon: "/mygt-192.png", apple: "/mygt-apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#ffffff" }, { media: "(prefers-color-scheme: dark)", color: "#111a28" }],
  width: "device-width", initialScale: 1, viewportFit: "cover",
};

export default function MyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
