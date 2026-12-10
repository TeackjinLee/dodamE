import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';

const sample = '도담아, 오늘은 릴리스 일정을 정합니다. 상품 목록은 다음 주 금요일에 공개합니다. 리액트와 타입스크립트를 사용합니다.';
const sampleTerms = ['도담아|도담이', '상품 목록', '금요일', '리액트|React', '타입스크립트|TypeScript'];
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    sample: { type: 'boolean' },
    url: { type: 'string', default: 'ws://127.0.0.1:8765/asr?language=ko' },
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
      if (-not $korean) { throw 'No Korean Windows desktop speech voice is installed. Pass a recording as input.' }
      $voice.SelectVoice($korean.VoiceInfo.Name)
      $voice.SetOutputToWaveFile($env:DODAMI_WHISPER_TEST_WAV)
      $voice.Speak($env:DODAMI_WHISPER_TEST_TEXT)
    } finally {
      $voice.Dispose()
    }
  `;
  const command = Buffer.from(script, 'utf16le').toString('base64');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', command], {
    env: { ...process.env, DODAMI_WHISPER_TEST_WAV: path, DODAMI_WHISPER_TEST_TEXT: sample },
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('한국어 테스트 음성 생성에 실패했습니다. 녹음 파일로도 테스트할 수 있습니다.\n' + result.stderr.trim());
}

function toPcm(audioPath) {
  const result = spawnSync('ffmpeg', [
    '-nostdin', '-loglevel', 'error', '-i', audioPath, '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1',
  ], { maxBuffer: 16 * 1024 * 1024, windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0 || !result.stdout.length) {
    throw new Error('음성 파일을 16kHz PCM으로 변환하지 못했습니다.\n' + result.stderr.toString().trim());
  }
  return result.stdout;
}

async function transcribe(pcm, url) {
  const socket = new WebSocket(url);
  let opened = false;
  let finished = false;
  let endSent = false;
  let failure;
  let finalLines = [];
  let lastInterim = '';
  let startedAt;
  let firstTextMs;
  socket.addEventListener('open', () => { opened = true; });
  socket.addEventListener('error', (event) => {
    failure = event.message || 'WebSocket에 연결하지 못했습니다. WhisperLiveKit이 준비 상태인지 확인하세요.';
  });
  socket.addEventListener('close', ({ code, reason }) => {
    if (!finished && (!endSent || (code !== 1000 && code !== 1005))) {
      failure ??= `서버가 연결을 닫았습니다 (${code}${reason ? ': ' + reason : ''}).`;
    }
    finished = true;
  });
  socket.addEventListener('message', ({ data }) => {
    if (typeof data !== 'string') return;
    let message;
    try { message = JSON.parse(data); } catch { return; }
    if (message.error || message.status === 'error') failure = message.error || '서버에서 인식 오류가 발생했습니다.';
    if (Array.isArray(message.lines)) {
      finalLines = message.lines.filter(({ text, speaker }) => typeof text === 'string' && text.trim() && speaker !== -2);
    }
    lastInterim = [message.buffer_diarization, message.buffer_transcription].filter(Boolean).join(' ').trim() || lastInterim;
    if ((finalLines.length || lastInterim) && startedAt !== undefined) firstTextMs ??= performance.now() - startedAt;
    if (message.type === 'ready_to_stop') finished = true;
  });

  try {
    const connectDeadline = performance.now() + 6000;
    while (!opened && !failure && !finished && performance.now() < connectDeadline) await sleep(25);
    if (!opened || failure) throw new Error(failure || 'WebSocket 연결 시간이 초과됐습니다.');
    startedAt = performance.now();
    // Match WhisperSource's 4,000 PCM samples (250ms) per WebSocket message.
    const frameBytes = 8000;
    const audio = Buffer.concat([pcm, Buffer.alloc(frameBytes * 8)]);
    for (let offset = 0; offset < audio.length; offset += frameBytes) {
      if (failure || finished || socket.readyState !== WebSocket.OPEN) {
        throw new Error(failure || '음성을 보내는 중 연결이 종료됐습니다.');
      }
      socket.send(audio.subarray(offset, offset + frameBytes));
      await sleep(250);
    }
    endSent = true;
    socket.send(new ArrayBuffer(0));
    const flushDeadline = performance.now() + 20000;
    while (!finished && !failure && performance.now() < flushDeadline) await sleep(100);
    if (failure) throw new Error(failure);
    if (!finished) throw new Error('서버가 종료 신호에 응답하지 않았습니다.');
    if (!finalLines.length) throw new Error(`확정 자막을 받지 못했습니다.${lastInterim ? ' 마지막 중간 결과: ' + lastInterim : ''}`);
    return { finalLines, firstTextMs };
  } finally {
    socket.close();
  }
}

let temporaryDir;
try {
  if (values.sample ? positionals.length !== 0 : positionals.length !== 1) {
    throw new Error('사용법: npm run test:whisper -- --sample 또는 npm run test:whisper -- 녹음.wav [--expect 키워드]');
  }
  let [file] = positionals;
  if (values.sample) {
    if (process.platform !== 'win32') throw new Error('자동 음성 합성은 Windows에서 지원합니다. 녹음 파일을 넘겨 주세요.');
    temporaryDir = mkdtempSync(join(tmpdir(), 'dodami-whisper-'));
    file = join(temporaryDir, 'sample.wav');
    synthesizeKorean(file);
    console.log('테스트 문장:', sample);
  }
  const pcm = toPcm(file);
  console.log(`음성 ${(pcm.length / 32000).toFixed(1)}초 → ${values.url}`);
  const { finalLines, firstTextMs } = await transcribe(pcm, values.url);
  for (const { speaker, text } of finalLines) console.log(`[화자 ${speaker ?? '?'}] ${text}`);
  if (firstTextMs !== undefined) console.log(`첫 자막: 음성 전송 시작 후 ${(firstTextMs / 1000).toFixed(1)}초`);
  const transcript = finalLines.map(({ text }) => text).join(' ');
  const normalize = (text) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const haystack = normalize(transcript);
  const terms = values.expect ?? (values.sample ? sampleTerms : []);
  let missed = 0;
  for (const term of terms) {
    const matched = term.split('|').map(normalize).some((alias) => alias && haystack.includes(alias));
    console.log(`${matched ? '인식' : '누락'} · ${term}`);
    if (!matched) missed++;
  }
  if (missed) process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (temporaryDir) {
    rmSync(join(temporaryDir, 'sample.wav'), { force: true });
    rmSync(temporaryDir, { recursive: true, force: true });
  }
}
