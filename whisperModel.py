from faster_whisper import WhisperModel

model = WhisperModel(
    "large-v3-turbo",
    device="cuda",
    compute_type="int8_float16"
)

segments, info = model.transcribe(
    audio,
    language="ko",
    task="transcribe",
    beam_size=5,
    temperature=0,
    vad_filter=True,
    word_timestamps=True,
    condition_on_previous_text=False,
    initial_prompt="한국어 회의입니다.",
    hotwords="도담이 React TypeScript Express Claude WebSocket"
)