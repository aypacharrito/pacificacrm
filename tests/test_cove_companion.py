import json
from pathlib import Path
import runpy
import sqlite3
import tempfile
import unittest

collect = runpy.run_path(str(Path(__file__).resolve().parents[1] / "public/downloads/pacifica-cove.py"))["collect"]


class ActivityCollection(unittest.TestCase):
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
