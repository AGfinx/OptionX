import { NextRequest, NextResponse } from 'next/server';
import { marketDataAdapter } from '@/server/market/marketDataAdapter';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ underlying: string }> }
) {
  const { underlying } = await context.params;
  const upper = decodeURIComponent(underlying).toUpperCase();
  if (upper !== 'BTC' && upper !== 'ETH') {
    return NextResponse.json(
      { code: 'INVALID_UNDERLYING', error: 'Supported underlyings: BTC, ETH' },
      { status: 400 }
    );
  }
  try {
    const contracts = await marketDataAdapter.getOptionChain(upper);
    return NextResponse.json({
      underlying: upper,
      dataSource: contracts[0]?.dataSource ?? 'PAPER MARKET',
      contracts,
    });
  } catch (err) {
    return NextResponse.json(
      {
        code: 'MARKET_DATA_UNAVAILABLE',
        error: err instanceof Error ? err.message : 'Option chain unavailable',
      },
      { status: 503 }
    );
  }
}
