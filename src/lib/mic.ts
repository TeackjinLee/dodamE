// 마이크 권한 확인·요청과 입력 레벨 측정

export type MicPermission = 'granted' | 'denied' | 'prompt' | 'unknown';

export type MicProblem =
  | 'insecure' // http + localhost 가 아닌 주소라 브라우저가 마이크를 아예 막음
  | 'unsupported' // 마이크 API 또는 음성 인식이 없는 브라우저
  | 'denied' // 사용자가(또는 정책이) 권한을 거부
  | 'no-device' // 연결된 마이크 없음
  | 'busy' // 다른 앱이 마이크를 독점 중이거나 OS 가 막음
  | 'other';

export interface MicCheck {
  ok: boolean;
  problem?: MicProblem;
  detail?: string;
  deviceLabel?: string;
}

export const MIC_HELP: Record<MicProblem, { title: string; steps: string[] }> = {
  insecure: {
    title: '보안 연결이 아니라 마이크를 쓸 수 없습니다',
    steps: [
      '브라우저는 https 또는 localhost 주소에서만 마이크를 허용합니다.',
      '이 PC에서 http://localhost:5173 으로 열어 주세요.',
      '다른 기기(회의실 PC 등)에서 열려면 https 로 띄워야 합니다.',
    ],
  },
  unsupported: {
    title: '이 브라우저는 음성 인식을 지원하지 않습니다',
    steps: ['Chrome 이나 Edge 로 열어 주세요.', '앱 안의 미리보기 창 대신 일반 브라우저 창을 쓰세요.'],
  },
  denied: {
    title: '마이크 권한이 거부되어 있습니다',
    steps: [
      '주소창 왼쪽의 자물쇠(또는 사이트 정보) 아이콘 → 마이크 → "허용"으로 바꿉니다.',
      '또는 chrome://settings/content/microphone (Edge: edge://settings/content/microphone) 에서 이 주소를 허용 목록에 넣습니다.',
      'Windows 설정 → 개인 정보 및 보안 → 마이크 → "앱에서 마이크에 액세스" 와 브라우저가 켜져 있는지 확인합니다.',
      '바꾼 뒤 아래 [다시 확인] 을 누르세요.',
    ],
  },
  'no-device': {
    title: '마이크를 찾지 못했습니다',
    steps: ['마이크나 헤드셋이 연결되어 있는지 확인합니다.', 'Windows 설정 → 시스템 → 소리 → 입력 에서 장치가 보이는지 확인합니다.'],
  },
  busy: {
    title: '마이크를 열 수 없습니다',
    steps: [
      'Zoom, Teams 같은 다른 앱이 마이크를 쓰고 있으면 잠시 끄고 다시 시도합니다.',
      'Windows 설정 → 개인 정보 및 보안 → 마이크 에서 데스크톱 앱 접근이 켜져 있는지 확인합니다.',
    ],
  },
  other: { title: '마이크 확인 중 오류가 났습니다', steps: ['브라우저를 새로 고친 뒤 다시 시도해 주세요.'] },
};

export function speechSupported() {
  return !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

function baseProblem(): MicProblem | undefined {
  if (!window.isSecureContext) return 'insecure';
  if (!navigator.mediaDevices?.getUserMedia || !speechSupported()) return 'unsupported';
}

/** 권한 창을 띄우지 않고 지금 상태만 본다. */
export async function queryMicPermission(): Promise<MicPermission> {
  try {
    const st = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    return st.state as MicPermission;
  } catch {
    return 'unknown';
  }
}

/** 권한이 바뀌면(사이트 설정에서 허용 등) 알려 준다. 해제 함수를 돌려준다. */
export function watchMicPermission(cb: (p: MicPermission) => void): () => void {
  let status: PermissionStatus | undefined;
  let stopped = false;
  const handler = () => status && cb(status.state as MicPermission);
  navigator.permissions
    ?.query({ name: 'microphone' as PermissionName })
    .then((st) => {
      if (stopped) return;
      status = st;
      st.addEventListener('change', handler);
    })
    .catch(() => undefined);
  return () => {
    stopped = true;
    status?.removeEventListener('change', handler);
  };
}

function classify(e: any): MicCheck {
  const name = e?.name ?? '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') return { ok: false, problem: 'denied', detail: name };
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') return { ok: false, problem: 'no-device', detail: name };
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return { ok: false, problem: 'busy', detail: name };
  return { ok: false, problem: 'other', detail: String(e?.message ?? e) };
}

/** 권한을 요청한다(필요하면 브라우저 권한 창이 뜬다). 스트림을 열어 두려면 keep 을 true 로. */
export async function requestMic(keep = false): Promise<MicCheck & { stream?: MediaStream }> {
  const p = baseProblem();
  if (p) return { ok: false, problem: p };
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const deviceLabel = stream.getAudioTracks()[0]?.label;
    if (!keep) stream.getTracks().forEach((t) => t.stop());
    return { ok: true, deviceLabel, stream: keep ? stream : undefined };
  } catch (e) {
    return classify(e);
  }
}

/** 마이크 입력 크기(0~1)를 계속 알려 준다. 해제 함수를 돌려준다. */
export function startLevelMeter(stream: MediaStream, onLevel: (level: number) => void): () => void {
  const ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  src.connect(analyser);
  const data = new Uint8Array(analyser.fftSize);
  let raf = 0;
  const tick = () => {
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (const v of data) sum += ((v - 128) / 128) ** 2;
    onLevel(Math.min(1, Math.sqrt(sum / data.length) * 4));
    raf = requestAnimationFrame(tick);
  };
  tick();
  return () => {
    cancelAnimationFrame(raf);
    src.disconnect();
    void ctx.close();
    stream.getTracks().forEach((t) => t.stop());
  };
}
