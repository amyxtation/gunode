import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { GunodeProvider } from "@/context/GunodeContext";
import { AppShell } from "@/components/AppShell";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Gunode — Network Documentation, IPAM & Monitoring",
  description:
    "Unified network topology, IP address management, encrypted credentials, and live monitoring.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <body className="antialiased">
        <GunodeProvider>
          <AppShell>{children}</AppShell>
        </GunodeProvider>
      </body>
    </html>
  );
}
