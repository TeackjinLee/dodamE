// UI 목업 생성기 자리.
// 새 생성기(예: GitHub 에서 받은 UI 생성 소스)를 붙이려면
//   1) MockupGenerator 를 구현한 파일을 이 폴더에 만들고
//   2) 아래 createMockupGenerator 에서 이름으로 골라 돌려주면 된다.
// 화면과 서버의 나머지 부분은 이 인터페이스만 쓰므로 고칠 필요가 없다.

import type { CliProvider, MockupRequest } from '../../shared/types';
import { AstryxMockupGenerator } from './astryxGenerator';
import { ClaudeMockupGenerator } from './claudeGenerator';
import { FormMockupGenerator } from './formGenerator';
import { TemplateMockupGenerator } from './templateGenerator';

export interface MockupGenerator {
  readonly name: string;
  /** 완성된 HTML 문서를 돌려준다. onProgress 로 지금까지 만든 글자 수를 알린다. */
  generate(req: MockupRequest, onProgress: (chars: number) => void): Promise<string>;
  dispose(): void;
}

export type MockupGeneratorKind = 'forms' | 'astryx' | 'claude' | 'template';

/** projectBrief: 참고 프로젝트 맥락. 있으면 첫 목업 요청에 붙여, 그 프로젝트의 화면 구조·용어에 맞춘다. */
export function createMockupGenerator(kind: MockupGeneratorKind, opts: { model: string; projectBrief?: string; provider?: CliProvider }): MockupGenerator {
  const provider = opts.provider ?? 'claude';
  // forms: 미리 만든 Astryx 양식 컴포넌트를 골라 데이터만 채운다 (shared/astryx-templates.js)
  if (kind === 'forms') return new FormMockupGenerator(opts.model, opts.projectBrief, provider);
  // astryx: 메타의 Astryx 디자인 시스템 컴포넌트로 화면 코드를 자유롭게 짠다
  if (kind === 'astryx') return new AstryxMockupGenerator(opts.model, opts.projectBrief, provider);
  // claude: Tailwind 로 자유롭게 그린다
  if (kind === 'claude') return new ClaudeMockupGenerator(opts.model, opts.projectBrief, provider);
  return new TemplateMockupGenerator();
}
