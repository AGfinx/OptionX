/**
 * Standardized API error responses.
 * Every error returned by the platform includes a correlationId and timestamp
 * so support/incident response can trace issues end-to-end.
 */
import { NextResponse } from 'next/server';

export type ApiErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RISK_BLOCKED'
  | 'RATE_LIMITED'
  | 'CSRF_REJECTED'
  | 'INTERNAL_ERROR'
  | 'SERVICE_UNAVAILABLE';

export interface ApiErrorResponse {
  error: {
    code: ApiErrorCode;
    message: string;
    correlationId: string;
    timestamp: string;
    field?: string;
    retryAfterMs?: number;
  };
}

export function apiError(
  params: {
    code: ApiErrorCode;
    message: string;
    status: number;
    correlationId?: string;
    field?: string;
    retryAfterMs?: number;
  }
): NextResponse<ApiErrorResponse> {
  return NextResponse.json(
    {
      error: {
        code: params.code,
        message: params.message,
        correlationId: params.correlationId ?? cryptoRandomUuid(),
        timestamp: new Date().toISOString(),
        ...(params.field ? { field: params.field } : {}),
        ...(params.retryAfterMs ? { retryAfterMs: params.retryAfterMs } : {}),
      },
    },
    { status: params.status }
  );
}

function cryptoRandomUuid(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : '00000000-0000-0000-0000-000000000000';
}
