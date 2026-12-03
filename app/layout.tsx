import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  applicationName: "The Jane Protocol",
  appleWebApp: { capable: true, title: "Jane Protocol", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png", icon: "/icons/book-192.png" },
  title: "The Jane Protocol — The Reading Room",
  description: "An illustrated book, a quiet room. Read all 125 pages of The Jane Protocol in an immersive book experience.",
};

export const viewport: Viewport = { themeColor: "#eee9df", viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
