"""Evidence-backed research timelines. Missing signals never count as evidence."""
import datetime
import json
import os
import re
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor

ROLES = ("원조", "전환점", "표준", "최전선")
GUIDES = {
    "kv cache": "https://huggingface.co/docs/transformers/kv_cache",
    "transformer": "https://d2l.ai/chapter_attention-mechanisms-and-transformers/transformer.html",
    "grouped-query attention": "https://docs.pytorch.org/docs/stable/generated/torch.nn.functional.scaled_dot_product_attention.html",
    "low-rank adaptation": "https://huggingface.co/docs/peft/developer_guides/lora",
}


def search_datacite(term):
    # DataCite indexes arXiv DOIs independently of the arXiv Atom service.
    phrase = " ".join(re.findall(r"[\w+-]+", term))
    if not phrase:
        return []
    query = urllib.parse.urlencode({"query": f'prefix:10.48550 AND "{phrase}"', "page[size]": 20})
    request = urllib.request.Request("https://api.datacite.org/dois?" + query,
                                     headers={"User-Agent": "Diffin/1.2"})
    with urllib.request.urlopen(request, timeout=7) as response:
        rows = json.load(response)["data"]
    papers = []
    for row in rows:
        attrs = row["attributes"]
        ident = attrs["doi"].lower().removeprefix("10.48550/arxiv.")
        if not re.fullmatch(r"\d{4}\.\d{4,5}", ident):
            continue
        abstract = next((d["description"] for d in attrs.get("descriptions", [])
                         if d["descriptionType"] == "Abstract"), "")
        titles = attrs.get("titles") or []
        if not titles or not abstract:
            continue
        date = next((d["date"] for d in attrs.get("dates", []) if d["dateType"] == "Submitted"),
                    f"20{ident[:2]}-{ident[2:4]}")
        papers.append([date, titles[0]["title"], ident, abstract])
    return papers


def eligible(signals):
    return "관계" in signals and sum(k in signals for k in ("검증", "채택", "적합성")) >= 2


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


def term_pattern(term):
    tokens = re.findall(r"\w+", term.casefold())
    if not tokens:
        return r"(?!)"
    if len(tokens[-1]) > 4 and tokens[-1].endswith("s") and not tokens[-1].endswith("ss"):
        tokens[-1] = tokens[-1][:-1]
    return r"(?<!\w)" + r"[\s-]+".join(map(re.escape, tokens)) + (r"s?" if len(tokens[-1]) > 3 else "") + r"(?!\w)"


def relevance(term, paper):
    query = term_pattern(term)
    title = bool(re.search(query, paper[1].casefold()))
    matches = re.findall(query, paper[3].casefold())
    if title:
        return 3
    if len(matches) >= 2 or (matches and len(term) >= 5 and
            re.search(r"\b(?:introduce|propose|evaluate|compare|benchmark|extend)\b[^.!?]{0,150}" + query,
                      paper[3].casefold())):
        return 2
    return 0


def discover(term, taught, fetch, diagrams):
    status = []
    source = "arXiv"
    try:
        candidates = [paper for paper in fetch(term) if relevance(term, paper)]
    except (OSError, ValueError, ET.ParseError):
        candidates = []
    if not candidates:
        source = "DataCite · arXiv DOI"
        try:
            candidates = [paper for paper in search_datacite(term) if relevance(term, paper)]
        except (OSError, ValueError, KeyError, TypeError):
            return [], [], "논문 검색 서비스에 연결하지 못했습니다. 잠시 뒤 다시 탐색해 주세요."
    if not candidates:
        return [], [], "검색 결과가 없습니다. 영문 약어나 관련 용어로 다시 검색해 보세요."

    context = set(re.findall(r"[a-z]{4,}", taught.lower())) - set(term.lower().split())
    context -= {"this", "from", "that", "with", "lecture", "chapter", "have", "their", "which"}
    def rank(row):
        overlap = context.intersection(re.findall(r"[a-z]{4,}", row[1].lower()))
        return relevance(term, row), min(len(overlap), 2), row[0]
    candidates.sort(key=rank, reverse=True)
    by_id = {re.sub(r"v\d+$", "", row[2]): row for row in candidates}
    # Rank anchors by concept in title, then age. Failure of one anchor preserves the others.
    anchor_order = sorted(by_id, key=lambda ident: (
        term.casefold() not in by_id[ident][1].casefold(), by_id[ident][0]))
    anchors = [ident for ident in anchor_order if re.fullmatch(r"\d{4}\.\d{4,5}", ident)][:2]
    graphs = {}
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = {anchor: pool.submit(citation_graph, anchor, candidates) for anchor in anchors}
        for anchor, future in futures.items():
            try:
                graphs[anchor] = future.result()
            except (OSError, ValueError, AttributeError, TypeError):
                status.append("일부 인용 관계를 조회하지 못했습니다.")

    options = {}
    cutoff = datetime.date.today().year - 1
    guide = GUIDES.get(term.casefold())
    for anchor, citations in graphs.items():
        for edge in citations:
            if not isinstance(edge, dict):
                continue
            paper = edge.get("citingPaper") or {}
            ident = (paper.get("externalIds") or {}).get("ArXiv")
            if ident not in by_id or ident in options or not paper.get("paperId"):
                continue
            if not set(edge.get("intents") or []) & {"methodology", "result"}:
                continue
            venue = paper.get("publicationVenue") or {}
            recognized = re.search(
                r"\b(ICLR|NeurIPS|ICML|ACL|EMNLP|CVPR|ICCV|AAAI|JMLR)\b|"
                r"International Conference on (Learning Representations|Machine Learning)",
                " ".join(venue.get("alternate_names") or []) + " " + (venue.get("name") or ""), re.I)
            link = "https://www.semanticscholar.org/paper/" + urllib.parse.quote(paper["paperId"], safe="")
            signals = {"관계": link}
            if recognized and set(paper.get("publicationTypes") or []) & {"Conference", "JournalArticle"}:
                signals["검증"] = link
            if guide or (taught and term.casefold() in taught.casefold()) or (
                    relevance(term, by_id[ident]) == 3 and relevance(term, ["", "", "", by_id[ident][3]])):
                signals["적합성"] = guide or ("https://arxiv.org/abs/" + by_id[ident][2])
            if "적합성" not in signals:
                continue
            role = "최전선" if (paper.get("year") or 0) >= cutoff else "전환점"
            options[ident] = dict(role=role, signals=signals, related=anchor,
                                  context=(edge.get("contexts") or [""])[0][:650])

    shortlist = sorted(options, key=lambda ident: by_id[ident][0], reverse=True)[:6]
    unchecked = [ident for ident in shortlist if "검증" not in options[ident]["signals"]]
    with ThreadPoolExecutor(max_workers=3) as pool:
        reviews = pool.map(lambda ident: openreview(by_id[ident][1]), unchecked)
        for ident, review in zip(unchecked, reviews):
            if review:
                options[ident]["signals"]["검증"] = review
    eligible_ids = [ident for ident in shortlist if eligible(options[ident]["signals"])]
    eligible_ids.sort(key=lambda ident: (ROLES.index(options[ident]["role"]), by_id[ident][0]))
    reading_ids = [ident for ident in by_id if ident not in eligible_ids]
    if reading_ids:
        newest = max(reading_ids, key=lambda ident: by_id[ident][0])
        reading_ids.remove(newest)
        reading_ids.insert(0, newest)
    selected = eligible_ids + reading_ids[:max(1, 4-len(eligible_ids))]
    facts_by_id = dict(zip(selected, diagrams([by_id[ident] for ident in selected])))
    cards, reading = [], []
    for ident in selected:
        date, title, version, abstract = by_id[ident]
        facts = facts_by_id[ident]
        verified = ident in eligible_ids
        metadata = options[ident] if verified else {}
        takeaway = next((facts[key]["quote"] for key in ("result", "method", "implication")
                         if key in facts), abstract.split(". ", 1)[0])
        connection = next((sentence for sentence in re.split(r"(?<=[.!?])\s+", abstract)
                           if re.search(term_pattern(term), sentence.casefold())), "")
        card = dict(connection=connection, id=ident, date=date[:10], title=title, role=metadata.get("role", "탐색 자료"),
                    related=metadata.get("related"), signals=metadata.get("signals", {}),
                    reason=metadata.get("context", ""), url="https://arxiv.org/abs/" + version,
                    summary=takeaway, excerpt=abstract, evidence=facts, search_source=source)
        (cards if verified else reading).append(card)
    if len(cards) < 4:
        status.append("실시간 검색에서 인용·검증 기준을 충족한 논문이 4편 미만입니다.")
    return cards, reading, " ".join(dict.fromkeys(status))


def lecture_index(text, find_concepts):
    return [{"page": i, "concepts": terms}
            for i, page in enumerate(text.split("\f"), 1)
            if (terms := list(dict.fromkeys(find_concepts(page) + [
                name for pattern, name in ((r"batch\s*norm", "BatchNorm"),
                                            (r"layer\s*norm", "LayerNorm"), (r"rms\s*norm", "RMSNorm"))
                if re.search(pattern, page, re.I)])))]
