import type { Metadata } from 'next';
import React from 'react';
import './globals.css';
import { CockpitShell } from '@/components/shell/CockpitShell';

export const metadata: Metadata = {
  title: 'OptionX — Simulated Volatility Arbitrage & AI Option Pricing Cockpit',
  description:
    'Institutional-grade simulated & research-only frontend on OptionX for HyperIV 3D volatility surfaces, OPHR multi-agent hedging, pricing arbitrage analytics, and stress margin monitoring.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body>
        <CockpitShell>{children}</CockpitShell>
      </body>
    </html>
  );
}
