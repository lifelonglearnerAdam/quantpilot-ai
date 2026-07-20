import { Module } from '@nestjs/common';

import { MarketDataService } from './market-data.service';
import { EarningsFeedService } from './earnings-feed.service';
import { MarketIntelligenceService } from './market-intelligence.service';
import { MarketResearchController } from './market-research.controller';
import { MarketResearchService } from './market-research.service';

@Module({
  controllers: [MarketResearchController],
  providers: [MarketDataService, MarketIntelligenceService, EarningsFeedService, MarketResearchService],
  exports: [MarketResearchService],
})
export class MarketResearchModule {}
