"""python -I -B -m unittest discover -s fathom -p "test_*.py" (no model needed)."""
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sources  # noqa: E402
from read import quote_ok  # noqa: E402


class Fathom(unittest.TestCase):
    def test_chunks_cover_every_word_within_limit(self):
        chapters = ["para one " * 50 + "\n\n" + "x" * 6000 + "\n\nshort end", "second chapter"]
        chunks = sources.chunks_of(chapters, size=500)
        self.assertTrue(all(len(t) <= 500 for _, t in chunks))
        for n, chapter in enumerate(chapters):
            joined = "".join(t for c, t in chunks if c == n)
            self.assertEqual(joined.replace(" ", "").replace("\n", ""), chapter.replace(" ", "").replace("\n", ""))

    def test_quote_must_appear_in_chunk(self):
        chunk = "Use a slow attack and\nfast release on the parallel bus."
        self.assertTrue(quote_ok("slow attack and fast release", chunk))
        self.assertFalse(quote_ok("fast attack and slow release", chunk))
        self.assertFalse(quote_ok("slow", chunk))  # too short to prove anything

    def test_index_reads_epub_in_spine_order_and_skips_duplicates(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            sources.DATA, sources.LEDGER = tmp / "data", tmp / "data" / "ledger.jsonl"
            src = tmp / "src"
            src.mkdir()
            with zipfile.ZipFile(src / "Book.epub", "w") as z:
                z.writestr("META-INF/container.xml", '<container><rootfiles><rootfile full-path="OPS/c.opf"/></rootfiles></container>')
                z.writestr("OPS/c.opf", '<package xmlns="http://www.idpf.org/2007/opf"><manifest>'
                           '<item id="a" href="a.html"/><item id="b" href="b.html"/></manifest>'
                           '<spine><itemref idref="b"/><itemref idref="a"/></spine></package>')
                z.writestr("OPS/a.html", "<html><body><p>Second &amp; last</p></body></html>")
                z.writestr("OPS/b.html", "<html><head><style>p{}</style></head><body><p>First</p></body></html>")
            (src / "Book.pdf").write_bytes(b"%PDF")  # paired copy, not counted
            (src / "talk.txt").write_text("Gain stage first.", encoding="utf-8")
            (src / "talk copy.txt").write_text("Gain stage first.", encoding="utf-8")  # duplicate text
            self.assertEqual(sources.index(src), 2)
            self.assertEqual(sources.index(src), 0)
            book = next(r for r in sources.load_ledger() if r["type"] == "book")
            self.assertEqual(sources.epub_chapters(src / "Book.epub"), ["First", "Second & last"])
            self.assertEqual((book["chapters"], book["full_read"]), (2, False))


if __name__ == "__main__":
    unittest.main()
