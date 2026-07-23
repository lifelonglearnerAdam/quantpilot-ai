import { Type } from 'class-transformer';
import { IsIn, IsNumber, IsString, Matches, Max, Min } from 'class-validator';

import type { BacktestRequest, MarketSymbol, StrategyId } from '@shared/market-research.interface';
import { MARKET_SYMBOLS } from '../asset-catalog';

export class BacktestBody implements BacktestRequest {
  @Type(() => String)
  @IsIn(MARKET_SYMBOLS)
  symbol!: MarketSymbol;

  @Type(() => String)
  @IsIn(['buy_hold', 'sma_20_60', 'sma_50_200', 'monthly_50_30_20', 'industry_top2_6m_sma120'])
  strategy!: StrategyId;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startDate!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  endDate!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(10_000)
  @Max(100_000_000)
  initialCapital!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  feeBps!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(200)
  slippageBps!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(15)
  cashYieldPercent!: number;
}
