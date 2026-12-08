import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'OptionX API',
    version: '0.1.0',
    description:
      'OptionX — Simulated Research-Only Institutional AI Option-Pricing & Volatility-Arbitrage Platform. Defaults to READ_ONLY mode. Live trading requires authentication, MFA, allowlisting, and feature flags.',
  },
  servers: [
    { url: 'http://localhost:3000/api', description: 'Local development' },
  ],
  paths: {
    '/health': {
      get: {
        summary: 'Liveness check',
        tags: ['System'],
        responses: {
          '200': {
            description: 'Service is healthy',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    status: { type: 'string' },
                    service: { type: 'string' },
                    operatingMode: { type: 'string' },
                    timestamp: { type: 'string' },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/ready': {
      get: {
        summary: 'Readiness & audit chain integrity',
        tags: ['System'],
        responses: {
          '200': {
            description: 'Readiness status',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ready: { type: 'boolean' },
                    environment: { type: 'string' },
                    operatingMode: { type: 'string' },
                    auditIntegrity: {
                      type: 'object',
                      properties: {
                        valid: { type: 'boolean' },
                        checkedCount: { type: 'integer' },
                      },
                    },
                    timestamp: { type: 'string' },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/auth/login': {
      post: {
        summary: 'Password authentication; issues HTTP-only session/refresh cookies',
        tags: ['Auth'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Session established' },
          '401': { description: 'Invalid credentials' },
        },
      },
    },
    '/auth/mfa': {
      post: {
        summary: 'Verify 6-digit MFA code for sensitive actions',
        tags: ['Auth'],
        responses: {
          '200': { description: 'MFA verified' },
          '400': { description: 'Invalid MFA code' },
        },
      },
    },
    '/auth/session': {
      get: {
        summary: 'Returns current authenticated user, org, mode, and feature flags',
        tags: ['Auth'],
        responses: {
          '200': { description: 'Session context' },
          '401': { description: 'Not authenticated' },
        },
      },
    },
    '/system/mode': {
      get: {
        summary: 'Inspect operating mode',
        tags: ['System'],
        responses: {
          '200': {
            description: 'Current operating mode',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    operatingMode: {
                      type: 'string',
                      enum: ['READ_ONLY', 'PAPER_TRADING', 'CONTROLLED_LIVE_TRADING', 'HALTED'],
                    },
                  },
                },
              },
            },
          },
        },
      },
      post: {
        summary: 'Switch operating mode (RBAC/MFA-enforced)',
        tags: ['System'],
        responses: {
          '200': { description: 'Mode switched' },
          '403': { description: 'Forbidden' },
        },
      },
    },
    '/system/halt': {
      post: {
        summary: 'Global Kill Switch — HALTED mode + halt all strategies',
        tags: ['System'],
        responses: {
          '200': { description: 'System halted' },
          '403': { description: 'Forbidden' },
        },
      },
    },
    '/orders': {
      get: {
        summary: 'List org orders',
        tags: ['Orders'],
        responses: {
          '200': {
            description: 'List of orders',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    orders: { type: 'array' },
                  },
                },
              },
            },
          },
        },
      },
      post: {
        summary: 'Submit an idempotent order through the 19-check risk engine',
        tags: ['Orders'],
        description:
          'Add ?dry-run=true to run all risk checks and preview without creating an order.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['instrument', 'side', 'quantity', 'orderType'],
                properties: {
                  idempotencyKey: { type: 'string' },
                  clientOrderId: { type: 'string' },
                  strategyId: { type: 'string' },
                  instrument: { type: 'string' },
                  side: { type: 'string', enum: ['BUY', 'SELL'] },
                  quantity: { type: 'number' },
                  orderType: { type: 'string', enum: ['LIMIT', 'MARKET', 'STOP'] },
                  limitPrice: { type: 'number' },
                  stopPrice: { type: 'number' },
                  timeInForce: { type: 'string', enum: ['GTC', 'IOC', 'FOK'] },
                  reduceOnly: { type: 'boolean' },
                  dryRun: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Dry-run preview or order created' },
          '201': { description: 'Order created' },
          '400': { description: 'Validation error' },
          '403': { description: 'MFA or permission required' },
          '422': { description: 'Order rejected by risk engine' },
          '429': { description: 'Rate limited' },
        },
      },
    },
    '/orders/{id}/approve': {
      post: {
        summary: 'Approve or reject a PENDING_APPROVAL order',
        tags: ['Orders'],
        responses: {
          '200': { description: 'Order approved/rejected' },
          '403': { description: 'Forbidden' },
          '404': { description: 'Order not found' },
        },
      },
    },
    '/orders/{id}/cancel': {
      post: {
        summary: 'Cancel an open order',
        tags: ['Orders'],
        responses: {
          '200': { description: 'Order cancelled' },
          '404': { description: 'Order not found' },
        },
      },
    },
    '/portfolio': {
      get: {
        summary: 'Fetch account, positions, fills, risk limits, reconciliation',
        tags: ['Portfolio'],
        responses: {
          '200': { description: 'Portfolio data' },
        },
      },
      post: {
        summary: 'Run or resolve reconciliation',
        tags: ['Portfolio'],
        responses: {
          '200': { description: 'Reconciliation result' },
        },
      },
    },
    '/strategies': {
      get: {
        summary: 'List strategies',
        tags: ['Strategies'],
        responses: {
          '200': { description: 'List of strategies' },
        },
      },
      patch: {
        summary: 'Update strategy lifecycle state',
        tags: ['Strategies'],
        responses: {
          '200': { description: 'Strategy updated' },
        },
      },
    },
    '/audit': {
      get: {
        summary: 'Inspect hash-chained audit events; ?export=json for download',
        tags: ['Audit'],
        responses: {
          '200': { description: 'Audit events + integrity' },
          '401': { description: 'Not authenticated' },
          '403': { description: 'Missing view_audit permission' },
        },
      },
    },
    '/audit/verify': {
      get: {
        summary: 'Verify SHA-256 hash-chained audit log integrity',
        tags: ['Audit'],
        responses: {
          '200': {
            description: 'Chain integrity result',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    valid: { type: 'boolean' },
                    checkedCount: { type: 'integer' },
                    verifiedAt: { type: 'string' },
                    orgId: { type: 'string' },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/admin': {
      get: {
        summary: 'Admin console risk limits & org allowlist controls',
        tags: ['Admin'],
        responses: {
          '200': { description: 'Admin config' },
          '403': { description: 'Forbidden' },
        },
      },
      patch: {
        summary: 'Update risk limits or org allowlist',
        tags: ['Admin'],
        responses: {
          '200': { description: 'Config updated' },
          '403': { description: 'Forbidden' },
        },
      },
    },
    '/stream': {
      get: {
        summary: 'SSE stream — real-time platform events (mode_change, order_update, audit_event)',
        tags: ['System'],
        responses: {
          '200': { description: 'SSE event stream' },
        },
      },
    },
  },
  tags: [
    { name: 'System', description: 'Health, readiness, operating mode, kill switch' },
    { name: 'Auth', description: 'Authentication, MFA, session management' },
    { name: 'Orders', description: 'Order submission, approval, cancellation' },
    { name: 'Portfolio', description: 'Accounts, positions, fills, reconciliation' },
    { name: 'Strategies', description: 'Strategy lifecycle management' },
    { name: 'Audit', description: 'Hash-chained audit log and integrity verification' },
    { name: 'Admin', description: 'Risk limits, org allowlist, feature flags' },
  ],
};

export async function GET() {
  return NextResponse.json(openapi, {
    headers: {
      'Content-Type': 'application/vnd.oai.openapi+json; version=3.0.3',
    },
  });
}
