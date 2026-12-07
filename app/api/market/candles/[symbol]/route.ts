import { NextRequest, NextResponse } from 'next/server';
import { marketDataAdapter } from '@/server/market/marketDataAdapter';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ symbol: string }> }
) {
  const { symbol } = await context.params;
  const timeframe = req.nextUrl.searchParams.get('timeframe') ?? '1h';
  const limit = Number(req.nextUrl.searchParams.get('limit') ?? '60');
  try {
    const candles = await marketDataAdapter.getCandles(
      decodeURIComponent(symbol),
      timeframe,
      Number.isFinite(limit) ? limit : 60
    );
    return NextResponse.json({
      symbol: decodeURIComponent(symbol),
      timeframe,
      dataSource: candles[0]?.dataSource ?? 'PAPER MARKET',
      candles,
    });
  } catch (err) {
    return NextResponse.json(
      {
        code: 'MARKET_DATA_UNAVAILABLE',
        error: err instanceof Error ? err.message : 'Candles unavailable',
      },
      { status: 503 }
    );
  }
}
