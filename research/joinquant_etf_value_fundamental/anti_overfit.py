"""Pre-registered anti-overfit checks for the ETF fundamental study.

This module is deliberately an evidence verifier, not a performance generator.
It accepts only frozen, point-in-time research evidence. Missing, malformed, or
incomplete evidence returns a failed-closed result with no performance metrics.

The test families are inspired by Miasyster/QuantGPT's rolling, placebo, and
adversarial validators, but the gates here are stricter and specific to this
study: train/validation/test isolation, announcement-date delay, cost stress,
parameter-neighbour stability, contribution concentration, independent-source
recalculation, and an explicit multiple-trial penalty.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from typing import Any, Iterable, Mapping


SCHEMA_VERSION = "1.0"
MIN_PERMUTATIONS = 100
MIN_WINDOWS = 3
MIN_TEST_WINDOW_DAYS = 1000
MIN_NEIGHBOURS = 6
MIN_POSITIVE_NEIGHBOURS = 4
MIN_POSITIVE_WINDOW_FRACTION = 0.60
MAX_BEST_YEAR_SHARE = 0.50
MAX_BEST_ASSET_SHARE = 0.60
MAX_SOURCE_DIFFERENCE_BPS = 100.0
ALPHA = 0.05

TEST_NAMES = (
    "time_isolation",
    "walk_forward_stability",
    "parameter_neighbourhood",
    "cost_stress",
    "announcement_delay",
    "best_year_exclusion",
    "best_asset_exclusion",
    "second_source_recompute",
    "permutation_placebo",
    "white_noise_baseline",
    "multiple_trial_penalty",
)


@dataclass(frozen=True)
class Check:
    name: str
    status: str
    passed: bool
    reason: str
    metrics: Mapping[str, Any] | None = None

    def as_dict(self) -> dict[str, Any]:
        return {
            "status": self.status,
            "passed": self.passed,
            "reason": self.reason,
            "metrics": dict(self.metrics) if self.metrics is not None else None,
        }


@dataclass
class AntiOverfitResult:
    status: str
    decision: str
    passed: bool
    checks: list[Check] = field(default_factory=list)
    blocking_findings: list[str] = field(default_factory=list)
    performance_metrics: None = None
    trial_count: int | None = None

    def as_dict(self) -> dict[str, Any]:
        return {
            "schema_version": SCHEMA_VERSION,
            "status": self.status,
            "decision": self.decision,
            "passed": self.passed,
            "performance_metrics": self.performance_metrics,
            "trial_count": self.trial_count,
            "checks": {check.name: check.as_dict() for check in self.checks},
            "blocking_findings": list(self.blocking_findings),
        }


def _finite_number(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _date(value: Any) -> date | None:
    if not isinstance(value, str):
        return None
    try:
        return date.fromisoformat(value[:10])
    except ValueError:
        return None


def _bool(value: Any) -> bool:
    return value is True


def _sha256(value: Any) -> bool:
    if not isinstance(value, str) or len(value) != 64:
        return False
    return all(character in "0123456789abcdef" for character in value.lower())


def _check(
    name: str,
    passed: bool,
    reason: str,
    metrics: Mapping[str, Any] | None = None,
    *,
    status: str = "executed",
) -> Check:
    return Check(name=name, status=status, passed=bool(passed), reason=reason, metrics=metrics)


def _not_executed_checks(reason: str) -> list[Check]:
    return [
        _check(name, False, reason, status="not_executed")
        for name in TEST_NAMES
    ]


def _blocked_evidence_result(status: str, reason: str, finding: str) -> dict[str, Any]:
    payload = AntiOverfitResult(
        status=status,
        decision="fail_closed",
        passed=False,
        checks=_not_executed_checks(reason),
        blocking_findings=[finding],
    ).as_dict()
    payload.update(
        {
            "lock_verified": status != "blocked_lock_failed",
            "historical_results_generated": False,
            "forward_observation_authorized": False,
            "real_money_allowed": False,
        }
    )
    return payload


def build_blocked_report(
    data_quality: Mapping[str, Any],
    *,
    lock_verified: bool = True,
    reason: str | None = None,
) -> dict[str, Any]:
    """Return a report that contains no invented performance numbers."""

    fundamental = data_quality.get("fundamental_data", {})
    findings = list(data_quality.get("blocking_findings", []))
    if reason:
        findings.append(reason)
    if not lock_verified:
        findings.append("research lock verification failed")
    result = AntiOverfitResult(
        status="not_executed_data_gate_failed",
        decision="fail_closed",
        passed=False,
        checks=_not_executed_checks(
            reason or "历史数据门禁未通过，反过拟合检测未执行"
        ),
        blocking_findings=findings,
    )
    payload = result.as_dict()
    payload.update(
        {
            "data_gate": {
                "historical_value_backtest_authorized": False,
                "weight_coverage": fundamental.get("weight_coverage", 0),
                "point_in_time_financial_observations": fundamental.get(
                    "point_in_time_financial_observations", 0
                ),
            },
            "lock_verified": lock_verified,
            "historical_results_generated": False,
            "forward_observation_authorized": False,
            "real_money_allowed": False,
        }
    )
    return payload


def _require_mapping(evidence: Mapping[str, Any], key: str) -> Mapping[str, Any] | None:
    value = evidence.get(key)
    return value if isinstance(value, Mapping) else None


def _conclusion_sign(value: float) -> int:
    return 1 if value > 0 else -1 if value < 0 else 0


def _same_conclusion(base: float, stressed: float) -> bool:
    base_sign = _conclusion_sign(base)
    return base_sign != 0 and _conclusion_sign(stressed) == base_sign


def _time_isolation(evidence: Mapping[str, Any]) -> Check:
    windows = evidence.get("windows")
    locked_at = _date(evidence.get("research_locked_at"))
    forward_start = _date(evidence.get("future_observation_start"))
    if locked_at is None or forward_start is None or forward_start <= locked_at:
        return _check(
            "time_isolation",
            False,
            "future observation start must be recorded after the research lock date",
        )
    if not isinstance(windows, list) or len(windows) < MIN_WINDOWS:
        return _check(
            "time_isolation",
            False,
            f"at least {MIN_WINDOWS} complete rolling windows are required",
            {"window_count": len(windows) if isinstance(windows, list) else 0},
        )
    parsed: list[dict[str, date]] = []
    for index, window in enumerate(windows):
        if not isinstance(window, Mapping):
            return _check("time_isolation", False, f"window {index} is not an object")
        names = (
            "train_start",
            "train_end",
            "validation_start",
            "validation_end",
            "test_start",
            "test_end",
        )
        values = {name: _date(window.get(name)) for name in names}
        if any(value is None for value in values.values()):
            return _check(
                "time_isolation",
                False,
                f"window {index} has an invalid or missing date",
            )
        typed = {name: value for name, value in values.items() if value is not None}
        if not (
            typed["train_start"] < typed["train_end"] <= typed["validation_start"]
            < typed["validation_end"] <= typed["test_start"] < typed["test_end"]
        ):
            return _check(
                "time_isolation",
                False,
                f"window {index} train/validation/test intervals overlap or are out of order",
            )
        test_span_days = (typed["test_end"] - typed["test_start"]).days
        if test_span_days < MIN_TEST_WINDOW_DAYS:
            return _check(
                "time_isolation",
                False,
                f"window {index} test span is shorter than the locked three-year scale",
                {"test_span_days": test_span_days, "minimum_days": MIN_TEST_WINDOW_DAYS},
            )
        feature_cutoff = _date(window.get("feature_cutoff_max"))
        if feature_cutoff is None or feature_cutoff >= typed["test_start"]:
            return _check(
                "time_isolation",
                False,
                f"window {index} feature cutoff is missing or can see the test period",
            )
        parsed.append(typed)
    for previous, current in zip(parsed, parsed[1:]):
        if current["test_start"] < previous["test_start"]:
            return _check("time_isolation", False, "test windows are not chronological")
    return _check(
        "time_isolation",
        True,
        "all rolling windows are strictly ordered and feature cutoffs precede tests",
        {
            "window_count": len(parsed),
            "research_locked_at": locked_at.isoformat(),
            "future_observation_start": forward_start.isoformat(),
        },
    )


def _walk_forward_stability(windows: Any) -> Check:
    if not isinstance(windows, list) or len(windows) < MIN_WINDOWS:
        return _check("walk_forward_stability", False, "rolling windows are insufficient")
    returns = [_finite_number(item.get("test_net_return")) for item in windows if isinstance(item, Mapping)]
    if len(returns) != len(windows) or any(item is None for item in returns):
        return _check("walk_forward_stability", False, "each test window needs a finite net return")
    positive_fraction = sum(value > 0 for value in returns if value is not None) / len(returns)
    worst = min(returns)
    passed = positive_fraction >= MIN_POSITIVE_WINDOW_FRACTION
    return _check(
        "walk_forward_stability",
        passed,
        "positive test-window fraction meets the pre-registered threshold"
        if passed
        else "too few positive out-of-sample windows",
        {
            "window_count": len(returns),
            "positive_window_fraction": round(positive_fraction, 6),
            "worst_test_net_return": round(worst, 8),
            "required_positive_fraction": MIN_POSITIVE_WINDOW_FRACTION,
        },
    )


def _parameter_neighbourhood(neighbours: Any) -> Check:
    if not isinstance(neighbours, list) or len(neighbours) != MIN_NEIGHBOURS:
        return _check(
            "parameter_neighbourhood",
            False,
            f"exactly {MIN_NEIGHBOURS} pre-registered neighbours are required",
            {"provided": len(neighbours) if isinstance(neighbours, list) else 0},
        )
    returns = [_finite_number(item.get("net_return")) for item in neighbours if isinstance(item, Mapping)]
    if len(returns) != MIN_NEIGHBOURS or any(value is None for value in returns):
        return _check("parameter_neighbourhood", False, "neighbour results must be finite")
    positive_count = sum(value > 0 for value in returns if value is not None)
    passed = positive_count >= MIN_POSITIVE_NEIGHBOURS
    return _check(
        "parameter_neighbourhood",
        passed,
        "at least four of six neighbours remain positive"
        if passed
        else "parameter neighbourhood is unstable",
        {
            "positive_count": positive_count,
            "total_count": len(returns),
            "required_positive_count": MIN_POSITIVE_NEIGHBOURS,
        },
    )


def _cost_stress(evidence: Mapping[str, Any]) -> Check:
    base = _finite_number(evidence.get("base_net_return"))
    costs = _require_mapping(evidence, "cost_stress")
    if base is None or costs is None:
        return _check("cost_stress", False, "base return and 1x/2x/3x cost results are required")
    values: dict[str, float] = {}
    for multiplier in ("1", "2", "3"):
        value = _finite_number(costs.get(multiplier))
        if value is None:
            return _check("cost_stress", False, f"missing finite result for {multiplier}x cost")
        values[multiplier] = value
    monotonic = values["1"] >= values["2"] >= values["3"]
    passed = base > 0 and values["1"] > 0 and values["2"] > 0 and values["3"] > 0 and monotonic
    return _check(
        "cost_stress",
        passed,
        "net result remains positive through three-times cost"
        if passed
        else "cost stress reverses or fails the positive conclusion",
        {
            "base": base,
            "net_return_by_cost_multiplier": values,
            "non_increasing_with_cost": monotonic,
        },
    )


def _delay_stress(evidence: Mapping[str, Any]) -> Check:
    base = _finite_number(evidence.get("base_net_return"))
    delayed = _finite_number(evidence.get("one_day_extra_delay_net_return"))
    if base is None or delayed is None:
        return _check("announcement_delay", False, "base and one-day extra announcement-delay results are required")
    passed = _same_conclusion(base, delayed)
    return _check(
        "announcement_delay",
        passed,
        "one extra trading-day delay does not reverse the conclusion"
        if passed
        else "announcement delay reverses or erases the conclusion",
        {"base_net_return": base, "one_day_extra_delay_net_return": delayed},
    )


def reconcile_contributions(evidence: Mapping[str, Any]) -> dict[str, Any]:
    ledger = _require_mapping(evidence, "contribution_ledger")
    if ledger is None:
        return {"passed": False, "error": "contribution ledger is required"}
    declared_total = _finite_number(ledger.get("total_positive_profit"))
    years = ledger.get("years")
    assets = ledger.get("assets")
    if declared_total is None or declared_total <= 0:
        return {"passed": False, "error": "positive profit total must be finite and positive"}
    if not isinstance(years, Mapping) or not isinstance(assets, Mapping):
        return {"passed": False, "error": "year and asset contribution mappings are required"}

    def parse(rows: Mapping[str, Any]) -> dict[str, float] | None:
        parsed = {str(key): _finite_number(value) for key, value in rows.items()}
        if not parsed or any(value is None for value in parsed.values()):
            return None
        return {key: value for key, value in parsed.items() if value is not None}

    year_values = parse(years)
    asset_values = parse(assets)
    if year_values is None or asset_values is None:
        return {"passed": False, "error": "contribution values must all be finite"}
    positive_year_total = sum(max(0.0, value) for value in year_values.values())
    positive_asset_total = sum(max(0.0, value) for value in asset_values.values())
    tolerance = max(1e-8, declared_total * 1e-8)
    reconciled = (
        abs(positive_year_total - declared_total) <= tolerance
        and abs(positive_asset_total - declared_total) <= tolerance
    )
    return {
        "passed": reconciled,
        "declared_total_positive_profit": declared_total,
        "year_positive_profit_sum": positive_year_total,
        "asset_positive_profit_sum": positive_asset_total,
        "best_year": max(year_values, key=lambda key: year_values[key]),
        "best_asset": max(asset_values, key=lambda key: asset_values[key]),
        "best_year_share": max(max(0.0, value) for value in year_values.values())
        / declared_total,
        "best_asset_share": max(max(0.0, value) for value in asset_values.values())
        / declared_total,
        "tolerance": tolerance,
    }


def _contribution_exclusion(evidence: Mapping[str, Any], *, best_year: bool) -> Check:
    name = "best_year_exclusion" if best_year else "best_asset_exclusion"
    result_key = "without_best_year_net_return" if best_year else "without_best_asset_net_return"
    maximum = MAX_BEST_YEAR_SHARE if best_year else MAX_BEST_ASSET_SHARE
    reconciliation = reconcile_contributions(evidence)
    share = (
        _finite_number(
            reconciliation.get("best_year_share" if best_year else "best_asset_share")
        )
        if reconciliation.get("passed") is True
        else None
    )
    result = _finite_number(evidence.get(result_key))
    if share is None or result is None:
        return _check(
            name,
            False,
            f"reconciled contribution ledger and {result_key} are required",
            reconciliation,
        )
    base = _finite_number(evidence.get("base_net_return"))
    passed = 0 <= share <= maximum and base is not None and _same_conclusion(base, result)
    return _check(
        name,
        passed,
        "removing the largest contribution does not reverse the conclusion"
        if passed
        else "result depends too heavily on one year or one ETF",
        {
            **reconciliation,
            "share": share,
            "maximum_share": maximum,
            "stressed_net_return": result,
        },
    )


def _second_source(evidence: Mapping[str, Any]) -> Check:
    source = _require_mapping(evidence, "second_source")
    if source is None:
        return _check("second_source_recompute", False, "second-source recomputation evidence is required")
    difference = _finite_number(source.get("max_absolute_difference_bps"))
    same = source.get("same_conclusion")
    manifest = source.get("source_manifest_sha256")
    if difference is None or not isinstance(same, bool) or not _sha256(manifest):
        return _check(
            "second_source_recompute",
            False,
            "source difference, conclusion comparison, and source manifest hash are required",
        )
    passed = difference <= MAX_SOURCE_DIFFERENCE_BPS and same
    return _check(
        "second_source_recompute",
        passed,
        "second source agrees within the pre-registered tolerance"
        if passed
        else "second source disagreement is material or changes the conclusion",
        {
            "max_absolute_difference_bps": difference,
            "same_conclusion": same,
            "source_manifest_sha256": manifest,
        },
    )


def _permutation(evidence: Mapping[str, Any]) -> Check:
    placebo = _require_mapping(evidence, "permutation_placebo")
    if placebo is None:
        return _check("permutation_placebo", False, "permutation placebo evidence is required")
    real = _finite_number(placebo.get("real_statistic"))
    null = placebo.get("null_statistics")
    trials = placebo.get("permutation_count")
    random_seed = placebo.get("random_seed")
    requested = evidence.get("trial_count")
    try:
        count = int(trials)
    except (TypeError, ValueError):
        count = 0
    try:
        requested_trials = int(requested)
    except (TypeError, ValueError):
        requested_trials = 0
    if (
        real is None
        or not isinstance(null, list)
        or count < MIN_PERMUTATIONS
        or len(null) != count
        or not isinstance(random_seed, int)
    ):
        return _check(
            "permutation_placebo",
            False,
            f"at least {MIN_PERMUTATIONS} recorded placebo permutations are required",
            {"permutation_count": count, "required": MIN_PERMUTATIONS},
        )
    values = [_finite_number(item) for item in null]
    if any(item is None for item in values):
        return _check("permutation_placebo", False, "null statistics must all be finite")
    absolute_real = abs(real)
    exceed = sum(abs(item) >= absolute_real for item in values if item is not None)
    raw_p = (1 + exceed) / (1 + count)
    adjusted_p = min(1.0, raw_p * max(1, requested_trials))
    passed = adjusted_p <= ALPHA
    return _check(
        "permutation_placebo",
        passed,
        "real statistic beats the placebo distribution after trial penalty"
        if passed
        else "placebo distribution is not sufficiently separated after trial penalty",
        {
            "real_statistic": real,
            "null_abs_95th": _percentile([abs(item) for item in values if item is not None], 0.95),
            "permutation_count": count,
            "raw_p_value": round(raw_p, 8),
            "trial_count": requested_trials,
            "random_seed": random_seed,
            "bonferroni_adjusted_p_value": round(adjusted_p, 8),
        },
    )


def _percentile(values: Iterable[float], fraction: float) -> float:
    ordered = sorted(values)
    if not ordered:
        return float("nan")
    position = (len(ordered) - 1) * fraction
    lower = math.floor(position)
    upper = math.ceil(position)
    if lower == upper:
        return round(float(ordered[lower]), 8)
    weight = position - lower
    return round(float(ordered[lower] * (1 - weight) + ordered[upper] * weight), 8)


def _white_noise(evidence: Mapping[str, Any]) -> Check:
    noise = _require_mapping(evidence, "white_noise")
    if noise is None:
        return _check("white_noise_baseline", False, "white-noise baseline evidence is required")
    real = _finite_number(noise.get("real_statistic"))
    values = noise.get("noise_statistics")
    try:
        count = int(noise.get("noise_count"))
    except (TypeError, ValueError):
        count = 0
    random_seed = noise.get("random_seed")
    if (
        real is None
        or not isinstance(values, list)
        or count < MIN_PERMUTATIONS
        or len(values) != count
        or not isinstance(random_seed, int)
    ):
        return _check(
            "white_noise_baseline",
            False,
            f"at least {MIN_PERMUTATIONS} recorded white-noise trials and a fixed seed are required",
        )
    finite_values = [_finite_number(value) for value in values]
    if any(value is None for value in finite_values):
        return _check("white_noise_baseline", False, "white-noise statistics must all be finite")
    maximum = max(abs(value) for value in finite_values if value is not None)
    passed = abs(real) > abs(maximum)
    return _check(
        "white_noise_baseline",
        passed,
        "real statistic is larger than the white-noise baseline"
        if passed
        else "white-noise baseline is as strong as the real result",
        {
            "real_statistic": real,
            "max_absolute_noise_statistic": maximum,
            "noise_count": count,
            "random_seed": random_seed,
        },
    )


def _multiple_trials(evidence: Mapping[str, Any]) -> Check:
    try:
        trials = int(evidence.get("trial_count"))
    except (TypeError, ValueError):
        trials = 0
    registry_hash = evidence.get("trial_registry_sha256")
    registry_complete = evidence.get("trial_registry_complete")
    placebo = _require_mapping(evidence, "permutation_placebo")
    real = _finite_number(placebo.get("real_statistic")) if placebo else None
    null = placebo.get("null_statistics") if placebo else None
    if (
        trials <= 0
        or not _sha256(registry_hash)
        or registry_complete is not True
        or real is None
        or not isinstance(null, list)
        or len(null) < MIN_PERMUTATIONS
    ):
        return _check(
            "multiple_trial_penalty",
            False,
            "complete trial registry and placebo distribution are required",
        )
    values = [_finite_number(value) for value in null]
    if any(value is None for value in values):
        return _check("multiple_trial_penalty", False, "placebo statistics must all be finite")
    exceed = sum(abs(value) >= abs(real) for value in values if value is not None)
    raw_p = (1 + exceed) / (1 + len(values))
    bonferroni_alpha = ALPHA / trials
    passed = raw_p <= bonferroni_alpha
    return _check(
        "multiple_trial_penalty",
        passed,
        "complete trial registry passes the fixed Bonferroni threshold"
        if passed
        else "multiple-trial penalty removes the apparent significance",
        {
            "trial_count": trials,
            "trial_registry_sha256": registry_hash,
            "raw_p_value": round(raw_p, 8),
            "bonferroni_alpha": round(bonferroni_alpha, 8),
        },
    )


def evaluate_evidence(evidence: Mapping[str, Any], *, lock_verified: bool = True) -> dict[str, Any]:
    """Evaluate a frozen evidence bundle; malformed bundles fail closed."""

    if not lock_verified:
        return _blocked_evidence_result(
            "blocked_lock_failed",
            "research lock verification failed",
            "research lock verification failed",
        )
    required_flags = (
        "data_gate_passed",
        "strategy_frozen",
        "future_period_is_after_lock",
    )
    missing_flags = [name for name in required_flags if not _bool(evidence.get(name))]
    if not _sha256(evidence.get("data_manifest_sha256")):
        missing_flags.append("data_manifest_sha256")
    if evidence.get("strategy_id") not in {"F1", "F2", "F3"}:
        missing_flags.append("strategy_id")
    if missing_flags:
        result = _blocked_evidence_result(
            "blocked_evidence_incomplete",
            f"required frozen evidence fields are false or invalid: {missing_flags}",
            "frozen anti-overfit evidence is incomplete",
        )
        result["blocking_findings"] = [
            f"missing, false, or invalid evidence field: {name}" for name in missing_flags
        ]
        return result

    checks = [
        _time_isolation(evidence),
        _walk_forward_stability(evidence.get("windows")),
        _parameter_neighbourhood(evidence.get("parameter_neighbours")),
        _cost_stress(evidence),
        _delay_stress(evidence),
        _contribution_exclusion(evidence, best_year=True),
        _contribution_exclusion(evidence, best_year=False),
        _second_source(evidence),
        _permutation(evidence),
        _white_noise(evidence),
        _multiple_trials(evidence),
    ]
    failures = [check.reason for check in checks if not check.passed]
    passed = not failures
    try:
        trial_count = int(evidence.get("trial_count"))
    except (TypeError, ValueError):
        trial_count = None
    result = AntiOverfitResult(
        status="passed" if passed else "failed",
        decision="eligible_for_forward_observation" if passed else "fail_closed",
        passed=passed,
        checks=checks,
        blocking_findings=failures,
        trial_count=trial_count,
    )
    output = result.as_dict()
    output.update(
        {
            "strategy_id": evidence.get("strategy_id"),
            "data_manifest_sha256": evidence.get("data_manifest_sha256"),
            "lock_verified": lock_verified,
            "historical_results_generated": True,
            "forward_observation_authorized": passed,
            "real_money_allowed": False,
        }
    )
    return output


def load_and_evaluate(path: Path, *, lock_verified: bool = True) -> dict[str, Any]:
    try:
        evidence = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        return _blocked_evidence_result(
            "blocked_evidence_unreadable",
            f"evidence file cannot be read: {type(error).__name__}",
            "anti-overfit evidence is unreadable",
        )
    if not isinstance(evidence, Mapping):
        return _blocked_evidence_result(
            "blocked_evidence_invalid",
            "evidence root must be an object",
            "anti-overfit evidence root is not an object",
        )
    return evaluate_evidence(evidence, lock_verified=lock_verified)
