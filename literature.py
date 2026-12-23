"""Search vocabulary and source-indexed milestones for lecture concepts."""
import re

VOCABULARY = [
    (r"kv[ -]?(?:cache|캐시)\s*(?:quantization|양자화)", "KV cache quantization"),
    (r"flash[ -]?attention|플래시\s*어텐션", "FlashAttention"),
    (r"multi.head latent attention|\bmla\b", "multi-head latent attention"),
    (r"\bgptq\b", "GPTQ"),
    (r"\bawq\b", "AWQ"),
    (r"\bgqa\b|grouped.query attention", "grouped-query attention"),
    (r"\bmqa\b|multi.query attention", "multi-query attention"),
    (r"kv[ -]?(?:cache|캐시)", "KV cache"),
    (r"\blora\b|low.rank adaptation", "low-rank adaptation"),
    (r"\brag\b|검색 증강|retrieval.augmented generation", "retrieval augmented generation"),
    (r"\brope\b|rotary position", "rotary position embedding"),
    (r"vision transformers?|비전\s*트랜스포머|\bvit\b", "vision transformer"),
    (r"객체\s*탐지|물체\s*검출", "object detection"),
    (r"환각|hallucinations?", "hallucination"),
    (r"모델\s*가지치기", "model pruning"),
    (r"지식\s*증류", "knowledge distillation"),
    (r"그래프\s*신경망", "graph neural network"),
    (r"자기\s*지도\s*학습", "self-supervised learning"),
    (r"대조\s*학습", "contrastive learning"),
    (r"추론\s*최적화", "inference optimization"),
    (r"거대\s*언어\s*모델|대규모\s*언어\s*모델", "large language model"),
    (r"world models?|월드\s*모델", "world model"),
    (r"batch\s*norm(?:alization)?|배치\s*정규화", "batch normalization"),
    (r"양자화|quantization", "quantization"),
    (r"확산 모델|diffusion models?", "diffusion models"),
    (r"강화\s*학습|reinforcement learning", "reinforcement learning"),
    (r"transformers?|트랜스포머", "transformer"),
    (r"어텐션|attention", "attention"),
]


def focus_phrase(text):
    text = " ".join(text.split()).strip("?.! ")
    cleaned = re.sub(r"\b(please|what|is|are|how|does|explain|latest|recent|research|trends?|papers?|on|in|about|the|advances|developments|for|new|show|me)\b", " ", text, flags=re.I | re.ASCII)
    english = re.findall(r"[a-zA-Z][a-zA-Z0-9+-]*", cleaned)
    # Keep precise multiword subjects instead of collapsing them to a broad parent concept.
    if len(english) > 1 and not re.search("[가-힣]", cleaned.split(english[-1], 1)[0]) and not re.search(r"\b(mla|gqa|mqa|gptq|awq)\b", text, re.I):
        return " ".join(english[:8])
    for pattern, term in VOCABULARY:
        if re.search(pattern, text, re.I | re.ASCII):
            return term
    if english:
        return " ".join(english[:8])
    return re.split(r"(?:에 대한|에 관한|의 최신|의 연구| 관련 | 최신 | 동향| 알려)", text, 1)[0].strip() or text


# (paper, name, role, citing paper, linked paper, implementation, reading, finding, motivation, condition)
HF = "https://huggingface.co/docs/transformers/"
TORCH = "https://docs.pytorch.org/docs/stable/generated/"
CACHE = [
    ("1911.02150", "Multi-Query Attention", "원조", "2305.13245", "2305.13245",
     HF+"model_doc/falcon", HF+"kv_cache",
     "여러 쿼리 헤드가 하나의 키·값 헤드를 공유해 읽어야 할 데이터가 줄었다.",
     "토큰을 만들 때마다 이전 키와 값을 메모리에서 읽는 비용이 컸다.",
     "자동 회귀 디코딩에서 키·값 헤드를 하나로 공유한다."),
    ("2305.13245", "Grouped-Query Attention", "전환점", "2305.13245", "1911.02150",
     TORCH+"torch.nn.functional.scaled_dot_product_attention.html", "https://aclanthology.org/2023.emnlp-main.298/",
     "쿼리를 그룹으로 묶어 헤드 공유 범위와 모델 품질 사이의 균형을 조정했다.",
     "모든 쿼리가 한 키·값 헤드를 공유하면 모델 품질이 낮아질 수 있다.",
     "기존 다중 헤드 모델을 변환한 뒤 추가 학습해 비교했다."),
    ("2405.04434", "DeepSeek-V2 · MLA", "전환점", "2405.04434", "2305.13245",
     "https://arxiv.org/html/2412.19437", HF+"model_doc/deepseek_v2",
     "키와 값을 저차원 잠재 벡터로 함께 압축해 토큰당 캐시를 줄였다.",
     "긴 문맥에서는 토큰마다 저장하는 벡터의 차원이 메모리 사용량을 좌우한다.",
     "DeepSeek-V2는 압축 벡터와 위치 정보용 키를 별도로 저장한다."),
    ("2412.19437", "DeepSeek-V3 · MLA 채택", "표준", "2412.19437", "2405.04434",
     "https://github.com/deepseek-ai/DeepSeek-V3", HF+"model_doc/deepseek_v3",
     "DeepSeek-V3도 추론 비용을 줄이기 위해 MLA를 사용했다.",
     "모델 규모를 키울 때도 긴 문맥의 캐시 비용을 관리해야 했다.",
     "V3 기술 보고서에 명시된 아키텍처 채택 사례다."),
]
QUANT = [
    ("2208.11580", "Optimal Brain Compression", "원조", "2210.17323", "2210.17323",
     "https://github.com/IST-DASLab/OBC", "https://arxiv.org/abs/2208.11580",
     "학습이 끝난 모델에서 가중치 압축에 따른 오차를 층별로 보정했다.",
     "단순 반올림은 가중치 사이의 영향을 반영하기 어렵다.",
     "보정 데이터로 층의 출력을 근사하며 가지치기와 양자화를 다룬다."),
    ("2210.17323", "GPTQ", "전환점", "2210.17323", "2208.11580",
     HF+"quantization/gptq", "https://openreview.net/forum?id=tcbBPnfwxS",
     "가중치를 묶어 처리하고 오차를 보정해 대형 언어 모델에도 저비트 양자화를 적용했다.",
     "기존 압축 방식은 대형 모델에서 계산량이 너무 컸다.",
     "논문은 최대 1,750억 파라미터 모델의 3·4비트 가중치 양자화를 평가했다."),
    ("2306.00978", "AWQ", "표준", "2306.00978", "2210.17323",
     HF+"quantization/awq", "https://hanlab.mit.edu/projects/awq",
     "활성값을 관찰해 중요한 가중치를 보호하는 방식이 추론 도구에 채택됐다.",
     "가중치마다 출력 품질에 미치는 영향이 다르다.",
     "가중치 전용 양자화에서 채널별 스케일을 조절한다."),
    ("2404.00456", "QuaRot", "전환점", "2404.00456", "2210.17323",
     "https://github.com/spcl/QuaRot", "https://arxiv.org/abs/2404.00456",
     "직교 회전으로 이상값의 영향을 줄여 활성값과 KV 캐시까지 4비트로 압축했다.",
     "가중치만 줄이면 활성값과 캐시에서 발생하는 비용이 남는다.",
     "논문은 Llama 2 계열에서 가중치, 활성값, KV 캐시를 함께 평가했다."),
]


def milestones(term):
    key = term.casefold()
    if key in {"kv cache", "multi-head latent attention", "grouped-query attention", "multi-query attention"}:
        records = CACHE
    elif key in {"quantization", "gptq", "awq"}:
        records = QUANT
    else:
        return []
    cards = []
    for ident, title, role, citing, related, code, guide, summary, reason, setup in records:
        signals = {"관계": "https://arxiv.org/html/"+citing, "채택": code, "적합성": guide}
        if code.startswith("https://github.com/"):
            signals["공식 구현"] = signals.pop("채택")
        if ident in {"2210.17323", "2305.13245"}:
            signals["검증"] = guide
        cards.append(dict(id=ident, title=title, role=role, date=f"20{ident[:2]}-{ident[2:4]}",
                          url="https://arxiv.org/abs/"+ident, related=related, signals=signals,
                          summary=summary, reason=reason, excerpt="", search_source="문헌 정리",
                          evidence={"setup": {"quote":setup, "source":"논문 요약"}}))
    return cards
