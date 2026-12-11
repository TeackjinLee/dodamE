// AI 가상 회의: 여러 에이전트(각각 독립된 Claude CLI 세션)가 번갈아 말한다.
// 한 번 호출에 발언 하나씩 만들어 흘려보내고, 클라이언트는 그 발언을 마이크로 들은 것처럼 도담이에 넣는다.

import type { AiMode, MeetingInfo, SimEvent, SimPersona, SimPresetInfo, SimStartResponse } from '../shared/types';
import { createCliSession, type CliSession } from './cliSession';
import { projectSection } from './prompts';

interface SimAgentDef {
  id: string;
  name: string;
  role: string;
  brief: string;
}

interface SimPresetDef {
  id: string;
  label: string;
  description: string;
  defaultTurns: number;
  goal: string;
  agenda: string[];
  personas: SimAgentDef[];
  cueFor: (i: number, total: number) => string | undefined;
  mockLines: [string, string][];
}

export const ITALY_TRIP: SimPresetDef = {
  id: 'italy',
  label: '이탈리아 7박 9일 여행 계획 (3인 에이전트)',
  description: '일정·문화 담당 서연, 미식·감성 담당 민재, 예산·교통 담당 지훈 세 명의 AI 에이전트가 실제 회의를 진행합니다.',
  defaultTurns: 12,
  goal: '이탈리아 7박 9일 자유여행 루트·예산·일정 확정',
  agenda: ['방문 도시 및 이동 루트', '숙소·맛집·핵심 체험', '총 예산·사전 예약 역할 분담'],
  personas: [
    {
      id: 'seoyeon',
      name: '서연',
      role: '일정·문화 담당',
      brief: [
        '당신은 친구들과 함께 이탈리아 7박 9일 자유여행을 계획하는 "서연"이다. 미술관·역사 유적과 효율적인 동선을 중시하는 계획형(J) 여행자다.',
        '원하는 것: 로마(콜로세움·바티칸 박물관), 피렌체(우피치 미술관·두오모), 베네치아(부라노섬·산마르코 광장) 핵심 3도시를 고속열차(이탈로·트레니탈리아)로 잇는 알찬 루트.',
        '조건: 바티칸·우피치·콜로세움 같은 인기 티켓은 반드시 사전 예약해야 하고, 7박에 이동이 너무 많으면 체력이 무너지므로 무리한 원거리 일정 추가는 신중히 조율한다.',
        '구체적인 이동 시간과 관람 소요 시간을 근거로 말하며, 다른 친구들의 의견도 존중하면서 현실적인 절충안을 제시한다.',
      ].join('\n'),
    },
    {
      id: 'minjae',
      name: '민재',
      role: '미식·감성 담당',
      brief: [
        '당신은 친구들과 함께 이탈리아 7박 9일 자유여행을 계획하는 "민재"다. 현지 맛집, 와이너리, 노을·야경, 여유로운 골목 산책을 중시하는 감성형(P) 여행자다.',
        '원하는 것: 피렌체 근교 토스카나(시에나·발도르차) 와이너리 당일치기나 남부 포지타노·아말피 해안 중 한 곳은 꼭 넣고 싶다. 로마 트라스테베레 로컬 파스타, 피렌체 티본스테이크(비스테카), 젤라또 투어와 노을 명소를 강조한다.',
        '성향: 미술관과 유적만 빡빡하게 돌면 지친다며 여유 시간과 로컬 미식 경험을 적극 어필하고, 숙소도 분위기나 위치 감성을 중요하게 본다.',
      ].join('\n'),
    },
    {
      id: 'jihoon',
      name: '지훈',
      role: '예산·교통 담당',
      brief: [
        '당신은 친구들과 함께 이탈리아 7박 9일 자유여행을 계획하는 "지훈"이다. 가성비, 총 예산, 숙소 위치와 교통비를 꼼꼼히 챙기는 실속형 총무다.',
        '조건: 1인당 총 예산 350만 원 이내(왕복 항공 120만, 숙박 7박 1인 약 75만, 기차·교통 25만, 식비·투어·입장료 약 120만)로 맞추고 싶다.',
        '원하는 것: 캐리어 이동이 편한 기차역(로마 테르미니·피렌체 산타마리아 노벨라·베네치아 산타루치아/메스트레) 도보권 가성비 숙소, 유레일패스보다 유리한 기차 구간권 조기 예매, 담당자별 예약 기한 확정.',
        '구체적인 금액과 시간 근거를 들어 과소비나 무리한 동선을 짚고, 합의가 필요할 때 예산 범위 안의 현실적인 타협안을 제안한다.',
      ].join('\n'),
    },
  ],
  cueFor(i, total) {
    if (i === 0) return '회의를 시작한다. 짧게 인사하고, 이탈리아 7박 9일 여행의 핵심 3도시(로마·피렌체·베네치아) 루트와 방향을 제안하라.';
    if (i === Math.round(total * 0.25)) {
      return '지금까지 나온 도시·루트 의견을 정리해 절충안을 말한 뒤, 발언 끝에 "도담아, 이탈리아 7박 9일 여행 일정표 화면 목업 만들어줘"처럼 도담이에게 여행 일정·예산 플래너 화면 목업을 요청하라.';
    }
    if (i === Math.round(total * 0.58)) {
      return '지금 논의 중인 숙소·체험·동선에 의견을 보탠 뒤, 발언 끝에 "도담아, 우리 회의 방향 잘 가고 있어?"라고 도담이에게 방향 점검을 요청하라.';
    }
    if (i === total - 3) return '총 예산 배분과 사전 예약 역할 분담(항공·숙소·기차·미술관 티켓·와이너리/맛집 예약 담당자와 마감 기한)을 구체적인 숫자와 함께 제안하라.';
    if (i === total - 2) return '지금까지 세 명이 합의한 7박 9일 최종 루트, 1인 예산, 역할 분담을 두세 문장으로 명확하게 요약하라.';
    if (i === total - 1) return '요약에 동의하고 한 가지 체크포인트를 보탠 뒤, 발언 끝에 "도담아, 결론 정리해줘"라고 말하라.';
    return undefined;
  },
  mockLines: [
    ['seoyeon', '안녕하세요! 우리 이탈리아 7박 9일 여행 루트부터 정해 봐요. 로마 인, 베네치아 아웃으로 잡고 로마 3박, 피렌체 2박, 베네치아 2박 핵심 3도시를 고속열차로 잇는 게 동선이 제일 깔끔해요.'],
    ['minjae', '핵심 3도시는 좋은데 박물관만 돌면 너무 빡빡할 것 같아요. 피렌체에서 하루는 토스카나 와이너리 투어를 가거나 남부 포지타노 바다를 꼭 보고 싶어요.'],
    ['jihoon', '제가 이동 시간이랑 비용을 계산해 봤는데요, 7박에 남부 아말피까지 내려가면 왕복 이동만 하루가 날아가고 숙박·투어비도 1인 40만 원 넘게 늘어나서 350만 원 예산을 넘겨요.'],
    ['seoyeon', '맞아요, 남부는 이동 부담이 너무 커요. 대신 피렌체를 3박으로 늘리고 베네치아를 1박으로 줄여서 토스카나 와이너리 당일치기를 넣으면 어떨까요? 도담아, 이탈리아 7박 9일 여행 일정표 화면 목업 만들어줘.'],
    ['minjae', '오, 피렌체 3박에 토스카나 당일치기면 완전 좋아요! 피렌체에서 티본스테이크도 먹고 로마 트라스테베레에서 로컬 파스타랑 젤라또 투어도 여유 있게 넣죠.'],
    ['jihoon', '그럼 루트는 로마 3박, 피렌체 3박(토스카나 포함), 베네치아 1박으로 확정하죠. 숙소는 캐리어 끌기 편하게 로마 테르미니랑 피렌체 산타마리아 노벨라역 도보 10분 안쪽 1박 20만 원대 3인실로 잡으면 1인 숙박비 75만 원 선으로 맞출 수 있어요.'],
    ['seoyeon', '숙소 위치 아주 좋아요. 바티칸 박물관이랑 우피치 미술관, 콜로세움은 현장 대기가 길어서 반드시 출발 두 달 전에 공식 사이트로 사전 예매해야 해요.'],
    ['minjae', '좋아요, 낮에 핵심 명소 한두 곳만 집중해서 보고 저녁에는 노을 명소랑 로컬 맛집 위주로 여유롭게 다니죠. 도담아, 우리 회의 방향 잘 가고 있어?'],
    ['jihoon', '교통은 3도시 구간 이동이라 유레일패스보다 이탈로·트레니탈리아 구간권 조기 예매가 1인당 8만 원 정도 저렴해요. 총 예산은 항공 120만, 숙박 75만, 교통 25만, 식비·투어·티켓 120만으로 총 340만 원 선에 맞춥시다.'],
    ['seoyeon', '예산도 딱 좋네요! 사전 예약은 역할 나누죠. 항공이랑 고속열차 구간권은 지훈이가, 바티칸·우피치·콜로세움 티켓은 제가, 토스카나 와이너리 투어랑 맛집 리스트는 민재가 이번 주 금요일까지 정리해서 공유하기로 해요.'],
    ['minjae', '정리하면 로마 3박·피렌체 3박(토스카나 당일치기)·베네치아 1박 루트에 1인 예산 340만 원, 기차역 도보권 숙소로 확정하고 이번 주 금요일까지 각자 담당 예약을 공유하는 걸로 합의됐네요.'],
    ['jihoon', '완벽합니다! 항공권 특가부터 바로 조회해서 오늘 저녁에 단톡방에 올릴게요. 도담아, 결론 정리해줘.'],
  ],
};

export const PET_MALL: SimPresetDef = {
  id: 'pet-mall',
  label: '온라인 쇼핑몰 1차 오픈 회의 (3인 에이전트)',
  description: '쇼핑몰 대표 한보람, UI/UX 디자이너 김서연, PM·개발자 이도윤 세 명의 AI 에이전트가 MVP 범위·화면·예산·일정을 논의합니다.',
  defaultTurns: 12,
  goal: '온라인 쇼핑몰 1차 오픈 범위·화면·일정 확정',
  agenda: ['핵심 기능 범위(MVP)', '주요 화면 및 구매 동선', '예산·일정·역할 분담'],
  personas: [
    {
      id: 'owner',
      name: '한보람',
      role: '쇼핑몰 대표',
      brief: [
        '당신은 반려견 용품 온라인 쇼핑몰을 새로 여는 대표 "한보람"이다. 개발 지식은 거의 없다.',
        '지금은 오프라인 매장과 인스타그램 DM으로 주문을 받아 왔고, 이제 자체 자사몰로 옮기려 한다.',
        '원하는 것: 사료·간식 정기배송(2주·4주 주기), 반려견 견종·체중·나이에 맞춘 상품 추천, 반려견 사진이 붙는 후기, 카카오페이·네이버페이 간편결제.',
        '조건: 예산은 3천만 원 안쪽, 10주 안에 1차 오픈하고 싶다.',
        '생활 언어로 원하는 바를 말하고, 매출·재구매에 중요한 요소는 고집하되 1차 오픈 일정에 맞추기 위한 현실적 타협은 수용한다.',
      ].join('\n'),
    },
    {
      id: 'designer',
      name: '김서연',
      role: 'UI/UX 디자이너',
      brief: [
        '당신은 커머스 전문 UI/UX 디자이너 "김서연"이다.',
        '모바일 구매 전환율을 최우선으로 보며, 첫 화면 상품 카탈로그·정기배송 주기 선택·장바구니/결제 3단계 동선을 단순하게 설계한다.',
        '과한 커뮤니티 기능이나 복잡한 필터는 1차 오픈에서 덜어내고, 상품 카드의 핵심 정보(정기배송 할인, 견종 태그, 배송 조건)와 포토 후기 노출 방식을 구체적으로 제안한다.',
        '화면 구성이 어느 정도 잡히면 도담이에게 목업을 요청해 시각적으로 바로 합의하길 선호한다.',
      ].join('\n'),
    },
    {
      id: 'developer',
      name: '이도윤',
      role: 'PM·개발자',
      brief: [
        '당신은 커머스 구축 경험이 많은 PM 겸 풀스택 개발자 "이도윤"이다.',
        '대표와 디자이너의 아이디어를 10주·3천만 원 안쪽의 현실적인 1차 MVP 기능과 일정·비용으로 정리한다.',
        '정기결제 PG 심사(2~3주 소요), 네이버페이·카카오페이 연동, 모바일 웹 우선 전략(네이티브 앱은 2차) 등 실무 리스크와 공수를 쉬운 말로 짚는다.',
        '합의가 필요할 때 항목별 예산(디자인·개발·PG/인프라)과 담당자·마감 기한을 구체적 숫자로 제안한다.',
      ].join('\n'),
    },
  ],
  cueFor(i, total) {
    if (i === 0) return '회의를 시작한다. 짧게 인사하고, 새로 만들 온라인 쇼핑몰의 목표와 가장 중요한 핵심 기능 두세 가지를 말하라.';
    if (i === Math.round(total * 0.25)) {
      return '지금까지 논의된 메인 상품 목록·정기배송·맞춤 추천 화면 구성을 정리한 뒤, 발언 끝에 "도담아, 반려견 쇼핑몰 상품 목록과 정기배송 화면 목업 만들어줘"라고 도담이에게 목업을 요청하라.';
    }
    if (i === Math.round(total * 0.58)) {
      return '결제(카카오페이·네이버페이), 사진 후기 범위, 모바일 웹 우선 여부에 의견을 보탠 뒤, 발언 끝에 "도담아, 우리 회의 방향 잘 가고 있어?"라고 방향 점검을 요청하라.';
    }
    if (i === total - 3) return '1차 오픈 총 예산(항목별 금액), 10주 개발 일정 단계, 그리고 한보람·김서연·이도윤 세 사람의 담당 업무와 마감 기한을 구체적 숫자로 제안하라.';
    if (i === total - 2) return '지금까지 세 명이 합의한 1차 오픈 범위, 화면 구성, 예산·일정, 역할 분담을 두세 문장으로 명확하게 요약하라.';
    if (i === total - 1) return '요약에 동의하고 오픈 전 체크포인트 한 가지를 보탠 뒤, 발언 끝에 "도담아, 결론 정리해줘"라고 말하라.';
    return undefined;
  },
  mockLines: [
    ['owner', '안녕하세요! 이번에 오프라인 애견용품 매장을 온라인 쇼핑몰로 옮기려고 합니다. 제일 중요한 건 사료·간식 정기배송이랑 강아지 맞춤 추천, 그리고 사진 후기예요.'],
    ['designer', '반갑습니다 대표님! 모바일 구매 전환을 높이려면 첫 화면에서 견종·연령 필터와 정기배송 10% 할인 배지가 바로 보이는 상품 카탈로그로 시작하는 게 가장 효과적입니다.'],
    ['developer', '좋은 방향입니다. 10주 안에 3천만 원 예산으로 열려면 1차는 네이티브 앱 대신 모바일 웹으로 가고, 정기배송 주기는 2주·4주 두 가지부터 시작하는 게 안전해요.'],
    ['designer', '그럼 메인 상품 목록에 맞춤 필터, 정기배송 선택, 배송 조건 표까지 담은 화면을 먼저 보면서 맞춰 보죠. 도담아, 반려견 쇼핑몰 상품 목록과 정기배송 화면 목업 만들어줘.'],
    ['owner', '오, 좋아요! 대신 결제는 저희 손님들이 거의 다 카카오페이랑 네이버페이를 써서 두 개는 1차에 꼭 들어가야 해요.'],
    ['developer', '카카오페이·네이버페이 모두 가능합니다. 다만 정기결제 PG 심사에 2~3주가 걸리니 대표님이 이번 주 안에 사업자 서류를 제출해 주셔야 일정에 맞출 수 있어요.'],
    ['designer', '사진 후기는 1차에 사진 3장 업로드와 신고 기능까지만 넣고, SNS처럼 모아 보는 커뮤니티 탭은 2차로 넘기면 화면도 깔끔하고 일정도 지킬 수 있어요.'],
    ['owner', '네, 먼저 주문과 정기배송이 매끄럽게 돌아가는 게 우선이니 동의합니다. 도담아, 우리 회의 방향 잘 가고 있어?'],
    ['developer', '전체 일정은 기획·디자인 2주 → 핵심 개발 6주 → PG 연동·QA 2주 총 10주로 잡겠습니다. 예산은 디자인 600만 원, 개발 1,800만 원, PG·인프라 400만 원 해서 총 2,800만 원입니다.'],
    ['designer', '역할을 정리하면 한보람 대표님은 이번 주 금요일까지 PG 서류와 초기 상품 30종 데이터 전달, 저는 다음 주 수요일까지 주요 화면 시안 확정, 이도윤 님은 다음 주 금요일까지 DB·결제 연동 설계 공유로 맞추면 어떨까요?'],
    ['owner', '정리하면 1차는 모바일 웹 기반 맞춤 상품 목록, 2주·4주 정기배송, 카카오·네이버페이, 기본 사진 후기로 확정하고, 10주·2,800만 원 예산에 각자 마감 기한대로 진행하는 걸로 합의됐네요.'],
    ['developer', '완벽합니다. 오늘 바로 PG 심사 체크리스트부터 보내 드리겠습니다. 도담아, 결론 정리해줘.'],
  ],
};

export const SIM_PRESETS: SimPresetDef[] = [ITALY_TRIP, PET_MALL];

const CUSTOM_ROLES = [
  {
    role: '기획·UX 담당',
    focus: '사용자 흐름, 핵심 화면 구성(UI/UX), 요구사항 우선순위와 1차 오픈 범위를 구체화한다.',
  },
  {
    role: '디자인·프론트엔드 담당',
    focus: '실제 화면 레이아웃, 인터랙션, 컴포넌트 구성, 반응형 사용성과 구현 공수를 제안한다.',
  },
  {
    role: '백엔드·PM 담당',
    focus: '핵심 기능 구조, 데이터·결제·API 연동, 일정·예산과 운영 리스크를 짚어 현실적 합의안을 도출한다.',
  },
  {
    role: 'QA·운영 담당',
    focus: '예외 케이스, 검증 기준, 지표 측정 방식과 오픈 후 운영 안정성을 확인한다.',
  },
];

export function buildCustomPreset(meeting: MeetingInfo, projectBrief?: string): SimPresetDef {
  const goal = meeting.goal.trim() || '프로젝트 1차 범위 확정';
  const agenda = meeting.agenda.length ? meeting.agenda : ['핵심 기능 및 범위', '화면 구성 및 일정'];
  const names = meeting.participants.length >= 2 ? meeting.participants : ['서연', '민재', '지훈'];

  const personas: SimAgentDef[] = names.map((name, idx) => {
    const template = CUSTOM_ROLES[idx % CUSTOM_ROLES.length];
    // 참석자에 소속·직급을 적어 두었으면 그 사람의 실제 역할로 페르소나를 만든다.
    const profile = meeting.participantProfiles?.find((p) => p.name === name);
    const given = [profile?.org, profile?.title].map((v) => (v ?? '').trim()).filter(Boolean).join(' ');
    const role = given || template.role;
    return {
      id: `p${idx + 1}`,
      name,
      role,
      brief: [
        `당신은 "${goal}" 회의를 진행하는 ${role} "${name}"이다.`,
        given
          ? `담당 관점: ${given}의 입장에서 맡은 일과 이해관계를 기준으로 본다. 참고: ${template.focus}`
          : `담당 관점: ${template.focus}`,
        `안건(${agenda.join(', ')})을 중심으로 구체적인 기획·화면·기능 기준, 예산·일정 트레이드오프를 제시하고 동료들과 논의해 합의안을 도출한다.`,
        projectBrief
          ? '참고 프로젝트의 실제 구조·기술·화면·파일 맥락에 맞춰 구체적이고 현실적인 용어로 논의한다.'
          : '실무에서 바로 적용할 수 있는 구체적인 화면·기능·예산·일정 기준으로 논의한다.',
      ].join('\n'),
    };
  });

  const firstAgenda = agenda[0] ?? goal;
  const secondAgenda = agenda[1] ?? agenda[0] ?? goal;

  return {
    id: 'custom',
    label: `${goal} (${personas.length}인 에이전트)`,
    description: `입력한 목표·안건과 참고 프로젝트 맥락을 바탕으로 ${names.join('·')} ${personas.length}명의 AI 에이전트가 실제 회의를 진행합니다.`,
    defaultTurns: 12,
    goal,
    agenda,
    personas,
    cueFor(i, total) {
      if (i === 0) return `회의를 시작한다. 짧게 인사하고, "${goal}"의 첫 안건("${firstAgenda}")에 대한 핵심 방향 한두 가지를 제안하라.`;
      if (i === Math.round(total * 0.25)) {
        return `지금까지 나온 화면·구성안을 정리한 뒤, 발언 끝에 "도담아, ${goal} 핵심 화면 목업 만들어줘"처럼 도담이에게 구체적인 화면 목업을 요청하라.`;
      }
      if (i === Math.round(total * 0.58)) {
        return `"${secondAgenda}" 관련 핵심 기능이나 우선순위 의견을 말한 뒤, 발언 끝에 "도담아, 우리 회의 방향 잘 가고 있어?"라고 방향 점검을 요청하라.`;
      }
      if (i === total - 3) return '1차 범위, 구체적인 예산·일정 수치, 담당자와 마감 기한을 제안해 합의하라.';
      if (i === total - 2) return `지금까지 합의된 "${goal}" 핵심 결정, 수치·일정, 역할 분담을 두세 문장으로 명확히 요약하라.`;
      if (i === total - 1) return '요약에 동의하고 한 가지 체크포인트를 보탠 뒤, 발언 끝에 "도담아, 결론 정리해줘"라고 말하라.';
      return undefined;
    },
    mockLines: [
      [personas[0].id, `안녕하세요, 오늘 ${goal} 회의를 시작해 보죠. 먼저 ${firstAgenda}부터 사용자 흐름과 핵심 화면 개선 방향을 정해 보면 좋겠습니다.`],
      [personas[1].id, `좋습니다. 첫 화면에서 사용자가 현재 단계와 선택 조건을 한눈에 보고 바로 결과를 비교할 수 있게 입력 단계를 단순화하는 방향을 제안드려요.`],
      [personas[2 % personas.length].id, `${secondAgenda} 관점에서는 단계별 입력 변수를 필수와 선택으로 나누고, 가중치와 필터 조건이 추천 결과에 어떻게 반영되는지 명확히 정의해야 합니다.`],
      [personas[0].id, `그럼 단계별 입력과 추천 결과를 한 화면에서 검증할 수 있게 레이아웃을 잡아 보죠. 도담아, ${goal} 단계별 추천 화면 목업 만들어줘.`],
      [personas[1].id, `화면 상단에는 현재 진행 단계 스텝퍼를 두고, 좌측에는 단계별 변수 조정 패널, 우측에는 실시간 추천 결과와 근거 요약을 배치하면 직관적일 것 같아요.`],
      [personas[2 % personas.length].id, `백엔드에서는 단계별 변수 변경 시 불필요한 전체 재계산을 줄이도록 필수 파라미터와 가중치 옵션을 분리해 API 응답 속도를 맞추겠습니다.`],
      [personas[0].id, `추천 결과 카드마다 어떤 변수 때문에 추천됐는지 핵심 태그를 2~3개 보여 주면 사용자 신뢰도가 훨씬 올라갈 거예요.`],
      [personas[1].id, `동의합니다. 현재까지 UI/UX와 변수 구조 논의가 목표에 맞게 잘 가고 있는지 점검해 보죠. 도담아, 우리 회의 방향 잘 가고 있어?`],
      [personas[2 % personas.length].id, `1차 고도화는 핵심 단계별 변수 5종과 추천 이유 태그 노출까지로 범위를 잡고, 개인화 학습 모델 고도화는 2차로 분리하는 게 일정상 안전합니다.`],
      [personas[0].id, `역할을 나누면 UX 흐름과 시나리오 정의는 제가 이번 주 수요일까지, 화면 컴포넌트 구현은 ${personas[1].name}님이 다음 주 화요일까지, 추천 변수 API는 ${personas[2 % personas.length].name}님이 다음 주 금요일까지 맡는 걸로 확정하죠.`],
      [personas[1].id, `정리하면 ${goal} 1차 고도화는 단계별 스텝퍼·변수 조정 UI·추천 근거 태그 노출, 백엔드 필수/가중치 변수 분리 API로 확정하고 각자 기한 내 공유하기로 했습니다.`],
      [personas[2 % personas.length].id, `모두 동의합니다. 기존 프로젝트 구조에 맞춰 API 스펙부터 먼저 올리겠습니다. 도담아, 결론 정리해줘.`],
    ],
  };
}

export function getSimPreset(id?: string): SimPresetDef {
  return SIM_PRESETS.find((p) => p.id === id) ?? SIM_PRESETS[0];
}

export function toPresetInfo(p: SimPresetDef): SimPresetInfo {
  return {
    id: p.id,
    label: p.label,
    description: p.description,
    defaultTurns: p.defaultTurns,
    goal: p.goal,
    agenda: p.agenda,
    personas: p.personas.map(({ name, role }): SimPersona => ({ name, role })),
  };
}

export function listSimPresets(): SimPresetInfo[] {
  return SIM_PRESETS.map(toPresetInfo);
}

const COMMON_RULES = [
  '지금은 실시간 음성 회의다. 다른 참석자들과 번갈아 대화한다.',
  '회의실에는 "도담이"라는 회의 보조 AI 가 말을 듣고 화면에 도식으로 정리하고 있다.',
  '',
  '발언 규칙:',
  '- 한 번에 한두 문장, 길어도 세 문장. 입으로 말하듯 자연스러운 한국어 존댓말(또는 친구끼리 편한 해요체).',
  '- 마크다운, 목록 기호, 괄호 지문, 이름표("서연:")를 쓰지 말고 말할 내용만 쓴다.',
  '- 이미 합의한 내용을 되풀이하지 말고 회의를 한 걸음씩 앞으로 진행한다.',
  '- "도담이/도담아"는 [진행 신호]에서 시킬 때만 부른다. 그 외에는 절대 이름을 말하지 않는다.',
].join('\n');

function systemPrompt(preset: SimPresetDef, me: SimAgentDef, projectBrief?: string) {
  const others = preset.personas
    .filter((p) => p.id !== me.id)
    .map((p) => `${p.role} "${p.name}"`)
    .join(', ');
  return `${me.brief}\n\n함께하는 참석자: ${others}\n회의 목표: ${preset.goal}\n안건: ${preset.agenda.join(' / ')}\n\n${COMMON_RULES}${projectSection(projectBrief, '실제 프로젝트의 기술 스택·화면·구조·이전 회의 내용을 참고해 구체적으로 논의한다')}`;
}

function clean(text: string, names: string[]) {
  let t = text.trim().replace(/^["'“”]+|["'“”]+$/g, '');
  for (const n of names) {
    t = t.replace(new RegExp(`^(?:\\[\\s*)?(?:[^\\s:：\\[\\]]{1,12}\\s+)?${n}(?:\\s*\\])?\\s*[:：]?\\s*`), (m) =>
      m.includes(':') || m.includes('：') || m.includes(']') ? '' : m,
    );
  }
  return t.replace(/\*\*|__|`/g, '').replace(/\s*\n+\s*/g, ' ').trim();
}

interface Speaker {
  id: string;
  name: string;
  role: string;
  next(message: string, onText: (delta: string) => void): Promise<string>;
}

function mockSpeaker(def: SimAgentDef, takeLine: () => string): Speaker {
  return {
    id: def.id,
    name: def.name,
    role: def.role,
    async next(_message, onText) {
      const text = takeLine();
      const words = text.split(' ');
      for (let i = 0; i < words.length; i++) {
        await new Promise((r) => setTimeout(r, 85));
        onText((i ? ' ' : '') + words[i]);
      }
      return text;
    },
  };
}

export class MeetingSimulation {
  readonly id = Math.random().toString(36).slice(2, 10);
  readonly preset: SimPresetDef;
  readonly total: number;
  private i = 0;
  private history: { id: string; role: string; name: string; text: string }[] = [];
  private lastSeen = new Map<string, number>();
  private speakers: Map<string, Speaker>;
  private sessions: CliSession[] = [];
  private order: (i: number) => string;

  constructor(
    presetId: string | undefined,
    mode: AiMode,
    model: string,
    turns?: number,
    custom?: { meeting?: MeetingInfo; projectBrief?: string },
  ) {
    this.preset = presetId === 'custom' && custom?.meeting ? buildCustomPreset(custom.meeting, custom.projectBrief) : getSimPreset(presetId);
    const personas = this.preset.personas;
    if (mode === 'claude' || mode === 'agy' || mode === 'gemini' || mode === 'ollama') {
      const targetTurns = turns || this.preset.defaultTurns;
      this.total = Math.max(personas.length * 2, Math.min(40, targetTurns));
      this.speakers = new Map(
        personas.map((p) => {
          const s = createCliSession(mode, {
            label: `sim-${this.preset.id}-${p.id}`,
            model,
            systemPrompt: systemPrompt(this.preset, p, presetId === 'custom' ? custom?.projectBrief : undefined),
            turnTimeoutMs: 90_000,
          });
          this.sessions.push(s);
          return [p.id, { id: p.id, name: p.name, role: p.role, next: (m, onText) => s.ask(m, onText) }];
        }),
      );
      this.order = (i) => personas[i % personas.length].id;
    } else {
      const lines = this.preset.mockLines;
      this.total = lines.length;
      let k = 0;
      const take = () => lines[k++]?.[1] ?? '';
      this.speakers = new Map(personas.map((p) => [p.id, mockSpeaker(p, take)]));
      this.order = (i) => lines[i][0];
    }
  }

  info(): SimStartResponse {
    return {
      id: this.id,
      preset: this.preset.id,
      total: this.total,
      goal: this.preset.goal,
      agenda: this.preset.agenda,
      personas: this.preset.personas.map(({ name, role }): SimPersona => ({ name, role })),
    };
  }

  /** 다음 발언 하나를 만들어 글자가 나오는 대로 흘려보낸다. */
  async next(emit: (ev: SimEvent) => void) {
    if (this.i >= this.total) return void emit({ t: 'end' });
    const who = this.order(this.i);
    const sp = this.speakers.get(who)!;
    const seen = this.lastSeen.get(who) ?? 0;
    const missed = this.history.slice(seen);
    const missedText = missed.map((h) => `[${h.role} ${h.name}의 말]\n${h.text}`).join('\n\n');
    const cue = this.preset.cueFor(this.i, this.total);
    const message = [
      missedText,
      `[진행 신호] 이번이 전체 ${this.total}번 발언 중 ${this.i + 1}번째입니다.${cue ? ' ' + cue : ''}`,
      '당신이 할 말만 쓰세요.',
    ]
      .filter(Boolean)
      .join('\n\n');
    const allNames = this.preset.personas.map((p) => p.name);
    let acc = '';
    const raw = await sp.next(message, (d) => {
      acc += d;
      emit({ t: 'delta', speaker: sp.name, text: clean(acc, allNames) });
    });
    const text = clean(raw, allNames);
    this.history.push({ id: sp.id, role: sp.role, name: sp.name, text });
    this.lastSeen.set(who, this.history.length);
    this.i++;
    emit({ t: 'line', speaker: sp.name, text, index: this.i, total: this.total });
    if (this.i >= this.total) emit({ t: 'end' });
  }

  /** 계정 전환 시 기존 세션을 닫고, 다음 턴에 새 세션이 이전 대화 맥락을 이어받도록 한다. */
  reset() {
    for (const s of this.sessions) s.reset();
    this.lastSeen.clear();
  }

  dispose() {
    for (const s of this.sessions) s.close();
  }
}
