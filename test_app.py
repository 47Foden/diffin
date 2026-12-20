import json
import sqlite3
import unittest
from unittest.mock import patch
import app


class Notebook(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript(app.SCHEMA)
        self.fetch = self.enterContext(patch("app.fetch", return_value=app.READING))
        self.enterContext(patch.dict(app.os.environ, OPENAI_API_KEY=""))
        self.sid = self.create("Attention")

    def create(self, topic):
        return app.api(self.db, dict(action="create", course="AI", chapter="Transformer",
                       topic=topic, lecture="Intro\fAttention and KV Cache"))["id"]

    def ask(self, question="KV Cache의 dimension을 낮추는 MLA의 연구 동향은?", **kwargs):
        return app.api(self.db, dict(action="ask", id=self.sid, question=question,
                                     **kwargs))["turns"][-1][1]

    def test_focus_and_followup(self):
        first = self.ask()
        self.assertEqual(first["path"], ["AI","Transformer","Attention","KV Cache","MLA"])
        self.assertEqual(first["excerpts"][0]["page"], 2)
        self.assertIn("576", first["answer"])
        self.assertEqual(self.ask("단점은?")["focus"], "MLA")
        self.fetch.assert_called_once_with("multi-head latent attention")

    def test_graph_and_isolation(self):
        self.ask()
        self.sid = self.create("Compression")
        self.assertEqual(app.api(self.db, {})["turns"], [])
        self.assertEqual(self.ask()["related"], [[1,"AI","Attention"]])

    def test_cache_expiry_and_refresh(self):
        self.ask()
        self.ask(refresh=True)
        self.db.execute("UPDATE cache SET stamp=0")
        self.fetch.side_effect = OSError()
        result = self.ask()
        self.assertIn("갱신 실패", result["status"])
        self.assertEqual(result["papers"], app.READING)
        self.assertEqual(self.fetch.call_count, 3)

    def test_offline(self):
        self.fetch.side_effect = OSError()
        self.assertEqual(self.ask()["papers"], [])

    def test_invalid_lecture(self):
        with self.assertRaises(ValueError):
            app.extract({"lecture":" "})

    def test_feed(self):
        feed = """<feed xmlns="http://www.w3.org/2005/Atom"><entry>
        <id>http://arxiv.org/abs/2405.04434v1</id><published>2024-05-07</published>
        <title>DeepSeek</title><summary>KV Cache</summary></entry></feed>"""
        self.assertEqual(app.parse_feed(feed)[0][2], "2405.04434v1")

    def test_ai_response(self):
        with patch.dict(app.os.environ, OPENAI_API_KEY="test"), patch("urllib.request.urlopen") as call:
            call.return_value.__enter__.return_value.read.return_value = json.dumps({
                "output":[{"content":[{"type":"output_text","text":"요약 결과"}]}]})
            self.assertEqual(self.ask()["answer"], "요약 결과")
