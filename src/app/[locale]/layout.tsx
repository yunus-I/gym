import PwaRegister from "@/components/pwa/PwaRegister";
import type { Metadata, Viewport } from "next";
import { Inter, Noto_Sans_Ethiopic } from "next/font/google";
import "../globals.css";
import { routing } from "@/i18n/routing";
import { notFound } from "next/navigation";
import { Providers } from "@/components/Providers";
import { getMessages } from "next-intl/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import Sidebar from "@/components/Sidebar";
import TopBar from "@/components/TopBar";
import BackgroundSlideshow from "@/components/BackgroundSlideshow";
import { MobileMenuProvider } from "@/components/MobileMenuContext";
import type { Locale, IntlProviderMessages } from "@/types/app";

export const metadata: Metadata = {
  title: "GymOS Pro - Gym Management System",
  description: "A professional offline-first gym management system for desktop and mobile.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "GymOS Pro",
  },
  icons: {
    icon: [
      { url: "/icons/favicon.png", sizes: "64x64", type: "image/png" },
      { url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" }
    ],
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#0B0B0B",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  fallback: ["system-ui", "sans-serif"],
  display: "swap",
});

const notoSansEthiopic = Noto_Sans_Ethiopic({
  subsets: ["ethiopic"],
  variable: "--font-noto-ethiopic",
  fallback: ["sans-serif"],
  display: "swap",
});

export default async function RootLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await getServerSession(authOptions);

  // Ensure that the incoming `locale` is valid
  if (!routing.locales.includes(locale as Locale)) {
    notFound();
  }

  const messages = (await getMessages()) as IntlProviderMessages;
  const validatedLocale = locale as Locale;

  return (
    <html lang={validatedLocale} className={`h-full antialiased ${inter.variable} ${notoSansEthiopic.variable}`} suppressHydrationWarning>
      <body className="min-h-full flex flex-col font-sans text-white relative">
        <PwaRegister />
        <div className="fixed inset-0 z-0 bg-[#0B0B0B]">
          <BackgroundSlideshow />
          <div className="absolute inset-0 bg-black/80" />
        </div>
        <Providers messages={messages} locale={validatedLocale}>
          <MobileMenuProvider>
            <div className="flex flex-col min-h-screen relative z-10">
              {session && <TopBar />}
              <div className="flex flex-1">
                {session && <Sidebar />}
                <main className={`flex-1 transition-all duration-300 min-h-screen ${session ? 'pt-[56px] p-6 md:pl-[260px]' : ''}`}>
                  {children}
                </main>
              </div>
            </div>
          </MobileMenuProvider>
        </Providers>
      </body>
    </html>
  );
}
