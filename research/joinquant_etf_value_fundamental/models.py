from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from enum import StrEnum
from typing import Mapping


class Severity(StrEnum):
    INFO = "info"
    WARNING = "warning"
    CRITICAL = "critical"


class AssetType(StrEnum):
    EQUITY_ETF = "equity_etf"
    GOLD_ETF = "gold_etf"
    BOND_ETF = "bond_etf"
    CASH = "cash"


class IndustryAccounting(StrEnum):
    INDUSTRIAL = "industrial"
    BANK = "bank"
    INSURANCE = "insurance"
    BROKER = "broker"
    OTHER_FINANCIAL = "other_financial"


@dataclass(frozen=True)
class SecurityIdentity:
    code: str
    exchange: str
    name: str
    asset_type: AssetType
    tracking_index: str | None
    effective_from: date
    effective_to: date | None = None


@dataclass(frozen=True)
class PriceBar:
    code: str
    trading_date: date
    open: float
    high: float
    low: float
    close: float
    volume: float
    amount: float | None
    adjustment: str
    source: str


@dataclass(frozen=True)
class ConstituentWeight:
    index_code: str
    constituent_code: str
    effective_date: date
    weight: float
    source: str
    retrieved_at: str


@dataclass(frozen=True)
class FundamentalObservation:
    code: str
    report_period: date
    report_type: str
    first_announcement_date: date
    announcement_date: date
    available_date: date
    revision: int
    currency: str
    unit_scale: float
    statement_scope: str
    industry_accounting: IndustryAccounting
    metrics: Mapping[str, float | None]
    source_url: str
    source_sha256: str
    industry_code: str = ""


@dataclass(frozen=True)
class FundCarrierSnapshot:
    fund_code: str
    effective_date: date
    assets_cny: float | None
    management_fee_percent: float | None
    custody_fee_percent: float | None
    tracking_error_percent: float | None
    average_amount_20d_cny: float | None
    average_amount_60d_cny: float | None
    premium_discount_percent: float | None
    source_url: str


@dataclass(frozen=True)
class AuditFinding:
    check: str
    severity: Severity
    message: str
    record_key: str | None = None


@dataclass
class AuditReport:
    findings: list[AuditFinding] = field(default_factory=list)

    def add(self, check: str, severity: Severity, message: str, record_key: str | None = None) -> None:
        self.findings.append(AuditFinding(check, severity, message, record_key))

    @property
    def critical_count(self) -> int:
        return sum(item.severity == Severity.CRITICAL for item in self.findings)

    @property
    def warning_count(self) -> int:
        return sum(item.severity == Severity.WARNING for item in self.findings)

    @property
    def passed(self) -> bool:
        return self.critical_count == 0
