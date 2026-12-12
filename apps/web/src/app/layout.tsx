import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Г.Р.У.Ш.А. · PEAR",
    template: "%s · Г.Р.У.Ш.А.",
  },
  description:
    "Приватный self-hosted мессенджер для друзей и небольших команд: роли, медиа, слайды и умный ввод дат.",
  applicationName: "Г.Р.У.Ш.А.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#0b0e09",
  colorScheme: "dark",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
