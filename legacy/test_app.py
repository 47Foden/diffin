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
        self.assertEqual(app.passages("Intro\fAttention and KV Cache", "Attention")[0]["page"], 2)
        self.assertNotIn("excerpts", first)
        self.assertIn("[1]", first["answer"])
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

    def test_manual_session_defers_search(self):
        with patch("urllib.request.urlopen") as network:
            self.sid = self.create("KV 캐시 양자화")
            network.assert_not_called()
            self.fetch.assert_not_called()
        result = self.ask("최신 동향", focus="KV 캐시 양자화")
        self.fetch.assert_called_once_with("KV cache quantization")
        self.assertEqual(result["path"], ["AI", "Transformer", "KV 캐시 양자화"])

    def test_translate_manual_topic(self):
        with patch.dict(app.os.environ, OPENAI_API_KEY="test"), patch("urllib.request.urlopen") as call:
            call.return_value.__enter__.return_value.read.return_value = json.dumps({
                "output":[{"content":[{"type":"output_text","text":"model pruning"}]}]})
            self.assertEqual(app.search_phrase("AI","경량화","모델 가지치기"), "model pruning")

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

    def test_paper_summary_and_additional_evidence(self):
        abstract = ("Memory pressure is a bottleneck. We propose a new cache algorithm. "
                    "It improves inference speed by 12%. We evaluate three models on WikiText. "
                    "Storage was 4 GB on the test system. We do not test longer prompts. "
                    "These findings suggest a benefit for short prompts.")
        self.fetch.return_value = [["2025-01-01","Study","1",abstract]]
        result = self.ask()
        self.assertNotIn("Attention and KV Cache",result["answer"])
        self.assertIn("short prompts",result["answer"])
        rows = result["diagrams"][0]
        self.assertIn("WikiText", rows["setup"]["quote"])
        self.assertIn("4 GB", rows["measurement"]["quote"])
        self.assertIn("longer prompts", rows["limit"]["quote"])
        self.assertEqual(len(rows),len(set(r["quote"] for r in rows.values())))

    def test_result_avoids_prior_work_and_reduction_order(self):
        from insights import diagram
        rows = diagram(["", "", "1", "Previous work [2] improves throughput by 20%. "
                        "We discuss floating-point reduction order. "
                        "We show that calibration changes the final model."])
        self.assertEqual(rows["result"]["quote"], "We show that calibration changes the final model.")


class EvolutionTests(unittest.TestCase):
    def test_requires_relationship_and_two_other_signals(self):
        from evolution import eligible
        self.assertFalse(eligible({"검증": 1, "채택": 1, "적합성": 1}))
        self.assertFalse(eligible({"관계": 1, "검증": 1}))
        self.assertTrue(eligible({"관계": 1, "채택": 1, "적합성": 1}))

    def test_fallback_papers_keep_summaries_and_allow_card_questions(self):
        from api.research import dispatch
        labels = ["AI", "Quantization", "TestQuant"]
        lecture = "Introduction\fTestQuant"
        paper = ["2022-10", "TestQuant", "2401.00017",
                 "We propose an efficient quantization method. Experiments show a 20% speedup."]
        with patch.dict(app.os.environ, OPENAI_API_KEY=""), patch("app.fetch", side_effect=OSError), \
                patch("evolution.search_datacite", return_value=[paper]), \
                patch("evolution.citation_graph", side_effect=OSError), \
                patch("insights.body", return_value=[]):
            _, result = dispatch(dict(action="explore", labels=labels, lecture=lecture,
                                      page=2, question="연구 흐름"))
            self.assertEqual(result["cards"], [])
            self.assertEqual(result["page"], 2)
            card = result["reading_cards"][0]
            self.assertIn("speedup", card["summary"])
            self.assertIn("quantization", card["evidence"]["method"]["quote"])
            _, answer = dispatch(dict(action="explore", labels=labels, lecture=lecture,
                                      cards=[card], card=card["id"], question="무엇이 달라졌나요?"))
            self.assertEqual(answer["source"], card["url"])
            self.assertIn(card["summary"], answer["answer"])

    def test_refresh_retains_last_successful_cards_in_one_turn(self):
        from contextlib import closing
        with closing(sqlite3.connect(":memory:")) as db:
            db.executescript(app.SCHEMA)
            sid = app.api(db, dict(action="create", course="AI", chapter="Systems", topic="TestQuant",
                                   keyword=True))["id"]
            query = dict(action="explore", id=sid, question="연구 흐름")
            card = {"id":"2401.00017","date":"","title":"TestQuant","excerpt":"Paper","evidence":{}}
            with patch.dict(app.os.environ, OPENAI_API_KEY=""), patch("app.discover",
                    side_effect=[([], [card], ""), ([], [], "조회 실패")]):
                app.api(db, query)
                result = app.api(db, dict(query, refresh=True))
            self.assertEqual(len(result["turns"]), 1)
            self.assertEqual(result["turns"][0][1]["reading_cards"], [card])
            self.assertIn("이전 검색 결과", result["turns"][0][1]["status"])

    def test_live_papers_without_method_or_result_citation_are_excluded(self):
        from evolution import discover
        candidates = [["2022-02", "An unrelated topic: anchor", "2202.00001v1", "anchor"],
                      ["2024-01", "An unrelated topic: follow-up", "2401.00001v1", "experiment"]]
        paper = dict(paperId="abc", externalIds={"ArXiv":"2401.00001"},
                     publicationVenue={"name":"ICML"}, publicationTypes=["Conference"], year=2024)
        with patch("evolution.citation_graph", return_value=[{"citingPaper":paper,"intents":["background"]}]):
            cards, _, _ = discover("an unrelated topic", "an unrelated topic",
                                lambda _: candidates, lambda papers: [{}]*len(papers))
            self.assertEqual(cards, [])
        with patch("evolution.citation_graph", return_value=[{"citingPaper":paper,"intents":["methodology"]}]), \
                patch("evolution.openreview", return_value=None):
            cards, _, _ = discover("an unrelated topic", "an unrelated topic",
                                lambda _: candidates, lambda papers: [{}]*len(papers))
            self.assertEqual(len(cards), 1)
            self.assertEqual(set(cards[0]["signals"]), {"관계","검증","적합성"})


    def test_incidental_mentions_do_not_count_as_concept_relevance(self):
        from evolution import relevance
        incidental = ["2026-11", "Learning games at test time", "2611.00001",
                      "We introduce a game benchmark. A vision transformer predicts frames."]
        direct = ["2026-11", "Transformer inference optimization", "2611.00002",
                  "We benchmark attention kernels."]
        self.assertEqual(relevance("Transformer", incidental), 0)
        self.assertGreater(relevance("Transformer", direct), 0)

    def test_topic_with_or_without_lecture(self):
        from api.research import dispatch
        from literature import focus_phrase
        self.assertEqual(focus_phrase("KV cache의 dimension을 낮추는 MLA 동향은?"), "multi-head latent attention")
        self.assertEqual(focus_phrase("GPTQ의 연구 흐름이 궁금해"), "GPTQ")
        with patch("app.discover", return_value=([], [], "조회 실패")) as search:
            for lecture in ("", "Intro\fGPTQ quantization"):
                _, result = dispatch(dict(action="explore", labels=["AI","MLSys","GPTQ의 연구 흐름은?"],
                                          lecture=lecture, question="연구 흐름"))
                self.assertEqual(result["page"], 2 if lecture else None)
                self.assertEqual(search.call_args.args[0], "GPTQ")
                self.assertEqual(len(result["cards"]), 4)
                self.assertIn("GPTQ", result["overview"])

    def test_html_boilerplate_is_not_a_result(self):
        from insights import Paragraphs
        parser = Paragraphs()
        parser.feed("<p>We are continuing to improve HTML versions of papers, and your feedback helps enhance accessibility and mobile support.</p>")
        self.assertEqual(parser.rows, [])

    def test_precise_subjects_and_matching_abstract(self):
        from literature import focus_phrase
        from evolution import discover
        self.assertEqual(focus_phrase("비전 트랜스포머의 연구 동향"), "vision transformer")
        self.assertEqual(focus_phrase("Transformer inference optimization 최신 논문"), "Transformer inference optimization")
        sentence = "We evaluate vision transformers for image classification."
        paper = ["2025-05", "Vision Transformers", "2505.10001", "Background. " + sentence]
        with patch("evolution.citation_graph", return_value=[]):
            verified, reading, _ = discover("vision transformer", "", lambda _: [paper], lambda _: [{}])
        self.assertFalse(verified)
        self.assertEqual(reading[0]["connection"], sentence)

    def test_live_and_indexed_papers_are_merged_once(self):
        from api.research import dispatch
        paper = dict(id="2210.17323", title="GPTQ", date="2022-10", excerpt="GPTQ abstract",
                     evidence={"method":{"quote":"Method"}}, signals={})
        with patch("app.discover", return_value=([], [paper], "")), patch.dict(app.os.environ, OPENAI_API_KEY=""):
            _, result = dispatch(dict(action="explore", labels=["AI","MLSys","GPTQ"],
                                      lecture="", question="GPTQ"))
        self.assertEqual(len(result["cards"]), 4)
        self.assertFalse(result["reading_cards"])
        self.assertEqual(result["cards"][1]["excerpt"], "GPTQ abstract")
