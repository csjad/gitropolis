import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from gitropolis.gitlog import Building
from gitropolis.layout import build_city


def make(path, loc):
    return Building(path=path, loc=loc, lang="Python", color="#4d7ea8",
                    commits=1, churn=loc, first=0, last=0, author="dev")


class LayoutTest(unittest.TestCase):
    def setUp(self):
        self.buildings = [
            make("src/app/main.py", 420),
            make("src/app/router.py", 180),
            make("src/app/models/user.py", 260),
            make("src/app/models/post.py", 90),
            make("src/utils.py", 40),
            make("docs/readme.md", 30),
            make("README.md", 12),
            make("tests/test_app.py", 300),
            make("tests/test_models.py", 120),
            make("web/index.html", 60),
            make("web/app.js", 500),
            make("web/style.css", 220),
        ]
        self.districts, self.extent = build_city(self.buildings)

    def test_every_building_has_a_positive_footprint(self):
        for b in self.buildings:
            self.assertGreater(b.w, 0)
            self.assertGreater(b.d, 0)
            self.assertGreater(b.h, 0)

    def test_inside_the_city_bounds(self):
        for b in self.buildings:
            self.assertGreaterEqual(b.x, -0.001)
            self.assertGreaterEqual(b.z, -0.001)
            self.assertLessEqual(b.x + b.w, self.extent + 0.5)
            self.assertLessEqual(b.z + b.d, self.extent + 0.5)

    def test_buildings_do_not_overlap(self):
        overlap = 0.0
        bs = self.buildings
        for i, a in enumerate(bs):
            for b in bs[i + 1:]:
                dx = min(a.x + a.w, b.x + b.w) - max(a.x, b.x)
                dz = min(a.z + a.d, b.z + b.d) - max(a.z, b.z)
                if dx > 0 and dz > 0:
                    overlap = max(overlap, min(dx, dz))
        self.assertLess(overlap, 0.02)

    def test_bigger_file_gets_the_taller_building(self):
        by_path = {b.path: b for b in self.buildings}
        self.assertGreater(by_path["src/app/main.py"].h, by_path["src/utils.py"].h)

    def test_districts_come_from_top_level_directories(self):
        names = {d.name for d in self.districts}
        self.assertEqual(names, {"src", "docs", "tests", "web"})


if __name__ == "__main__":
    unittest.main()
