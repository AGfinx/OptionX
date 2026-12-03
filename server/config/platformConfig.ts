import type { OperatingMode, PlatformFeatureFlags } from '@/server/types/domain';

export type EnvironmentName = 'development' | 'staging' | 'production' | 'test';

export type PlatformEnvironmentConfig = {
  environment: EnvironmentName;
  appBaseUrl: string;
  apiBaseUrl: string;
  realtimeWsUrl: string;
  corsAllowedOrigins: string[];
  databaseConfigured: boolean;
  redisConfigured: boolean;
  defaultOperatingMode: OperatingMode;
  featureFlags: PlatformFeatureFlags;
  liveTradingVenue: 'deribit';
  liveTradingAllowedAssets: Array<'BTC' | 'ETH'>;
  sessionTtlSeconds: number;
  refreshTtlSeconds: number;
};

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return value.toLowerCase() === 'true' || value === '1';
}

export function getPlatformEnvironmentConfig(): PlatformEnvironmentConfig {
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const appEnv = (process.env.HYPERIV_ENV ?? nodeEnv) as EnvironmentName;

  const defaultUrls: Record<
    EnvironmentName,
    { app: string; api: string; ws: string }
  > = {
    development: {
      app: 'http://localhost:3000',
      api: 'http://localhost:3000/api',
      ws: 'ws://localhost:3000/api/stream',
    },
    test: {
      app: 'http://localhost:3000',
      api: 'http://localhost:3000/api',
      ws: 'ws://localhost:3000/api/stream',
    },
    staging: {
      app: 'https://staging.your-domain.example',
      api: 'https://api.your-domain.example',
      ws: 'wss://stream.your-domain.example',
    },
    production: {
      app: 'https://app.your-domain.example',
      api: 'https://api.your-domain.example',
      ws: 'wss://stream.your-domain.example',
    },
  };

  const preset = defaultUrls[appEnv] ?? defaultUrls.development;
  const appBaseUrl = process.env.APP_BASE_URL ?? preset.app;
  const apiBaseUrl = process.env.API_BASE_URL ?? preset.api;
  const realtimeWsUrl = process.env.REALTIME_WS_URL ?? preset.ws;

  const corsRaw = process.env.CORS_ALLOWED_ORIGINS ?? appBaseUrl;
  const corsAllowedOrigins = corsRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    environment: appEnv,
    appBaseUrl,
    apiBaseUrl,
    realtimeWsUrl,
    corsAllowedOrigins,
    databaseConfigured: Boolean(process.env.DATABASE_URL),
    redisConfigured: Boolean(process.env.REDIS_URL),
    // Safety invariant: always defaults to READ_ONLY
    defaultOperatingMode: 'READ_ONLY',
    featureFlags: {
      paperTradingEnabled: parseBool(process.env.FEATURE_PAPER_TRADING, true),
      // Safety invariant: controlled live trading is ALWAYS disabled unless explicitly enabled server-side
      controlledLiveTradingEnabled: parseBool(
        process.env.FEATURE_CONTROLLED_LIVE_TRADING,
        false
      ),
      adminConsoleEnabled: parseBool(process.env.FEATURE_ADMIN_CONSOLE, true),
    },
    liveTradingVenue: 'deribit',
    liveTradingAllowedAssets: ['BTC', 'ETH'],
    sessionTtlSeconds: Number(process.env.SESSION_TTL_SECONDS ?? 900), // 15m short-lived session
    refreshTtlSeconds: Number(process.env.REFRESH_TTL_SECONDS ?? 86400 * 7), // 7d rotating refresh
  };
}
