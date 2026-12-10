"""녹음 하나로 "정답 초안"을 만든다. 사람이 고쳐서 정답 파일로 쓴다.

    python stt/draft.py --audio 회의.m4a --out meetings/bench/초안.md
    python stt/draft.py --review meetings/bench/초안.md --ref-text 정답.txt --ref-rttm 정답.rttm

초안은 기계가 받아쓴 것이라 **정답이 아니다**. 그대로 채점에 쓰면 모델이 자기 답을 채점하는 셈이라
점수가 의미 없다. 반드시 귀로 들으며 고친 뒤에 써야 한다.

초안 한 줄 형식 (이 형식만 지키면 아무렇게나 고쳐도 된다):
    [12.3-16.1] 화자 1: 상품 목록 화면은 다음 주에 공개합니다
  - 글자가 틀렸으면 고친다
  - 화자가 틀렸으면 "화자 1" 을 실제 이름으로 바꾼다(같은 사람은 같은 이름으로)
  - 없는 말이면 줄을 지운다. 빠진 말이 있으면 [시작초-끝초] 를 적어 줄을 더한다
  - 시간은 소수점 한 자리면 충분하다
"""

from __future__ import annotations

import argparse
import re
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))

import models as model_lib
from metrics import write_rttm
from pipeline import SAMPLE_RATE, clip_repeats, is_junk, strip_overlap

LINE = re.compile(r"^\[\s*(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*\]\s*([^:：]{1,24})[:：]\s*(.*)$")


def mmss(seconds: float) -> str:
    return f"{int(seconds) // 60:02d}:{seconds % 60:04.1f}"


def diarize_long(model, kind: str, audio: np.ndarray, window_sec: float = 120.0, overlap_sec: float = 30.0):
    """긴 녹음을 창으로 나눠 화자 구분하고, 창마다 새로 매겨지는 번호를 겹치는 구간으로 이어 붙인다."""
    total = len(audio) / SAMPLE_RATE
    step = window_sec - overlap_sec
    merged: list[tuple[float, float, int]] = []
    next_id = 0
    start = 0.0
    while start < total:
        end = min(start + window_sec, total)
        chunk = audio[int(start * SAMPLE_RATE) : int(end * SAMPLE_RATE)]
        if chunk.size < SAMPLE_RATE:
            break
        turns = [(t0 + start, t1 + start, s) for t0, t1, s in model_lib.diarize(model, kind, chunk, SAMPLE_RATE)]
        print(f"  {mmss(start)}~{mmss(end)} 화자 구간 {len(turns)}개", flush=True)
        # 앞 창과 겹치는 구간에서 "이번 번호 ↔ 이미 쓰던 번호" 를 맞춘다.
        votes: dict[tuple[int, int], float] = {}
        for t0, t1, local in turns:
            if t0 >= start + overlap_sec and start > 0:
                continue
            for m0, m1, known in merged:
                overlap = min(t1, m1) - max(t0, m0)
                if overlap > 0:
                    votes[(local, known)] = votes.get((local, known), 0.0) + overlap
        mapping: dict[int, int] = {}
        taken: set[int] = set()
        for (local, known), _w in sorted(votes.items(), key=lambda kv: -kv[1]):
            if local not in mapping and known not in taken:
                mapping[local] = known
                taken.add(known)
        for local in sorted({s for _, _, s in turns}):
            if local not in mapping:
                mapping[local] = next_id
                next_id += 1
        cut = start + overlap_sec if start > 0 else 0.0
        for t0, t1, local in turns:
            if t1 <= cut:
                continue
            merged.append((max(t0, cut), t1, mapping[local]))
        start += step
    merged.sort(key=lambda t: t[0])
    return merged


def main(argv=None):
    p = argparse.ArgumentParser(description="정답 초안 만들기 / 초안을 정답 파일로 바꾸기", formatter_class=argparse.RawDescriptionHelpFormatter, epilog=__doc__)
    p.add_argument("--audio", help="녹음 파일")
    p.add_argument("--out", help="초안을 적을 파일 (.md)")
    p.add_argument("--model", default="large-v3-turbo")
    p.add_argument("--diarization", default="auto")
    p.add_argument("--device", default="auto", choices=["auto", "cuda", "cpu"])
    p.add_argument("--language", default="ko")
    p.add_argument("--hotwords", nargs="*", default=[])
    p.add_argument("--prompt", default="한국어 회의 녹취입니다.")
    p.add_argument("--start", type=float, default=0, help="녹음에서 잘라 낼 시작 시각(초)")
    p.add_argument("--duration", type=float, default=0, help="잘라 낼 길이(초). 0 이면 끝까지")
    p.add_argument("--review", help="사람이 고친 초안 파일 → 정답 파일로 바꾼다")
    p.add_argument("--ref-text", help="--review 와 함께: 받아쓴 정답을 적을 파일")
    p.add_argument("--ref-rttm", help="--review 와 함께: 화자 구간 정답을 적을 파일")
    args = p.parse_args(argv)

    if args.review:
        return to_reference(args)
    if not args.audio or not args.out:
        p.error("--audio 와 --out 이 필요합니다 (또는 --review 로 초안을 정답 파일로 바꾸세요)")
    return make_draft(args)


def make_draft(args) -> int:
    from bench import load_audio, vad_segments
    from silero_vad import load_silero_vad

    audio = load_audio(args.audio)
    if args.start or args.duration:
        begin = int(args.start * SAMPLE_RATE)
        finish = len(audio) if not args.duration else min(len(audio), begin + int(args.duration * SAMPLE_RATE))
        audio = audio[begin:finish]
    print(f"녹음 {len(audio) / SAMPLE_RATE / 60:.1f}분")

    segments = vad_segments(audio, load_silero_vad())
    print(f"말 구간 {len(segments)}개")

    asr, _source, device, compute_type, warnings = model_lib.load_asr(args.model, args.device)
    for w in warnings:
        print("경고:", w)
    print(f"받아쓰는 중 ({args.model}, {device}, {compute_type}) …")
    hotwords = " ".join(args.hotwords) if args.hotwords else None
    rows: list[tuple[float, float, str]] = []
    previous = ""
    started = time.monotonic()
    for i, (begin, finish) in enumerate(segments, 1):
        parts, _info = asr.transcribe(
            audio[begin:finish],
            language=args.language,
            beam_size=5,
            temperature=0,
            condition_on_previous_text=False,
            vad_filter=False,
            word_timestamps=False,
            initial_prompt=args.prompt,
            hotwords=hotwords,
        )
        text = strip_overlap(previous, clip_repeats(" ".join(x.text for x in parts)))
        if is_junk(text, args.prompt):
            continue
        previous = text
        rows.append((begin / SAMPLE_RATE, finish / SAMPLE_RATE, text))
        if i % 25 == 0:
            print(f"  {i}/{len(segments)} ({mmss(finish / SAMPLE_RATE)})", flush=True)
    print(f"받아쓰기 끝: {len(rows)}줄, {time.monotonic() - started:.0f}초")
    del asr
    try:
        import torch

        torch.cuda.empty_cache()
    except Exception:
        pass

    turns: list[tuple[float, float, int]] = []
    diar, key, label, kind, diar_warnings = model_lib.load_diarizer(args.diarization)
    for w in diar_warnings:
        print("경고:", w)
    if diar is not None:
        print(f"화자 구분 중 ({label}) …")
        turns = diarize_long(diar, kind, audio)
        print(f"화자 구간 {len(turns)}개 · 화자 {len({s for _, _, s in turns})}명")

    from pipeline import pick_speaker

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    lines = [
        "# 정답 초안 (기계가 받아쓴 것 — 반드시 듣고 고치세요)",
        "",
        f"- 녹음: `{args.audio}`" + (f" ({args.start}초부터 {args.duration}초)" if args.duration else ""),
        f"- 받아쓰기: {args.model} ({device}, {compute_type}) · 화자 구분: {label if diar is not None else '없음'}",
        f"- 줄 {len(rows)}개 · 만든 시각 {time.strftime('%Y-%m-%d %H:%M')}",
        "",
        "고치는 법: 글자가 틀리면 고치고, 화자가 틀리면 `화자 1` 을 실제 이름으로 바꾸고,",
        "없는 말이면 줄을 지우고, 빠진 말은 `[시작초-끝초] 이름: 내용` 으로 줄을 더하세요.",
        "`[숫자-숫자] 이름: 내용` 형식만 지키면 됩니다. 아래 (mm:ss) 는 찾기 쉬우라고 붙인 것이라 고치지 않아도 됩니다.",
        "",
    ]
    for begin, finish, text in rows:
        speaker = pick_speaker(turns, begin, finish) if turns else None
        name = f"화자 {(speaker or 0) + 1}"
        lines.append(f"[{begin:.1f}-{finish:.1f}] {name}: {text}    <!-- {mmss(begin)} -->")
    out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("초안:", out)
    print("\n들어 보며 고친 뒤:")
    print(f"  python stt/draft.py --review {args.out} --ref-text <정답.txt> --ref-rttm <정답.rttm>")
    return 0


def to_reference(args) -> int:
    if not args.ref_text or not args.ref_rttm:
        print("--review 와 함께 --ref-text, --ref-rttm 을 주세요.")
        return 2
    rows: list[tuple[float, float, str, str]] = []
    bad = 0
    for raw in Path(args.review).read_text(encoding="utf-8").splitlines():
        line = re.sub(r"<!--.*?-->", "", raw).strip()
        if not line or line.startswith("#") or line.startswith("-"):
            continue
        m = LINE.match(line)
        if not m:
            bad += 1
            continue
        begin, finish, speaker, text = float(m.group(1)), float(m.group(2)), m.group(3).strip(), m.group(4).strip()
        if finish <= begin or not text:
            bad += 1
            continue
        rows.append((begin, finish, speaker, text))
    if not rows:
        print("읽을 수 있는 줄이 없습니다. `[시작초-끝초] 이름: 내용` 형식인지 확인하세요.")
        return 1
    rows.sort(key=lambda r: r[0])
    Path(args.ref_text).write_text(" ".join(r[3] for r in rows) + "\n", encoding="utf-8")
    write_rttm(args.ref_rttm, [(r[0], r[1], r[2]) for r in rows], uri="meeting")
    speakers = sorted({r[2] for r in rows})
    print(f"정답 글자: {args.ref_text} ({sum(len(r[3]) for r in rows)}자, {len(rows)}줄)")
    print(f"화자 구간: {args.ref_rttm} (화자 {len(speakers)}명: {', '.join(speakers)})")
    if bad:
        print(f"형식을 못 읽어 건너뛴 줄 {bad}개 — 지운 줄이 아니라면 형식을 확인하세요.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
