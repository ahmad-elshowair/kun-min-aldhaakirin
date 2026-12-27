import Navbar from "@/components/layout/Navbar";
import { ThemeProvider } from "@/components/layout/theme-provider";
import type { Metadata } from "next";

import { geistMono, geistSans } from "@/lib/fonts";
import "./globals.css";
import LanguageInitializer from "@/components/layout/LanguageInitializer";

// ── METADATA ─────────────────────────────────────────────

const SITE_NAME = "Kun Min Aldhaakirin";
const SITE_TITLE = "Kun Min Aldhaakirin — كن من الذاكرين";
const SITE_DESCRIPTION =
  "Daily Islamic adhkar, verified Hadith citations, Hisn al-Muslim chapters, and a grounded AI Dhikr Finder — offline-ready in Arabic and English.";
const OG_IMAGE = "/images/og-image.png";

function getMetadataBase(): URL {
  if (process.env.NEXT_PUBLIC_SITE_URL) {
    return new URL(process.env.NEXT_PUBLIC_SITE_URL);
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return new URL(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  }
  if (process.env.VERCEL_URL) {
    return new URL(`https://${process.env.VERCEL_URL}`);
  }
  return new URL("http://localhost:3000");
}

export const metadata: Metadata = {
  metadataBase: getMetadataBase(),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  openGraph: {
    type: "website",
    url: "/",
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [
      {
        url: OG_IMAGE,
        width: 1200,
        height: 630,
        alt: SITE_TITLE,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [OG_IMAGE],
  },
  manifest: "/site.webmanifest",
  icons: {
    icon: [
      {
        url: "/icons/favicon-32.png",
        sizes: "32x32",
        type: "image/png",
      },
      {
        url: "/icons/favicon-16.png",
        sizes: "16x16",
        type: "image/png",
      },
    ],
    apple: {
      url: "/icons/apple-touch-icon.png",
      sizes: "180x180",
      type: "image/png",
    },
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
        suppressHydrationWarning
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <LanguageInitializer />
          <Navbar />
          <main className="flex flex-col items-center justify-center flex-grow">
            {children}
          </main>
        </ThemeProvider>
      </body>
    </html>
  );
}
