import { BadRequestException } from '@nestjs/common';

import { enforcePrivateResearchPayload } from '../../server/modules/sync/sync-privacy';

describe('private research sync policy', () => {
  it.each([
    'strategy-config',
    'portfolio',
    'watchlist',
    'research-notes',
    'dashboard',
    'risk-limits',
    'intelligence-filters',
  ])('defaults %s documents to private visibility', (documentType) => {
    expect(enforcePrivateResearchPayload(documentType, { title: '研究草稿' })).toEqual({
      title: '研究草稿',
      visibility: 'private',
    });
  });

  it('rejects attempts to make a private sync document public', () => {
    expect(() => enforcePrivateResearchPayload('research-notes', {
      title: '不应公开',
      visibility: 'public',
    })).toThrow(BadRequestException);
  });

  it('keeps explicit team visibility inside an authorized workspace', () => {
    expect(enforcePrivateResearchPayload('research-notes', {
      title: '团队研究',
      visibility: 'team',
    })).toMatchObject({ visibility: 'team' });
  });
});
