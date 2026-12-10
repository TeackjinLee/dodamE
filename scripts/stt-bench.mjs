// stt/ 의 파이썬 도구를 WSL(또는 이 OS)의 파이썬으로 실행해 준다. 인자는 그대로 넘긴다.
//   npm run test:stt-bench -- --audio 회의.wav --ref-text 정답.txt --models large-v3-turbo,komixv2 --report 결과.md
//   npm run stt:draft -- --audio 회의.m4a --out 초안.md
// DODAMI_STT_SCRIPT 로 실행할 파이썬 파일을 고른다(기본 stt/bench.py).
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const runtime = process.env.DODAMI_STT_RUNTIME ?? (process.platform === 'win32' ? 'wsl' : 'native');
const args = process.argv.slice(2);

// WSL 쪽에는 ffmpeg 이 없는 경우가 많다. wav 가 아닌 녹음은 Windows 의 ffmpeg 으로 먼저 16kHz 모노 wav 로 바꾼다.
const audioAt = args.indexOf('--audio');
if (audioAt >= 0 && args[audioAt + 1] && !/\.wav$/i.test(args[audioAt + 1])) {
  const source = args[audioAt + 1];
  const wav = source.replace(/\.[^.\\/]+$/, '') + '-16k.wav';
  if (!existsSync(wav)) {
    console.log(`${source} → ${wav} (16kHz 모노로 변환)`);
    const r = spawnSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-y', '-i', source, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav], {
      stdio: 'inherit',
      windowsHide: true,
    });
    if (r.error || r.status !== 0) {
      console.error('ffmpeg 으로 바꾸지 못했습니다. 16kHz 모노 wav 를 직접 넘겨 주세요.');
      process.exit(1);
    }
  }
  args[audioAt + 1] = wav;
}
const script = process.env.DODAMI_STT_SCRIPT ?? 'stt/bench.py';
const quote = (s) => `'${s.replace(/'/g, `'\\''`)}'`;

if (runtime === 'wsl') {
  const python = process.env.DODAMI_STT_WSL_PYTHON ?? '$HOME/.dodami-wlk/.venv/bin/python';
  const distro = process.env.DODAMI_STT_WSL_DISTRO ?? 'Ubuntu';
  // Windows 경로(C:\...)는 WSL 안의 경로로 바꿔 준다.
  const mapped = args.map((a) => (/^[A-Za-z]:[\\/]/.test(a) ? `$(wslpath ${quote(a)})` : quote(a)));
  const cmd = `cd "$(wslpath ${quote(process.cwd())})" && ${python} ${script} ${mapped.join(' ')}`;
  const r = spawnSync('wsl.exe', ['-d', distro, '-e', 'bash', '-lc', cmd], { stdio: 'inherit', windowsHide: true });
  process.exit(r.status ?? 1);
} else {
  const python = process.env.DODAMI_STT_PYTHON ?? 'python3';
  const r = spawnSync(python, [script, ...args], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
