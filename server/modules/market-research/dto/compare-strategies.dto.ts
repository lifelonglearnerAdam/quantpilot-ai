import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';

import type { MarketSymbol, StrategyId } from '@shared/market-research.interface';
import { MARKET_SYMBOLS } from '../asset-catalog';

const STRATEGY_IDS = [
  'buy_hold',
  'sma_20_60',
  'sma_50_200',
  'monthly_50_30_20',
  'industry_top2_6m_sma120',
] as const;

export class CompareStrategiesBody {
  @Type(() => String)
  @IsIn(MARKET_SYMBOLS)
  symbol!: MarketSymbol;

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

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(5)
  @IsIn(STRATEGY_IDS, { each: true })
  strategies?: StrategyId[];
}
