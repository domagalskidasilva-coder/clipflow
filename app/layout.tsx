import type { Metadata } from "next";
import localFont from "next/font/local";
import { AppShell } from "@/components/app-shell";
import "./globals.css";

const manrope = localFont({
  src: "../assets/fonts/Manrope.ttf",
  variable: "--font-manrope",
  display: "swap",
});

const bebasNeue = localFont({
  src: "../assets/fonts/BebasNeue-Regular.ttf",
  variable: "--font-bebas",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ClipFlow — transforme conversas em clips",
  description: "Encontre, edite e exporte os melhores momentos dos seus vídeos.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" data-scroll-behavior="smooth" suppressHydrationWarning>
      <body className={`${manrope.variable} ${bebasNeue.variable}`}>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
