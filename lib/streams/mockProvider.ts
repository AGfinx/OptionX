import { Observable, interval, map, startWith } from 'rxjs';
import { createSeededRng } from '@/lib/mock/seedData';
import type {
  ConnectionState,
  StreamEnvelope,
  TelemetrySnapshot,
} from '@/lib/schemas/cockpit';

export interface MarketStreamProvider {
  telemetry$: (cadenceMs?: number) => Observable<StreamEnvelope<Partial<TelemetrySnapshot>>>;
  marketTick$: (
    cadenceMs?: number
  ) => Observable<
    StreamEnvelope<{
      btcSpotDeltaPct: number;
      ethSpotDeltaPct: number;
      ivJitter: number;
      rvJitter: number;
      seedStep: number;
    }>
  >;
}

/**
 * Deterministic RxJS mock stream provider.
 * Replaceable with WebSocket or gRPC-Web adapters implementing MarketStreamProvider
 * without altering UI components.
 */
export function createMockStreamProvider(seed = 20261203): MarketStreamProvider {
  const rng = createSeededRng(seed);

  return {
    telemetry$: (cadenceMs = 1500) =>
      interval(cadenceMs).pipe(
        startWith(0),
        map((seq) => {
          const now = new Date().toISOString();
          const jitterSpike = seq > 0 && seq % 19 === 0 ? 18 : 0;
          const payload: Partial<TelemetrySnapshot> = {
            feedLatencyUs: Math.round(165 + rng() * 38 + jitterSpike),
            udpMulticastUs: Math.round(54 + rng() * 16),
            hyperIvLatencyMs: Number((1.28 + rng() * 0.34).toFixed(2)),
            ophrLatencyMs: Number((8.9 + rng() * 1.9).toFixed(2)),
            gpuUtilization: Math.round(42 + rng() * 12),
            packetRate: Math.round(142000 + rng() * 14000),
            jitterUs: Math.round(10 + rng() * 11 + jitterSpike * 0.4),
            connectionState: 'connected' as ConnectionState,
          };

          return {
            topic: 'telemetry.snapshot',
            sequence: seq + 1,
            emittedAt: now,
            receivedAt: now,
            source: 'mock-dpdk-telemetry-sim',
            staleAfterMs: 3000,
            payload,
          };
        })
      ),

    marketTick$: (cadenceMs = 2200) =>
      interval(cadenceMs).pipe(
        startWith(0),
        map((seq) => {
          const now = new Date().toISOString();
          return {
            topic: 'market.options.tick',
            sequence: seq + 1,
            emittedAt: now,
            receivedAt: now,
            source: 'mock-deribit-cboe-perp-sim',
            staleAfterMs: 2500,
            payload: {
              btcSpotDeltaPct: (rng() - 0.5) * 0.0024,
              ethSpotDeltaPct: (rng() - 0.5) * 0.0032,
              ivJitter: (rng() - 0.5) * 0.0028,
              rvJitter: (rng() - 0.5) * 0.002,
              seedStep: seq + 1,
            },
          };
        })
      ),
  };
}
