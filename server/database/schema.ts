/* eslint-disable */
/** auto generated, do not edit */
import { sql } from 'drizzle-orm';
import { bigint, boolean, foreignKey, index, integer, jsonb, numeric, pgSequence, pgTable, text, uniqueIndex, uuid, varchar, customType } from "drizzle-orm/pg-core"

export const customTimestamptz = customType<{
  data: Date;
  driverData: string;
  config: { precision?: number };
}>({
  dataType(config) {
    const precision = typeof config?.precision !== 'undefined'
      ? ` (${config.precision})`
      : '';
    return `timestamptz${precision}`;
  },
  toDriver(value: Date | string | number) {
    if (value == null) return value as any;
    if (typeof value === 'number') return new Date(value).toISOString();
    if (typeof value === 'string') return value;
    if (value instanceof Date) return value.toISOString();
    throw new Error('Invalid timestamp value');
  },
  fromDriver(value: string | Date): Date {
    if (value instanceof Date) return value;
    return new Date(value);
  },
});

export const userProfile = customType<{
  data: string;
  driverData: string;
}>({
  dataType() {
    return 'user_profile';
  },
  toDriver(value: string) {
    return sql`ROW(${value})::user_profile`;
  },
  fromDriver(value: string) {
    const [userId] = value.slice(1, -1).split(',');
    return userId.trim();
  },
});

export type FileAttachment = {
  bucket_id: string;
  file_path: string;
};

export const fileAttachment = customType<{
  data: FileAttachment;
  driverData: string;
}>({
  dataType() {
    return 'file_attachment';
  },
  toDriver(value: FileAttachment) {
    return sql`ROW(${value.bucket_id},${value.file_path})::file_attachment`;
  },
  fromDriver(value: string): FileAttachment {
    const [bucketId, filePath] = value.slice(1, -1).split(',');
    return { bucket_id: bucketId.trim(), file_path: filePath.trim() };
  },
});

export function escapeLiteral(str: string): string {
  return "'" + str.replace(/'/g, "''") + "'";
}

export const userProfileArray = customType<{
  data: string[];
  driverData: string;
}>({
  dataType() {
    return 'user_profile[]';
  },
  toDriver(value: string[]) {
    if (!value || value.length === 0) {
      return sql`'{}'::user_profile[]`;
    }
    const elements = value.map(id => `ROW(${escapeLiteral(id)})::user_profile`).join(',');
    return sql.raw(`ARRAY[${elements}]::user_profile[]`);
  },
  fromDriver(value: string): string[] {
    if (!value || value === '{}') return [];
    const inner = value.slice(1, -1);
    const matches = inner.match(/\([^)]*\)/g) || [];
    return matches.map(m => m.slice(1, -1).split(',')[0].trim());
  },
});

export const fileAttachmentArray = customType<{
  data: FileAttachment[];
  driverData: string;
}>({
  dataType() {
    return 'file_attachment[]';
  },
  toDriver(value: FileAttachment[]) {
    if (!value || value.length === 0) {
      return sql`'{}'::file_attachment[]`;
    }
    const elements = value.map(f =>
      `ROW(${escapeLiteral(f.bucket_id)},${escapeLiteral(f.file_path)})::file_attachment`
    ).join(',');
    return sql.raw(`ARRAY[${elements}]::file_attachment[]`);
  },
  fromDriver(value: string): FileAttachment[] {
    if (!value || value === '{}') return [];
    const inner = value.slice(1, -1);
    const matches = inner.match(/\([^)]*\)/g) || [];
    return matches.map(m => {
      const [bucketId, filePath] = m.slice(1, -1).split(',');
      return { bucket_id: bucketId.trim(), file_path: filePath.trim() };
    });
  },
});

export const auditLogsAuditIdSeq = pgSequence("audit_logs_audit_id_seq");

export const syncEventsEventIdSeq = pgSequence("sync_events_event_id_seq");

export const auditLogs = pgTable("audit_logs", {
  auditId: bigint("audit_id", { mode: 'number' }).primaryKey().default(sql`nextval('workspace_aadkkyrijzahu.audit_logs_audit_id_seq'::regclass)`),
  ownerId: varchar("owner_id", { length: 128 }).notNull(),
  actorId: varchar("actor_id", { length: 128 }).notNull(),
  workspaceId: uuid("workspace_id"),
  action: varchar("action", { length: 80 }).notNull(),
  resourceType: varchar("resource_type", { length: 64 }).notNull(),
  resourceId: varchar("resource_id", { length: 160 }),
  requestId: varchar("request_id", { length: 128 }),
  deviceId: varchar("device_id", { length: 128 }),
  metadata: jsonb("metadata").notNull().default('{}'),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("audit_logs_owner_time_idx").on(table.ownerId, table.createdAt),
  foreignKey({
    columns: [table.workspaceId],
    foreignColumns: [userWorkspaces.id],
    name: "audit_logs_workspace_id_fkey",
  }).onDelete("set null"),
]);

export const evidenceSources = pgTable("evidence_sources", {
  id: uuid("id").primaryKey(),
  workspaceId: uuid("workspace_id").notNull(),
  ownerId: varchar("owner_id", { length: 128 }).notNull(),
  sourceUrl: text("source_url").notNull(),
  title: varchar("title", { length: 500 }).notNull(),
  publisher: varchar("publisher", { length: 240 }),
  sourceType: varchar("source_type", { length: 48 }).notNull(),
  publishedAt: customTimestamptz("published_at", { precision: 6 }),
  retrievedAt: customTimestamptz("retrieved_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  expiresAt: customTimestamptz("expires_at", { precision: 6 }),
  trustScore: numeric("trust_score").notNull().default('50'),
  contentHash: varchar("content_hash", { length: 128 }),
  licenseNote: text("license_note"),
  metadata: jsonb("metadata").notNull().default('{}'),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("evidence_sources_owner_time_idx").on(table.ownerId, table.retrievedAt),
  foreignKey({
    columns: [table.workspaceId],
    foreignColumns: [userWorkspaces.id],
    name: "evidence_sources_workspace_id_fkey",
  }).onDelete("cascade"),
]);

export const strategyVersions = pgTable("strategy_versions", {
  id: uuid("id").primaryKey(),
  projectId: uuid("project_id").notNull(),
  ownerId: varchar("owner_id", { length: 128 }).notNull(),
  version: integer("version").notNull(),
  strategyKind: varchar("strategy_kind", { length: 64 }).notNull(),
  parameters: jsonb("parameters").notNull().default('{}'),
  validationReport: jsonb("validation_report").notNull().default('{}'),
  validationStatus: varchar("validation_status", { length: 24 }).notNull().default('untested'),
  codeHash: varchar("code_hash", { length: 128 }),
  dataSnapshot: varchar("data_snapshot", { length: 160 }),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("strategy_versions_project_id_version_key").on(table.projectId, table.version),
  foreignKey({
    columns: [table.projectId],
    foreignColumns: [researchProjects.id],
    name: "strategy_versions_project_id_fkey",
  }).onDelete("cascade"),
]);

export const researchProjects = pgTable("research_projects", {
  id: uuid("id").primaryKey(),
  workspaceId: uuid("workspace_id").notNull(),
  ownerId: varchar("owner_id", { length: 128 }).notNull(),
  title: varchar("title", { length: 240 }).notNull(),
  hypothesis: text("hypothesis").notNull(),
  status: varchar("status", { length: 24 }).notNull().default('draft'),
  visibility: varchar("visibility", { length: 16 }).notNull().default('private'),
  currentVersion: integer("current_version").notNull().default(1),
  marketRegime: jsonb("market_regime").notNull().default('{}'),
  thesis: jsonb("thesis").notNull().default('{}'),
  invalidationRules: jsonb("invalidation_rules").notNull().default('[]'),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("updated_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("research_projects_owner_status_idx").on(table.ownerId, table.status, table.updatedAt),
  foreignKey({
    columns: [table.workspaceId],
    foreignColumns: [userWorkspaces.id],
    name: "research_projects_workspace_id_fkey",
  }).onDelete("cascade"),
]);

export const syncEvents = pgTable("sync_events", {
  eventId: bigint("event_id", { mode: 'number' }).primaryKey().default(sql`nextval('workspace_aadkkyrijzahu.sync_events_event_id_seq'::regclass)`),
  ownerId: varchar("owner_id", { length: 128 }).notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  documentId: uuid("document_id"),
  documentType: varchar("document_type", { length: 48 }).notNull(),
  documentKey: varchar("document_key", { length: 160 }).notNull(),
  operation: varchar("operation", { length: 16 }).notNull(),
  version: bigint("version", { mode: 'number' }).notNull(),
  deviceId: varchar("device_id", { length: 128 }),
  changedFields: jsonb("changed_fields").notNull().default('[]'),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("sync_events_owner_cursor_idx").on(table.ownerId, table.eventId),
  foreignKey({
    columns: [table.workspaceId],
    foreignColumns: [userWorkspaces.id],
    name: "sync_events_workspace_id_fkey",
  }).onDelete("cascade"),
  foreignKey({
    columns: [table.documentId],
    foreignColumns: [syncDocuments.id],
    name: "sync_events_document_id_fkey",
  }).onDelete("set null"),
]);

export const syncDocuments = pgTable("sync_documents", {
  id: uuid("id").primaryKey(),
  workspaceId: uuid("workspace_id").notNull(),
  ownerId: varchar("owner_id", { length: 128 }).notNull(),
  documentType: varchar("document_type", { length: 48 }).notNull(),
  documentKey: varchar("document_key", { length: 160 }).notNull(),
  payload: jsonb("payload").notNull().default('{}'),
  version: bigint("version", { mode: 'number' }).notNull().default(1),
  checksum: varchar("checksum", { length: 128 }),
  lastDeviceId: varchar("last_device_id", { length: 128 }),
  isDeleted: boolean("is_deleted").notNull().default(false),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("updated_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("sync_documents_owner_id_workspace_id_document_type_document_key").on(table.ownerId, table.workspaceId, table.documentType, table.documentKey),
  index("sync_documents_owner_updated_idx").on(table.ownerId, table.updatedAt),
  foreignKey({
    columns: [table.workspaceId],
    foreignColumns: [userWorkspaces.id],
    name: "sync_documents_workspace_id_fkey",
  }).onDelete("cascade"),
]);

export const userDevices = pgTable("user_devices", {
  id: uuid("id").primaryKey(),
  ownerId: varchar("owner_id", { length: 128 }).notNull(),
  deviceId: varchar("device_id", { length: 128 }).notNull(),
  deviceName: varchar("device_name", { length: 160 }).notNull(),
  platform: varchar("platform", { length: 32 }).notNull(),
  appVersion: varchar("app_version", { length: 32 }),
  capabilities: jsonb("capabilities").notNull().default('{}'),
  lastSeenAt: customTimestamptz("last_seen_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("user_devices_owner_id_device_id_key").on(table.ownerId, table.deviceId),
]);

export const workspaceMembers = pgTable("workspace_members", {
  id: uuid("id").primaryKey(),
  workspaceId: uuid("workspace_id").notNull(),
  userId: varchar("user_id", { length: 128 }).notNull(),
  role: varchar("role", { length: 16 }).notNull(),
  invitedBy: varchar("invited_by", { length: 128 }),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("updated_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("workspace_members_workspace_id_user_id_key").on(table.workspaceId, table.userId),
  index("workspace_members_user_idx").on(table.userId, table.workspaceId),
  foreignKey({
    columns: [table.workspaceId],
    foreignColumns: [userWorkspaces.id],
    name: "workspace_members_workspace_id_fkey",
  }).onDelete("cascade"),
]);

export const userWorkspaces = pgTable("user_workspaces", {
  id: uuid("id").primaryKey(),
  ownerId: varchar("owner_id", { length: 128 }).notNull().unique(),
  name: varchar("name", { length: 160 }).notNull(),
  baseCurrency: varchar("base_currency", { length: 8 }).notNull().default('CNY'),
  settings: jsonb("settings").notNull().default('{}'),
  version: bigint("version", { mode: 'number' }).notNull().default(1),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("updated_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("user_workspaces_owner_id_id_key").on(table.ownerId, table.id),
  uniqueIndex("user_workspaces_one_default_per_owner").on(table.ownerId),
]);

// table aliases
export const auditLogsTable = auditLogs;
export const evidenceSourcesTable = evidenceSources;
export const researchProjectsTable = researchProjects;
export const strategyVersionsTable = strategyVersions;
export const syncDocumentsTable = syncDocuments;
export const syncEventsTable = syncEvents;
export const userDevicesTable = userDevices;
export const userWorkspacesTable = userWorkspaces;
export const workspaceMembersTable = workspaceMembers;
