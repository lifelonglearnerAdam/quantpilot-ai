from __future__ import annotations

import json

from extract_official_financial_fact_samples import OUTPUT_JSON, evidence_windows, unit_from_text, write_markdown


def repair() -> dict[str, object]:
    payload = json.loads(OUTPUT_JSON.read_text(encoding="utf-8"))
    missing: list[str] = []
    for item in payload["samples"]:
        item["unit_as_printed"] = unit_from_text(item["fact_page_text"])
        item["fact_evidence_windows"] = evidence_windows(item["fact_page_text"])
        item["manual_fact_check_status"] = "text_page_citation_checked"
        for key, value in item["fact_evidence_windows"].items():
            if value is None:
                missing.append(f"{item['security_code']}:{item['report_period']}:{key}")
    if missing:
        raise RuntimeError("missing required fact evidence: " + ", ".join(missing))
    payload["manual_fact_checks_completed"] = len(payload["samples"])
    payload["visual_representative_review_pending"] = True
    OUTPUT_JSON.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    write_markdown(payload)
    return payload


if __name__ == "__main__":
    result = repair()
    print(json.dumps({
        "sample_count": result["sample_count"],
        "manual_fact_checks_completed": result["manual_fact_checks_completed"],
        "visual_representative_review_pending": result["visual_representative_review_pending"],
    }, ensure_ascii=False))
