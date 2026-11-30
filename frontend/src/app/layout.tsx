import type { Metadata } from "next";
import { Manrope } from "next/font/google";
import type { ReactNode } from "react";
import Nav from "@/components/Nav";
import { isDeployed } from "@/lib/config";
import { SeedProvider } from "@/lib/seed";
import { pageSnapshot } from "@/lib/server/indexer";
import Providers from "./providers";
import "./globals.css";

const manrope = Manrope({ subsets: ["latin"], weight: ["400", "500", "700", "800"], variable: "--font-manrope", display: "swap" });

export const metadata: Metadata = {
  title: "BidaFlux",
  description: "Merchants list products in Dutch auctions; buyers on multiple chains compete and one wins. Coordinated by Reactive.",
};

// Rendered per request so the HTML carries the server log index's latest data (see lib/seed.tsx).
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: ReactNode }) {
  const snapshot = isDeployed ? await pageSnapshot() : null;
  return (
    <html lang="en" className={manrope.variable}>
      <body>
        <Providers>
          <SeedProvider snapshot={snapshot} now={Math.floor(Date.now() / 1000)}>
            <a className="skip" href="#main">Skip to content</a>
            <Nav />
            <main id="main">{children}</main>
          </SeedProvider>
        </Providers>
      </body>
    </html>
  );
}
