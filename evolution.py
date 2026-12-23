"""Evidence-backed research timelines. Missing signals never count as evidence."""
import datetime
import json
import os
import re
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

ROLES = ("원조", "전환점", "표준", "최전선")
NORMALIZATION = r"batch\s*norm|layer\s*norm|rms\s*norm|정규화|normalization"
PYTORCH = "https://docs.pytorch.org/docs/stable/generated/torch.nn."
GUIDES = {
    "kv cache": "https://huggingface.co/docs/transformers/kv_cache",
    "transformer": "https://d2l.ai/chapter_attention-mechanisms-and-transformers/transformer.html",
    "grouped-query attention": "https://docs.pytorch.org/docs/stable/generated/torch.nn.functional.scaled_dot_product_attention.html",
    "low-rank adaptation": "https://huggingface.co/docs/peft/developer_guides/lora",
}
NOTES = "https://d2l.ai/chapter_convolutional-modern/batch-norm.html"
HF = "https://huggingface.co/docs/transformers/model_doc/llama"
SEED = [
    ("1502.03167", "2015", "Batch Normalization", "원조",
     "미니배치 통계로 활성값을 정규화해 깊은 신경망의 학습을 돕는다.",
     "학습 단계에서 미니배치 평균과 분산을 사용한다. 작은 배치나 순차 모델에서는 이 통계에 의존하는 방식이 제약이 될 수 있다.",
     "https://proceedings.mlr.press/v37/ioffe15.html", PYTORCH+"BatchNorm1d.html", NOTES, "1607.06450"),
    ("1607.06450", "2016", "Layer Normalization", "전환점",
     "배치 대신 샘플 내부의 특징 차원에서 정규화한다.",
     "배치 크기에 의존하지 않고 순환 신경망의 각 시점에 적용할 수 있다.",
     "", PYTORCH+"LayerNorm.html", "https://d2l.ai/chapter_attention-mechanisms-and-transformers/transformer.html", "1502.03167"),
    ("1910.07467", "2019", "Root Mean Square Layer Normalization", "전환점",
     "평균을 빼는 단계를 생략하고 평균 제곱근으로 스케일을 맞춘다.",
     "LayerNorm에서 재중심화와 재스케일링을 구분하고, 재스케일링에 초점을 맞춰 연산을 단순화한다.",
     "https://papers.nips.cc/paper_files/paper/2019/hash/1e8a19426224ca89e83cef47f1e7f53b-Abstract.html",
     PYTORCH+"RMSNorm.html", PYTORCH+"RMSNorm.html", "1607.06450"),
    ("2002.04745", "2020", "On Layer Normalization in the Transformer Architecture", "전환점",
     "LayerNorm의 위치를 바꾸면 Transformer의 학습 초기 기울기 분포가 달라진다.",
     "잔차 블록 안에 정규화를 두는 Pre-LN은 학습 초기 기울기의 안정성에 영향을 준다. 논문은 이 차이로 학습률 워밍업의 필요성을 설명한다.",
     "https://proceedings.mlr.press/v119/xiong20b.html", HF,
     "https://d2l.ai/chapter_attention-mechanisms-and-transformers/transformer.html", "1607.06450"),
    ("2302.13971", "2023", "LLaMA: Open and Efficient Foundation Language Models", "표준",
     "LLaMA는 Transformer 하위 층의 입력을 RMSNorm으로 정규화한다.",
     "기술 보고서의 정규화 설정은 모델 설계에서 RMSNorm이 실제 채택된 사례를 보여 준다.",
     "", HF, HF, "1910.07467"),
]


CACHE_SEED = [
    ("1911.02150", "2019", "Fast Transformer Decoding: One Write-Head is All You Need", "원조",
     "Multi-Query Attention은 여러 쿼리 헤드가 하나의 키·값 헤드를 공유한다.",
     "자기회귀 디코딩에서 읽어야 하는 키와 값의 양을 줄인다. 공유 헤드 수를 한 개로 제한하는 것이 GQA와의 차이다.",
     "", "https://huggingface.co/docs/transformers/model_doc/falcon",
     GUIDES["grouped-query attention"], "2305.13245"),
    ("2305.13245", "2023", "GQA: Training Generalized Multi-Query Transformer Models from Multi-Head Checkpoints", "전환점",
     "Grouped-Query Attention은 쿼리 그룹마다 키·값 헤드를 공유한다.",
     "MHA와 MQA 사이에서 그룹 수를 조절할 수 있다. 논문은 기존 다중 헤드 체크포인트를 변환하고 추가 학습하는 방식도 평가한다.",
     "https://aclanthology.org/2023.emnlp-main.298/", HF,
     GUIDES["grouped-query attention"], "1911.02150"),
    ("2405.04434", "2024", "DeepSeek-V2: A Strong, Economical, and Efficient Mixture-of-Experts Language Model", "전환점",
     "MLA는 키와 값을 저차원 잠재 벡터로 함께 압축해 캐시에 저장한다.",
     "MQA와 GQA가 헤드 공유 개수를 바꾸는 것과 달리, MLA는 저장할 표현의 차원을 줄인다. 위치 정보 처리를 위해 분리된 RoPE 키를 사용한다.",
     "", "https://arxiv.org/html/2412.19437", "https://arxiv.org/html/2405.04434", "2305.13245"),
    ("2412.19437", "2024", "DeepSeek-V3 Technical Report", "표준",
     "DeepSeek-V3는 DeepSeek-V2에서 소개한 MLA를 모델에 채택했다.",
     "V3 기술 보고서는 새 모델에서도 MLA를 유지한다고 명시한다. 이 사례는 저차원 KV 표현이 후속 모델에 적용된 근거다.",
     "", "https://github.com/deepseek-ai/DeepSeek-V3", "https://arxiv.org/html/2412.19437", "2405.04434"),
]


def paper_link(ident):
    return "https://arxiv.org/abs/" + ident


def eligible(signals):
    return "관계" in signals and sum(k in signals for k in ("검증", "채택", "적합성")) >= 2


def curated(seed):
    rows = []
    for ident, year, title, role, summary, reason, venue, adoption, guide, related in seed:
        citation_source = related if role == "원조" else ident
        signals = {"관계": "https://arxiv.org/html/" + citation_source, "채택": adoption, "적합성": guide}
        if venue:
            signals["검증"] = venue
        rows.append(dict(id=ident, date=year, title=title, role=role, summary=summary,
                         reason=reason, signals=signals, url=paper_link(ident),
                         related=related, evidence={"implication": {"summary": reason, "source": "논문"}}, excerpt=""))
    return [row for row in rows if eligible(row["signals"])]


def request_json(path, params):
    query = urllib.parse.urlencode(params, safe=",")
    headers = {"User-Agent": "Diffin/1.1 (educational research)"}
    if os.getenv("SEMANTIC_SCHOLAR_API_KEY"):
        headers["x-api-key"] = os.environ["SEMANTIC_SCHOLAR_API_KEY"]
    request = urllib.request.Request("https://api.semanticscholar.org/graph/v1/" + path + "?" + query,
                                     headers=headers)
    with urllib.request.urlopen(request, timeout=5) as response:
        return json.load(response)


def citation_graph(anchor, candidates):
    fields = "title,externalIds,publicationVenue,publicationTypes,year,abstract"
    if not anchor or not candidates:
        return []
    params = {"limit": 100, "fields": fields + ",intents,contexts"}
    return request_json(f"paper/ARXIV:{anchor}/citations", params).get("data", [])


def openreview(title):
    params = urllib.parse.urlencode({"content.title": title, "details": "replies", "limit": 5})
    request = urllib.request.Request("https://api2.openreview.net/notes?" + params,
                                     headers={"User-Agent": "Diffin/1.1"})
    try:
        with urllib.request.urlopen(request, timeout=4) as response:
            notes = json.load(response).get("notes", [])
    except (OSError, ValueError):
        return None
    for note in notes:
        if note.get("content", {}).get("title", {}).get("value", "").casefold() != title.casefold():
            continue
        for reply in note.get("details", {}).get("replies", []):
            invitations = reply.get("invitations") or []
            decision = reply.get("content", {}).get("decision", {}).get("value", "")
            if (any(re.search(r"/(?:Decision|Meta_Review)$", value) for value in invitations)
                    and re.match(r"^(?:accept|accepted)\b", decision, re.I)):
                ident = urllib.parse.quote(note["id"], safe="")
                return "https://openreview.net/forum?id=" + ident
    return None


def discover(term, taught, fetch, diagrams):
    if re.search(NORMALIZATION, term, re.I):
        curated_rows = curated(SEED)
    elif re.search(r"\b(?:mla|gqa|mqa)\b|multi.head latent attention|kv[ -]?cache|grouped.query attention",
                   term, re.I):
        curated_rows = curated(CACHE_SEED)
    else:
        curated_rows = []
    error = ""
    try:
        candidates = fetch(term)
        anchors = [item["id"] for item in curated_rows[-2:]] if curated_rows else [
            paper[2].split("v")[0] for paper in sorted(candidates, key=lambda row: row[0])[:1]]
        anchors = [ident for ident in anchors if re.fullmatch(r"\d{4}\.\d{4,5}", ident)]
        with ThreadPoolExecutor(max_workers=2) as pool:
            graphs = list(pool.map(lambda anchor: citation_graph(anchor, candidates), anchors))
    except (OSError, ValueError, AttributeError, TypeError):
        candidates, anchors, graphs = [], [], []
        error = "외부 근거 서비스를 조회하지 못했습니다."
    by_id = {row[2].split("v")[0]: row for row in candidates}
    selected = set(item["id"] for item in curated_rows)
    possible = []
    cutoff = datetime.date.today().year - 1
    for anchor, citations in zip(anchors, graphs):
        for edge in citations:
            if not isinstance(edge, dict):
                continue
            paper = edge.get("citingPaper") or {}
            if not paper.get("paperId"):
                continue
            ident = (paper.get("externalIds") or {}).get("ArXiv")
            if ident is None or ident not in by_id or ident in selected:
                continue
            if not set(edge.get("intents") or []) & {"methodology", "result"}:
                continue
            venue = paper.get("publicationVenue") or {}
            recognized = re.search(r"\b(ICLR|NeurIPS|ICML|ACL|EMNLP|CVPR|ICCV|AAAI|JMLR)\b|"
                                   r"International Conference on (Learning Representations|Machine Learning)",
                                   " ".join(venue.get("alternate_names") or []) + " " +
                                   (venue.get("name") or ""), re.I)
            date, title, version, abstract = by_id[ident]
            signals = {"관계": f"https://www.semanticscholar.org/paper/{paper['paperId']}"}
            if recognized and set(paper.get("publicationTypes") or []) & {"Conference", "JournalArticle"}:
                signals["검증"] = signals["관계"]
            # The uploaded teaching material supplies the prerequisite for this paper.
            guide = GUIDES.get(term.casefold())
            if abstract and (guide or (taught and term.casefold() in taught.casefold())):
                signals["적합성"] = guide or paper_link(version)
            if "적합성" not in signals:
                continue
            selected.add(ident)
            possible.append(dict(id=ident, date=date, title=title, role="최전선" if (paper.get("year") or 0) >= cutoff else "전환점",
                             signals=signals, related=anchor, url=paper_link(version), excerpt=abstract,
                             context=(edge.get("contexts") or [""])[0][:650], paper=by_id[ident]))
    possible.sort(key=lambda card: card["date"], reverse=True)
    possible = possible[:6]
    with ThreadPoolExecutor(max_workers=3) as pool:
        reviews = list(pool.map(lambda item: openreview(item["title"]), possible))
    live = []
    for item, review in zip(possible, reviews):
        if review:
            item["signals"]["검증"] = review
        if eligible(item["signals"]):
            live.append(item)
    live = live[:6-len(curated_rows)]
    for item, facts in zip(live, diagrams([item["paper"] for item in live])):
        quotes = [facts[k]["quote"] for k in ("method", "result") if k in facts]
        item["summary"] = quotes[0] if quotes else item["excerpt"][:420]
        item["reason"] = item.pop("context") or (quotes[-1] if len(quotes) > 1 else "")
        item["evidence"] = facts
        del item["paper"]
    cards = sorted(curated_rows + live, key=lambda card: (ROLES.index(card["role"]), card["date"]))
    return cards, error or ("검증 기준을 통과한 자료가 부족합니다." if len(cards) < 4 else "")


def lecture_index(text, find_concepts):
    return [{"page": i, "concepts": terms}
            for i, page in enumerate(text.split("\f"), 1)
            if (terms := list(dict.fromkeys(find_concepts(page) + [
                name for pattern, name in ((r"batch\s*norm", "BatchNorm"),
                                            (r"layer\s*norm", "LayerNorm"), (r"rms\s*norm", "RMSNorm"))
                if re.search(pattern, page, re.I)])))]
