import "./globals.css";
import type { Metadata, Viewport } from "next";
import SwRegister from "./sw-register";
export const metadata: Metadata = {
  title: "Darien Games",
  description: "Darien Games 休闲小游戏合集",
  applicationName: "Darien Games",
  appleWebApp: { capable: true, title: "Darien Games", statusBarStyle: "black-translucent" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
  other: { "mobile-web-app-capable": "yes" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, userScalable: false, viewportFit: "cover", themeColor: "#2a5ad8" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="zh-CN"><body>{children}<SwRegister /></body></html>);
}
