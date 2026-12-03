import { logStructured } from '@/server/observability/logger';

export type SecretMetadata = {
  secretId: string;
  orgId: string;
  venue: string;
  keyVersion: number;
  kmsKeyAlias: string;
  status: 'ACTIVE' | 'ROTATING' | 'REVOKED';
  rotatedAt?: string;
  revokedAt?: string;
};

export type VenueCredentials = {
  apiKey: string;
  apiSecret: string;
  keyVersion: number;
};

export interface SecretStore {
  getExchangeCredentials(
    orgId: string,
    venue: string
  ): Promise<VenueCredentials | null>;
  listMetadata(orgId: string): Promise<SecretMetadata[]>;
  rotateSecret(secretId: string, actorId: string): Promise<SecretMetadata | null>;
  revokeSecret(secretId: string, actorId: string): Promise<SecretMetadata | null>;
}

/**
 * Server-side KMS/Secret-Manager boundary.
 * Never exposed to NEXT_PUBLIC_* or browser bundles.
 * In development without external KMS, credentials are read from server-only env vars
 * (e.g. DERIBIT_CONTROLLED_LIVE_KEY / DERIBIT_CONTROLLED_LIVE_SECRET) only when live is explicitly enabled.
 */
export class EnvKmsSecretStore implements SecretStore {
  private metadata = new Map<string, SecretMetadata>([
    [
      'sec-deribit-primary',
      {
        secretId: 'sec-deribit-primary',
        orgId: 'org-hyperiv-alpha',
        venue: 'deribit',
        keyVersion: 1,
        kmsKeyAlias: 'alias/hyperiv/deribit-controlled-live',
        status: 'ACTIVE',
      },
    ],
  ]);

  async getExchangeCredentials(
    orgId: string,
    venue: string
  ): Promise<VenueCredentials | null> {
    const meta = Array.from(this.metadata.values()).find(
      (m) => m.orgId === orgId && m.venue === venue
    );
    if (!meta || meta.status === 'REVOKED') {
      return null;
    }

    const apiKey = process.env.DERIBIT_CONTROLLED_LIVE_KEY;
    const apiSecret = process.env.DERIBIT_CONTROLLED_LIVE_SECRET;
    if (!apiKey || !apiSecret) {
      return null;
    }
    return {
      apiKey,
      apiSecret,
      keyVersion: meta.keyVersion,
    };
  }

  async listMetadata(orgId: string): Promise<SecretMetadata[]> {
    return Array.from(this.metadata.values()).filter((m) => m.orgId === orgId);
  }

  async rotateSecret(secretId: string, actorId: string): Promise<SecretMetadata | null> {
    const cur = this.metadata.get(secretId);
    if (!cur || cur.status === 'REVOKED') return null;
    const updated: SecretMetadata = {
      ...cur,
      keyVersion: cur.keyVersion + 1,
      status: 'ACTIVE',
      rotatedAt: new Date().toISOString(),
    };
    this.metadata.set(secretId, updated);
    logStructured('info', 'kms-secret-store', 'Rotated exchange secret version', {
      secretId,
      keyVersion: updated.keyVersion,
      actorId,
    });
    return updated;
  }

  async revokeSecret(secretId: string, actorId: string): Promise<SecretMetadata | null> {
    const cur = this.metadata.get(secretId);
    if (!cur) return null;
    const updated: SecretMetadata = {
      ...cur,
      status: 'REVOKED',
      revokedAt: new Date().toISOString(),
    };
    this.metadata.set(secretId, updated);
    logStructured('warn', 'kms-secret-store', 'Revoked exchange secret', {
      secretId,
      actorId,
    });
    return updated;
  }
}

export const secretStore = new EnvKmsSecretStore();
