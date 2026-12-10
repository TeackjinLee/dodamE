// stt/draft.py 를 돌려 "정답 초안"을 만든다(또는 고친 초안을 정답 파일로 바꾼다). 인자는 그대로 넘긴다.
//   npm run stt:draft -- --audio meetings/bench/recording.m4a --out meetings/bench/초안.md
//   npm run stt:draft -- --review meetings/bench/초안.md --ref-text 정답.txt --ref-rttm 정답.rttm
process.env.DODAMI_STT_SCRIPT = 'stt/draft.py';
await import('./stt-bench.mjs');
