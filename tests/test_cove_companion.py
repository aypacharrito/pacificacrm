import json
import os
from pathlib import Path
import runpy
import sqlite3
import tempfile
import unittest

collect = runpy.run_path(str(Path(__file__).resolve().parents[1] / "public/downloads/pacifica-cove.py"))["collect"]


class ActivityCollection(unittest.TestCase):
    def setUp(self):
        self.fathom = tempfile.TemporaryDirectory()
        os.environ["FATHOM_DATA"] = self.fathom.name  # keep this PC's real Fathom ledger out of the tests

    def tearDown(self):
        os.environ.pop("FATHOM_DATA", None)
        self.fathom.cleanup()

    def test_fathom_reading_reports_counts_only(self):
        rows = [{"title": "Private book", "chunks": 4, "chunks_read": 4, "full_read": True},
                {"title": "Private talk", "chunks": 6, "chunks_read": 2, "full_read": False}]
        (Path(self.fathom.name) / "ledger.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf-8")
        with tempfile.TemporaryDirectory() as tmp:
            job = collect(Path(tmp))["jobs"][0]
        self.assertEqual((job["id"], job["title"], job["state"]), ("fathom-reading", "Fathom reading", "running"))
        self.assertEqual(job["detail"], "1 of 2 sources fully read, 6 of 10 chunks")
        self.assertNotIn("Private", json.dumps(job))

    def test_existing_sources_and_unavailable_source(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            self.assertEqual(collect(folder)["sources"], {"events": False, "jobs": False})
            event = {"id": 16, "title": "Sample review", "body": "Ready", "at": 2.5, "kind": "done"}
            (folder / "phone-activity.json").write_text(json.dumps([event]), encoding="utf-8")
            connection = sqlite3.connect(folder / "task-queue.sqlite3")
            try:
                connection.execute("CREATE TABLE jobs(id TEXT,tool TEXT,state TEXT,updated REAL,payload TEXT,result TEXT)")
                connection.execute("INSERT INTO jobs VALUES('one','source review','queued',3.5,'private input','private result')")
                connection.commit()
            finally:
                connection.close()
            report = collect(folder)
            self.assertEqual(report["sources"], {"events": True, "jobs": True})
            self.assertEqual(report["jobs"], [{"id":"one", "title":"source review", "state":"queued", "detail":"", "at":3500}])
            self.assertEqual(report["events"][0]["at"], 2500)
            (folder / "phone-activity.json").write_text("{", encoding="utf-8")
            self.assertEqual(collect(folder)["sources"], {"events":False, "jobs":True})


if __name__ == "__main__":
    unittest.main()
