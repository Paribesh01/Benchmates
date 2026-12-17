import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { Suspense } from "react";
import { Sidebar } from "@/components/Sidebar";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const mono = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"] });
const grotesk = Space_Grotesk({ variable: "--font-grotesk", subsets: ["latin"], weight: ["600"] });

export const metadata: Metadata = {
  title: "Cadre: AI teammates that get work done",
  description: "Hire AI Bots with their own job, memory and approval gates. Powered by AgentOS.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable} ${grotesk.variable} h-full antialiased`}>
      <body className="h-full flex bg-canvas text-ink">
        <Suspense fallback={<aside className="w-66 shrink-0 bg-side border-r border-line" />}>
          <Sidebar />
        </Suspense>
        <main className="flex-1 min-w-0 h-full overflow-hidden flex flex-col">{children}</main>
      </body>
    </html>
  );
}
