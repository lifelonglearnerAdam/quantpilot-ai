import { Module } from '@nestjs/common';

import { MarketDataService } from './market-data.service';
import { MarketIntelligenceService } from './market-intelligence.service';
import { MarketResearchController } from './market-research.controller';
import { MarketResearchService } from './market-research.service';

@Module({
  controllers: [MarketResearchController],
  providers: [MarketDataService, MarketIntelligenceService, MarketResearchService],
  exports: [MarketResearchService],
})
export class MarketResearchModule {}
