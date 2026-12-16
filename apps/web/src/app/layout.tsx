import { SerwistProvider } from "@serwist/turbopack/react";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import { PwaProvider } from "@/components/pwa-provider";

import "./globals.css";

const APP_NAME = "Г.Р.У.Ш.А.";
const APP_DESCRIPTION =
  "Приватный self-hosted мессенджер для друзей и небольших команд: роли, медиа, слайды и умный ввод дат.";

export const metadata: Metadata = {
  title: {
    default: "Г.Р.У.Ш.А. · PEAR",
    template: "%s · Г.Р.У.Ш.А.",
  },
  description: APP_DESCRIPTION,
  applicationName: APP_NAME,
  robots: { index: false, follow: false },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: APP_NAME,
  },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#0b0e09",
  colorScheme: "dark",
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="ru">
      <body>
        <SerwistProvider swUrl="/serwist/sw.js">
          <PwaProvider>{children}</PwaProvider>
        </SerwistProvider>
      </body>
    </html>
  );
}
