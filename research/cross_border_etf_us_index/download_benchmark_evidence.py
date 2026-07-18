from __future__ import annotations

import hashlib
import json
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests

try:
    from .integrity import verify
except ImportError:
    from integrity import verify


ROOT = Path(__file__).resolve().parent
RAW_DIR = ROOT / "data" / "raw" / "benchmarks"
PRIVATE_DIR = ROOT / "data" / "private"
SNAPSHOT_DIR = ROOT / "data" / "snapshots"
OUTPUT = SNAPSHOT_DIR / "benchmark_evidence.json"
SYMBOLS = ("QQQ", "SPY", "VOO", "QQQM", "CNY=X")
PERIOD1 = 1356998400
PERIOD2 = 1784505600


def sha256_bytes(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def download_chart(
    session: requests.Session, symbol: str
) -> tuple[list[dict[str, object]], dict[str, object]]:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    path = RAW_DIR / f"{symbol.replace('=', '_')}_yahoo_chart.json"
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}"
    if path.exists() and path.stat().st_size > 100:
        content = path.read_bytes()
        source_url = url
        cache_reused = True
    else:
        response = session.get(
            url,
            params={
                "period1": PERIOD1,
                "period2": PERIOD2,
                "interval": "1d",
                "events": "div,splits",
            },
            timeout=60,
        )
        response.raise_for_status()
        content = response.content
        source_url = response.url
        path.write_bytes(content)
        cache_reused = False
    payload = json.loads(content)
    chart = payload.get("chart", {})
    if chart.get("error"):
        raise RuntimeError(f"{symbol}: chart error: {chart['error']}")
    result = (chart.get("result") or [None])[0]
    if not result:
        raise RuntimeError(f"{symbol}: no chart result")
    timestamps = result.get("timestamp") or []
    quote = ((result.get("indicators") or {}).get("quote") or [{}])[0]
    adjusted = ((result.get("indicators") or {}).get("adjclose") or [{}])[0].get(
        "adjclose"
    ) or []
    rows = []
    for index, timestamp in enumerate(timestamps):
        close = (quote.get("close") or [None] * len(timestamps))[index]
        adjusted_close = adjusted[index] if index < len(adjusted) else None
        if close is None:
            continue
        rows.append(
            {
                "date": datetime.fromtimestamp(
                    int(timestamp), tz=timezone.utc
                ).date().isoformat(),
                "close": float(close),
                "adjusted_close": (
                    float(adjusted_close) if adjusted_close is not None else None
                ),
                "volume": (
                    None
                    if (quote.get("volume") or [None] * len(timestamps))[index]
                    is None
                    else float((quote.get("volume") or [None] * len(timestamps))[index])
                ),
            }
        )
    meta = result.get("meta") or {}
    return rows, {
        "symbol": symbol,
        "source_url": source_url,
        "raw_path": str(path.relative_to(ROOT)).replace("\\", "/"),
        "raw_sha256": sha256_bytes(content),
        "raw_bytes": len(content),
        "cache_reused": cache_reused,
        "currency": meta.get("currency"),
        "exchange": meta.get("fullExchangeName") or meta.get("exchangeName"),
        "row_count": len(rows),
        "first_date": rows[0]["date"] if rows else None,
        "last_date": rows[-1]["date"] if rows else None,
        "adjusted_close_coverage": (
            sum(item["adjusted_close"] is not None for item in rows) / len(rows)
            if rows
            else 0
        ),
    }


def download() -> dict[str, object]:
    lock = verify()
    if lock["passed"] is not True:
        raise RuntimeError(f"research lock failed: {lock['errors']}")
    session = requests.Session()
    session.headers.update({"User-Agent": "Mozilla/5.0"})
    histories: dict[str, object] = {}
    manifests = []
    errors = []
    for symbol in SYMBOLS:
        try:
            rows, manifest = download_chart(session, symbol)
            histories[symbol] = rows
            manifests.append(manifest)
        except Exception as error:
            errors.append({"symbol": symbol, "error": f"{type(error).__name__}: {error}"})
        time.sleep(0.3)
    PRIVATE_DIR.mkdir(parents=True, exist_ok=True)
    private_path = PRIVATE_DIR / "benchmark_history.json"
    private_path.write_text(
        json.dumps(histories, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    payload = {
        "schema_version": "1.0",
        "generated_at": datetime.now().astimezone().isoformat(),
        "research_lock": lock,
        "source_role": "third-party historical comparator requiring independent verification",
        "manifests": manifests,
        "successful_symbol_count": len(manifests),
        "errors": errors,
        "private_history_path": str(private_path.relative_to(ROOT)).replace("\\", "/"),
        "private_history_sha256": hashlib.sha256(private_path.read_bytes()).hexdigest(),
        "account_or_credentials_used": False,
        "historical_strategy_results_generated": False,
        "real_money_allowed": False,
    }
    SNAPSHOT_DIR.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    return payload


if __name__ == "__main__":
    result = download()
    print(
        json.dumps(
            {
                "successful_symbol_count": result["successful_symbol_count"],
                "errors": len(result["errors"]),
                "historical_strategy_results_generated": result[
                    "historical_strategy_results_generated"
                ],
            },
            ensure_ascii=False,
        )
    )

