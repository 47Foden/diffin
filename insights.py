"""Ground every paper diagram in the abstract or arXiv HTML paragraphs."""
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from html.parser import HTMLParser


class Paragraphs(HTMLParser):
    def __init__(self):
        super().__init__()
        self.current = None
        self.rows = []
        self.annotation = False

    def handle_starttag(self, tag, attrs):
        if tag == "annotation":
            self.annotation = True
        if tag == "p":
            self.current = []

    def handle_data(self, data):
        if self.current is not None and not self.annotation:
            self.current.append(data)

    def handle_endtag(self, tag):
        if tag == "annotation":
            self.annotation = False
        if tag == "p" and self.current is not None:
            text = " ".join("".join(self.current).split())
            if len(text) >= 80 and not re.search(
                    r"improve HTML versions|feedback helps enhance accessibility|"
                    r"report (?:an? )?(?:accessibility|rendering|conversion) (?:issue|error)|"
                    r"HTML conversions sometimes|arXiv.*(?:feedback form|experimental HTML)", text, re.I):
                self.rows.append(text)
            self.current = None


@lru_cache(maxsize=96)
def body(ident):
    if not re.fullmatch(r"\d{4}\.\d{4,5}(?:v\d+)?", ident):
        return []
    with urllib.request.urlopen("https://arxiv.org/html/" + ident, timeout=5) as response:
        parser = Paragraphs()
        parser.feed(response.read(3000000).decode("utf-8", "replace"))
        return parser.rows


PATTERNS = {
    "problem": r"challenge|bottleneck|limited|however|suffer|costly|problem|expensive",
    "method": r"we (?:propose|present|introduce|develop|design)|our (?:method|approach)|framework",
    "result": r"outperform|achiev|improv|experiments? (?:show|demonstrate)|results? (?:show|indicate)|reduce[sd]?\b|we (?:find|show|observe) that|\d+[- ]point (?:lead|gain|drop)|yields?\b",
    "setup": r"we (?:test|evaluate|conduct|benchmark)|evaluated on|across .{0,40}(?:datasets|models|benchmarks)|experiments on",
    "baseline": r"compared (?:with|to)|relative to|versus|outperforms?|baseline[s]? (?:is|are|include)",
    "measurement": r"\d\s*(?:%|×|x\b|ms\b|GB\b|tokens/s|bits?\b|percentage points?)",
    "limit": r"our (?:method|approach|model) (?:fails|cannot|requires)|limitation of our|we (?:only|do not)|trade.off|remains (?:unclear|challenging)|future work",
    "implication": r"(?:results|findings|observations|experiments) (?:suggest|indicate|demonstrate|reveal)|we (?:find|conclude|observe|show) that|this (?:suggests|indicates|implies)",
}


def diagram(paper):
    _, _, ident, abstract = paper
    try:
        paragraphs = body(ident)
    except (OSError, ValueError, EOFError):
        paragraphs = []
    sentences = [(s, "초록" if i == 0 else "본문")
                 for i, text in enumerate([abstract, *paragraphs])
                 for s in re.split(r"(?<=[.!?])\s+", text)
                 if 25 <= len(s) <= 500 and (not i or s not in abstract)]
    rows = {}
    used = set()
    for key, pattern in PATTERNS.items():
        candidates = [(s, src) for s, src in sentences if s not in used and re.search(pattern,s,re.I)]
        if key in {"result", "measurement", "setup", "baseline", "implication"}:
            candidates = [(s, src) for s, src in candidates
                          if not re.search(r"\[\d+(?:, *\d+)*\]|et al\.", s)]
        if key == "problem" and not candidates:
            candidates = [(s, src) for s, src in sentences if not re.search(PATTERNS["method"] + "|" + PATTERNS["result"], s, re.I)][:1]
        if key == "result":
            candidates.sort(key=lambda x: (
                not bool(re.search(r"\d\s*(?:%|×|x\b|-point)", x[0])),
                x[1] != "초록"))
        if key == "setup":
            candidates.sort(key=lambda x: not re.search(r"\d|benchmark|dataset|we evaluate", x[0], re.I))
        if candidates:
            sentence, source = candidates[0]
            rows[key] = {"quote": sentence, "source": source}
            used.add(sentence)
    if len(rows) <= 3 and not rows.keys() - {"problem", "method", "result"}:
        extra = next(((s, src) for s, src in sentences if s not in used and src == "초록"), None)
        if extra:
            rows["context"] = {"quote": extra[0], "source": extra[1]}
    return rows


def diagrams(papers):
    if not papers:
        return []
    with ThreadPoolExecutor(max_workers=3) as pool:
        return list(pool.map(diagram, papers))


def format_schema():
    fields = ["id", *PATTERNS, "context"]
    item = dict(type="object", additionalProperties=False, required=fields,
                properties={k: {"type":"string"} for k in fields})
    schema = dict(type="object", additionalProperties=False, required=["answer","cards"],
                  properties={"answer":{"type":"string"}, "cards":{"type":"array","items":item}})
    return {"format":dict(type="json_schema", name="research", strict=True, schema=schema)}


def apply_cards(result, data):
    cards = {item["id"]: item for item in data["cards"]}
    for paper, rows in zip(result["papers"],result["diagrams"]):
        card = cards.get(paper[2], {})
        for key, row in rows.items():
            summary = card.get(key, "")
            numbers = re.findall(r"\d+(?:\.\d+)?%?", summary)
            if summary and all(n in re.findall(r"\d+(?:\.\d+)?%?", row["quote"]) for n in numbers):
                row["summary"] = summary
    return data["answer"]
