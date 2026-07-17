import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type {
  BootstrapDto,
  ChangeSetDto,
  CloudSessionDto,
  DeviceHeartbeatInput,
  SaveDocumentInput,
  SyncDocumentDto,
  SyncDocumentType,
} from '@shared/sync.interface';

export async function getCloudSession(): Promise<CloudSessionDto> {
  const response = await axiosForBackend({ url: '/api/sync/session', method: 'GET' });
  return response.data;
}

export async function bootstrapCloudWorkspace(): Promise<BootstrapDto> {
  const response = await axiosForBackend({ url: '/api/sync/bootstrap', method: 'GET' });
  return response.data;
}

export async function getCloudChanges(after: number, limit = 100): Promise<ChangeSetDto> {
  const response = await axiosForBackend({
    url: '/api/sync/changes',
    method: 'GET',
    params: { after, limit },
  });
  return response.data;
}

export async function saveCloudDocument(
  documentType: SyncDocumentType,
  documentKey: string,
  input: SaveDocumentInput,
): Promise<{ document: SyncDocumentDto; cursor: number }> {
  const response = await axiosForBackend({
    url: `/api/sync/documents/${encodeURIComponent(documentType)}/${encodeURIComponent(documentKey)}`,
    method: 'PUT',
    headers: { 'x-request-id': crypto.randomUUID() },
    data: input,
  });
  return response.data;
}

export async function heartbeatDevice(input: DeviceHeartbeatInput) {
  const response = await axiosForBackend({
    url: '/api/sync/devices/heartbeat',
    method: 'POST',
    data: input,
  });
  return response.data;
}
