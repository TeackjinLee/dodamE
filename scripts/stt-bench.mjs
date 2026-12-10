// stt/bench.py 를 WSL(또는 이 OS)의 파이썬으로 실행해 준다. 인자는 그대로 넘긴다.
//   npm run test:stt-bench -- --audio 회의.wav --ref-text 정답.txt --models large-v3-turbo,komixv2 --report 결과.md
import { spawnSync } from 'node:child_process';

const runtime = process.env.DODAMI_STT_RUNTIME ?? (process.platform === 'win32' ? 'wsl' : 'native');
const args = process.argv.slice(2);
const quote = (s) => `'${s.replace(/'/g, `'\\''`)}'`;

if (runtime === 'wsl') {
  const python = process.env.DODAMI_STT_WSL_PYTHON ?? '$HOME/.dodami-wlk/.venv/bin/python';
  const distro = process.env.DODAMI_STT_WSL_DISTRO ?? 'Ubuntu';
  // Windows 경로(C:\...)는 WSL 안의 경로로 바꿔 준다.
  const mapped = args.map((a) => (/^[A-Za-z]:[\\/]/.test(a) ? `$(wslpath ${quote(a)})` : quote(a)));
  const cmd = `cd "$(wslpath ${quote(process.cwd())})" && ${python} stt/bench.py ${mapped.join(' ')}`;
  const r = spawnSync('wsl.exe', ['-d', distro, '-e', 'bash', '-lc', cmd], { stdio: 'inherit', windowsHide: true });
  process.exit(r.status ?? 1);
} else {
  const python = process.env.DODAMI_STT_PYTHON ?? 'python3';
  const r = spawnSync(python, ['stt/bench.py', ...args], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
