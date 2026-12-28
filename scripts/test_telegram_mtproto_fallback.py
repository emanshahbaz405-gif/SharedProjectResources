import unittest
from unittest.mock import patch
from pathlib import Path
import tempfile

import telegram_archive_reader as reader


class MtprotoFallbackTests(unittest.TestCase):
    def test_known_oversize_uses_mtproto_without_hosted_api_attempt(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "large.bin"
            with patch.object(reader, "download_file") as hosted, patch.object(
                reader, "download_large_file_mtproto", return_value=25 * 1024 * 1024
            ) as mtproto:
                size = reader.download_with_size_fallback("oidc", "SiteResourcesilianalif", 88, target,
                                                          "unique", 21 * 1024 * 1024)
            self.assertEqual(size, 25 * 1024 * 1024)
            hosted.assert_not_called()
            mtproto.assert_called_once()

    def test_hosted_api_limit_error_falls_back_to_mtproto(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "large.bin"
            with patch.object(reader, "download_file",
                              side_effect=RuntimeError("telegram_hosted_bot_api_file_limit_http_413")), patch.object(
                reader, "download_large_file_mtproto", return_value=30 * 1024 * 1024
            ) as mtproto:
                size = reader.download_with_size_fallback("oidc", "SiteResourcesilianalif", 89, target,
                                                          "unique", 0)
            self.assertEqual(size, 30 * 1024 * 1024)
            mtproto.assert_called_once()

    def test_patch_and_diff_files_are_indexed_as_text(self):
        with tempfile.TemporaryDirectory() as tmp:
            patch_file = Path(tmp) / "tesltec-fixes.patch"
            patch_file.write_text(
                "diff --git a/app.py b/app.py\\n"
                "--- a/app.py\\n"
                "+++ b/app.py\\n"
                "@@ -1 +1 @@\\n"
                "-old\\n+new\\n",
                encoding="utf-8",
            )
            pages, kind = reader.extract_index_pages(patch_file)
            self.assertEqual(kind, "text")
            self.assertIn("diff --git", pages[0]["text"])
            self.assertIn("@@ -1 +1 @@", pages[0]["text"])

    def test_missing_mtproto_credentials_are_checked_once_per_run(self):
        class Response:
            ok = False
            status_code = 503

            @staticmethod
            def json():
                return {"error": "telegram_mtproto_credentials_not_configured"}

        with patch.object(reader, "_MTPROTO_CONFIG_CACHE", None), patch.object(
            reader, "_MTPROTO_CONFIG_ERROR", None
        ), patch.object(reader, "github_oidc_token", return_value="oidc"), patch.object(
            reader.SESSION, "get", return_value=Response()
        ) as request:
            for _ in range(2):
                with self.assertRaisesRegex(RuntimeError, "credentials_not_configured"):
                    reader.get_mtproto_config("unused")
            request.assert_called_once()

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

    def test_unrelated_hosted_api_error_is_not_hidden(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "small.bin"
            with patch.object(reader, "download_file",
                              side_effect=RuntimeError("github_oidc_unauthorized")), patch.object(
                reader, "download_large_file_mtproto"
            ) as mtproto:
                with self.assertRaisesRegex(RuntimeError, "github_oidc_unauthorized"):
                    reader.download_with_size_fallback("oidc", "SiteResourcesilianalif", 90, target,
                                                       "unique", 1024)
            mtproto.assert_not_called()


if __name__ == "__main__":
    unittest.main()
