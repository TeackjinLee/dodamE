"""화자 사전 등록. 회의 전에 받아 둔 목소리 특징으로 "이 발언은 누구인지" 를 찾는다.

왜 필요한가:
  화자 구분 모델은 목소리를 묶어 주기만 하고 번호(0,1,2…)는 그때그때 새로 매긴다.
  연결이 끊기거나 창(DIAR_WINDOW)이 넘어가면 번호가 뒤바뀐다. 그래서 번호가 아니라
  목소리 자체를 기준으로 사람을 찾는다.

여기에는 순수 계산만 둔다. 모델을 부르는 일은 models.py(load_embedder·embed)가 한다.
그래야 GPU 없이도 test_enroll.py 로 검사할 수 있다.
"""

from __future__ import annotations

import os
from dataclasses import dataclass

import numpy as np

# 코사인 유사도가 이 값 이상이면 등록된 사람으로 본다.
# TitaNet 계열은 같은 사람 0.7~0.9, 다른 사람 0.2~0.5 근처에 모인다. 0.55 는 그 사이를 넉넉히 가른다.
MIN_SIM = float(os.environ.get("DODAMI_STT_ENROLL_SIM", 0.55))
# 1등과 2등이 이만큼도 차이 나지 않으면 헷갈린 것으로 보고 이름을 붙이지 않는다.
MIN_MARGIN = float(os.environ.get("DODAMI_STT_ENROLL_MARGIN", 0.05))
# 이보다 짧은 소리는 특징이 불안정해서 쓰지 않는다 (초).
MIN_AUDIO_SEC = float(os.environ.get("DODAMI_STT_ENROLL_MIN_SEC", 1.0))


@dataclass
class Match:
    """찾은 결과. name 이 None 이면 등록된 사람 중에 없다는 뜻."""

    name: str | None
    score: float
    runner_up: float = 0.0


def l2(vec) -> np.ndarray:
    """길이를 1 로 맞춘다. 코사인 유사도를 내적 하나로 끝내기 위해서."""
    arr = np.asarray(vec, dtype=np.float32).reshape(-1)
    norm = float(np.linalg.norm(arr))
    return arr if norm == 0 else arr / norm


def average(vectors) -> np.ndarray | None:
    """한 사람이 여러 번 말한 것을 하나의 특징으로 합친다. 평균 낸 뒤 다시 길이를 1 로 맞춘다."""
    rows = [l2(v) for v in vectors if v is not None and np.asarray(v).size]
    if not rows:
        return None
    return l2(np.mean(np.stack(rows), axis=0))


def cosine(a, b) -> float:
    """-1 ~ 1. 같은 사람일수록 1 에 가깝다."""
    va, vb = l2(a), l2(b)
    if va.size != vb.size or va.size == 0:
        return 0.0
    return float(np.dot(va, vb))


def best_match(embedding, enrolled: list[dict], min_sim: float = MIN_SIM, min_margin: float = MIN_MARGIN) -> Match:
    """목소리 특징 하나를 등록된 사람들과 대 보고 가장 가까운 사람을 찾는다.

    enrolled: [{"name": "지은", "embedding": [...]}, ...]
    두 사람과 비슷하게 가까우면(차이가 min_margin 미만) 이름을 붙이지 않는다. 틀린 이름보다 빈 칸이 낫다.
    """
    if embedding is None or not enrolled:
        return Match(None, 0.0)
    scored: list[tuple[float, str]] = []
    for person in enrolled:
        name = str(person.get("name") or "").strip()
        vec = person.get("embedding")
        if not name or vec is None:
            continue
        scored.append((cosine(embedding, vec), name))
    if not scored:
        return Match(None, 0.0)
    scored.sort(reverse=True)
    top_score, top_name = scored[0]
    runner_up = scored[1][0] if len(scored) > 1 else 0.0
    if top_score < min_sim:
        return Match(None, top_score, runner_up)
    if len(scored) > 1 and top_score - runner_up < min_margin:
        return Match(None, top_score, runner_up)
    return Match(top_name, top_score, runner_up)


class NameVotes:
    """화자 번호 ↔ 등록된 이름을 말한 시간으로 투표한다.

    짧은 발언 하나가 틀리게 맞춰져도 번호 전체의 이름이 흔들리지 않게, 긴 발언에 더 무게를 준다.
    """

    def __init__(self) -> None:
        self._votes: dict[int, dict[str, float]] = {}

    def add(self, speaker_id: int | None, name: str | None, seconds: float) -> None:
        if speaker_id is None or not name or seconds <= 0:
            return
        self._votes.setdefault(int(speaker_id), {})
        self._votes[int(speaker_id)][name] = self._votes[int(speaker_id)].get(name, 0.0) + float(seconds)

    def name_of(self, speaker_id: int | None) -> str | None:
        """그 화자 번호가 결국 누구인지. 아무도 못 찾았으면 None."""
        if speaker_id is None:
            return None
        votes = self._votes.get(int(speaker_id))
        if not votes:
            return None
        return max(votes.items(), key=lambda kv: kv[1])[0]

    def as_dict(self) -> dict[int, str]:
        return {sid: self.name_of(sid) for sid in self._votes if self.name_of(sid)}


def clean_enrolled(raw) -> list[dict]:
    """브라우저가 보낸 등록 정보를 걸러 낸다. 이름과 벡터가 성한 것만 남긴다."""
    out: list[dict] = []
    if not isinstance(raw, list):
        return out
    for item in raw:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()
        vec = item.get("embedding")
        if not name or not isinstance(vec, (list, tuple)) or len(vec) < 16:
            continue
        try:
            out.append({"name": name, "embedding": l2([float(x) for x in vec])})
        except (TypeError, ValueError):
            continue
    return out
