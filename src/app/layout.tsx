import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { Sidebar } from "@/components/Sidebar";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Bot HQ: AI teammates that get work done",
  description: "Hire AI Bots with their own job, memory and approval gates. Powered by AgentOS.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="h-full flex bg-canvas text-ink">
        <Suspense fallback={<aside className="w-64 shrink-0 bg-side" />}>
          <Sidebar />
        </Suspense>
        <main className="flex-1 min-w-0 h-full overflow-hidden flex flex-col">{children}</main>
      </body>
    </html>
  );
}
