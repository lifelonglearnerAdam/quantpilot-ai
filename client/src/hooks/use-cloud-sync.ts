import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { logger } from '@lark-apaas/client-toolkit/logger';

import {
  bootstrapCloudWorkspace,
  getCloudChanges,
  heartbeatDevice,
  saveCloudDocument,
} from '@client/src/api/sync';
import type {
  CloudSessionDto,
  SaveDocumentInput,
  SyncDocumentDto,
  SyncDocumentType,
} from '@shared/sync.interface';

const DEVICE_KEY = 'quantpilot-os-device-id';
const CACHE_KEY = 'quantpilot-os-cloud-cache-v1';
const QUEUE_KEY = 'quantpilot-os-sync-queue-v1';
const LEGACY_KEY = 'quantpilot-workspace-v1';
const POLL_INTERVAL = 3_000;

type DocumentMap = Record<string, SyncDocumentDto>;

interface PendingWrite {
  id: string;
  documentType: SyncDocumentType;
  documentKey: string;
  input: SaveDocumentInput;
  queuedAt: string;
}

function documentId(type: string, key: string) {
  return `${type}:${key}`;
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) as T : fallback;
  } catch {
    return fallback;
  }
}

function getDeviceId() {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = `device:${crypto.randomUUID()}`;
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

function detectPlatform() {
  if (/iPhone|iPad|Android/i.test(navigator.userAgent)) return 'mobile';
  return 'desktop';
}

function detectDeviceName() {
  const browser = /Edg/i.test(navigator.userAgent)
    ? 'Edge'
    : /Chrome/i.test(navigator.userAgent)
      ? 'Chrome'
      : /Safari/i.test(navigator.userAgent)
        ? 'Safari'
        : 'Browser';
  return `${browser} · ${detectPlatform() === 'mobile' ? '移动设备' : '电脑'}`;
}

function mergeDocuments(current: DocumentMap, incoming: SyncDocumentDto[]) {
  const next = { ...current };
  incoming.forEach((document) => {
    const id = documentId(document.documentType, document.documentKey);
    if (!next[id] || document.version >= next[id].version) next[id] = document;
  });
  return next;
}

function extractConflict(error: unknown): SyncDocumentDto | null {
  const payload = error as {
    response?: { data?: { error?: { details?: string } } };
  };
  const details = payload.response?.data?.error?.details;
  if (!details) return null;
  try {
    const parsed = JSON.parse(details) as { current?: SyncDocumentDto };
    return parsed.current ?? null;
  } catch {
    return null;
  }
}

export function useCloudSync() {
  const deviceId = useMemo(getDeviceId, []);
  const [session, setSession] = useState<CloudSessionDto | null>(null);
  const [documents, setDocuments] = useState<DocumentMap>(() => loadJson(CACHE_KEY, {}));
  const [cursor, setCursor] = useState(0);
  const cursorRef = useRef(0);
  const [status, setStatus] = useState<'connecting' | 'synced' | 'offline' | 'conflict' | 'error'>('connecting');
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [pendingCount, setPendingCount] = useState(() => loadJson<PendingWrite[]>(QUEUE_KEY, []).length);
  const [conflict, setConflict] = useState<SyncDocumentDto | null>(null);
  const processingRef = useRef(false);

  const updateDocuments = useCallback((incoming: SyncDocumentDto[]) => {
    setDocuments((current) => {
      const next = mergeDocuments(current, incoming);
      localStorage.setItem(CACHE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const setCloudCursor = useCallback((next: number) => {
    cursorRef.current = Math.max(cursorRef.current, next);
    setCursor(cursorRef.current);
  }, []);

  const pollChanges = useCallback(async () => {
    if (!navigator.onLine || processingRef.current) return;
    processingRef.current = true;
    try {
      let hasMore = true;
      while (hasMore) {
        const changes = await getCloudChanges(cursorRef.current);
        updateDocuments(changes.documents);
        setCloudCursor(changes.cursor);
        hasMore = changes.hasMore;
      }
      setStatus('synced');
      setLastSyncAt(new Date().toISOString());
    } catch (error) {
      logger.error('增量同步失败', error);
      setStatus(navigator.onLine ? 'error' : 'offline');
    } finally {
      processingRef.current = false;
    }
  }, [setCloudCursor, updateDocuments]);

  const processQueue = useCallback(async () => {
    if (!navigator.onLine || processingRef.current) return;
    const queue = loadJson<PendingWrite[]>(QUEUE_KEY, []);
    if (!queue.length) return;
    const remaining = [...queue];
    for (const operation of queue) {
      try {
        const result = await saveCloudDocument(
          operation.documentType,
          operation.documentKey,
          operation.input,
        );
        updateDocuments([result.document]);
        setCloudCursor(result.cursor);
        remaining.shift();
        localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
        setPendingCount(remaining.length);
      } catch (error) {
        const current = extractConflict(error);
        if (current) {
          updateDocuments([current]);
          setConflict(current);
          setStatus('conflict');
        }
        break;
      }
    }
  }, [setCloudCursor, updateDocuments]);

  const saveDocument = useCallback(async (
    documentType: SyncDocumentType,
    documentKey: string,
    payload: Record<string, unknown>,
    changedFields?: string[],
  ) => {
    const id = documentId(documentType, documentKey);
    const baseVersion = documents[id]?.version ?? 0;
    const input: SaveDocumentInput = {
      baseVersion,
      payload,
      deviceId,
      changedFields,
    };
    if (!navigator.onLine) {
      const queue = loadJson<PendingWrite[]>(QUEUE_KEY, []);
      queue.push({ id: crypto.randomUUID(), documentType, documentKey, input, queuedAt: new Date().toISOString() });
      localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
      setPendingCount(queue.length);
      setStatus('offline');
      return null;
    }
    try {
      const result = await saveCloudDocument(documentType, documentKey, input);
      updateDocuments([result.document]);
      setCloudCursor(result.cursor);
      setStatus('synced');
      setLastSyncAt(new Date().toISOString());
      setConflict(null);
      return result.document;
    } catch (error) {
      const current = extractConflict(error);
      if (current) {
        updateDocuments([current]);
        setConflict(current);
        setStatus('conflict');
      } else {
        setStatus('error');
      }
      throw error;
    }
  }, [deviceId, documents, setCloudCursor, updateDocuments]);

  useEffect(() => {
    let disposed = false;
    async function connect() {
      try {
        const bootstrap = await bootstrapCloudWorkspace();
        if (disposed) return;
        setSession(bootstrap.session);
        updateDocuments(bootstrap.documents);
        setCloudCursor(bootstrap.cursor);
        await heartbeatDevice({
          deviceId,
          deviceName: detectDeviceName(),
          platform: detectPlatform(),
          appVersion: '0.3.0',
          capabilities: {
            offlineQueue: true,
            optimisticLocking: true,
            experienceModes: true,
            guidedOnboarding: true,
            safetySandbox: true,
          },
        });
        const legacy = loadJson<Record<string, unknown> | null>(LEGACY_KEY, null);
        const legacyId = documentId('app-preferences', 'legacy-workspace');
        if (legacy && !bootstrap.documents.some((document) => documentId(document.documentType, document.documentKey) === legacyId)) {
          await saveCloudDocument('app-preferences', 'legacy-workspace', {
            baseVersion: 0,
            payload: legacy,
            deviceId,
            changedFields: Object.keys(legacy),
          });
        }
        await processQueue();
        setStatus('synced');
        setLastSyncAt(new Date().toISOString());
      } catch (error) {
        logger.error('云工作区连接失败', error);
        if (!disposed) setStatus(navigator.onLine ? 'error' : 'offline');
      }
    }
    connect();
    return () => { disposed = true; };
  }, [deviceId, processQueue, setCloudCursor, updateDocuments]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      processQueue().then(pollChanges);
    }, POLL_INTERVAL);
    const online = () => { setStatus('connecting'); processQueue().then(pollChanges); };
    const offline = () => setStatus('offline');
    const visible = () => document.visibilityState === 'visible' && pollChanges();
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [pollChanges, processQueue]);

  return {
    session,
    documents,
    cursor,
    status,
    lastSyncAt,
    pendingCount,
    conflict,
    deviceId,
    saveDocument,
    refresh: pollChanges,
  };
}
