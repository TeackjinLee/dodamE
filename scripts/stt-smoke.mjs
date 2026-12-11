// 로컬 음성 처리 서버(stt/server.py)에 음성을 흘려보내 임시·확정·수정 자막이 오는지 확인한다.
//
//   npm run test:stt -- --sample                    Windows 한국어 TTS 로 만든 문장으로 확인
//   npm run test:stt -- 녹음.wav --expect 상품 목록   실제 녹음으로 확인
//
// 측정값(지연·VRAM)은 서버가 보내 준 것만 그대로 출력한다. 정확도(CER/DER)는 stt/bench.py 로 잰다.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';

const sample = '도담아, 오늘은 릴리스 일정을 정합니다. 상품 목록은 다음 주 금요일에 공개합니다. 리액트와 타입스크립트를 사용합니다.';
const sampleTerms = ['도담아|도담이', '상품 목록', '금요일', '리액트|React', '타입스크립트|TypeScript'];
const hotwords = ['도담이', '릴리스', '상품 목록', 'React', 'TypeScript', 'Express', 'WebSocket'];

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    sample: { type: 'boolean' },
    url: { type: 'string', default: `ws://127.0.0.1:${process.env.DODAMI_STT_PORT ?? 8766}/asr` },
    // 도담이 Express 서버를 거쳐(브라우저와 같은 길로) 확인한다.
    bridge: { type: 'boolean' },
    expect: { type: 'string', multiple: true },
  },
});

function synthesizeKorean(path) {
  const script = `
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Speech
    $voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
    try {
      $korean = $voice.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -eq 'ko-KR' } | Select-Object -First 1
      if (-not $korean) { throw '한국어 Windows 음성이 설치되어 있지 않습니다. 녹음 파일을 넘겨 주세요.' }
      $voice.SelectVoice($korean.VoiceInfo.Name)
      $voice.SetOutputToWaveFile($env:DODAMI_STT_TEST_WAV)
      $voice.Speak($env:DODAMI_STT_TEST_TEXT)
    } finally { $voice.Dispose() }
  `;
  const command = Buffer.from(script, 'utf16le').toString('base64');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', command], {
    env: { ...process.env, DODAMI_STT_TEST_WAV: path, DODAMI_STT_TEST_TEXT: sample },
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('한국어 테스트 음성 생성에 실패했습니다.\n' + (result.stderr ?? '').trim());
}

function toPcm(audioPath) {
  const result = spawnSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-i', audioPath, '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1'], {
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.error) throw new Error('ffmpeg 를 찾지 못했습니다. ffmpeg 를 설치하거나 16kHz 모노 wav 를 넘겨 주세요.');
  if (result.status !== 0 || !result.stdout.length) throw new Error('음성 파일을 16kHz PCM 으로 바꾸지 못했습니다.\n' + result.stderr.toString().trim());
  return result.stdout;
}

function median(values) {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return Math.round(sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2);
}

async function run(pcm, url) {
  const socket = new WebSocket(url);
  socket.binaryType = 'arraybuffer';
  const finals = new Map();
  const revisions = [];
  let partials = 0;
  let failure;
  let opened = false;
  let done = false;
  let metrics;
  let startedAt;
  let firstFinalMs;
  const lags = [];

  socket.addEventListener('open', () => { opened = true; });
  socket.addEventListener('error', () => { failure ??= '서버에 연결하지 못했습니다. stt/server.py 가 켜져 있는지 확인하세요.'; });
  socket.addEventListener('close', ({ code, reason }) => {
    if (!done && code !== 1000 && code !== 1005) failure ??= `연결이 닫혔습니다 (${code}${reason ? ': ' + reason : ''}).`;
    done = true;
  });
  socket.addEventListener('message', ({ data }) => {
    if (typeof data !== 'string') return;
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (m.type === 'ready') console.log(`서버 준비: ${m.model} · ${m.device} · ${m.computeType} · 화자 구분 ${m.diarizationLabel ?? m.diarization}`);
    else if (m.type === 'partial') { partials++; if (partials <= 3) console.log(`  (임시) ${m.text}`); }
    else if (m.type === 'final') {
      finals.set(m.id, m);
      firstFinalMs ??= performance.now() - startedAt;
      // 실제 말하는 속도로 보내므로, 보낸 시간에서 그 구간의 끝 지점을 뚐면 자막 지연이 나온다.
      const lag = (performance.now() - startedAt) - m.endMs;
      if (Number.isFinite(lag) && lag > 0) lags.push(lag);
    }
    else if (m.type === 'revision') { revisions.push(m); const f = finals.get(m.id); if (f && m.speakerId !== undefined) f.speakerId = m.speakerId; if (f && m.text) f.text = m.text; }
    else if (m.type === 'metrics') metrics = m;
    else if (m.type === 'error') console.log('  서버 경고:', m.message);
    else if (m.type === 'ready_to_stop') done = true;
  });

  try {
    const deadline = performance.now() + 8000;
    while (!opened && !failure && !done && performance.now() < deadline) await sleep(25);
    if (!opened || failure) throw new Error(failure ?? '연결 시간이 초과됐습니다.');
    // hotwords: 파이썬 서버에 바로 붙을 때. terms: Express 다리를 거칠 때(다리가 회의 정보와 합쳐 넣는다).
    socket.send(JSON.stringify({ type: 'config', language: 'ko', hotwords, terms: hotwords, meetingId: 'smoke-test' }));
    startedAt = performance.now();
    // 브라우저와 같은 크기(250ms = 4,000 샘플)로, 실제 말하는 속도로 보낸다.
    const frameBytes = 8000;
    const audio = Buffer.concat([pcm, Buffer.alloc(frameBytes * 6)]);
    for (let offset = 0; offset < audio.length; offset += frameBytes) {
      if (failure) throw new Error(failure);
      if (socket.readyState !== WebSocket.OPEN) throw new Error('음성을 보내는 중 연결이 끊겼습니다.');
      socket.send(audio.subarray(offset, offset + frameBytes));
      await sleep(250);
      // 1분마다 지금까지의 지연을 적어 둔다. 29분 같은 긴 녹음을 도중에 멈춰도 값이 남는다.
      if (offset > 0 && (offset / frameBytes) % 240 === 0) {
        console.log(`  · ${Math.round(offset / frameBytes / 4)}초 지점: 확정 ${finals.size}건 · 지연 중간값 ${median(lags) ?? '-'}ms · 최고 ${lags.length ? Math.round(Math.max(...lags)) : '-'}ms`);
      }
    }
    socket.send(new ArrayBuffer(0));
    const flush = performance.now() + 40000;
    while (!done && !failure && performance.now() < flush) await sleep(100);
    if (failure) throw new Error(failure);
    if (!done) throw new Error('서버가 끝 신호에 응답하지 않았습니다.');
    return { finals: [...finals.values()].sort((a, b) => a.startMs - b.startMs), revisions, partials, metrics, firstFinalMs, lags };
  } finally {
    socket.close();
  }
}

let dir;
try {
  if (values.sample ? positionals.length !== 0 : positionals.length !== 1) {
    throw new Error('사용법: npm run test:stt -- --sample  또는  npm run test:stt -- 녹음.wav [--expect 키워드]');
  }
  let [file] = positionals;
  if (values.sample) {
    if (process.platform !== 'win32') throw new Error('--sample 은 Windows 에서만 됩니다. 녹음 파일을 넘겨 주세요.');
    dir = mkdtempSync(join(tmpdir(), 'dodami-stt-'));
    file = join(dir, 'sample.wav');
    synthesizeKorean(file);
    console.log('테스트 문장:', sample);
  }
  const pcm = toPcm(file);
  const url = values.bridge ? `ws://127.0.0.1:${process.env.DODAMI_SERVER_PORT ?? 8787}/api/stt/stream` : values.url;
  console.log(`음성 ${(pcm.length / 32000).toFixed(1)}초 → ${url}`);
  const { finals, revisions, partials, metrics, firstFinalMs, lags } = await run(pcm, url);
  if (!finals.length) throw new Error('확정 자막을 받지 못했습니다.');
  for (const f of finals) console.log(`[화자 ${f.speakerId ?? '?'}] (${(f.startMs / 1000).toFixed(1)}~${(f.endMs / 1000).toFixed(1)}초) ${f.text}`);
  console.log(`임시 자막 ${partials}건 · 확정 ${finals.length}건 · 수정(화자 재배정) ${revisions.length}건`);
  if (firstFinalMs !== undefined) console.log(`첫 확정 자막: 음성 전송 시작 후 ${(firstFinalMs / 1000).toFixed(1)}초`);
  if (lags.length) console.log(`자막 지연(클라이언트가 진 것, ${lags.length}건): 중간값 ${median(lags)}ms · 최고 ${Math.round(Math.max(...lags))}ms`);
  if (metrics) {
    console.log(`확정 자막 지연(중간값): ${metrics.latencyMsMedian ?? '-'}ms · 추론 시간(중간값): ${metrics.decodeMsMedian ?? '-'}ms`);
    if (metrics.gpu) console.log(`GPU 메모리: ${metrics.gpu.usedMiB} / ${metrics.gpu.totalMiB} MiB 사용 중 (이 PC 전체 기준)`);
    else console.log('GPU 메모리: 측정할 수 없습니다 (GPU 없음).');
  }
  const transcript = finals.map((f) => f.text).join(' ');
  const normalize = (t) => t.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const haystack = normalize(transcript);
  const terms = values.expect ?? (values.sample ? sampleTerms : []);
  let missed = 0;
  for (const term of terms) {
    const ok = term.split('|').map(normalize).some((alias) => alias && haystack.includes(alias));
    console.log(`${ok ? '인식' : '누락'} · ${term}`);
    if (!ok) missed++;
  }
  if (missed) process.exitCode = 1;
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  if (dir) { rmSync(join(dir, 'sample.wav'), { force: true }); rmSync(dir, { recursive: true, force: true }); }
}
