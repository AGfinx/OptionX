import { NextResponse } from 'next/server';
import { getRuntimeModeSnapshot } from '@/server/system/systemService';

export async function GET() {
  const mode = getRuntimeModeSnapshot();
  return NextResponse.json({
    status: 'ok',
    service: 'optionx-cockpit-gateway',
    operatingMode: mode.operatingMode,
    timestamp: new Date().toISOString(),
  });
}
