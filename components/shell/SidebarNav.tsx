'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Activity,
  Bot,
  Box,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  Scale,
  ShieldAlert,
} from 'lucide-react';
import React from 'react';
import { useCockpitStore } from '@/state/useCockpitStore';
import { usePlatformStore } from '@/state/usePlatformStore';

export const NAV_ITEMS = [
  { href: '/', label: 'Dashboard', short: 'Cockpit', key: '1', icon: LayoutDashboard },
  { href: '/hyperiv', label: 'HyperIV', short: 'Surface', key: '2', icon: Box },
  { href: '/ophr', label: 'OPHR', short: 'Agents', key: '3', icon: Bot },
  { href: '/pricing', label: 'Pricing', short: 'Arbitrage', key: '4', icon: Scale },
  { href: '/risk', label: 'Risk', short: 'Margin', key: '5', icon: ShieldAlert },
  { href: '/diagnostics', label: 'Diagnostics', short: 'Telemetry', key: '6', icon: Activity },
] as const;

export function SidebarNav() {
  const pathname = usePathname();
  const collapsed = useCockpitStore((s) => s.sidebarCollapsed);
  const setCollapsed = useCockpitStore((s) => s.setSidebarCollapsed);
  const selectedSymbol = useCockpitStore((s) => s.selectedSymbol);
  const operatingMode = usePlatformStore((s) => s.operatingMode);

  return (
    <aside
      aria-label="Primary Module Navigation"
      className={`border-r border-[var(--border)] bg-[var(--bg-panel)] flex flex-col justify-between transition-all shrink-0 ${
        collapsed ? 'w-12' : 'w-12 sm:w-48'
      }`}
    >
      <div className="p-1.5 space-y-1">
        <div
          className={`flex items-center ${
            collapsed ? 'justify-center' : 'justify-center sm:justify-between sm:px-1.5'
          } py-1 border-b border-[var(--border-subtle)]`}
        >
          <Link
            href="/"
            aria-label="OptionX Navigation Home"
            className="flex items-center gap-2 min-w-0 focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--cyan-hyperiv)] rounded-sm"
          >
            <Image
              src="/optionx-logo-mark.png"
              alt="OptionX logo"
              width={26}
              height={26}
              unoptimized
              className="h-[24px] w-[24px] md:h-[26px] md:w-[26px] object-contain shrink-0"
            />
            {!collapsed && (
              <span className="hidden sm:inline font-semibold tracking-wider text-xs text-[var(--text-primary)] truncate">
                OPTIONX
              </span>
            )}
          </Link>
        </div>

        <div className="flex items-center justify-between px-1.5 py-1">
          {!collapsed && (
            <span className="hidden sm:inline text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Modules
            </span>
          )}
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--cyan-hyperiv)] hover:bg-[var(--bg-elevated)] mx-auto sm:mx-0 sm:ml-auto"
          >
            {collapsed ? (
              <ChevronRight className="h-3.5 w-3.5" />
            ) : (
              <ChevronLeft className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        <nav className="space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const active =
              item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                title={`${item.label} (Key ${item.key})`}
                className={`flex items-center justify-center sm:justify-between rounded px-2 py-1.5 text-xs transition-colors border ${
                  active
                    ? 'border-[var(--cyan-hyperiv)]/50 bg-[var(--cyan-muted)] text-[var(--cyan-hyperiv)] font-medium'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span
                    className={
                      collapsed
                        ? 'sr-only'
                        : 'sr-only sm:not-sr-only sm:inline truncate'
                    }
                  >
                    {item.label}
                  </span>
                </span>
                {!collapsed && (
                  <kbd className="hidden sm:inline rounded border border-[var(--border)] bg-[var(--bg-base)] px-1 text-[10px] font-mono-num text-[var(--text-muted)]">
                    {item.key}
                  </kbd>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      {!collapsed && (
        <div className="hidden sm:block p-2 border-t border-[var(--border-subtle)] text-[11px] space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            Linked Contract
          </div>
          <div className="font-mono-num text-[var(--cyan-hyperiv)] truncate">
            {selectedSymbol || 'Discovering...'}
          </div>
          <div className="text-[10px] text-[var(--text-muted)]">
            {operatingMode === 'PAPER_TRADING'
              ? 'Paper Trading (Simulated Only)'
              : operatingMode === 'CONTROLLED_LIVE_TRADING'
                ? 'Controlled Live (Restricted)'
                : operatingMode === 'HALTED'
                  ? 'System Halted'
                  : 'Read-Only Public Data · No Execution'}
          </div>
        </div>
      )}
    </aside>
  );
}
