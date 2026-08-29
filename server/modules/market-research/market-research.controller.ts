import { Body, Controller, Get, Post, Query } from '@nestjs/common';

import { BacktestBody } from './dto/backtest.dto';
import { CompareStrategiesBody } from './dto/compare-strategies.dto';
import { MarketResearchService } from './market-research.service';

@Controller('api/market-research')
export class MarketResearchController {
  constructor(private readonly research: MarketResearchService) {}

  @Get('catalog')
  catalog() {
    return this.research.catalog();
  }

  @Get('overview')
  overview(@Query('force') force = '0') {
    return this.research.overview(force === '1');
  }

  @Get('data-coverage')
  dataCoverage() {
    return this.research.dataCoverage();
  }

  @Get('intelligence')
  intelligence(@Query('force') force = '0') {
    return this.research.intelligence(force === '1');
  }

  @Get('earnings')
  earnings(@Query('symbol') symbol = 'NASDAQ100_QDII', @Query('force') force = '0') {
    return this.research.earnings(symbol, force === '1');
  }

  @Get('history')
  history(
    @Query('symbol') symbol = 'CSI300',
    @Query('startDate') startDate = '2016-01-01',
    @Query('endDate') endDate = new Date().toISOString().slice(0, 10),
  ) {
    return this.research.history(symbol, startDate, endDate);
  }

  @Post('backtest')
  backtest(@Body() body: BacktestBody) {
    return this.research.backtest(body);
  }

  @Post('compare-strategies')
  compareStrategies(@Body() body: CompareStrategiesBody) {
    return this.research.compareStrategies(body);
  }
}
