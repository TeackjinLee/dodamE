import { mockupBlockGuide, parseMockupBlockSpec, renderMockupBlocks } from '../../shared/mockupBlocks';
import type { MockupRequest } from '../../shared/types';
import { AiError, ClaudeSession, extractJsonObject } from '../claudeSession';
import { mockupMessage, mockupProjectPrefix } from '../prompts';
import type { MockupGenerator } from './index';

const systemPrompt = `회의 요청에 맞는 한국어 제품 화면의 데이터를 JSON 객체 하나로 작성한다.
형식은 {"title":"화면 제목","context":"짧은 상위 영역 이름 (선택)","description":"필요한 설명 한 줄 (선택)","blocks":[{"kind":"등록된 종류","title":"영역 제목","items":[{"label":"항목","value":"값 (선택)","detail":"보충 (선택)"}]}]} 이다.

등록된 블록:
${mockupBlockGuide}

요청된 화면의 주된 작업에 맞는 블록을 선택한다. 필요한 만큼만 쓰고, 가장 중요한 블록을 먼저 놓는다.
같은 사실을 여러 블록에 반복하지 않는다. 내용과 관계없는 지표·홍보 문구·장식용 문구를 넣지 않는다.
회의에서 합의된 이름, 숫자, 기한을 그대로 쓰며 미정인 값은 미정으로 표시한다. 사용자 요청에 예시가 필요한 경우에만 예시로 표시한다.
이전 화면이 주어진 수정 요청은 해당 항목을 수정하고 나머지 구조와 값을 유지한다. HTML, CSS, 이미지, 스크립트는 작성하지 않는다.`;

export class BlockMockupGenerator implements MockupGenerator {
  readonly name = 'blocks';
  private session: ClaudeSession;
  private sentProject = false;

  constructor(model: string, private projectBrief?: string) {
    this.session = new ClaudeSession({ label: 'mockup-blocks', model, systemPrompt, turnTimeoutMs: 300_000 });
  }

  async generate(req: MockupRequest, onProgress: (chars: number) => void) {
    const previous = req.revise ? parseMockupBlockSpec(req.previousBlocks) : undefined;
    const context = previous ? `[수정할 화면의 데이터]\n${JSON.stringify(previous)}\n\n` : '';
    const project = this.sentProject ? '' : mockupProjectPrefix(this.projectBrief);
    let chars = 0;
    const response = await this.session.ask(project + context + mockupMessage(req), (delta) => {
      chars += delta.length;
      onProgress(chars);
    });
    const spec = parseMockupBlockSpec(extractJsonObject<unknown>(response));
    if (!spec) throw new AiError('목업에 표시할 컴포넌트 데이터를 받지 못했습니다.', 'other');
    this.sentProject = true;
    return renderMockupBlocks(spec);
  }

  dispose() {
    this.session.close();
  }
}
