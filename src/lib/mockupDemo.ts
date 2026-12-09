import { renderMockupBlocks, type MockupBlockSpec } from '../../shared/mockupBlocks';

const travel: MockupBlockSpec = {
  context: '여행 플래너 · 시연',
  title: '이탈리아 7박 9일',
  description: '로마 입국 · 베네치아 출국',
  blocks: [
    {
      kind: 'route',
      title: '이동 경로',
      items: [
        { label: '로마', value: '3박', detail: '테르미니 근처 숙소' },
        { label: '피렌체', value: '2박', detail: '우피치 · 와이너리' },
        { label: '베네치아', value: '2박', detail: '여행 마지막 도시' },
      ],
    },
    {
      kind: 'timeline',
      title: '주요 일정',
      items: [
        { label: '로마 도착', value: '1일차', detail: '테르미니 근처 체크인' },
        { label: '바티칸 박물관', value: '2일차', detail: '저녁은 트라스테베레' },
        { label: '콜로세움 · 포로 로마노', value: '3일차' },
        { label: '피렌체 일정', value: '피렌체', detail: '우피치 · 두오모 · 와이너리' },
      ],
    },
    {
      kind: 'metrics',
      title: '1인 예산',
      items: [
        { label: '항공 제외', value: '약 216만 원' },
        { label: '숙소', value: '75만 원' },
        { label: '식비·투어', value: '120만 원' },
        { label: '기차·티켓', value: '21만 원' },
      ],
    },
    {
      kind: 'checklist',
      title: '사전 예약',
      items: [
        { label: '항공·숙소·기차', value: '지훈', detail: '이번 주 안' },
        { label: '바티칸·콜로세움·우피치 티켓', value: '서연', detail: '다음 주 금요일까지' },
        { label: '와이너리·트라스테베레 식당', value: '민재', detail: '다음 주 금요일까지' },
      ],
    },
  ],
};

const shop: MockupBlockSpec = {
  context: '반려견 쇼핑몰 · 시연',
  title: '산책 준비물',
  description: '리드줄부터 외출용 물병까지, 자주 쓰는 세 가지를 모았습니다.',
  blocks: [
    {
      kind: 'catalog', title: '상품',
      items: [
        { label: '데일리 리드줄', value: '18,000원', detail: '길이 1.8m · 10kg 이하' },
        { label: '가벼운 하네스', value: '29,000원', detail: 'S–L · 가슴둘레 조절' },
        { label: '휴대용 물병', value: '16,000원', detail: '350ml · 잠금 레버' },
      ],
    },
    {
      kind: 'table', title: '배송 조건',
      items: [
        { label: '국내 배송', value: '3,000원' },
        { label: '무료 배송', value: '5만 원 이상 구매 시' },
        { label: '교환 접수', value: '수령 후 7일 이내' },
      ],
    },
  ],
};

const operations: MockupBlockSpec = {
  context: '주문 운영 · 시연',
  title: '오늘의 출고 현황',
  description: '출고를 기다리는 주문과 처리할 예외를 확인합니다.',
  blocks: [
    {
      kind: 'table', title: '우선 확인할 주문',
      items: [
        { label: '주문 1042', value: '주소 확인', detail: '상세 주소 누락' },
        { label: '주문 1047', value: '부분 출고 확인', detail: '하네스 입고 대기' },
        { label: '주문 1051', value: '포장 대기', detail: '당일 출고 대상' },
      ],
    },
    {
      kind: 'metrics', title: '주문 요약',
      items: [
        { label: '출고 대기', value: '14건' },
        { label: '오늘 출고 완료', value: '28건' },
        { label: '확인 필요', value: '2건' },
      ],
    },
    {
      kind: 'checklist', title: '교대 전 처리',
      items: [
        { label: '누락 주소 확인', value: '고객지원' },
        { label: '집하 수량 대조', value: '물류' },
      ],
    },
  ],
};

const intake: MockupBlockSpec = {
  context: '고객지원 · 시연',
  title: '반품 신청',
  description: '주문 정보와 반품 사유를 입력하는 화면입니다.',
  blocks: [
    {
      kind: 'form', title: '신청 정보',
      items: [
        { label: '주문 번호', value: 'text', detail: '주문 확인 이메일에서 찾을 수 있어요.' },
        { label: '이메일', value: 'email' },
        { label: '반품 사유', value: 'textarea' },
      ],
    },
    {
      kind: 'timeline', title: '처리 순서',
      items: [
        { label: '접수 확인', value: '접수 후', detail: '반품 가능 여부와 회수 방법 안내' },
        { label: '상품 회수', value: '확인 후', detail: '상품 수령과 검수' },
        { label: '환불 요청', value: '검수 후', detail: '기존 결제 수단으로 처리' },
      ],
    },
  ],
};

export const mockupDemos = [
  { value: 'travel', label: '여행 플래너', spec: travel },
  { value: 'shop', label: '상품 목록', spec: shop },
  { value: 'operations', label: '주문 운영', spec: operations },
  { value: 'intake', label: '반품 신청', spec: intake },
].map(({ value, label, spec }) => ({ value, label, html: renderMockupBlocks(spec) }));
