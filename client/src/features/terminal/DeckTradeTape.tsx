import type { BacktestResult } from '@shared/market-research.interface';

interface DeckTradeTapeProps {
  result: BacktestResult | null;
}

const actionLabel = {
  buy: '买入',
  sell: '卖出',
  rebalance: '再平衡',
} as const;

export default function DeckTradeTape({ result }: DeckTradeTapeProps) {
  const trades = result?.trades.slice(-12).reverse() ?? [];

  return (
    <section className="td-panel" aria-label="最近交易">
      <header className="td-panel-head">
        <h3>Trade Tape</h3>
        <small>{result ? `最近 ${trades.length} / ${result.execution.tradeCount}` : '无回测'}</small>
      </header>
      <div className="td-panel-body" style={{ padding: 0 }}>
        {!result || trades.length === 0 ? (
          <div className="td-tape-empty">运行回测后显示审计成交</div>
        ) : (
          <table className="td-tape-table">
            <thead>
              <tr>
                <th>执行</th>
                <th>动作</th>
                <th>价格</th>
                <th>仓位</th>
              </tr>
            </thead>
            <tbody>
              {trades.map((trade, index) => (
                <tr key={`${trade.date}-${trade.signalDate}-${index}`}>
                  <td>{trade.date.slice(5)}</td>
                  <td className={trade.action}>{actionLabel[trade.action]}</td>
                  <td>{trade.price.toFixed(2)}</td>
                  <td>{trade.positionBeforePercent.toFixed(0)}→{trade.positionAfterPercent.toFixed(0)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
