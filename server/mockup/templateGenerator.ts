// 모의 AI 모드용: 회의 발언을 끼워 넣은 고정 틀 목업. 외부 호출 없이 바로 만든다.
import type { MockupRequest } from '../../shared/types';
import type { MockupGenerator } from './index';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class TemplateMockupGenerator implements MockupGenerator {
  readonly name = 'template';
  private revision = 0;

  async generate(req: MockupRequest, onProgress: (chars: number) => void) {
    this.revision = req.revise ? this.revision + 1 : 1;
    for (let i = 1; i <= 5; i++) {
      await new Promise((r) => setTimeout(r, 250));
      onProgress(i * 600);
    }
    const notes = req.recent.slice(-4).map((s) => `<li class="py-2 border-b border-slate-100">${esc(s.text)}</li>`).join('');
    const big = /크게|키워/.test(req.instruction ?? '');
    return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><script src="https://cdn.tailwindcss.com"></script>
<style>body{font-family:system-ui,'Malgun Gothic',sans-serif}</style></head>
<body class="bg-slate-50 text-slate-800">
<header class="flex items-center justify-between px-8 h-16 bg-white border-b">
  <div class="font-bold text-lg">🌿 서비스 이름</div>
  <nav class="flex gap-6 text-sm text-slate-500"><a>홈</a><a>대시보드</a><a>설정</a></nav>
</header>
<main class="max-w-5xl mx-auto p-8 grid md:grid-cols-3 gap-6">
  <section class="md:col-span-2 bg-white rounded-2xl shadow-sm p-8">
    <p class="text-xs text-emerald-600 font-semibold mb-2">모의 목업 · 수정 ${this.revision - 1}회</p>
    <h1 class="text-2xl font-bold mb-4">${esc(req.topic)}</h1>
    ${req.instruction ? `<p class="mb-4 text-sm bg-amber-50 border border-amber-200 rounded-lg p-3">진행자 지시: ${esc(req.instruction)}</p>` : ''}
    <div class="h-40 rounded-xl bg-gradient-to-br from-emerald-100 to-sky-100 mb-6 flex items-center justify-center text-4xl">🖼️</div>
    <div class="flex gap-3">
      <button class="${big ? 'px-8 py-4 text-lg' : 'px-5 py-2.5'} rounded-lg bg-emerald-600 text-white font-semibold">주요 동작</button>
      <button class="${big ? 'px-8 py-4 text-lg' : 'px-5 py-2.5'} rounded-lg border">보조 동작</button>
    </div>
  </section>
  <aside class="bg-white rounded-2xl shadow-sm p-6">
    <h2 class="font-semibold mb-2">회의에서 나온 요구</h2>
    <ul class="text-sm text-slate-600">${notes || '<li>아직 없음</li>'}</ul>
  </aside>
</main>
</body></html>`;
  }

  dispose() {}
}
