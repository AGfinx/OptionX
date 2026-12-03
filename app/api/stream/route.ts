import { NextRequest } from 'next/server';
import { getPlatformStore } from '@/server/db/platformStore';
import { getRequestContext } from '@/server/http/apiContext';
import { getRuntimeModeSnapshot } from '@/server/system/systemService';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { user } = getRequestContext(req);
  const store = getPlatformStore();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      const send = (type: string, payload: unknown) => {
        controller.enqueue(
          encoder.encode(`event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`)
        );
      };

      send('mode_change', getRuntimeModeSnapshot());

      const listener = (ev: { type: string; payload: unknown }) => {
        // Enforce tenant isolation on SSE events when payload has orgId
        const p = ev.payload as { orgId?: string } | null;
        if (p?.orgId && (!user || p.orgId !== user.orgId)) {
          return;
        }
        send(ev.type, ev.payload);
      };

      store.sseListeners.add(listener);
      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': heartbeat\n\n'));
        } catch {
          clearInterval(heartbeat);
        }
      }, 15_000);

      req.signal.addEventListener('abort', () => {
        clearInterval(heartbeat);
        store.sseListeners.delete(listener);
        try {
          controller.close();
        } catch {
          // Ignore close errors
        }
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
