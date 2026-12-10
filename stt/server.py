"""도담이 로컬 음성 처리 서버.

마이크 16kHz PCM(s16le) → Silero VAD 로 말 구간 나누기 → faster-whisper(CTranslate2) 추론
→ NVIDIA Sortformer 계열 화자 구분 → WebSocket 으로 임시(partial)·확정(final)·수정(revision) 자막.

실행:
    python stt/server.py --port 8766 --model large-v3-turbo --diarization auto

프로토콜(JSON 텍스트 + 바이너리 PCM):
    클라이언트 → 서버
        {"type":"config","language":"ko","hotwords":["도담이"],"prompt":"...",
         "enrolled":[{"name":"지은","embedding":[...]}]}                        첫 메시지(생략 가능)
        <바이너리>   16kHz 모노 s16le PCM
        <빈 바이너리>  말이 끝났다는 신호. 서버가 남은 구간을 확정하고 ready_to_stop 을 보낸다.
    서버 → 클라이언트
        {"type":"ready", ...상태}
        {"type":"partial","id":12,"startMs":...,"endMs":...,"text":"..."}
        {"type":"final","id":12,...,"speakerId":1,"speakerName":"지은","latencyMs":...}
        {"type":"revision","id":12,"speakerId":2,"speakerName":"민수"}   뒤늦게 화자·이름이 바뀜
            speakerName 은 회의 전에 등록해 둔 목소리와 맞은 경우에만 들어간다(없으면 null).
        {"type":"metrics", ...}                              VRAM·지연 측정값
        {"type":"error","message":"..."}
        {"type":"ready_to_stop"}
    화자 사전 등록(회의 전 마이크 테스트)
        클라이언트 → {"type":"enroll_request","speakerId":1,"name":"지은"}
        서버     → {"type":"enrolled","speakerId":1,"name":"지은","embedding":[...],"samples":3,"seconds":7.2}
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import os
import time

import numpy as np

import models as model_lib
import enroll as enroll_lib
from pipeline import SAMPLE_RATE, VAD_FRAME, OpenSegment, VadSplitter, clip_repeats, is_junk, normalize_text, pcm16_to_float32, pick_speaker, strip_overlap

log = logging.getLogger("dodami.stt")

PARTIAL_EVERY_SEC = float(os.environ.get("DODAMI_STT_PARTIAL_SEC", 0.8))
DIAR_WINDOW_SEC = float(os.environ.get("DODAMI_STT_DIAR_WINDOW", 60))
MAX_SESSION_SEC = float(os.environ.get("DODAMI_STT_MAX_SESSION", 4 * 3600))

STATE: dict = {"loaded": None, "error": "", "loading": False, "args": None}
# GPU 는 하나다. 추론을 겹치지 않게 돌려 8GB 에서도 메모리가 터지지 않게 한다.
GPU_LOCK = asyncio.Lock()


# ───────── 모델 준비 ─────────


def load_models(args) -> model_lib.Loaded:
    loaded = model_lib.Loaded()
    started = time.monotonic()
    asr, source, device, compute_type, warnings = model_lib.load_asr(args.model, args.device, args.compute_type, args.cpu_threads)
    loaded.asr, loaded.asr_name, loaded.asr_source = asr, args.model, source
    loaded.device, loaded.compute_type = device, compute_type
    loaded.warnings += warnings
    loaded.load_ms["asr"] = round((time.monotonic() - started) * 1000)

    started = time.monotonic()
    diar, diar_name, diar_label, diar_kind, diar_warnings = model_lib.load_diarizer(args.diarization)
    loaded.diar, loaded.diar_name, loaded.diar_label, loaded.diar_kind = diar, diar_name, diar_label, diar_kind
    loaded.warnings += diar_warnings
    loaded.load_ms["diarization"] = round((time.monotonic() - started) * 1000)

    # 성문 모델: 회의 전에 등록해 둔 사람을 발언마다 찾는 데 쓴다. 없어도 자막·화자 번호는 그대로 나온다.
    started = time.monotonic()
    embedder, embedder_name, embedder_label, embedder_warnings = model_lib.load_embedder(getattr(args, "embedder", "auto"))
    loaded.embedder, loaded.embedder_name, loaded.embedder_label = embedder, embedder_name, embedder_label
    loaded.warnings += embedder_warnings
    loaded.load_ms["embedder"] = round((time.monotonic() - started) * 1000)
    return loaded


def status_payload() -> dict:
    loaded: model_lib.Loaded | None = STATE["loaded"]
    args = STATE["args"]
    payload = {
        "state": "ready" if loaded else ("loading" if STATE["loading"] else ("error" if STATE["error"] else "stopped")),
        "model": getattr(args, "model", ""),
        "modelLabel": model_lib.ASR_MODELS.get(getattr(args, "model", ""), {}).get("label", getattr(args, "model", "")),
        "language": getattr(args, "language", "ko"),
        "gpu": model_lib.gpu_memory(),
        "models": [{"name": k, "label": v["label"], "note": v.get("note", ""), "benchOnly": bool(v.get("benchOnly") or v.get("bench_only"))} for k, v in model_lib.ASR_MODELS.items()],
    }
    if STATE["error"]:
        payload["message"] = STATE["error"]
    if loaded:
        payload.update(
            {
                "device": loaded.device,
                "computeType": loaded.compute_type,
                "diarization": loaded.diar_name,
                "diarizationLabel": loaded.diar_label,
                "embedder": loaded.embedder_name,
                "embedderLabel": loaded.embedder_label,
                "canEnroll": loaded.embedder is not None,
                "warnings": loaded.warnings,
                "loadMs": loaded.load_ms,
            }
        )
    return payload


# ───────── 연결 하나(회의 하나) ─────────


class Session:
    def __init__(self, send, loaded: model_lib.Loaded, language: str):
        self.send = send
        self.loaded = loaded
        self.language = language
        self.hotwords = ""
        self.prompt = "한국어 회의 녹취입니다."
        # 프레임마다 이어 붙이면 회의가 길어질수록 느려진다(O(n^2)). 자리를 미리 넉넉히 잡고 두 배씩 늘린다.
        self._buf = np.zeros(SAMPLE_RATE * 60, dtype=np.float32)
        self.fed = 0  # 받은 샘플 수(절대 위치)
        self.speaker_next = 0  # 화자 번호를 새로 줄 때 쓰는 다음 번호
        self.open: OpenSegment | None = None
        self.vad = VadSplitter(STATE["vad_model"])
        self.finals: list[dict] = []
        self.next_id = 1
        self.prev_text = ""
        self.started_wall = 0.0
        self.pending = bytearray()
        self.closed = False
        self.decode_ms: list[int] = []
        self.lag_ms: list[int] = []
        # 화자 사전 등록: 회의 전에 받아 둔 [{name, embedding}] 과, 화자 번호마다 누구인지 모은 표.
        self.enrolled: list[dict] = []
        self.name_votes = enroll_lib.NameVotes()

    # 설정 ------------------------------------------------------------------
    def configure(self, cfg: dict):
        if cfg.get("language"):
            self.language = str(cfg["language"])
        terms = [normalize_text(t) for t in (cfg.get("hotwords") or []) if normalize_text(t)]
        if terms:
            # faster-whisper 의 hotwords 는 공백으로 이어 붙인 한 줄이다.
            self.hotwords = " ".join(dict.fromkeys(terms))[:400]
        if "enrolled" in cfg:
            self.enrolled = enroll_lib.clean_enrolled(cfg.get("enrolled"))
            if self.enrolled and self.loaded.embedder is None:
                log.warning("성문 모델이 없어 사전 등록 %d 명을 쓰지 못합니다.", len(self.enrolled))
        if cfg.get("prompt"):
            self.prompt = str(cfg["prompt"])[:800]
        elif terms:
            self.prompt = f"한국어 회의 녹취입니다. 자주 나오는 말: {', '.join(terms[:30])}."

    # 오디오 ----------------------------------------------------------------
    async def feed(self, data: bytes):
        if self.closed:
            return
        if not self.started_wall:
            self.started_wall = time.monotonic()
        self.pending += data
        frame_bytes = VAD_FRAME * 2
        while len(self.pending) >= frame_bytes:
            chunk = bytes(self.pending[:frame_bytes])
            del self.pending[:frame_bytes]
            frame = pcm16_to_float32(chunk)
            if self.fed + frame.size > self._buf.size:
                bigger = np.zeros(max(self._buf.size * 2, self.fed + frame.size), dtype=np.float32)
                bigger[: self.fed] = self._buf[: self.fed]
                self._buf = bigger
            self._buf[self.fed : self.fed + frame.size] = frame
            self.fed += frame.size
            if self.fed > MAX_SESSION_SEC * SAMPLE_RATE:
                await self.send({"type": "error", "message": "녹음이 너무 길어 더 받을 수 없습니다. 다시 시작해 주세요."})
                self.closed = True
                return
            await self.on_frame(frame)

    async def on_frame(self, frame: np.ndarray):
        event = None
        try:
            event = self.vad.feed(frame)
        except Exception as e:  # pragma: no cover
            log.warning("VAD 오류: %s", e)
        if event and "start" in event:
            start = self._clamp(event["start"])
            self.open = OpenSegment(start_sample=start, last_partial_sample=start)
        elif event and "end" in event and self.open is not None:
            await self.finalize(self.open.start_sample, self._clamp(event["end"]))
            self.open = None
        elif self.open is not None:
            # 말이 길어지면 중간에 한 번 확정하고(지연 방지) 이어서 듣는다.
            if self.fed - self.open.start_sample >= self.vad.max_segment_sec * SAMPLE_RATE:
                cut = self.fed
                await self.finalize(self.open.start_sample, cut)
                self.open = OpenSegment(start_sample=cut, last_partial_sample=cut)
            elif self.fed - self.open.last_partial_sample >= PARTIAL_EVERY_SEC * SAMPLE_RATE:
                self.open.last_partial_sample = self.fed
                await self.partial(self.open.start_sample, self.fed)

    @property
    def audio(self) -> np.ndarray:
        """지금까지 받은 소리 전체(읽기용)."""
        return self._buf[: self.fed]

    def _clamp(self, sample) -> int:
        try:
            value = int(sample)
        except (TypeError, ValueError):
            return self.fed
        return max(0, min(value, self.fed))

    # 추론 ------------------------------------------------------------------
    def _transcribe(self, audio: np.ndarray, beam: int) -> tuple[str, int]:
        started = time.monotonic()
        segments, _info = self.loaded.asr.transcribe(
            audio,
            language=self.language,
            task="transcribe",
            beam_size=beam,
            temperature=0,
            condition_on_previous_text=False,  # 앞 문장을 물고 가면 헛소리가 늘어난다
            vad_filter=False,  # 구간은 Silero VAD 가 이미 나눴다
            word_timestamps=False,
            initial_prompt=self.prompt,
            hotwords=self.hotwords or None,
        )
        text = clip_repeats(" ".join(s.text for s in segments))
        return text, round((time.monotonic() - started) * 1000)

    async def partial(self, start: int, end: int):
        audio = self.audio[start:end]
        if audio.size < 0.3 * SAMPLE_RATE:
            return
        async with GPU_LOCK:
            text, _ms = await asyncio.to_thread(self._transcribe, audio, 1)
        text = strip_overlap(self.prev_text, text)
        if not text:
            return
        await self.send({"type": "partial", "id": self.next_id, "startMs": round(start / SAMPLE_RATE * 1000), "endMs": round(end / SAMPLE_RATE * 1000), "text": text})

    async def finalize(self, start: int, end: int):
        if end - start < self.vad.min_segment_sec * SAMPLE_RATE:
            return
        audio = self.audio[start:end]
        async with GPU_LOCK:
            text, decode_ms = await asyncio.to_thread(self._transcribe, audio, 5)
        text = strip_overlap(self.prev_text, text)
        if is_junk(text, self.prompt):
            return
        seg_id = self.next_id
        self.next_id += 1
        self.prev_text = text
        record = {
            "id": seg_id,
            "start": start / SAMPLE_RATE,
            "end": end / SAMPLE_RATE,
            "text": text,
            "speakerId": None,
        }
        self.finals.append(record)
        self.decode_ms.append(decode_ms)
        # 사전 등록한 사람 중 누구인지 성문으로 찾는다. 화자 번호와는 따로 구한다.
        await self.identify(record)
        # 화자 구분: 최근 구간을 다시 보고 번호를 매긴다. 번호가 바뀐 앞 발언은 revision 으로 고친다.
        revisions = await self.rediarize()
        name_changes = self.recount_names()
        lag = round((time.monotonic() - self.started_wall - record["end"]) * 1000)
        self.lag_ms.append(max(lag, 0))
        await self.send(
            {
                "type": "final",
                "id": seg_id,
                "startMs": round(record["start"] * 1000),
                "endMs": round(record["end"] * 1000),
                "text": text,
                "speakerId": record["speakerId"],
                "speakerName": record.get("sentName"),
                "decodeMs": decode_ms,
                "latencyMs": max(lag, 0),
            }
        )
        # 번호가 바뀐 것과 이름이 바뀐 것을 발언별로 묶어 한 번만 보낸다.
        updates: dict[int, dict] = {}
        for rev in revisions:
            updates.setdefault(rev["id"], {"id": rev["id"]})["speakerId"] = rev["speakerId"]
        for change in name_changes:
            updates.setdefault(change["id"], {"id": change["id"]})["speakerName"] = change["speakerName"]
        for rid, payload in sorted(updates.items()):
            if rid != seg_id:
                await self.send({"type": "revision", **payload})

    async def identify(self, record: dict):
        """이 발언이 회의 전에 등록해 둔 누구인지 성문으로 찾아 record['enrolledName'] 에 적는다.

        짧은 발언은 특징이 흔들려서 건너뛴다. 그런 발언은 화자 번호의 표(recount_names)로 이름이 채워진다.
        """
        record["enrolledName"] = None
        if not self.enrolled or self.loaded.embedder is None:
            return
        audio = self.audio[int(record["start"] * SAMPLE_RATE) : int(record["end"] * SAMPLE_RATE)]
        if audio.size < enroll_lib.MIN_AUDIO_SEC * SAMPLE_RATE:
            return
        async with GPU_LOCK:
            vector = await asyncio.to_thread(model_lib.embed, self.loaded.embedder, audio, SAMPLE_RATE)
        match = enroll_lib.best_match(vector, self.enrolled)
        record["enrolledName"] = match.name
        if match.name:
            record["enrolledScore"] = round(match.score, 3)

    def recount_names(self) -> list[dict]:
        """화자 번호마다 누구인지 다시 센다. 지난번에 보낸 이름과 달라진 발언 목록을 돌려준다.

        번호가 바뀌면 이름도 따라 바뀌어야 하므로 매번 처음부터 센다(발언 수가 많지 않아 싸다).
        """
        votes = enroll_lib.NameVotes()
        for item in self.finals:
            votes.add(item.get("speakerId"), item.get("enrolledName"), item["end"] - item["start"])
        self.name_votes = votes
        changed: list[dict] = []
        for item in self.finals:
            # 번호 전체의 표를 먼저 믿는다. 짧은 발언 하나가 잘못 맞아도 이름이 흔들리지 않는다.
            name = votes.name_of(item.get("speakerId")) or item.get("enrolledName")
            if item.get("sentName") != name:
                item["sentName"] = name
                changed.append({"id": item["id"], "speakerName": name})
        return changed

    async def rediarize(self) -> list[dict]:
        """최근 DIAR_WINDOW 초를 다시 화자 구분해 확정 발언의 speakerId 를 갱신한다.

        창을 옮길 때마다 화자 구분 모델은 번호를 0 부터 새로 매긴다. 그래서 이미 번호가 붙은 발언과
        가장 많이 겹치는 쪽으로 새 번호 ↔ 기존 번호를 맞춰 준다(안 맞추면 60초마다 화자가 뒤바뀐다).
        """
        if self.loaded.diar is None or not self.finals:
            for record in self.finals:
                if record["speakerId"] is None:
                    record["speakerId"] = 0
            return []
        window_end = self.finals[-1]["end"]
        window_start = max(0.0, window_end - DIAR_WINDOW_SEC)
        audio = self.audio[int(window_start * SAMPLE_RATE) : int(window_end * SAMPLE_RATE)]
        if audio.size < 0.5 * SAMPLE_RATE:
            return []
        try:
            async with GPU_LOCK:
                turns = await asyncio.to_thread(model_lib.diarize, self.loaded.diar, self.loaded.diar_kind, audio, SAMPLE_RATE)
        except Exception as e:
            log.warning("화자 구분 실패: %s", e)
            await self.send({"type": "error", "message": f"화자 구분을 하지 못했습니다: {str(e)[:160]}"})
            self.loaded.diar = None
            return []
        turns = [(t0 + window_start, t1 + window_start, speaker) for t0, t1, speaker in turns]

        # 이 창에 걸린 발언마다 "이번에 나온 번호"를 구한다.
        in_window = [r for r in self.finals if r["end"] > window_start]
        fresh = {r["id"]: pick_speaker(turns, r["start"], r["end"]) for r in in_window}

        # 이미 번호가 붙어 있던 발언으로 새 번호 ↔ 기존 번호 표를 만든다(겹친 시간이 긴 쪽부터).
        votes: dict[tuple[int, int], float] = {}
        for record in in_window:
            raw = fresh.get(record["id"])
            if raw is None or record["speakerId"] is None:
                continue
            key = (raw, record["speakerId"])
            votes[key] = votes.get(key, 0.0) + (record["end"] - record["start"])
        mapping: dict[int, int] = {}
        taken: set[int] = set()
        for (raw, known), _weight in sorted(votes.items(), key=lambda kv: -kv[1]):
            if raw not in mapping and known not in taken:
                mapping[raw] = known
                taken.add(known)
        for raw in sorted({v for v in fresh.values() if v is not None}):
            if raw not in mapping:
                while self.speaker_next in taken:
                    self.speaker_next += 1
                mapping[raw] = self.speaker_next
                taken.add(self.speaker_next)
                self.speaker_next += 1

        changed: list[dict] = []
        for record in in_window:
            raw = fresh.get(record["id"])
            if raw is None:
                if record["speakerId"] is None:
                    record["speakerId"] = 0
                continue
            speaker = mapping[raw]
            if record["speakerId"] != speaker:
                record["speakerId"] = speaker
                changed.append({"id": record["id"], "speakerId": speaker})
        return changed

    async def enroll_request(self, cfg: dict):
        """회의 전 마이크 테스트: 고른 화자 번호의 목소리 특징을 뽑아 돌려준다.

        그 번호로 확정된 발언들의 특징을 평균 내므로, 여러 번 말할수록 안정된다.
        브라우저는 받은 값을 회의 시작 때 config.enrolled 로 다시 보내 준다.
        """
        speaker_id = cfg.get("speakerId")
        name = str(cfg.get("name") or "").strip()
        reply = {"type": "enrolled", "speakerId": speaker_id, "name": name, "embedding": None, "samples": 0, "seconds": 0.0}
        if self.loaded.embedder is None:
            reply["message"] = "성문 모델이 없어 목소리를 등록할 수 없습니다."
            await self.send(reply)
            return
        vectors = []
        used = 0.0
        for record in self.finals:
            if speaker_id is not None and record.get("speakerId") != speaker_id:
                continue
            audio = self.audio[int(record["start"] * SAMPLE_RATE) : int(record["end"] * SAMPLE_RATE)]
            if audio.size < enroll_lib.MIN_AUDIO_SEC * SAMPLE_RATE:
                continue
            async with GPU_LOCK:
                vector = await asyncio.to_thread(model_lib.embed, self.loaded.embedder, audio, SAMPLE_RATE)
            if vector is not None:
                vectors.append(vector)
                used += record["end"] - record["start"]
        averaged = enroll_lib.average(vectors)
        if averaged is None:
            reply["message"] = f"{enroll_lib.MIN_AUDIO_SEC} 초 이상 말한 구간이 없어 등록하지 못했습니다. 조금 더 길게 말해 주세요."
            await self.send(reply)
            return
        reply["embedding"] = [round(float(x), 6) for x in averaged]
        reply["samples"] = len(vectors)
        reply["seconds"] = round(used, 1)
        await self.send(reply)

    async def finish(self):
        """끝 신호: 열린 구간을 확정하고 측정값을 보낸다."""
        if self.open is not None:
            await self.finalize(self.open.start_sample, self.fed)
            self.open = None
        self.closed = True
        await self.send(
            {
                "type": "metrics",
                "audioSec": round(self.fed / SAMPLE_RATE, 1),
                "finals": len(self.finals),
                "decodeMsMedian": int(np.median(self.decode_ms)) if self.decode_ms else None,
                "latencyMsMedian": int(np.median(self.lag_ms)) if self.lag_ms else None,
                "gpu": model_lib.gpu_memory(),
            }
        )
        await self.send({"type": "ready_to_stop"})


# ───────── WebSocket ─────────


async def handler(ws):
    path = getattr(getattr(ws, "request", None), "path", "/asr") or "/asr"
    if not path.startswith("/asr"):
        await ws.close(code=1008, reason="unknown path")
        return
    loaded: model_lib.Loaded | None = STATE["loaded"]
    if loaded is None:
        await ws.send(json.dumps({"type": "error", "message": STATE["error"] or "모델을 아직 불러오지 못했습니다."}, ensure_ascii=False))
        await ws.close(code=1011, reason="model not ready")
        return

    async def send(payload: dict):
        try:
            await ws.send(json.dumps(payload, ensure_ascii=False))
        except Exception:
            pass

    session = Session(send, loaded, STATE["args"].language)
    await send({"type": "ready", **status_payload()})
    try:
        async for message in ws:
            if isinstance(message, (bytes, bytearray)):
                if len(message) == 0:
                    await session.finish()
                    continue
                await session.feed(bytes(message))
            else:
                try:
                    cfg = json.loads(message)
                except Exception:
                    continue
                if cfg.get("type") == "config":
                    session.configure(cfg)
                elif cfg.get("type") == "enroll_request":
                    await session.enroll_request(cfg)
                elif cfg.get("type") == "end":
                    await session.finish()
                elif cfg.get("type") == "ping":
                    await send({"type": "pong"})
    except Exception as e:
        log.info("연결 종료: %s", e)
    finally:
        session.closed = True


def http_handler(connection, request):
    """WebSocket 이 아닌 요청: /health 로 상태를 알려 준다. None 을 돌려주면 WebSocket 으로 넘어간다."""
    from websockets.datastructures import Headers
    from websockets.http11 import Response

    if request.path.startswith("/asr"):
        return None
    if request.path.startswith(("/health", "/models")):
        body = json.dumps(status_payload(), ensure_ascii=False).encode()
        return Response(200, "OK", Headers({"Content-Type": "application/json; charset=utf-8", "Content-Length": str(len(body))}), body)
    return Response(404, "Not Found", Headers({"Content-Length": "0"}), b"")


def parse_args(argv=None):
    p = argparse.ArgumentParser(description="도담이 로컬 음성 처리 서버")
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=int(os.environ.get("DODAMI_STT_PORT", 8766)))
    p.add_argument("--model", default=os.environ.get("DODAMI_STT_MODEL", "large-v3-turbo"))
    p.add_argument("--device", default=os.environ.get("DODAMI_STT_DEVICE", "auto"), choices=["auto", "cuda", "cpu"])
    p.add_argument("--compute-type", default=os.environ.get("DODAMI_STT_COMPUTE", "auto"))
    p.add_argument("--cpu-threads", type=int, default=0)
    p.add_argument("--language", default=os.environ.get("DODAMI_STT_LANGUAGE", "ko"))
    p.add_argument("--diarization", default=os.environ.get("DODAMI_STT_DIARIZATION", "auto"), help="auto|nemotron|sortformer|pyannote|off")
    p.add_argument("--embedder", default=os.environ.get("DODAMI_STT_EMBEDDER", "auto"), help="화자 사전 등록용 성문 모델. auto|titanet|ecapa|off")
    return p.parse_args(argv)


async def main_async(args):
    from websockets.asyncio.server import serve

    STATE["args"] = args
    STATE["loading"] = True
    try:
        from silero_vad import load_silero_vad

        STATE["vad_model"] = load_silero_vad()
        STATE["loaded"] = await asyncio.to_thread(load_models, args)
        STATE["error"] = ""
    except Exception as e:
        STATE["error"] = str(e)
        log.error("모델 준비 실패: %s", e)
    finally:
        STATE["loading"] = False

    async with serve(handler, args.host, args.port, process_request=http_handler, max_size=4 * 1024 * 1024, ping_interval=20):
        loaded = STATE["loaded"]
        if loaded:
            print(f"STT_READY port={args.port} model={args.model} device={loaded.device} compute={loaded.compute_type} diarization={loaded.diar_name}", flush=True)
            for warning in loaded.warnings:
                print("경고:", warning, flush=True)
        else:
            print(f"STT_ERROR {STATE['error']}", flush=True)
        await asyncio.Future()


def main(argv=None):
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    args = parse_args(argv)
    try:
        asyncio.run(main_async(args))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
