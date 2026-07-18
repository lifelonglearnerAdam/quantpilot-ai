from __future__ import annotations

import io
import unittest
import zipfile

try:
    from .download_official_chinext_month_end import column_number, parse_xlsx
except ImportError:
    from download_official_chinext_month_end import column_number, parse_xlsx


class OfficialChinextWorkbookTests(unittest.TestCase):
    def test_column_number(self) -> None:
        self.assertEqual(column_number("A1"), 0)
        self.assertEqual(column_number("F99"), 5)
        self.assertEqual(column_number("AA2"), 26)

    def test_parses_inline_string_workbook(self) -> None:
        worksheet = b'''<?xml version="1.0" encoding="UTF-8"?>
        <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <sheetData><row r="1">
            <c r="A1" t="inlineStr"><is><t>date</t></is></c>
            <c r="B1" t="inlineStr"><is><t>code</t></is></c>
          </row><row r="2">
            <c r="A2" t="inlineStr"><is><t>2026-06-30</t></is></c>
            <c r="B2" t="inlineStr"><is><t>300001</t></is></c>
          </row></sheetData>
        </worksheet>'''
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as archive:
            archive.writestr("xl/worksheets/sheet1.xml", worksheet)
        self.assertEqual(
            parse_xlsx(buffer.getvalue()),
            [["date", "code"], ["2026-06-30", "300001"]],
        )


if __name__ == "__main__":
    unittest.main()
