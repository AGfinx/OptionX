import type { Metadata } from 'next';
import React from 'react';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import './globals.css';
import { CockpitShell } from '@/components/shell/CockpitShell';

export const metadata: Metadata = {
  title: 'OptionX — Simulated Volatility Arbitrage & AI Option Pricing Cockpit',
  description:
    'Institutional-grade simulated & research-only frontend on OptionX for HyperIV 3D volatility surfaces, OPHR multi-agent hedging, pricing arbitrage analytics, and stress margin monitoring.',
  icons: {
    icon: '/optionx-logo-mark.png',
    shortcut: '/optionx-logo-mark.png',
    apple: '/optionx-logo-mark.png',
  },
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
