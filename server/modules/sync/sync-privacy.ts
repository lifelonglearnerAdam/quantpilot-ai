import { BadRequestException } from '@nestjs/common';

const PRIVATE_BY_DEFAULT_TYPES = new Set([
  'strategy-config',
  'portfolio',
  'watchlist',
  'research-notes',
  'dashboard',
  'risk-limits',
  'intelligence-filters',
]);

export function enforcePrivateResearchPayload(
  documentType: string,
  payload: Record<string, unknown>,
) {
  if (!PRIVATE_BY_DEFAULT_TYPES.has(documentType)) return payload;

  if (payload.visibility === 'public') {
    throw new BadRequestException(
      'Public sharing is disabled on private sync documents; use an explicit share workflow',
    );
  }

  return {
    ...payload,
    visibility: payload.visibility ?? 'private',
  };
}
