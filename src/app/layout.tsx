import type { Metadata } from "next";
import { Inter, Newsreader } from "next/font/google";
import { ToastProvider } from "@/components/ui/Toast";
import { UiPreferencesProvider } from "@/state/ui-preferences";
import { WorkspaceGate } from "@/state/workspace-gate";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "Titan Brief",
  description: "AI command centre for daily executive decisions.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${newsreader.variable} h-full antialiased`}>
      <body className="min-h-full font-sans">
        <ToastProvider>
          <UiPreferencesProvider>
            <WorkspaceGate>{children}</WorkspaceGate>
          </UiPreferencesProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
