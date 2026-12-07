import { NextRequest, NextResponse } from 'next/server';
import { marketDataAdapter } from '@/server/market/marketDataAdapter';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ symbol: string }> }
) {
  const { symbol } = await context.params;
  try {
    const quote = await marketDataAdapter.getQuote(decodeURIComponent(symbol));
    return NextResponse.json({ quote });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Quote unavailable';
    const isInvalid = msg.startsWith('INVALID_INSTRUMENT');
    return NextResponse.json(
      { code: isInvalid ? 'INVALID_INSTRUMENT' : 'MARKET_DATA_UNAVAILABLE', error: msg },
      { status: isInvalid ? 404 : 503 }
    );
  }
}
