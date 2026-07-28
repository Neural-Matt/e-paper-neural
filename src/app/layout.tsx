import type { Metadata } from "next";
import { Merriweather, Source_Sans_3 } from "next/font/google";
import { AppShell } from "@/components/layout/AppShell";
import { ToastProvider } from "@/components/ui/Toast";
import { DemoStoreProvider } from "@/state/demo-store";
import { UiPreferencesProvider } from "@/state/ui-preferences";
import { OnboardingModal } from "@/components/experience/OnboardingModal";
import "./globals.css";

const merriweather = Merriweather({
  variable: "--font-merriweather",
  subsets: ["latin"],
  weight: ["400", "700", "900"],
});

const sourceSans = Source_Sans_3({
  variable: "--font-source-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Titan Brief",
  description: "Executive intelligence platform for daily decision-making.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${merriweather.variable} ${sourceSans.variable} h-full antialiased`}>
      <body className="min-h-full bg-[#f3f1ea] text-slate-900 font-sans">
        <ToastProvider>
          <UiPreferencesProvider>
            <DemoStoreProvider>
              <AppShell>{children}</AppShell>
              <OnboardingModal />
            </DemoStoreProvider>
          </UiPreferencesProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
