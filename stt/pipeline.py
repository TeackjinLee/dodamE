"""말 구간 나누기(Silero VAD) → Whisper 추론 → 중복 제거. 오디오 처리의 순수 로직만 둔다.

여기 있는 함수는 모델 없이도 테스트할 수 있다(stt/test_pipeline.py).
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

import numpy as np

SAMPLE_RATE = 16000
VAD_FRAME = 512  # Silero VAD 가 16kHz 에서 요구하는 프레임 크기(32ms)

# Whisper 가 조용한 구간에서 자주 만들어 내는 헛소리. 확정 자막에서 뺀다.
HALLUCINATIONS = [
    "시청해주셔서 감사합니다",
    "시청해 주셔서 감사합니다",
    "구독과 좋아요",
    "감사합니다. 시청",
    "다음 영상에서 만나요",
    "字幕by",
    "자막 by",
    "번역 by",
    "자막제작",
    "Thanks for watching",
    "MBC 뉴스",
    "KBS 뉴스",
]


def pcm16_to_float32(data: bytes) -> np.ndarray:
    """16kHz 모노 s16le → float32 [-1,1]"""
    if len(data) % 2:
        data = data[:-1]
    return np.frombuffer(data, dtype="<i2").astype(np.float32) / 32768.0


def normalize_text(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def is_junk(text: str, prompt: str = "") -> bool:
    """내용이 없는 자막인지. 기호만 있거나 Whisper 헛소리거나 같은 조각이 계속 반복되면 버린다.

    prompt 를 주면 Whisper 가 initial_prompt 를 그대로 돌려주는 것도 버린다.
    무언에 가까운 구간에서 "한국어 회의 녹추입니다." 가 자막으로 나온 사례가 실제로 있었다.
    """
    t = normalize_text(text)
    if not t:
        return True
    if prompt:
        squash = lambda x: re.sub(r"[\s.,!?~…·]", "", x)
        if squash(t) and squash(t) == squash(normalize_text(prompt)):
            return True
    if not re.search(r"[0-9A-Za-z가-힣ㄱ-ㆎ]", t):
        return True
    squashed = re.sub(r"[\s.,!?~…·]", "", t)
    for bad in HALLUCINATIONS:
        if re.sub(r"[\s.,!?~…·]", "", bad) in squashed:
            return True
    # "네 네 네 네 네" 처럼 같은 토막만 반복되는 경우
    words = t.split()
    if len(words) >= 4 and len(set(words)) == 1:
        return True
    return False


def clip_repeats(text: str) -> str:
    """같은 토막이 되풀이되면 한 번으로 줄인다.

    Whisper 가 짧은 구간을 추측할 때 "1.0.0.0.0..." 처럼 끝없이 반복하는 일이 있다.
    숫자를 망가뜨리지 않으려고, 숫자·기호로만 된 토막은 여섯 번 이상 반복될 때만 줄인다
    ("10000원" 의 0 네 번은 그대로 둔다).
    """

    def squash(match: re.Match) -> str:
        unit = match.group(1)
        repeats = len(match.group(0)) // len(unit)
        if re.fullmatch(r"[0-9.,]+", unit) and repeats < 6:
            return match.group(0)
        return unit

    out = re.sub(r"(.{1,4}?)\1{3,}", squash, normalize_text(text))
    return re.sub(r"(\b\S+\b)(?:\s+\1){3,}", r"\1", out)


def strip_overlap(previous: str, current: str, max_overlap: int = 40) -> str:
    """앞 확정 자막의 끝과 겹치는 부분을 잘라 낸다(구간을 강제로 끊을 때 생기는 중복)."""
    prev = normalize_text(previous)
    cur = normalize_text(current)
    if not prev or not cur:
        return cur
    limit = min(len(prev), len(cur), max_overlap)
    for size in range(limit, 3, -1):
        if prev[-size:] == cur[:size]:
            return cur[size:].lstrip(" ,.")
    return cur


def pick_speaker(turns: list[tuple[float, float, int]], start: float, end: float) -> int | None:
    """화자 구간 목록에서 [start,end) 와 가장 많이 겹치는 화자 번호. 겹치는 게 없으면 None."""
    best_id: int | None = None
    best = 0.0
    for t_start, t_end, speaker in turns:
        overlap = min(end, t_end) - max(start, t_start)
        if overlap > best:
            best = overlap
            best_id = speaker
    return best_id if best > 0 else None


@dataclass
class OpenSegment:
    start_sample: int
    last_partial_sample: int = 0


@dataclass
class VadSplitter:
    """Silero VAD 로 말 구간의 시작·끝을 찾는다. 모델은 밖에서 넣어 준다(테스트에서는 가짜 모델)."""

    model: object
    threshold: float = 0.5
    min_silence_ms: int = 500
    speech_pad_ms: int = 200
    max_segment_sec: float = 18.0
    min_segment_sec: float = 0.3
    _iterator: object | None = field(default=None, init=False)

    def __post_init__(self):
        from silero_vad import VADIterator

        self._iterator = VADIterator(
            self.model,
            threshold=self.threshold,
            sampling_rate=SAMPLE_RATE,
            min_silence_duration_ms=self.min_silence_ms,
            speech_pad_ms=self.speech_pad_ms,
        )

    def reset(self):
        if self._iterator is not None and hasattr(self._iterator, "reset_states"):
            self._iterator.reset_states()

    def feed(self, frame: np.ndarray) -> dict | None:
        """프레임 하나(512 샘플)를 넣고 {'start': 샘플} 또는 {'end': 샘플} 을 돌려준다."""
        return self._iterator(frame) if self._iterator is not None else None
