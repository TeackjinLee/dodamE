"""정확도 지표. CER(글자 오류율), WER(단어 오류율), DER(화자 구분 오류율).

지표만 담은 순수 함수라서 녹음 파일 없이도 테스트할 수 있다(stt/test_pipeline.py).
숫자를 만들어 내지 않으려고, 실제 측정은 stt/bench.py 가 녹음·정답을 받았을 때만 한다.
"""

from __future__ import annotations

import itertools
import re
import unicodedata

PUNCT = re.compile(r"[\s.,!?~…·\"'’“”()\[\]{}<>:;\-–—/\\|]+")


def _levenshtein(a, b) -> int:
    if not a:
        return len(b)
    if not b:
        return len(a)
    previous = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        current = [i]
        for j, cb in enumerate(b, 1):
            current.append(min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (ca != cb)))
        previous = current
    return previous[-1]


def norm_chars(text: str) -> str:
    """CER 용: 유니코드 정규화 + 공백·문장부호 제거(띄어쓰기 차이로 점수가 흔들리지 않게)."""
    return PUNCT.sub("", unicodedata.normalize("NFKC", text or "")).lower()


def norm_words(text: str) -> list[str]:
    return [w for w in PUNCT.sub(" ", unicodedata.normalize("NFKC", text or "")).lower().split() if w]


def cer(reference: str, hypothesis: str) -> float:
    ref = norm_chars(reference)
    hyp = norm_chars(hypothesis)
    if not ref:
        return 0.0 if not hyp else 1.0
    return _levenshtein(ref, hyp) / len(ref)


def wer(reference: str, hypothesis: str) -> float:
    ref = norm_words(reference)
    hyp = norm_words(hypothesis)
    if not ref:
        return 0.0 if not hyp else 1.0
    return _levenshtein(ref, hyp) / len(ref)


def read_rttm(path: str) -> list[tuple[float, float, str]]:
    """RTTM 파일 → (시작초, 끝초, 화자) 목록."""
    out: list[tuple[float, float, str]] = []
    with open(path, encoding="utf-8") as f:
        for line in f:
            parts = line.split()
            if len(parts) < 8 or parts[0] != "SPEAKER":
                continue
            start, duration = float(parts[3]), float(parts[4])
            out.append((start, start + duration, parts[7]))
    return out


def write_rttm(path: str, turns: list[tuple[float, float, object]], uri: str = "meeting") -> None:
    with open(path, "w", encoding="utf-8") as f:
        for start, end, speaker in turns:
            f.write(f"SPEAKER {uri} 1 {start:.3f} {max(end - start, 0):.3f} <NA> <NA> {speaker} <NA> <NA>\n")


def _frames(turns, step: float, length: float) -> list[object]:
    count = int(round(length / step))
    out: list[object] = [None] * count
    for start, end, speaker in turns:
        for i in range(max(0, int(start / step)), min(count, int(round(end / step)))):
            out[i] = speaker
    return out


def der(reference: list[tuple[float, float, object]], hypothesis: list[tuple[float, float, object]], step: float = 0.01) -> dict:
    """화자 구분 오류율. 겹쳐 말하는 구간은 한 화자로 단순화해서 센다(한 명씩 말하는 회의 기준).

    반환: der, missed(놓침), falseAlarm(없는 말), confusion(화자 혼동), speakerMap(가설→정답 대응).
    """
    length = max([end for _, end, _ in reference + hypothesis] or [0.0])
    if length <= 0:
        return {"der": 0.0, "missed": 0.0, "falseAlarm": 0.0, "confusion": 0.0, "totalSec": 0.0, "speakerMap": {}}
    ref_frames = _frames(reference, step, length)
    hyp_frames = _frames(hypothesis, step, length)
    ref_labels = sorted({s for s in ref_frames if s is not None}, key=str)
    hyp_labels = sorted({s for s in hyp_frames if s is not None}, key=str)

    # 가설 화자 번호와 정답 화자 이름의 대응을 가장 잘 맞는 것으로 고른다.
    best_map: dict = {}
    best_correct = -1
    pairs = list(itertools.permutations(ref_labels, min(len(ref_labels), len(hyp_labels)))) if len(hyp_labels) <= 7 and len(ref_labels) <= 7 else []
    if not pairs:
        # 화자가 너무 많으면 겹친 시간이 가장 긴 쪽으로 하나씩 붙인다(욕심 매칭).
        counts: dict = {}
        for r, h in zip(ref_frames, hyp_frames):
            if r is not None and h is not None:
                counts[(h, r)] = counts.get((h, r), 0) + 1
        used: set = set()
        for (h, r), _n in sorted(counts.items(), key=lambda kv: -kv[1]):
            if h not in best_map and r not in used:
                best_map[h] = r
                used.add(r)
        best_correct = sum(1 for r, h in zip(ref_frames, hyp_frames) if r is not None and h is not None and best_map.get(h) == r)
    else:
        for combo in pairs:
            mapping = dict(zip(hyp_labels, combo))
            correct = sum(1 for r, h in zip(ref_frames, hyp_frames) if r is not None and h is not None and mapping.get(h) == r)
            if correct > best_correct:
                best_correct, best_map = correct, mapping

    total = sum(1 for r in ref_frames if r is not None)
    missed = sum(1 for r, h in zip(ref_frames, hyp_frames) if r is not None and h is None)
    false_alarm = sum(1 for r, h in zip(ref_frames, hyp_frames) if r is None and h is not None)
    confusion = sum(1 for r, h in zip(ref_frames, hyp_frames) if r is not None and h is not None and best_map.get(h) != r)
    if total == 0:
        return {"der": 0.0, "missed": 0.0, "falseAlarm": 0.0, "confusion": 0.0, "totalSec": 0.0, "speakerMap": {}}
    return {
        "der": (missed + false_alarm + confusion) / total,
        "missed": missed / total,
        "falseAlarm": false_alarm / total,
        "confusion": confusion / total,
        "totalSec": round(total * step, 2),
        "speakerMap": {str(k): str(v) for k, v in best_map.items()},
    }
