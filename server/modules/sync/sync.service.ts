import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@lark-apaas/fullstack-nestjs-core';
import { and, asc, desc, eq, gt, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

import {
  auditLogs,
  syncDocuments,
  syncEvents,
  userDevices,
  userWorkspaces,
  workspaceMembers,
} from '@server/database/schema';
import {
  SYNC_DOCUMENT_TYPES,
  type BootstrapDto,
  type ChangeSetDto,
  type CloudSessionDto,
  type DeviceHeartbeatInput,
  type SaveDocumentInput,
  type SyncDocumentDto,
  type SyncDocumentType,
  type SyncEventDto,
} from '@shared/sync.interface';
import { enforcePrivateResearchPayload } from './sync-privacy';

type WorkspaceAccess = {
  id: string;
  ownerId: string;
  name: string;
  baseCurrency: string;
  version: number;
  role: 'owner' | 'editor' | 'viewer';
};

const MAX_DOCUMENT_BYTES = 500_000;
const MAX_CHANGE_LIMIT = 200;

@Injectable()
export class SyncService {
  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
  ) {}

  private assertDocumentIdentity(documentType: string, documentKey: string) {
    if (!SYNC_DOCUMENT_TYPES.includes(documentType as SyncDocumentType)) {
      throw new BadRequestException(`Unsupported document type: ${documentType}`);
    }
    if (!/^[A-Za-z0-9._:-]{1,160}$/.test(documentKey)) {
      throw new BadRequestException('Invalid document key');
    }
  }

  private assertPayloadSize(payload: Record<string, unknown>) {
    const bytes = Buffer.byteLength(JSON.stringify(payload), 'utf8');
    if (bytes > MAX_DOCUMENT_BYTES) {
      throw new BadRequestException(`Document exceeds ${MAX_DOCUMENT_BYTES} bytes`);
    }
  }

  private toDocumentDto(row: typeof syncDocuments.$inferSelect): SyncDocumentDto {
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      documentType: row.documentType as SyncDocumentType,
      documentKey: row.documentKey,
      payload: row.payload as Record<string, unknown>,
      version: row.version,
      checksum: row.checksum,
      lastDeviceId: row.lastDeviceId,
      isDeleted: row.isDeleted,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toEventDto(row: typeof syncEvents.$inferSelect): SyncEventDto {
    return {
      eventId: row.eventId,
      workspaceId: row.workspaceId,
      documentId: row.documentId,
      documentType: row.documentType as SyncDocumentType,
      documentKey: row.documentKey,
      operation: row.operation as SyncEventDto['operation'],
      version: row.version,
      deviceId: row.deviceId,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async createDefaultWorkspace(userId: string): Promise<WorkspaceAccess> {
    const workspaceId = randomUUID();
    const memberId = randomUUID();

    try {
      await this.db.transaction(async (tx) => {
        await tx.insert(userWorkspaces).values({
          id: workspaceId,
          ownerId: userId,
          name: '个人投资研究空间',
          baseCurrency: 'CNY',
          settings: { isDefault: true, syncProtocol: 1 },
          version: 1,
        });
        await tx.insert(workspaceMembers).values({
          id: memberId,
          workspaceId,
          userId,
          role: 'owner',
        });
        await tx.insert(auditLogs).values({
          ownerId: userId,
          actorId: userId,
          workspaceId,
          action: 'workspace.created',
          resourceType: 'workspace',
          resourceId: workspaceId,
          metadata: { source: 'first-login' },
        });
      });
    } catch (error) {
      if ((error as { code?: string }).code !== '23505') throw error;
      return this.getWorkspaceAccess(userId);
    }

    return {
      id: workspaceId,
      ownerId: userId,
      name: '个人投资研究空间',
      baseCurrency: 'CNY',
      version: 1,
      role: 'owner',
    };
  }

  private async getWorkspaceAccess(userId: string, workspaceId?: string): Promise<WorkspaceAccess> {
    if (!workspaceId) {
      const [owned] = await this.db
        .select()
        .from(userWorkspaces)
        .where(eq(userWorkspaces.ownerId, userId))
        .limit(1);
      if (!owned) return this.createDefaultWorkspace(userId);
      return { ...owned, role: 'owner' };
    }

    const [access] = await this.db
      .select({
        id: userWorkspaces.id,
        ownerId: userWorkspaces.ownerId,
        name: userWorkspaces.name,
        baseCurrency: userWorkspaces.baseCurrency,
        version: userWorkspaces.version,
        role: workspaceMembers.role,
      })
      .from(workspaceMembers)
      .innerJoin(userWorkspaces, eq(workspaceMembers.workspaceId, userWorkspaces.id))
      .where(and(eq(workspaceMembers.userId, userId), eq(workspaceMembers.workspaceId, workspaceId)))
      .limit(1);
    if (!access) throw new ForbiddenException('No access to this workspace');
    return { ...access, role: access.role as WorkspaceAccess['role'] };
  }

  private assertCanWrite(access: WorkspaceAccess) {
    if (access.role === 'viewer') throw new ForbiddenException('Workspace is read-only');
  }

  async session(userId: string, workspaceId?: string): Promise<CloudSessionDto> {
    const workspace = await this.getWorkspaceAccess(userId, workspaceId);
    return {
      authenticated: true,
      userId,
      workspace: {
        id: workspace.id,
        name: workspace.name,
        baseCurrency: workspace.baseCurrency,
        version: workspace.version,
        role: workspace.role,
      },
      serverTime: new Date().toISOString(),
    };
  }

  async bootstrap(userId: string, workspaceId?: string): Promise<BootstrapDto> {
    const access = await this.getWorkspaceAccess(userId, workspaceId);
    const [documents, latestEvent] = await Promise.all([
      this.db
        .select()
        .from(syncDocuments)
        .where(and(eq(syncDocuments.workspaceId, access.id), eq(syncDocuments.ownerId, access.ownerId)))
        .orderBy(asc(syncDocuments.documentType), asc(syncDocuments.documentKey)),
      this.db
        .select({ eventId: syncEvents.eventId })
        .from(syncEvents)
        .where(and(eq(syncEvents.workspaceId, access.id), eq(syncEvents.ownerId, access.ownerId)))
        .orderBy(desc(syncEvents.eventId))
        .limit(1),
    ]);
    return {
      session: await this.session(userId, access.id),
      documents: documents.map((row) => this.toDocumentDto(row)),
      cursor: latestEvent[0]?.eventId ?? 0,
    };
  }

  async changes(userId: string, after: number, limit = 100, workspaceId?: string): Promise<ChangeSetDto> {
    const access = await this.getWorkspaceAccess(userId, workspaceId);
    const safeLimit = Math.min(Math.max(limit, 1), MAX_CHANGE_LIMIT);
    const rows = await this.db
      .select()
      .from(syncEvents)
      .where(and(
        eq(syncEvents.workspaceId, access.id),
        eq(syncEvents.ownerId, access.ownerId),
        gt(syncEvents.eventId, after),
      ))
      .orderBy(asc(syncEvents.eventId))
      .limit(safeLimit + 1);
    const hasMore = rows.length > safeLimit;
    const events = rows.slice(0, safeLimit);
    const documentIds = [...new Set(events.map((row) => row.documentId).filter(Boolean))] as string[];
    const documents = documentIds.length
      ? await this.db
          .select()
          .from(syncDocuments)
          .where(and(
            eq(syncDocuments.workspaceId, access.id),
            eq(syncDocuments.ownerId, access.ownerId),
            inArray(syncDocuments.id, documentIds),
          ))
      : [];
    return {
      events: events.map((row) => this.toEventDto(row)),
      documents: documents.map((row) => this.toDocumentDto(row)),
      cursor: events.at(-1)?.eventId ?? after,
      hasMore,
    };
  }

  async saveDocument(
    userId: string,
    documentType: string,
    documentKey: string,
    input: SaveDocumentInput,
    workspaceId?: string,
    requestId?: string,
  ): Promise<{ document: SyncDocumentDto; cursor: number }> {
    this.assertDocumentIdentity(documentType, documentKey);
    const privatePayload = enforcePrivateResearchPayload(documentType, input.payload);
    this.assertPayloadSize(privatePayload);
    const access = await this.getWorkspaceAccess(userId, workspaceId);
    this.assertCanWrite(access);

    return this.db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(syncDocuments)
        .where(and(
          eq(syncDocuments.workspaceId, access.id),
          eq(syncDocuments.ownerId, access.ownerId),
          eq(syncDocuments.documentType, documentType),
          eq(syncDocuments.documentKey, documentKey),
        ))
        .limit(1);

      if (!current) {
        if (input.baseVersion !== 0) {
          throw new ConflictException({ code: 'SYNC_CONFLICT', current: null });
        }
        const id = randomUUID();
        const [created] = await tx
          .insert(syncDocuments)
          .values({
            id,
            workspaceId: access.id,
            ownerId: access.ownerId,
            documentType,
            documentKey,
            payload: privatePayload,
            version: 1,
            checksum: input.checksum,
            lastDeviceId: input.deviceId,
            isDeleted: false,
          })
          .returning();
        const [event] = await tx.insert(syncEvents).values({
          ownerId: access.ownerId,
          workspaceId: access.id,
          documentId: id,
          documentType,
          documentKey,
          operation: 'create',
          version: 1,
          deviceId: input.deviceId,
          changedFields: input.changedFields ?? Object.keys(privatePayload),
        }).returning({ eventId: syncEvents.eventId });
        await tx.insert(auditLogs).values({
          ownerId: access.ownerId,
          actorId: userId,
          workspaceId: access.id,
          action: 'sync.document.created',
          resourceType: documentType,
          resourceId: documentKey,
          requestId,
          deviceId: input.deviceId,
          metadata: { version: 1 },
        });
        return { document: this.toDocumentDto(created), cursor: event.eventId };
      }

      if (current.version !== input.baseVersion) {
        throw new ConflictException({
          code: 'SYNC_CONFLICT',
          current: this.toDocumentDto(current),
        });
      }

      const nextVersion = current.version + 1;
      const operation = current.isDeleted ? 'restore' : 'update';
      const [updated] = await tx
        .update(syncDocuments)
        .set({
          payload: privatePayload,
          version: nextVersion,
          checksum: input.checksum,
          lastDeviceId: input.deviceId,
          isDeleted: false,
          updatedAt: new Date(),
        })
        .where(and(eq(syncDocuments.id, current.id), eq(syncDocuments.version, current.version)))
        .returning();
      if (!updated) throw new ConflictException({ code: 'SYNC_CONFLICT' });
      const [event] = await tx.insert(syncEvents).values({
        ownerId: access.ownerId,
        workspaceId: access.id,
        documentId: current.id,
        documentType,
        documentKey,
        operation,
        version: nextVersion,
        deviceId: input.deviceId,
        changedFields: input.changedFields ?? Object.keys(privatePayload),
      }).returning({ eventId: syncEvents.eventId });
      await tx.insert(auditLogs).values({
        ownerId: access.ownerId,
        actorId: userId,
        workspaceId: access.id,
        action: `sync.document.${operation}d`,
        resourceType: documentType,
        resourceId: documentKey,
        requestId,
        deviceId: input.deviceId,
        metadata: { previousVersion: current.version, version: nextVersion },
      });
      return { document: this.toDocumentDto(updated), cursor: event.eventId };
    });
  }

  async deleteDocument(
    userId: string,
    documentType: string,
    documentKey: string,
    baseVersion: number,
    deviceId: string,
    workspaceId?: string,
    requestId?: string,
  ): Promise<{ document: SyncDocumentDto; cursor: number }> {
    this.assertDocumentIdentity(documentType, documentKey);
    const access = await this.getWorkspaceAccess(userId, workspaceId);
    this.assertCanWrite(access);

    return this.db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(syncDocuments)
        .where(and(
          eq(syncDocuments.workspaceId, access.id),
          eq(syncDocuments.ownerId, access.ownerId),
          eq(syncDocuments.documentType, documentType),
          eq(syncDocuments.documentKey, documentKey),
        ))
        .limit(1);
      if (!current) throw new NotFoundException('Document not found');
      if (current.version !== baseVersion) {
        throw new ConflictException({ code: 'SYNC_CONFLICT', current: this.toDocumentDto(current) });
      }
      const nextVersion = current.version + 1;
      const [updated] = await tx
        .update(syncDocuments)
        .set({ version: nextVersion, isDeleted: true, lastDeviceId: deviceId, updatedAt: new Date() })
        .where(and(eq(syncDocuments.id, current.id), eq(syncDocuments.version, current.version)))
        .returning();
      if (!updated) throw new ConflictException({ code: 'SYNC_CONFLICT' });
      const [event] = await tx.insert(syncEvents).values({
        ownerId: access.ownerId,
        workspaceId: access.id,
        documentId: current.id,
        documentType,
        documentKey,
        operation: 'delete',
        version: nextVersion,
        deviceId,
        changedFields: [],
      }).returning({ eventId: syncEvents.eventId });
      await tx.insert(auditLogs).values({
        ownerId: access.ownerId,
        actorId: userId,
        workspaceId: access.id,
        action: 'sync.document.deleted',
        resourceType: documentType,
        resourceId: documentKey,
        requestId,
        deviceId,
        metadata: { previousVersion: current.version, version: nextVersion },
      });
      return { document: this.toDocumentDto(updated), cursor: event.eventId };
    });
  }

  async heartbeat(userId: string, input: DeviceHeartbeatInput, workspaceId?: string) {
    const access = await this.getWorkspaceAccess(userId, workspaceId);
    const [current] = await this.db
      .select()
      .from(userDevices)
      .where(and(eq(userDevices.ownerId, userId), eq(userDevices.deviceId, input.deviceId)))
      .limit(1);
    if (current) {
      const [updated] = await this.db
        .update(userDevices)
        .set({
          deviceName: input.deviceName,
          platform: input.platform,
          appVersion: input.appVersion,
          capabilities: input.capabilities ?? {},
          lastSeenAt: new Date(),
        })
        .where(eq(userDevices.id, current.id))
        .returning();
      return { device: updated, workspaceId: access.id };
    }
    const [created] = await this.db.insert(userDevices).values({
      id: randomUUID(),
      ownerId: userId,
      deviceId: input.deviceId,
      deviceName: input.deviceName,
      platform: input.platform,
      appVersion: input.appVersion,
      capabilities: input.capabilities ?? {},
    }).returning();
    await this.db.insert(auditLogs).values({
      ownerId: access.ownerId,
      actorId: userId,
      workspaceId: access.id,
      action: 'device.registered',
      resourceType: 'device',
      resourceId: input.deviceId,
      deviceId: input.deviceId,
      metadata: { platform: input.platform, name: input.deviceName },
    });
    return { device: created, workspaceId: access.id };
  }
}
