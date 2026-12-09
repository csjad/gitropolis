import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from gitropolis.gitlog import language_of, resolve_rename


class RenameTest(unittest.TestCase):
    def test_plain_path(self):
        self.assertEqual(resolve_rename("src/app.py"), "src/app.py")

    def test_whole_file_rename(self):
        self.assertEqual(resolve_rename("old/name.py => new/name.py"), "new/name.py")

    def test_directory_rename(self):
        self.assertEqual(resolve_rename("src/{old => new}/app.py"), "src/new/app.py")

    def test_partial_name_rename(self):
        self.assertEqual(resolve_rename("src/{app_v1 => app_v2}/main.py"), "src/app_v2/main.py")


class LanguageTest(unittest.TestCase):
    def test_extension(self):
        self.assertEqual(language_of("a/b.py")[0], "Python")
        self.assertEqual(language_of("web/app.tsx")[0], "React")

    def test_special_filename(self):
        self.assertEqual(language_of("Dockerfile")[0], "Docker")
        self.assertEqual(language_of("LICENSE")[0], "Docs")

    def test_unknown(self):
        self.assertEqual(language_of("data.xyz")[0], "Other")


if __name__ == "__main__":
    unittest.main()
