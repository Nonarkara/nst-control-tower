import json
import unittest
from unittest.mock import patch

import regenerate as research


class ResearchTests(unittest.TestCase):
    def setUp(self):
        self.manifest = json.loads(research.MANIFEST.read_bytes())
        self.study = research.read_input(self.manifest, "observations")
        self.coverage = research.read_input(self.manifest, "coverage")

    def test_reviewed_table(self):
        self.assertEqual(research.digest(research.regenerate()), self.manifest["csvSha256"])
        self.assertIn(("south", 0, 62), research.ratios(self.coverage, self.study))
        self.assertEqual(str(research.percent(0, 62)), "0.0")
        self.assertEqual(str(research.percent(3, 16)), "18.8")

    def test_no_sample(self):
        self.study["observations"] = []
        for area in self.study["areas"]:
            area["visibleFootprints"] = 0
        coverage = dict(originalFootprints=0, addedFootprints=0)
        rows = research.ratios(coverage, self.study)
        self.assertEqual([research.percent(n, d) for _, n, d in rows], [""] * 7)

    def test_bad_inputs(self):
        for name in ("coverage", "observations"):
            with self.subTest(name=name):
                self.manifest[name + "Sha256"] = "0" * 64
                with self.assertRaisesRegex(ValueError, "revision mismatch"):
                    research.read_input(self.manifest, name)
                with patch.object(research.Path, "read_bytes", side_effect=FileNotFoundError):
                    with self.assertRaises(FileNotFoundError):
                        research.read_input(self.manifest, name)

    def test_invalid_records(self):
        for collection, change, reason in [
            ("observations", {"id": self.study["observations"][1]["id"]}, "duplicate"),
            ("areas", {"id": self.study["areas"][1]["id"]}, "duplicate"),
            ("areas", {"visibleFootprints": 0}, "sample mismatch"),
            ("observations", {"area": "other"}, "unrecognized area"),
            ("observations", {"shape": "other"}, "unexpected shape"),
            ("observations", {"shape": "flat", "openAir": True}, "open-air"),
        ]:
            with self.subTest(reason=reason, collection=collection):
                with patch.dict(self.study[collection][0], change):
                    with self.assertRaisesRegex(ValueError, reason):
                        research.ratios(self.coverage, self.study)


if __name__ == "__main__":
    unittest.main()
