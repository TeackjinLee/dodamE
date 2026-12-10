// 문맥 보정 안전장치 테스트. Claude 없이, 녹음 없이 돈다.
//   npm run test:refine
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guardCorrection, refineMock } from './refine';
import { buildHotwords } from './stt';

const names = ['지은', '민수'];

test('잘못 들은 낱말 보정은 받아들인다', () => {
  const r = guardCorrection('리엑트와 타입스크립트를 씁니다', 'React와 TypeScript를 씁니다', names);
  assert.equal(r.text, 'React와 TypeScript를 씁니다');
  assert.equal(r.reason, undefined);
});

test('숫자를 바꾸면 원문을 쓴다', () => {
  const r = guardCorrection('가격은 3만 원입니다', '가격은 4만 원입니다', names);
  assert.equal(r.text, '가격은 3만 원입니다');
  assert.match(r.reason ?? '', /숫자/);
});

test('숫자를 한글로 풀어써도 막는다', () => {
  const r = guardCorrection('2시에 시작합니다', '두 시에 시작합니다', names);
  assert.equal(r.text, '2시에 시작합니다');
  assert.match(r.reason ?? '', /숫자/);
});

test('숫자가 그대로면 통과한다', () => {
  const r = guardCorrection('3일까지 끝냅니다', '3일까지 끝냅니다.', names);
  assert.equal(r.text, '3일까지 끝냅니다.');
});

test('부정을 긍정으로 뒤집으면 원문을 쓴다', () => {
  const r = guardCorrection('이번 주에는 안 됩니다', '이번 주에는 됩니다', names);
  assert.equal(r.text, '이번 주에는 안 됩니다');
  assert.match(r.reason ?? '', /부정/);
});

test('"없다"를 지우면 원문을 쓴다', () => {
  const r = guardCorrection('예산이 없습니다', '예산이 있습니다', names);
  assert.equal(r.text, '예산이 없습니다');
  assert.match(r.reason ?? '', /부정/);
});

test('붙여 쓴 부정도 막는다', () => {
  assert.equal(guardCorrection('그건 안됩니다', '그건 됩니다', names).text, '그건 안됩니다');
  assert.equal(guardCorrection('아직 못했습니다', '아직 했습니다', names).text, '아직 못했습니다');
});

test('부정이 아닌 글자는 부정으로 세지 않는다', () => {
  // "미안"·"반납"·"안녕" 의 안/못 은 부정이 아니다. 띄어쓰기만 고친 보정은 통과해야 한다.
  const r = guardCorrection('미안하지만 반납은안됩니다', '미안하지만 반납은 안 됩니다', names);
  assert.equal(r.text, '미안하지만 반납은 안 됩니다', r.reason);
});

test('한글로 쓴 수량을 바꾸면 막는다', () => {
  assert.equal(guardCorrection('세 개만 넣습니다', '네 개만 넣습니다', names).text, '세 개만 넣습니다');
  assert.equal(guardCorrection('두 명이 맡습니다', '세 명이 맡습니다', names).text, '두 명이 맡습니다');
});

test('수량이 그대로면 띄어쓰기는 고칠 수 있다', () => {
  const r = guardCorrection('세개만 넣습니다', '세 개만 넣습니다', names);
  assert.equal(r.text, '세 개만 넣습니다', r.reason);
});

test('없던 사람 이름을 넣으면 원문을 쓴다', () => {
  const r = guardCorrection('담당자를 정해야 합니다', '민수가 담당자를 정해야 합니다', names);
  assert.equal(r.text, '담당자를 정해야 합니다');
  assert.match(r.reason ?? '', /이름/);
});

test('사람 이름을 지우면 원문을 쓴다', () => {
  const r = guardCorrection('지은이 맡기로 했습니다', '담당자가 맡기로 했습니다', names);
  assert.equal(r.text, '지은이 맡기로 했습니다');
  assert.match(r.reason ?? '', /이름/);
});

test('요약하거나 너무 늘리면 원문을 쓴다', () => {
  const raw = '상품 목록 화면은 다음 주 금요일에 공개하기로 했습니다';
  assert.equal(guardCorrection(raw, '공개', names).text, raw);
  assert.equal(guardCorrection(raw, raw + raw, names).text, raw);
});

test('빈 보정본은 원문을 쓴다', () => {
  const r = guardCorrection('가격을 정합시다', '   ', names);
  assert.equal(r.text, '가격을 정합시다');
  assert.match(r.reason ?? '', /비어/);
});

test('모의 모드는 아무것도 고치지 않는다', () => {
  const result = refineMock({
    meetingId: 'm',
    meeting: { goal: 'g', agenda: [], participants: names },
    segments: [
      { sttId: 1, raw: '리엑트를 씁니다' },
      { sttId: 2, raw: '3만 원입니다' },
    ],
  });
  assert.deepEqual(
    result.segments.map((s) => s.text),
    ['리엑트를 씁니다', '3만 원입니다'],
  );
  assert.equal(
    result.segments.every((s) => !s.changed),
    true,
  );
});

test('전문 용어 힌트는 회의 정보에서 뽑는다', () => {
  const terms = buildHotwords({
    goal: '애견 쇼핑몰 1차 오픈 범위 확정',
    agenda: ['상품목록 화면 정리', 'React Router 적용'],
    participants: ['지은', '민수'],
    terms: ['도담이'],
  });
  assert.ok(terms.includes('도담이'));
  assert.ok(terms.includes('지은'));
  assert.ok(terms.includes('React'));
  assert.ok(terms.includes('상품목록'));
  // 한 글자·두 글자 조사 같은 토막은 넣지 않는다.
  assert.ok(!terms.includes('1차'));
  assert.equal(new Set(terms).size, terms.length);
});
