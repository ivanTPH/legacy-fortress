import type { Metadata, Viewport } from "next";
import UatEnvironmentBanner from "../components/internal/UatEnvironmentBanner";
import TestPersonaBanner from "../components/internal/TestPersonaBanner";
import { getRobotsPolicy } from "../lib/environment/appEnvironment";
import { APP_LOCK_EARLY_SCRIPT } from "../lib/auth/appLock";
import "./globals.css";
import "./v3-primitives.css";
import "./v3-screens.css";

export const metadata: Metadata = {
  title: "Legacy Fortress",
  description: "Estate and executor vault for personal, financial, legal, and digital records.",
  icons: {
    icon: [
      { url: "/brand/favicon.png", sizes: "32x32", type: "image/png" },
      { url: "/brand/logo.png", sizes: "1024x1024", type: "image/png" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
      { url: "/brand/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
    shortcut: ["/brand/favicon.png"],
  },
  robots: getRobotsPolicy(),
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Decide the Face ID lock before the Vault is drawn (owner, 16 Dec 2026). */}
        <script dangerouslySetInnerHTML={{ __html: APP_LOCK_EARLY_SCRIPT }} />
      </head>
      <body className="antialiased">
        <UatEnvironmentBanner />
        {children}
        <TestPersonaBanner />
      </body>
    </html>
  );
}
