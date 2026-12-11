// Astryx 양식 목업(기본값): 미리 만들어 둔 Astryx 양식 컴포넌트(shared/astryx-templates.js)를
// Claude 가 고르고 데이터만 채운다. Claude 는 코드를 쓰지 않으므로 결과가 일정하고, 고칠 때도 내용만 바뀐다.
// 양식으로 표현할 수 없는 화면이면 Claude 가 {"freeform":true} 로 답하고, Astryx 자유형 생성기에 넘긴다.

import { readFileSync } from 'node:fs';
import { FORM_GUIDE, renderFormMockup, validateFormSpec, type FormSpec } from '../../shared/formMockup';
import type { CliProvider, MockupRequest } from '../../shared/types';
import { AiError, createCliSession, extractJsonObject, type CliSession } from '../cliSession';
import { mockupMessage, mockupProjectPrefix } from '../prompts';
import { AstryxMockupGenerator } from './astryxGenerator';
import type { MockupGenerator } from './index';

const TEMPLATES = readFileSync(new URL('../../shared/astryx-templates.js', import.meta.url), 'utf8');

const SYSTEM_PROMPT = `너는 웹 UI 목업 디자이너 "도담이"다. 회의에서 나온 요구를 듣고, 미리 만들어 둔 화면 양식(메타 Astryx 디자인 시스템으로 만든 컴포넌트)을 골라 조합해 목업을 만든다.

## 출력 형식
\`\`\`json 코드블록 하나에 JSON 객체 하나만 출력한다. 설명 문장, HTML, CSS, 자바스크립트는 쓰지 않는다.

${FORM_GUIDE}

## 규칙
- 화면의 주된 작업 하나가 먼저 보이게 영역 순서를 정한다. 필요한 영역만 쓰고, 같은 사실을 여러 영역에 반복하지 않는다.
- 여러 영역을 나란히 놓을 때는 columns, 같은 화면의 다른 보기는 tabs 를 쓴다. 같은 종류의 목록은 카드보다 table 이나 list 가 읽기 쉬우면 그쪽을 고른다.
- 문구는 한국어. 회의에서 합의된 이름·숫자·기한은 그대로 쓰고, 정해지지 않은 값은 "미정"으로 쓴다. 나머지는 실제 서비스처럼 그럴듯한 데이터로 채운다(표·목록은 4~8행).
- 이미지 주소는 회의에서 실제로 받은 것만 쓴다. 없으면 image 를 생략한다(자리 표시가 자동으로 들어간다).
- 수정 요청이 오면 직전 JSON 을 바탕으로 요청된 부분만 고친 전체 JSON 을 다시 출력한다.
- 위 양식을 아무리 조합해도 요청된 화면을 표현할 수 없을 때만(예: 지도, 캔버스 편집기, 채팅창, 게임) {"freeform":true,"reason":"이유"} 만 출력한다.`;

export class FormMockupGenerator implements MockupGenerator {
  readonly name = 'forms';
  private session: CliSession;
  private sentProject = false;
  private freeform?: AstryxMockupGenerator;
  /** 마지막 목업이 자유형이었으면 수정 요청도 자유형으로 보낸다. */
  private lastWasFreeform = false;

  constructor(private model: string, private projectBrief?: string, private provider: CliProvider = 'claude') {
    this.session = createCliSession(this.provider, { label: 'mockup-forms', model, systemPrompt: SYSTEM_PROMPT, turnTimeoutMs: 300_000 });
  }

  async generate(req: MockupRequest, onProgress: (chars: number) => void) {
    if (req.revise && this.lastWasFreeform && !req.previousSpec) return this.toFreeform(req, onProgress);
    let chars = 0;
    const count = (d: string) => {
      chars += d.length;
      onProgress(chars);
    };
    let msg = mockupMessage(req);
    if (req.revise && req.previousSpec) msg += `\n\n[현재 화면 JSON]\n${JSON.stringify(req.previousSpec)}`;
    let spec = extractJsonObject<FormSpec & { freeform?: boolean; reason?: string }>(await this.session.ask(this.withProject(msg), count));
    if (spec.freeform) {
      console.log('[mockup-forms] 양식으로 안 돼 자유형으로 넘김:', spec.reason ?? '');
      return this.toFreeform(req, onProgress);
    }
    let problems = validateFormSpec(spec);
    if (problems.length) {
      console.log('[mockup-forms] 고쳐 달라고 요청:', problems.join(' / '));
      spec = extractJsonObject(await this.session.ask(`[양식 검사 실패]\n${problems.map((p) => '- ' + p).join('\n')}\n\n규칙에 맞게 고친 전체 JSON 을 다시 출력하세요.`, count));
      problems = validateFormSpec(spec);
      if (problems.length) throw new AiError(`양식 목업을 만들지 못했습니다: ${problems.slice(0, 3).join(' / ')}`, 'other');
    }
    this.lastWasFreeform = false;
    if (!spec.title) spec.title = req.topic;
    return renderFormMockup(spec, TEMPLATES);
  }

  private toFreeform(req: MockupRequest, onProgress: (chars: number) => void) {
    this.lastWasFreeform = true;
    this.freeform ??= new AstryxMockupGenerator(this.model, this.projectBrief, this.provider);
    return this.freeform.generate(req, onProgress);
  }

  private withProject(msg: string) {
    if (this.sentProject || !this.projectBrief) return msg;
    this.sentProject = true;
    return mockupProjectPrefix(this.projectBrief) + msg;
  }

  dispose() {
    this.session.close();
    this.freeform?.dispose();
  }
}
