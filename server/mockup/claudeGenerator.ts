import type { CliProvider, MockupRequest } from '../../shared/types';
import { AiError, createCliSession, type CliSession } from '../cliSession';
import { MOCKUP_SYSTEM_PROMPT, mockupMessage, mockupProjectPrefix } from '../prompts';
import type { MockupGenerator } from './index';

export class ClaudeMockupGenerator implements MockupGenerator {
  readonly name = 'claude';
  private session: CliSession;

  private sentProject = false;

  constructor(model: string, private projectBrief?: string, provider: CliProvider = 'claude') {
    this.session = createCliSession(provider, { label: 'mockup', model, systemPrompt: MOCKUP_SYSTEM_PROMPT, turnTimeoutMs: 300_000 });
  }

  async generate(req: MockupRequest, onProgress: (chars: number) => void) {
    let chars = 0;
    const text = await this.session.ask(this.withProject(mockupMessage(req)), (d) => {
      chars += d.length;
      onProgress(chars);
    });
    const start = text.search(/<!DOCTYPE html|<html/i);
    const end = text.toLowerCase().lastIndexOf('</html>');
    if (start < 0) throw new AiError('목업 응답에서 HTML 을 찾지 못했습니다.', 'other');
    return text.slice(start, end > start ? end + 7 : undefined);
  }

  private withProject(msg: string) {
    if (this.sentProject || !this.projectBrief) return msg;
    this.sentProject = true;
    return mockupProjectPrefix(this.projectBrief) + msg;
  }

  dispose() {
    this.session.close();
  }
}
