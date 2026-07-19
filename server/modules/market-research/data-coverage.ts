import type {
  DataCoverage,
  DataFeedCategory,
  DataFeedConnector,
} from '@shared/market-research.interface';

type Environment = Record<string, string | undefined>;

interface ConnectorDefinition {
  id: string;
  category: DataFeedCategory;
  name: string;
  provider: string;
  access: DataFeedConnector['access'];
  frequency: string;
  coverage: string;
  sourceUrl: string;
  integrationNote: string;
  requiredConfig: string[];
}

const CONNECTOR_DEFINITIONS: ConnectorDefinition[] = [
  {
    id: 'databento-mbo',
    category: 'market_microstructure',
    name: 'Level-2 / 逐笔成交',
    provider: 'Databento / 交易所授权数据',
    access: 'licensed',
    frequency: '实时或逐笔历史（取决于订阅）',
    coverage: '美股订单簿、逐笔成交、MBP/MBO；交易所权限决定可见深度',
    sourceUrl: 'https://databento.com/',
    integrationNote: '只接受供应商官方 API；未配置密钥时不会生成盘口或逐笔数据。',
    requiredConfig: ['DATABENTO_API_KEY'],
  },
  {
    id: 'eastmoney-public-daily',
    category: 'market_microstructure',
    name: '公开日线行情',
    provider: '东方财富 / Yahoo Finance 故障回退',
    access: 'public',
    frequency: '交易日日线',
    coverage: '当前六个指数与 ETF 的 OHLCV、前复权历史和来源时间戳',
    sourceUrl: 'https://quote.eastmoney.com/',
    integrationNote: '已用于当前行情与回测；不冒充 Level-2 或盘中实时成交。',
    requiredConfig: [],
  },
  {
    id: 'finnhub-transcripts',
    category: 'licensed_research',
    name: '电话会议与授权新闻',
    provider: 'Finnhub 商业 API',
    access: 'licensed',
    frequency: '事件驱动 / 供应商时效',
    coverage: '财报电话会议、公司新闻与事件元数据；全文权限以订阅合同为准',
    sourceUrl: 'https://finnhub.io/',
    integrationNote: '授权后可进入检索和证据引用；系统不会绕过付费墙复制全文。',
    requiredConfig: ['FINNHUB_API_KEY'],
  },
  {
    id: 'sec-edgar-ir',
    category: 'licensed_research',
    name: '监管披露与公司 IR',
    provider: 'SEC EDGAR / 上市公司投资者关系网站',
    access: 'public',
    frequency: '公告发布后',
    coverage: '美国公司 10-K、10-Q、8-K、申报文件与公司公开材料',
    sourceUrl: 'https://www.sec.gov/edgar/search/',
    integrationNote: '可作为免费、可追溯的原始证据；不等同于券商付费研报。',
    requiredConfig: [],
  },
  {
    id: 'copernicus-earth-observation',
    category: 'alternative_data',
    name: '卫星与地理空间数据',
    provider: 'Copernicus Data Space',
    access: 'licensed',
    frequency: '批量 / 轨道重访周期',
    coverage: 'Sentinel 遥感影像、土地与环境观测；使用场景需单独建立标注和验证',
    sourceUrl: 'https://dataspace.copernicus.eu/',
    integrationNote: '授权后仅登记原始影像和处理版本；未经验证的图像信号不能进入交易模型。',
    requiredConfig: ['COPERNICUS_CLIENT_ID', 'COPERNICUS_CLIENT_SECRET'],
  },
  {
    id: 'marinetraffic-ais',
    category: 'alternative_data',
    name: 'AIS 航运与港口活动',
    provider: 'MarineTraffic API',
    access: 'licensed',
    frequency: '近实时或批量（取决于订阅）',
    coverage: '船舶位置、港口到离港、航线与拥堵数据',
    sourceUrl: 'https://www.marinetraffic.com/en/ais-api-services',
    integrationNote: '需要商业 API 授权；网页地图内容不会被无许可批量抓取。',
    requiredConfig: ['MARINETRAFFIC_API_KEY'],
  },
  {
    id: 'nasa-noaa-open-data',
    category: 'alternative_data',
    name: '开放地球与环境数据目录',
    provider: 'NASA / NOAA / USGS',
    access: 'public',
    frequency: '数据集各自更新',
    coverage: '气象、自然灾害、能源与地理空间公开数据集',
    sourceUrl: 'https://data.noaa.gov/',
    integrationNote: '公开来源可用于提出研究假设，但必须先完成时间对齐和样本外验证。',
    requiredConfig: [],
  },
  {
    id: 'finra-aggregate-flow',
    category: 'institutional_flow',
    name: '公开成交与场外汇总',
    provider: 'FINRA Data',
    access: 'public',
    frequency: '日频 / 周频汇总',
    coverage: '美国场外成交、短量及监管公开汇总；不是单家机构订单流',
    sourceUrl: 'https://www.finra.org/finra-data/browse-catalog',
    integrationNote: '可用于市场结构研究，不能反推出单一机构的未公开指令。',
    requiredConfig: [],
  },
  {
    id: 'broker-private-order-flow',
    category: 'institutional_flow',
    name: '机构订单流与券商专有数据',
    provider: '券商 / 交易场所专有系统',
    access: 'private',
    frequency: '实时（仅限合同授权账户）',
    coverage: '客户订单、内部撮合、意向流与专有执行数据',
    sourceUrl: 'https://www.finra.org/rules-guidance/key-topics/market-transparency',
    integrationNote: '无法通过公开网页合法重建；只有签约券商明确提供 API 后才能接入。',
    requiredConfig: [],
  },
];

function connectorStatus(definition: ConnectorDefinition, environment: Environment): DataFeedConnector['status'] {
  if (definition.access === 'public') return 'public_source';
  if (definition.access === 'private') return 'private_unavailable';
  return definition.requiredConfig.every((key) => Boolean(environment[key]?.trim()))
    ? 'configured'
    : 'license_required';
}

export function buildDataCoverage(environment: Environment = process.env): DataCoverage {
  const feeds = CONNECTOR_DEFINITIONS.map((definition): DataFeedConnector => {
    const status = connectorStatus(definition, environment);
    return {
      id: definition.id,
      category: definition.category,
      name: definition.name,
      provider: definition.provider,
      status,
      access: definition.access,
      frequency: definition.frequency,
      coverage: definition.coverage,
      sourceUrl: definition.sourceUrl,
      integrationNote: definition.integrationNote,
      requiredConfigCount: definition.requiredConfig.length,
      signalReady: definition.id === 'eastmoney-public-daily',
    };
  });
  return {
    generatedAt: new Date().toISOString(),
    feeds,
    summary: {
      configured: feeds.filter((feed) => feed.status === 'configured').length,
      publicSources: feeds.filter((feed) => feed.status === 'public_source').length,
      licenseRequired: feeds.filter((feed) => feed.status === 'license_required').length,
      privateUnavailable: feeds.filter((feed) => feed.status === 'private_unavailable').length,
    },
    guardrails: [
      '不绕过登录、付费墙、验证码或网站访问控制，不复制未获授权的研报与新闻全文。',
      'API 密钥只保存在服务端环境变量中，接口仅返回是否已配置，不返回任何密钥内容。',
      '只有来源、时点、授权和字段质量均可追溯的数据，才允许进入因子或回测。',
      '机构订单流不能从公开成交反推；没有券商合同与官方 API 时保持不可用。',
    ],
  };
}
