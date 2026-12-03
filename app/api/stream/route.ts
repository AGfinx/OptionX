import { NextRequest } from 'next/server';
import { getPlatformStore } from '@/server/db/platformStore';
import { getRequestContext } from '@/server/http/apiContext';
import { getRuntimeModeSnapshot } from '@/server/system/systemService';

export const dynamic = 'force-dynamic';

/**
 * Cloudflare-Workers-safe Server-Sent Events stream:
 * Sends immediate state + retry directive and closes gracefully after 25s
 * so Worker isolates never hit long-lived connection limits; EventSource reconnects automatically.
 */
export async function GET(req: NextRequest) {
  const { user } = getRequestContext(req);
  const store = getPlatformStore();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      const safeEnqueue = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
        }
      };

      const send = (type: string, payload: unknown) => {
        safeEnqueue(`event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`);
      };

      safeEnqueue('retry: 8000\n\n');
      send('mode_change', getRuntimeModeSnapshot());

      const listener = (ev: { type: string; payload: unknown }) => {
        const p = ev.payload as { orgId?: string } | null;
        if (p?.orgId && (!user || p.orgId !== user.orgId)) {
          return;
        }
        send(ev.type, ev.payload);
      };

      store.sseListeners.add(listener);

      const heartbeat = setInterval(() => {
        safeEnqueue(': heartbeat\n\n');
      }, 10_000);

      // Cleanly recycle SSE stream before Cloudflare Worker idle/wall limits
      const maxWindowTimer = setTimeout(() => {
        cleanup();
      }, 25_000);

      const cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        clearTimeout(maxWindowTimer);
        store.sseListeners.delete(listener);
        try {
          controller.close();
        } catch {
          // Ignore already closed stream
        }
      };

      req.signal.addEventListener('abort', cleanup);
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
