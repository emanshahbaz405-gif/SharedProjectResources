import unittest
from unittest.mock import patch
from pathlib import Path
import tempfile

import telegram_archive_reader as reader


class TelegramBotApiLimitTests(unittest.TestCase):
    def test_known_oversize_is_rejected_without_download_fallback(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "large.bin"
            with patch.object(reader, "download_file") as hosted:
                with self.assertRaisesRegex(RuntimeError, "telegram_file_exceeds_20_mib"):
                    reader.download_with_size_fallback(
                        "oidc", "SiteResourcesilianalif", 88, target,
                        "unique", 21 * 1024 * 1024
                    )
            hosted.assert_not_called()

    def test_files_within_limit_use_hosted_bot_api(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "small.bin"
            with patch.object(reader, "download_file", return_value=1024) as hosted:
                size = reader.download_with_size_fallback(
                    "oidc", "SiteResourcesilianalif", 89, target,
                    "unique", 1024
                )
            self.assertEqual(size, 1024)
            hosted.assert_called_once()

    def test_patch_and_diff_files_are_indexed_as_text(self):
        with tempfile.TemporaryDirectory() as tmp:
            patch_file = Path(tmp) / "tesltec-fixes.patch"
            patch_file.write_text(
                "diff --git a/app.py b/app.py\n--- a/app.py\n+++ b/app.py\n@@ -1 +1 @@\n-old\n+new\n",
                encoding="utf-8",
            )
            pages, kind = reader.extract_index_pages(patch_file)
            self.assertEqual(kind, "text")
            self.assertIn("diff --git", pages[0]["text"])
            self.assertIn("@@ -1 +1 @@", pages[0]["text"])

    def test_archive_api_retries_transient_503_and_paces_success(self):
        class Response:
            def __init__(self, status, body):
                self.status_code = status
                self.ok = status < 400
                self.text = "temporarily unavailable"
                self._body = body

            def json(self):
                return self._body

        with patch.object(reader, "github_oidc_token", return_value="oidc"), patch.object(
            reader.SESSION, "post",
            side_effect=[Response(503, {}), Response(201, {"ok": True, "document": {"duplicate": False}})]
        ) as request, patch.object(reader.time, "sleep") as sleep:
            result = reader.post_archive_api("/archive-index", {"filename": "x.txt"}, (30, 180), "archive_index")
        self.assertTrue(result["ok"])
        self.assertEqual(request.call_count, 2)
        sleep.assert_any_call(1)
        sleep.assert_any_call(0.2)


if __name__ == "__main__":
    unittest.main()
