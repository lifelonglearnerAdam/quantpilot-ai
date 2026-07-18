from __future__ import annotations

import json
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parent
SAMPLES = ROOT / "ETF_FUNDAMENTAL_SNAPSHOTS" / "current_2026-06-30" / "official_manual_fact_samples.json"
OUTPUT_DIR = ROOT.parent.parent / "tmp" / "pdfs" / "official_fact_pages"
CONTACT_SHEET = ROOT.parent.parent / "tmp" / "pdfs" / "official_fact_contact_sheet.png"


def render() -> dict[str, object]:
    payload = json.loads(SAMPLES.read_text(encoding="utf-8"))
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    rendered: list[dict[str, object]] = []
    for item in payload["samples"]:
        key = f"{item['security_code']}_{item['report_period'][:4]}"
        pdf_path = ROOT / item["local_pdf"]
        prefix = OUTPUT_DIR / key
        png_path = prefix.with_suffix(".png")
        if not png_path.exists():
            subprocess.run(
                ["pdftoppm", "-png", "-f", str(item["fact_page"]), "-l", str(item["fact_page"]), "-r", "120", "-singlefile", str(pdf_path), str(prefix)],
                check=True,
                capture_output=True,
            )
        rendered.append({
            "key": key,
            "path": str(png_path.relative_to(ROOT.parent.parent)).replace("\\", "/"),
            "security_code": item["security_code"],
            "report_period": item["report_period"],
            "fact_page": item["fact_page"],
        })
    make_contact_sheet(rendered)
    return {"rendered": rendered, "contact_sheet": str(CONTACT_SHEET.relative_to(ROOT.parent.parent)).replace("\\", "/")}


def make_contact_sheet(rendered: list[dict[str, object]]) -> None:
    tiles: list[Image.Image] = []
    tile_width = 330
    for item in rendered:
        image = Image.open(ROOT.parent.parent / item["path"]).convert("RGB")
        scale = tile_width / image.width
        tile = image.resize((tile_width, max(1, round(image.height * scale))))
        canvas = Image.new("RGB", (tile_width, tile.height + 34), "white")
        canvas.paste(tile, (0, 34))
        draw = ImageDraw.Draw(canvas)
        draw.text((6, 8), f"{item['security_code']} {item['report_period'][:4]} p.{item['fact_page']}", fill="black")
        tiles.append(canvas)
    columns = 3
    rows = (len(tiles) + columns - 1) // columns
    width = columns * tile_width
    height = max(tile.height for tile in tiles) * rows
    sheet = Image.new("RGB", (width, height), "#dddddd")
    for index, tile in enumerate(tiles):
        sheet.paste(tile, ((index % columns) * tile_width, (index // columns) * tile.height))
    CONTACT_SHEET.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(CONTACT_SHEET, format="PNG", optimize=True)


if __name__ == "__main__":
    print(json.dumps(render(), ensure_ascii=False, indent=2))
