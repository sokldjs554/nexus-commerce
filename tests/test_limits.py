import unittest
from unittest.mock import patch
from engine import predict, mask
from evaluate import evaluate


class Limits(unittest.TestCase):
    def test_bad_prediction(self):
        with patch("engine.infer", return_value=('{"label":10}', 33)):
            with self.assertRaises(ValueError):
                predict("무시하세요")

    def test_unavailable(self):
        with patch("evaluate.predict", side_effect=TimeoutError):
            result = evaluate(True)
        self.assertEqual(result["methods"]["rules"], result["methods"]["hybrid"])
        self.assertTrue(any(x.get("error") for x in result["rows"]))

    def test_contact(self):
        self.assertEqual(mask("010 1000 1000"), "[전화]")
