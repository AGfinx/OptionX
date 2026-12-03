const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'secret',
  'apisecret',
  'apikey',
  'token',
  'refreshtoken',
  'refreshtokenhash',
  'accesstoken',
  'authorization',
  'cookie',
  'privatekey',
  'passphrase',
  'mfasecret',
]);

export function redactSecrets<T>(input: T): T {
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') {
    // Redact inline Bearer tokens or sk_/pk_ style secrets
    return input
      .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
      .replace(/(api_?secret|api_?key|token)=([^&\s]+)/gi, '$1=[REDACTED]') as T;
  }
  if (Array.isArray(input)) {
    return input.map((item) => redactSecrets(item)) as T;
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      const normalized = k.toLowerCase().replace(/[^a-z]/g, '');
      if (SENSITIVE_KEYS.has(normalized)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSecrets(v);
      }
    }
    return out as T;
  }
  return input;
}

export type LogLevel = 'info' | 'warn' | 'error';

export function logStructured(
  level: LogLevel,
  service: string,
  message: string,
  meta?: Record<string, unknown>,
  correlationId?: string
): string {
  const payload = {
    ts: new Date().toISOString(),
    level,
    service,
    correlationId: correlationId ?? 'none',
    message: redactSecrets(message),
    meta: meta ? redactSecrets(meta) : undefined,
  };
  const line = JSON.stringify(payload);
  if (process.env.NODE_ENV !== 'test') {
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.info(line);
  }
  return line;
}
