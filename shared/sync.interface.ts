export const SYNC_DOCUMENT_TYPES = [
  'strategy-config',
  'portfolio',
  'watchlist',
  'research-notes',
  'dashboard',
  'risk-limits',
  'intelligence-filters',
  'app-preferences',
] as const;

export type SyncDocumentType = (typeof SYNC_DOCUMENT_TYPES)[number];

export interface SyncDocumentDto {
  id: string;
  workspaceId: string;
  documentType: SyncDocumentType;
  documentKey: string;
  payload: Record<string, unknown>;
  version: number;
  checksum: string | null;
  lastDeviceId: string | null;
  isDeleted: boolean;
  updatedAt: string;
}

export interface SyncEventDto {
  eventId: number;
  workspaceId: string;
  documentId: string | null;
  documentType: SyncDocumentType;
  documentKey: string;
  operation: 'create' | 'update' | 'delete' | 'restore';
  version: number;
  deviceId: string | null;
  createdAt: string;
}

export interface CloudSessionDto {
  authenticated: true;
  userId: string;
  workspace: {
    id: string;
    name: string;
    baseCurrency: string;
    version: number;
    role: 'owner' | 'editor' | 'viewer';
  };
  serverTime: string;
}

export interface BootstrapDto {
  session: CloudSessionDto;
  documents: SyncDocumentDto[];
  cursor: number;
}

export interface ChangeSetDto {
  events: SyncEventDto[];
  documents: SyncDocumentDto[];
  cursor: number;
  hasMore: boolean;
}

export interface SaveDocumentInput {
  baseVersion: number;
  payload: Record<string, unknown>;
  deviceId: string;
  checksum?: string;
  changedFields?: string[];
}

export interface DeviceHeartbeatInput {
  deviceId: string;
  deviceName: string;
  platform: string;
  appVersion?: string;
  capabilities?: Record<string, unknown>;
}
