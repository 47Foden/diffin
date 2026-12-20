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
        self.enterContext(patch("insights.body", return_value=[]))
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
                "output":[{"content":[{"type":"output_text","text":json.dumps({"answer":"요약 결과","cards":[]})}]}]})
            self.assertEqual(self.ask()["answer"], "요약 결과")

    def test_analysis_without_key(self):
        from api.research import dispatch
        result = dispatch(dict(action="analyze", lecture="MLSys KV Cache 양자화"))
        self.assertEqual(result["paths"][0]["topic"], "KV Cache Quantization")
        self.assertEqual(result["paths"][0]["chapter"], "MLSys")

    def test_ai_paths(self):
        paths = [dict(course="AI", chapter="Systems", topic="캐시 양자화",
                      term="KV Cache Quantization", quote="KV Cache")]
        with patch.dict(app.os.environ, OPENAI_API_KEY="test"), patch("urllib.request.urlopen") as call:
            call.return_value.__enter__.return_value.read.return_value = json.dumps({
                "output":[{"content":[{"type":"output_text","text":json.dumps({"paths":paths})}]}]})
            result = app.api(self.db, {"action":"analyze","lecture":"KV Cache"})
            self.assertEqual(result["paths"], [dict(paths[0], page=1)])
            self.assertEqual(result["mode"], "AI 추천")

    def test_vercel_topic_search(self):
        from api.research import dispatch
        q, result = dispatch(dict(action="ask", question="최신 연구", lecture="KV Cache",
                                  labels=["AI","Systems","캐시 양자화"], focus="캐시 양자화",
                                  term="KV Cache Quantization"))
        self.fetch.assert_called_once_with("KV Cache Quantization")
        self.assertEqual(result["path"], ["AI","Systems","캐시 양자화"])
        self.assertEqual(result["papers"], app.READING)

    def test_three_latest_diagrams(self):
        self.fetch.return_value = [[f"2025-01-0{i}", "Study", str(i),
                                   "Memory is a major bottleneck. We propose a new cache algorithm. "
                                   "Experiments show a 12% improvement in speed."] for i in range(1,6)]
        result = self.ask()
        self.assertEqual([row[2] for row in result["papers"]], ["5","4","3"])
        self.assertEqual(len(result["diagrams"]), 3)
        self.assertIn("12%", result["diagrams"][0]["result"]["quote"])

    def test_html_math_and_grounding(self):
        from insights import Paragraphs, apply_cards
        parser = Paragraphs()
        parser.feed("<p>Our study measures a reduction in total storage relative to the baseline "
                    "of <math>7×<annotation>7 times</annotation></math> on this example.</p>")
        self.assertIn("7× on", parser.rows[0])
        result = {"papers": [["","", "1", ""]], "diagrams":[{"result":{"quote":"7×"}}]}
        apply_cards(result, {"cards":[{"id":"1", "result":"속도 10배"}], "answer":"ok"})
        self.assertNotIn("summary", result["diagrams"][0]["result"])
