from __future__ import annotations

import html
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parent
QUALITY_PATH = ROOT / "results" / "data_quality.json"
WALK_PATH = ROOT / "WALK_FORWARD_REPORT.json"
STATUS_PATH = ROOT / "PROJECT_STATUS.json"
OUTPUT = ROOT / "BEGINNER_RESEARCH_REPORT.html"


def esc(value: object) -> str:
    return html.escape(str(value), quote=True)


def render() -> str:
    quality = json.loads(QUALITY_PATH.read_text(encoding="utf-8"))
    walk = json.loads(WALK_PATH.read_text(encoding="utf-8"))
    status = json.loads(STATUS_PATH.read_text(encoding="utf-8"))
    fundamental = quality["fundamental_data"]
    blockers = quality["blocking_findings"]
    weight_percent = float(fundamental["weight_coverage"]) * 100
    manual_percent = min(100, fundamental["official_manual_samples_completed"] / fundamental["required_manual_samples"] * 100)
    blocked_rows = "".join(
        f'<li><span class="dot dot-red" aria-hidden="true"></span><span>{esc(item)}</span></li>'
        for item in blockers
    )
    structures = "".join(
        f'''<tr><td><strong>{esc(name)}</strong></td><td><span class="status blocked">未运行</span></td>
        <td>{esc(item["reason"])}</td><td>无</td></tr>'''
        for name, item in walk["structures"].items()
    )
    return f'''<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>QuantPilot ETF价值研究体检</title>
  <style>
    :root {{
      color-scheme: light;
      --ink: #17212b;
      --muted: #64717d;
      --line: #d8dee4;
      --surface: #ffffff;
      --canvas: #f4f6f7;
      --blue: #1368a8;
      --green: #1f7a50;
      --green-bg: #eaf5ef;
      --amber: #8a5b00;
      --amber-bg: #fff4d6;
      --red: #a82c35;
      --red-bg: #fbeaec;
      --charcoal: #26333f;
    }}
    * {{ box-sizing: border-box; }}
    html, body {{ max-width: 100%; overflow-x: hidden; }}
    body {{
      margin: 0;
      background: var(--canvas);
      color: var(--ink);
      font-family: Inter, "Microsoft YaHei", "PingFang SC", system-ui, sans-serif;
      font-size: 15px;
      line-height: 1.6;
      letter-spacing: 0;
    }}
    header {{
      background: var(--charcoal);
      color: #fff;
      border-bottom: 4px solid #d1495b;
    }}
    .header-inner, main, footer {{ width: min(1180px, calc(100% - 32px)); margin: 0 auto; }}
    .header-inner {{ padding: 22px 0 20px; display: flex; align-items: end; justify-content: space-between; gap: 24px; }}
    h1 {{ margin: 0; font-size: clamp(24px, 3vw, 34px); line-height: 1.2; letter-spacing: 0; }}
    .subtitle {{ margin: 6px 0 0; color: #cbd5dd; }}
    .as-of {{ color: #dce4ea; text-align: right; max-width: 460px; overflow-wrap: anywhere; }}
    main {{ padding: 26px 0 48px; }}
    .decision {{
      border: 1px solid #e0b7bb;
      border-left: 6px solid var(--red);
      background: var(--surface);
      padding: 20px 22px;
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 20px;
      align-items: center;
      min-width: 0;
    }}
    p, li, td {{ overflow-wrap: anywhere; }}
    .decision h2 {{ margin: 0 0 6px; font-size: 22px; color: var(--red); letter-spacing: 0; }}
    .decision p {{ margin: 0; color: #4b5762; }}
    .stop {{ min-width: 132px; text-align: center; padding: 12px 16px; background: var(--red-bg); color: var(--red); font-weight: 700; border: 1px solid #e7bcc0; }}
    section {{ margin-top: 28px; }}
    section > h2 {{ margin: 0 0 12px; font-size: 20px; letter-spacing: 0; }}
    .evidence-grid {{ display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }}
    .evidence {{ background: var(--surface); border: 1px solid var(--line); border-radius: 6px; padding: 16px; min-height: 154px; min-width: 0; }}
    .evidence .label {{ color: var(--muted); font-size: 13px; min-height: 42px; }}
    .evidence .number {{ margin-top: 4px; font-size: 27px; font-weight: 750; line-height: 1.25; font-variant-numeric: tabular-nums; }}
    .track {{ margin-top: 13px; height: 9px; background: #e8ecef; overflow: hidden; }}
    .fill {{ height: 100%; min-width: 0; }}
    .fill.green {{ background: var(--green); }}
    .fill.red {{ background: var(--red); }}
    .note {{ margin-top: 9px; color: var(--muted); font-size: 12px; }}
    .two-col {{ display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(300px, .8fr); gap: 18px; align-items: start; }}
    .panel {{ background: var(--surface); border: 1px solid var(--line); border-radius: 6px; padding: 18px; min-width: 0; }}
    .panel h3 {{ margin: 0 0 10px; font-size: 16px; letter-spacing: 0; }}
    .facts {{ margin: 0; padding: 0; list-style: none; }}
    .facts li {{ display: grid; grid-template-columns: 10px minmax(0, 1fr); gap: 10px; padding: 8px 0; border-bottom: 1px solid #edf0f2; }}
    .facts li:last-child {{ border-bottom: 0; }}
    .dot {{ width: 8px; height: 8px; border-radius: 50%; margin-top: 8px; }}
    .dot-red {{ background: var(--red); }}
    .dot-green {{ background: var(--green); }}
    .plain {{ background: #edf5fa; border-left: 4px solid var(--blue); padding: 14px 16px; color: #314a5d; }}
    .plain strong {{ color: #123e5e; }}
    table {{ width: 100%; border-collapse: collapse; background: var(--surface); font-size: 14px; }}
    th, td {{ padding: 12px 13px; border: 1px solid var(--line); text-align: left; vertical-align: top; }}
    th {{ background: #eef1f3; color: #3f4c57; }}
    .table-wrap {{ overflow-x: auto; border: 1px solid var(--line); }}
    .table-wrap table {{ min-width: 760px; }}
    .status {{ display: inline-block; padding: 2px 8px; border-radius: 4px; white-space: nowrap; font-weight: 650; }}
    .status.ok {{ color: var(--green); background: var(--green-bg); }}
    .status.caution {{ color: var(--amber); background: var(--amber-bg); }}
    .status.blocked {{ color: var(--red); background: var(--red-bg); }}
    .hashes {{ display: grid; gap: 8px; }}
    .hash-row {{ display: grid; grid-template-columns: 170px minmax(0, 1fr); gap: 10px; padding: 10px 0; border-bottom: 1px solid #edf0f2; }}
    code {{ overflow-wrap: anywhere; color: #384955; }}
    .privacy {{ display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }}
    .privacy-item {{ border-top: 3px solid var(--green); background: var(--surface); padding: 14px 16px; min-height: 110px; }}
    .privacy-item strong {{ display: block; margin-bottom: 5px; }}
    footer {{ padding: 0 0 34px; color: var(--muted); font-size: 12px; }}
    @media (max-width: 900px) {{
      .evidence-grid {{ grid-template-columns: repeat(2, minmax(0, 1fr)); }}
      .two-col, .privacy {{ grid-template-columns: 1fr; }}
    }}
    @media (max-width: 620px) {{
      .header-inner {{ align-items: start; flex-direction: column; }}
      .as-of {{ text-align: left; max-width: 100%; }}
      .decision {{ grid-template-columns: 1fr; }}
      .stop {{ width: 100%; }}
      .evidence-grid {{ grid-template-columns: 1fr; }}
      .header-inner, main, footer {{ width: min(100% - 22px, 1180px); }}
      .hash-row {{ grid-template-columns: 1fr; }}
    }}
  </style>
</head>
<body>
  <header>
    <div class="header-inner">
      <div>
        <h1>QuantPilot ETF价值研究体检</h1>
        <p class="subtitle">基本面价值增强研究代际 · 证据优先</p>
      </div>
      <div class="as-of">研究状态<br><strong>数据审计未通过 · 等待聚宽登录核实</strong></div>
    </div>
  </header>
  <main>
    <div class="decision">
      <div>
        <h2>当前禁止价值收益回测</h2>
        <p>不是因为收益难看，而是历史成分权重与公告日财务尚未达到锁定的 80% 覆盖。此时给出收益数字会把数据缺口伪装成精确结论。</p>
      </div>
      <div class="stop">保持现金<br>不进模拟盘</div>
    </div>

    <section aria-labelledby="evidence-title">
      <h2 id="evidence-title">证据完成度</h2>
      <div class="evidence-grid">
        <article class="evidence">
          <div class="label">官方财报人工事实与视觉复核</div>
          <div class="number">{fundamental['official_manual_samples_completed']} / {fundamental['required_manual_samples']}</div>
          <div class="track"><div class="fill green" style="width:{manual_percent:.0f}%"></div></div>
          <div class="note">10家公司 × 3个报告期</div>
        </article>
        <article class="evidence">
          <div class="label">创业板完整官方单期权重</div>
          <div class="number">100 / 100</div>
          <div class="track"><div class="fill green" style="width:100%"></div></div>
          <div class="note">仅 2026-06-30，不代表历史覆盖</div>
        </article>
        <article class="evidence">
          <div class="label">2015—2026历史权重覆盖</div>
          <div class="number">{weight_percent:.0f}%</div>
          <div class="track"><div class="fill red" style="width:{weight_percent:.0f}%"></div></div>
          <div class="note">锁定门槛 80%</div>
        </article>
        <article class="evidence">
          <div class="label">按公告日可见的结构化财务记录</div>
          <div class="number">{fundamental['point_in_time_financial_observations']}</div>
          <div class="track"><div class="fill red" style="width:0%"></div></div>
          <div class="note">修订版本必须可区分</div>
        </article>
      </div>
    </section>

    <section class="two-col" aria-label="可信结论与阻断项">
      <div class="panel">
        <h3>已经可以相信的事实</h3>
        <ul class="facts">
          <li><span class="dot dot-green"></span><span>旧动量候选在已查看最终期累计约 -5.16%，1万元独立压力审计为 -5.79%，不得改写为成功案例。</span></li>
          <li><span class="dot dot-green"></span><span>30份巨潮官方年报的收入、归母净利润、扣非净利润和经营现金流原文证据已逐页核对。</span></li>
          <li><span class="dot dot-green"></span><span>聚宽官方文档确认历史成分与月度权重接口存在，也确认普通财务接口通常含修订后最新值偏差。</span></li>
          <li><span class="dot dot-green"></span><span>F1、F2、F3和六个数值参数已冻结，没有根据黄金强势或已知2023—2026表现调参。</span></li>
        </ul>
      </div>
      <aside class="panel">
        <h3>仍然阻断研究的事实</h3>
        <ul class="facts">{blocked_rows}</ul>
      </aside>
    </section>

    <section>
      <h2>F1 / F2 / F3 验证状态</h2>
      <div class="plain"><strong>白话解释：</strong>三个方案的规则已经写好，但历史证据还不够，所以系统选择不考试。这里的“无收益”不是零收益，而是没有运行、没有数字。</div>
      <div class="table-wrap" style="margin-top:12px">
        <table>
          <thead><tr><th>结构</th><th>状态</th><th>原因</th><th>收益/回撤</th></tr></thead>
          <tbody>{structures}</tbody>
        </table>
      </div>
    </section>

    <section class="two-col">
      <div class="panel">
        <h3>关键证据哈希</h3>
        <div class="hashes">
          <div class="hash-row"><span>研究协议锁</span><code>{esc(status['protocol_lock_sha256'])}</code></div>
          <div class="hash-row"><span>聚宽公开文档</span><code>{esc(fundamental['joinquant_documentation_sha256'])}</code></div>
          <div class="hash-row"><span>创业板月末快照</span><code>6de9a71f26c5bff4b5ea102cc0a217143ffd1315dcd63dac98f2c723567b5791</code></div>
          <div class="hash-row"><span>创业板原始XLSX</span><code>e60266f1d5503d19a156e079100d8971aac6d2a79c53062c7c680c24224124dd</code></div>
        </div>
      </div>
      <aside class="panel">
        <h3>下一道门</h3>
        <p>在已登录的聚宽会话运行日期探针，先确认返回快照日期不晚于查询日、报告期表保留修订身份，再导出138个月×4个指数的权重与三张财报版本。</p>
        <p><span class="status caution">仍需本人登录</span></p>
        <p class="note">数据导入后仍需重新审计，不能因为接口能调用就自动通过。</p>
      </aside>
    </section>

    <section>
      <h2>隐私与分享边界</h2>
      <div class="privacy">
        <div class="privacy-item"><strong>个人研究默认私有</strong>原始财报、聚宽全量导出和未来策略日志不进入公开分享包。</div>
        <div class="privacy-item"><strong>不保存登录凭证</strong>审计清单明确记录 credentials_saved=false，不读取Cookie或密码文件。</div>
        <div class="privacy-item"><strong>真实交易永久关闭</strong>当前 real_money_allowed=false；即使未来通过研究门禁，也需要独立人工授权。</div>
      </div>
    </section>
  </main>
  <footer>生成时间：{esc(quality['generated_at'])} · 历史表现不代表未来结果 · 本报告用于研究审计，不构成投资建议。</footer>
</body>
</html>
'''


if __name__ == "__main__":
    OUTPUT.write_text(render(), encoding="utf-8")
    print(json.dumps({"output": OUTPUT.name, "bytes": OUTPUT.stat().st_size}, ensure_ascii=False))
