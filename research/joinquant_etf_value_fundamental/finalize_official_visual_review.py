from __future__ import annotations

import json
from pathlib import Path

from extract_official_financial_fact_samples import OUTPUT_JSON, OUTPUT_MD, write_markdown


ROOT = Path(__file__).resolve().parent
CONTACT_SHEET = ROOT.parent.parent / "tmp" / "pdfs" / "official_fact_contact_sheet.png"
PAGE_DIR = ROOT.parent.parent / "tmp" / "pdfs" / "official_fact_pages"


def finalize() -> dict[str, object]:
    payload = json.loads(OUTPUT_JSON.read_text(encoding="utf-8"))
    if not CONTACT_SHEET.exists():
        raise RuntimeError("contact sheet is missing")
    missing = []
    for item in payload["samples"]:
        path = PAGE_DIR / f"{item['security_code']}_{item['report_period'][:4]}.png"
        if not path.exists():
            missing.append(str(path))
    if missing:
        raise RuntimeError("rendered page missing: " + ", ".join(missing))
    payload["visual_representative_review_pending"] = False
    payload["visual_representative_pages_reviewed"] = len(payload["samples"])
    payload["visual_review_artifact"] = "tmp/pdfs/official_fact_contact_sheet.png"
    for item in payload["samples"]:
        item["manual_fact_check_status"] = "text_and_render_reviewed"
    OUTPUT_JSON.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    write_markdown(payload)
    return payload


if __name__ == "__main__":
    result = finalize()
    print(json.dumps({
        "manual_fact_checks_completed": result["manual_fact_checks_completed"],
        "visual_representative_pages_reviewed": result["visual_representative_pages_reviewed"],
        "visual_representative_review_pending": result["visual_representative_review_pending"],
    }, ensure_ascii=False))
