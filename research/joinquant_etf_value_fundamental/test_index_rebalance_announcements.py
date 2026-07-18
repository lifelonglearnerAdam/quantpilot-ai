from __future__ import annotations

import unittest

try:
    from .download_index_rebalance_announcements import (
        build_manifest,
        collect_attachment_candidates,
        extract_content_anchors,
        infer_extension,
        normalize_official_url,
    )
except ImportError:
    from download_index_rebalance_announcements import (
        build_manifest,
        collect_attachment_candidates,
        extract_content_anchors,
        infer_extension,
        normalize_official_url,
    )


class OfficialAnnouncementAttachmentTests(unittest.TestCase):
    def test_extracts_only_official_document_links(self) -> None:
        content = """
        <p><a href="https://oss-ch.csindex.com.cn/files/adjustment.xlsx">调整名单</a></p>
        <p><a href="https://example.com/not-official.xlsx">外部文件</a></p>
        <p><a href="javascript:void(0)">下载</a></p>
        <p><a href="/files/rules.pdf">编制方案</a></p>
        """
        self.assertEqual(
            extract_content_anchors(content),
            [
                {
                    "source_url": "https://oss-ch.csindex.com.cn/files/adjustment.xlsx",
                    "anchor_text": "调整名单",
                },
                {
                    "source_url": "https://www.csindex.com.cn/files/rules.pdf",
                    "anchor_text": "编制方案",
                },
            ],
        )

    def test_normalizes_official_relative_and_scheme_less_urls(self) -> None:
        self.assertEqual(
            normalize_official_url("file/20161208cons.xls"),
            "https://www.csindex.com.cn/file/20161208cons.xls",
        )
        self.assertEqual(
            normalize_official_url("www.csindex.com.cn/download/list.xlsx"),
            "https://www.csindex.com.cn/download/list.xlsx",
        )
        self.assertIsNone(normalize_official_url("https://example.com/list.xlsx"))

    def test_enclosure_and_content_anchor_are_deduplicated(self) -> None:
        detail = {
            "enclosureList": [{
                "id": 7,
                "fileName": "名单.xlsx",
                "fileUrl": "https://oss-ch.csindex.com.cn/files/list.xlsx",
            }],
            "content": (
                '<a href="https://oss-ch.csindex.com.cn/files/list.xlsx">调整名单</a>'
                '<a href="https://oss-ch.csindex.com.cn/files/other.pdf">公告</a>'
            ),
        }
        candidates = collect_attachment_candidates(detail)
        self.assertEqual(len(candidates), 2)
        self.assertEqual(candidates[0]["source_kind"], "enclosure_list")
        self.assertEqual(candidates[1]["source_kind"], "content_anchor")

    def test_infers_document_type_from_magic_bytes(self) -> None:
        self.assertEqual(infer_extension(b"%PDF-1.7", "wrong.bin", None), ".pdf")
        self.assertEqual(infer_extension(bytes.fromhex("D0CF11E0") + b"data", None, None), ".xls")
        self.assertEqual(
            infer_extension(b"PK\x03\x04data", "weights.xlsx", "application/octet-stream"),
            ".xlsx",
        )

    def test_partial_manifest_exposes_detail_failures(self) -> None:
        manifest = build_manifest(
            {"csi300": 1},
            [{
                "detail_download_error": "403 Client Error",
                "attachments": [],
            }],
            run_complete=False,
        )
        self.assertFalse(manifest["run_complete"])
        self.assertIsNone(manifest["halt_reason"])
        self.assertEqual(manifest["announcement_detail_failure_count"], 1)


if __name__ == "__main__":
    unittest.main()
