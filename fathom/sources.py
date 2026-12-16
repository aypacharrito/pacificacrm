"""Fathom source ledger: extract the full text of each source, chunk it, and record proof it was read.

  python -I -B fathom/sources.py index <folder>     # add sources (EPUB, TXT, MD, HTML) to the ledger
  python -I -B fathom/sources.py status             # counts: sources, full reads, chunks left
Reading itself is fathom/read.py (Cove 1, the local Qwen model).
Stdlib only, so it runs under any Python 3.10+.
"""
import hashlib
import html.parser
import json
import posixpath
import re
import sys
import time
import zipfile
from pathlib import Path
from xml.etree import ElementTree

DATA = Path(__file__).resolve().parent / "data"
LEDGER = DATA / "ledger.jsonl"
CHUNK = 2400  # the local model's research input cap in desktop/local-writing.py


class _Text(html.parser.HTMLParser):
    BLOCK = {"p", "div", "br", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "section"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts, self.skip = [], 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "head"):
            self.skip += 1
        elif tag in self.BLOCK:
            self.parts.append("\n\n")

    def handle_endtag(self, tag):
        if tag in ("script", "style", "head"):
            self.skip = max(0, self.skip - 1)
        elif tag in self.BLOCK:
            self.parts.append("\n\n")

    def handle_data(self, data):
        if not self.skip:
            self.parts.append(data)


def html_text(markup):
    parser = _Text()
    parser.feed(markup)
    return clean("".join(parser.parts))


def clean(text):
    text = re.sub(r"[ \t ]+", " ", text.replace("\r", ""))
    return re.sub(r"\n\s*\n\s*", "\n\n", text).strip()


def epub_chapters(path):
    """Spine order from the OPF, so chapters are read in book order."""
    with zipfile.ZipFile(path) as book:
        container = ElementTree.fromstring(book.read("META-INF/container.xml"))
        opf_path = next(e.get("full-path") for e in container.iter() if e.tag.endswith("rootfile"))
        opf = ElementTree.fromstring(book.read(opf_path))
        base = posixpath.dirname(opf_path)
        items = {e.get("id"): e.get("href") for e in opf.iter() if e.tag.endswith("}item")}
        spine = [e.get("idref") for e in opf.iter() if e.tag.endswith("}itemref")]
        chapters = []
        for ref in spine:
            href = items.get(ref)
            if not href:
                continue
            text = html_text(book.read(posixpath.normpath(posixpath.join(base, href))).decode("utf-8", "replace"))
            if text:
                chapters.append(text)
        return chapters


def chapters_of(path):
    suffix = path.suffix.lower()
    if suffix == ".epub":
        return epub_chapters(path)
    raw = path.read_text(encoding="utf-8", errors="replace")
    return [html_text(raw) if suffix in (".html", ".htm") else clean(raw)]


def chunks_of(chapters, size=CHUNK):
    """Paragraph-aligned chunks of at most `size` chars. Every character of every chapter lands in one chunk."""
    out = []
    for number, chapter in enumerate(chapters):
        current = ""
        for para in chapter.split("\n\n"):
            while len(para) > size:  # one huge paragraph: split at a space near the limit
                cut = para.rfind(" ", 0, size)
                cut = cut if cut > size // 2 else size
                if current:
                    out.append((number, current))
                    current = ""
                out.append((number, para[:cut]))
                para = para[cut:].lstrip()
            if current and len(current) + 2 + len(para) > size:
                out.append((number, current))
                current = ""
            current = f"{current}\n\n{para}" if current else para
        if current:
            out.append((number, current))
    return out


def title_of(path):
    name = re.sub(r"^\[[^\]]*\]\s*|\s*\[DownSub\.com\]|\s*\(Z-Library\)", "", path.stem)
    return name.strip()


def load_ledger():
    if not LEDGER.exists():
        return []
    return [json.loads(line) for line in LEDGER.read_text(encoding="utf-8").splitlines() if line.strip()]


def save_ledger(rows):
    DATA.mkdir(parents=True, exist_ok=True)
    tmp = LEDGER.with_suffix(".tmp")
    tmp.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")
    tmp.replace(LEDGER)


def index(folder):
    rows = load_ledger()
    known = {r["sha256"] for r in rows}
    added = 0
    for path in sorted(Path(folder).iterdir()):
        suffix = path.suffix.lower()
        if suffix == ".pdf" and path.with_suffix(".epub").exists():
            continue  # same work as the EPUB; the PDF is only for figures
        if suffix not in (".epub", ".txt", ".md", ".html", ".htm"):
            continue
        chapters = chapters_of(path)
        text = "\n\n".join(chapters)
        digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
        if not text or digest in known:
            continue  # empty or a duplicate of a source already counted
        source_id = digest[:12]
        chunks = chunks_of(chapters)
        (DATA / "chunks").mkdir(parents=True, exist_ok=True)
        (DATA / "chunks" / f"{source_id}.jsonl").write_text(
            "".join(json.dumps({"i": i, "chapter": c, "text": t}, ensure_ascii=False) + "\n" for i, (c, t) in enumerate(chunks)),
            encoding="utf-8")
        rows.append({
            "id": source_id, "title": title_of(path), "type": "book" if suffix == ".epub" else "video transcript",
            "path": str(path), "sha256": digest, "chars": len(text), "chapters": len(chapters),
            "chunks": len(chunks), "chunks_read": 0, "full_read": False, "indexed": time.strftime("%Y-%m-%d"),
        })
        known.add(digest)
        added += 1
    save_ledger(rows)
    return added


def status():
    rows = load_ledger()
    return {
        "sources": len(rows), "full_read": sum(r["full_read"] for r in rows),
        "chunks": sum(r["chunks"] for r in rows), "chunks_left": sum(r["chunks"] - r["chunks_read"] for r in rows),
        "chars": sum(r["chars"] for r in rows),
    }


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "index":
        print(json.dumps({"added": index(sys.argv[2]), **status()}))
    elif sys.argv[1:] == ["status"]:
        print(json.dumps(status()))
    else:
        sys.exit(__doc__)
