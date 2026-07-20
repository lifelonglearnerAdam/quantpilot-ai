import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputDirectory = path.join(root, 'server', 'modules', 'market-research', 'snapshots');
const targets = {
  CSI300: '1.510300',
  GOLD_ETF: '1.518880',
  CSI500: '1.510500',
  SSE50: '1.510050',
  SP500_QDII: '1.513650',
  NASDAQ100_QDII: '1.513100',
  HANGSENG_INDEX: '100.HSI',
  HSTECH_QDII: '1.513180',
  DOW_JONES: '100.DJIA',
  DOW30_QDII: '1.513400',
};
const fields = 'f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61';

await mkdir(outputDirectory, { recursive: true });
const requestedSymbols = new Set(process.argv.slice(2));
const partialUpdate = requestedSymbols.size > 0;
const manifestPath = path.join(outputDirectory, 'manifest.json');
const manifest = partialUpdate
  ? JSON.parse(await readFile(manifestPath, 'utf8'))
  : { generatedAt: new Date().toISOString(), symbols: {} };

for (const [symbol, secid] of Object.entries(targets)) {
  if (partialUpdate && !requestedSymbols.has(symbol)) continue;
  const params = new URLSearchParams({
    secid,
    klt: '101',
    fqt: '1',
    lmt: '5000',
    beg: '20120101',
    end: new Date().toISOString().slice(0, 10).replaceAll('-', ''),
    fields1: 'f1,f2,f3,f4,f5,f6',
    fields2: fields,
  });
  const sourceUrl = `https://push2his.eastmoney.com/api/qt/stock/kline/get?${params.toString()}`;
  const response = await fetch(sourceUrl, {
    headers: { Accept: 'application/json', 'User-Agent': 'QuantPilot-Snapshot-Updater/1.0' },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`${symbol}: HTTP ${response.status}`);
  const payload = await response.json();
  const rows = payload?.data?.klines;
  if (!Array.isArray(rows) || rows.length < 500) throw new Error(`${symbol}: insufficient rows`);
  const selectedRows = rows.map((row) => String(row).split(',').slice(0, 7).join(','));
  const content = `date,open,close,high,low,volume,amount\n${selectedRows.join('\n')}\n`;
  const file = `${symbol}.csv`;
  await writeFile(path.join(outputDirectory, file), content, 'utf8');
  manifest.symbols[symbol] = {
    generatedAt: new Date().toISOString(),
    file,
    firstDate: selectedRows[0].slice(0, 10),
    lastDate: selectedRows.at(-1).slice(0, 10),
    rows: selectedRows.length,
    sha256: createHash('sha256').update(content).digest('hex'),
    sourceUrl,
  };
}

await writeFile(
  manifestPath,
  `${JSON.stringify(manifest, null, 2)}\n`,
  'utf8',
);

process.stdout.write(`Updated ${partialUpdate ? requestedSymbols.size : Object.keys(targets).length} auditable market snapshots.\n`);
