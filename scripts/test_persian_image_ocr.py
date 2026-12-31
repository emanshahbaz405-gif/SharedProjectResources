import tempfile
import unittest
from types import SimpleNamespace
from pathlib import Path
from unittest.mock import patch

from PIL import Image
import telegram_archive_reader as reader


class PersianImageOCRQualityTests(unittest.TestCase):
    def make_image(self, root):
        path = Path(root) / "sample.png"
        Image.new("RGB", (320, 180), "white").save(path)
        return path

    def test_tesseract_tsv_uses_single_tab_delimiter(self):
        with tempfile.TemporaryDirectory() as tmp:
            image = self.make_image(tmp)
            tsv = (
                "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n"
                "5\t1\t1\t1\t1\t1\t0\t0\t20\t10\t91.5\tElevator\n"
            )
            result = SimpleNamespace(returncode=0, stdout=tsv, stderr="")
            with patch.object(reader.subprocess, "run", return_value=result):
                text, confidence, count = reader._tesseract_image_candidate(image, 6)
        self.assertEqual(text, "Elevator")
        self.assertEqual(confidence, 91.5)
        self.assertEqual(count, 1)

    def test_selects_best_candidate_and_marks_good_text_pass(self):
        with tempfile.TemporaryDirectory() as tmp:
            image = self.make_image(tmp)
            def candidate(path, psm):
                if path.name.startswith("enhanced") and psm == 6:
                    return ("این یک متن فارسی معتبر برای آزمون کنترل کیفیت است", 82.5, 9)
                return ("متن", 20.0, 1)
            with patch.object(reader, "_tesseract_image_candidate", side_effect=candidate):
                result = reader.recognize_image(image)
        self.assertEqual(result["ocr_quality"], "pass")
        self.assertEqual(result["ocr_confidence"], 82.5)
        self.assertEqual(result["ocr_variant"], "enhanced")
        self.assertEqual(result["ocr_psm"], 6)

    def test_low_confidence_text_is_flagged_for_review(self):
        with tempfile.TemporaryDirectory() as tmp:
            image = self.make_image(tmp)
            with patch.object(reader, "_tesseract_image_candidate",
                              return_value=("متن نامطمئن و ناقص", 31.0, 5)):
                result = reader.recognize_image(image)
        self.assertEqual(result["ocr_quality"], "review")
        self.assertEqual(result["method"], "image_ocr_low_quality_review_v2")

    def test_empty_ocr_is_flagged_for_review(self):
        with tempfile.TemporaryDirectory() as tmp:
            image = self.make_image(tmp)
            with patch.object(reader, "_tesseract_image_candidate",
                              return_value=("", None, 0)):
                result = reader.recognize_image(image)
        self.assertEqual(result["ocr_quality"], "review")
        self.assertEqual(result["text"], "")


if __name__ == "__main__":
    unittest.main()
