# 策略名称：ETF单资产动量轮动_V1_固定波动闸门_研究复核版
#
# 重要：本策略在独立最终测试中未通过模拟盘门禁。代码只用于聚宽回测复核，
# 不得据此创建模拟盘，更不得连接真实券商或启动实盘。

import math
import numpy as np
import pandas as pd


def initialize(context):
    # 用沪深300ETF作为页面基准，便于判断复杂策略是否胜过简单持有。
    set_benchmark('510300.XSHG')
    set_option('use_real_price', True)
    set_option('avoid_future_data', True)
    set_option('order_volume_ratio', 0.25)

    # ETF没有印花税。佣金按万三、每笔最低5元；价格滑点按成交价的0.10%。
    # 第一次运行时必须在聚宽日志中确认 type='fund' 的设置实际生效。
    set_order_cost(
        OrderCost(
            open_tax=0,
            close_tax=0,
            open_commission=0.0003,
            close_commission=0.0003,
            close_today_commission=0,
            min_commission=5,
        ),
        type='fund',
    )
    set_slippage(PriceRelatedSlippage(0.001), type='fund')

    log.set_level('order', 'error')

    # 所有数值在查看最终测试前已经锁定，不允许在最终区间继续修改。
    g.pool = [
        '510300.XSHG',  # A股大盘
        '510500.XSHG',  # A股中盘
        '510880.XSHG',  # 红利价值
        '159915.XSHE',  # 创业板成长
        '518880.XSHG',  # 黄金商品
    ]
    g.momentum_days = 120
    g.moving_average_days = 200
    g.volatility_days = 20
    g.volatility_cap = 0.35
    g.eligibility_days = 252
    g.liquidity_days = 20
    g.minimum_average_amount = 20000000
    g.lot_size = 100

    g.latest_signal = None
    g.audit_rows = []

    # 每月第一个交易日开盘执行；信号只读取 context.previous_date 及以前数据。
    run_monthly(rebalance, 1, time='open', reference_security='510300.XSHG')
    run_daily(audit_fills, time='after_close', reference_security='510300.XSHG')


def _history_before_order(code, previous_date):
    """只取得下单前已经结束的日线，缺失数据时返回None。"""
    count = max(
        g.eligibility_days,
        g.moving_average_days,
        g.momentum_days + 1,
        g.volatility_days + 1,
        g.liquidity_days,
    )
    frame = get_price(
        code,
        end_date=previous_date,
        count=count,
        frequency='daily',
        fields=['close', 'volume', 'money', 'paused'],
        skip_paused=False,
        fq='pre',
        panel=False,
    )
    if frame is None or len(frame) < count:
        return None
    return frame


def _eligible_and_score(code, previous_date):
    """返回动量分数；不合格时返回None。所有筛选均为时间点正确。"""
    security = get_security_info(code)
    if security is None or security.start_date > previous_date:
        return None

    # 上市满252个交易日，而不是用自然日粗略替代。
    listed_days = get_trade_days(start_date=security.start_date, end_date=previous_date)
    if listed_days is None or len(listed_days) < g.eligibility_days:
        return None

    frame = _history_before_order(code, previous_date)
    if frame is None or frame[['close', 'volume', 'money', 'paused']].isnull().any().any():
        return None

    liquidity = frame.iloc[-g.liquidity_days:]
    if (liquidity['paused'] > 0).any() or (liquidity['volume'] <= 0).any():
        return None
    if float(liquidity['money'].mean()) < g.minimum_average_amount:
        return None

    close = frame['close'].astype(float)
    momentum = float(close.iloc[-1] / close.iloc[-1 - g.momentum_days] - 1)
    moving_average = float(close.iloc[-g.moving_average_days:].mean())
    realized_volatility = float(
        close.iloc[-g.volatility_days - 1:].pct_change().dropna().std(ddof=0) * math.sqrt(252)
    )

    # 相对动量：近期表现更强；绝对趋势：自身必须为正且站上长期均线；
    # 波动闸门：20日年化波动超过35%时退出风险资产。
    if momentum <= 0:
        return None
    if float(close.iloc[-1]) <= moving_average:
        return None
    if not np.isfinite(realized_volatility) or realized_volatility > g.volatility_cap:
        return None

    return {
        'code': code,
        'momentum': momentum,
        'moving_average': moving_average,
        'realized_volatility': realized_volatility,
        'average_amount': float(liquidity['money'].mean()),
    }


def _select_target(previous_date):
    candidates = []
    for code in g.pool:
        score = _eligible_and_score(code, previous_date)
        if score is not None:
            candidates.append(score)
    candidates.sort(key=lambda item: item['momentum'], reverse=True)
    return candidates[0] if candidates else None, candidates


def _can_sell(code, current_data):
    item = current_data[code]
    if item.paused:
        return False, '停牌'
    if item.last_price <= item.low_limit + 1e-8:
        return False, '跌停，无法卖出'
    return True, ''


def _can_buy(code, current_data):
    item = current_data[code]
    if item.paused:
        return False, '停牌'
    if item.last_price >= item.high_limit - 1e-8:
        return False, '涨停，无法买入'
    if item.last_price <= 0:
        return False, '价格无效'
    return True, ''


def _affordable_target_shares(total_value, price):
    """显式保留佣金和滑点，向下取整为100份整数。"""
    lots = int(total_value / (price * g.lot_size))
    while lots > 0:
        shares = lots * g.lot_size
        notional = shares * price
        estimated_cost = max(5, notional * 0.0003) + notional * 0.001
        if notional + estimated_cost <= total_value:
            return shares
        lots -= 1
    return 0


def rebalance(context):
    previous_date = context.previous_date
    target, ranked = _select_target(previous_date)
    target_code = target['code'] if target else None
    current_data = get_current_data()

    g.latest_signal = {
        'signal_date': str(previous_date),
        'execution_date': str(context.current_dt.date()),
        'target': target_code,
        'ranked': ranked,
    }
    log.info('月度信号：%s' % g.latest_signal)

    # 先卖出不再属于目标的ETF。停牌或跌停时不假装成交，记录失败原因。
    for code in list(context.portfolio.positions.keys()):
        if code == target_code:
            continue
        allowed, reason = _can_sell(code, current_data)
        if not allowed:
            log.warn('%s 卖出跳过：%s' % (code, reason))
            g.audit_rows.append({'date': str(context.current_dt), 'code': code, 'action': 'sell_skipped', 'reason': reason})
            continue
        order = order_target(code, 0)
        g.audit_rows.append({
            'date': str(context.current_dt),
            'signal_date': str(previous_date),
            'code': code,
            'action': 'sell_to_zero',
            'order_id': getattr(order, 'order_id', None),
            'theoretical_price': float(current_data[code].last_price),
        })

    # 没有ETF通过趋势与波动条件时，保持现金，不为了“必须持仓”而买入弱势资产。
    if target_code is None:
        log.info('没有ETF通过绝对趋势与波动闸门，本月持有现金。')
        return

    allowed, reason = _can_buy(target_code, current_data)
    if not allowed:
        log.warn('%s 买入跳过：%s' % (target_code, reason))
        g.audit_rows.append({'date': str(context.current_dt), 'code': target_code, 'action': 'buy_skipped', 'reason': reason})
        return

    price = float(current_data[target_code].last_price)
    target_shares = _affordable_target_shares(context.portfolio.total_value, price)
    current_shares = int(context.portfolio.positions[target_code].total_amount) if target_code in context.portfolio.positions else 0

    if target_shares <= 0:
        reason = '资金不足一手或不足支付最低佣金'
        log.warn('%s 买入跳过：%s' % (target_code, reason))
        g.audit_rows.append({'date': str(context.current_dt), 'code': target_code, 'action': 'buy_skipped', 'reason': reason})
        return

    order = order_target(target_code, target_shares)
    g.audit_rows.append({
        'date': str(context.current_dt),
        'signal_date': str(previous_date),
        'code': target_code,
        'action': 'order_target',
        'target_shares': target_shares,
        'order_id': getattr(order, 'order_id', None),
        'theoretical_price': price,
    })


def audit_fills(context):
    """记录理论价、委托与成交；模拟盘阶段必须长期保留这些差异。"""
    orders = get_orders()
    trades = get_trades()
    if orders:
        for order_id, order in orders.items():
            log.info('订单审计 order_id=%s, code=%s, amount=%s, filled=%s, price=%s, status=%s' % (
                order_id,
                order.security,
                order.amount,
                order.filled,
                order.price,
                order.status,
            ))
    if trades:
        for trade_id, trade in trades.items():
            log.info('成交审计 trade_id=%s, code=%s, amount=%s, price=%s, time=%s' % (
                trade_id,
                trade.security,
                trade.amount,
                trade.price,
                trade.time,
            ))


def handle_data(context, data):
    # 本策略不在盘中追涨杀跌，全部决策由月度计划任务完成。
    pass
