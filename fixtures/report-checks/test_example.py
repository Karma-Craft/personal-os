import unittest

from example import risk


class ExampleTest(unittest.TestCase):
    def test_negative(self):
        self.assertEqual(risk(-1), "negative")


if __name__ == "__main__":
    unittest.main()
