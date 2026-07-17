import { Module } from '@nestjs/common';

import { MarketDataService } from './market-data.service';
import { MarketResearchController } from './market-research.controller';
import { MarketResearchService } from './market-research.service';

@Module({
  controllers: [MarketResearchController],
  providers: [MarketDataService, MarketResearchService],
  exports: [MarketResearchService],
})
export class MarketResearchModule {}

