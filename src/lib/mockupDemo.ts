// AI 호출 없이 Astryx 양식 라이브러리를 보여 주는 시연 화면 데이터.
// 실제 목업도 같은 양식(shared/astryx-templates.js)에 Claude 가 만든 데이터만 바꿔 넣어 그린다.
import { renderFormMockup, type FormSpec } from '../../shared/formMockup';
import templates from '../../shared/astryx-templates.js?raw';

const travel: FormSpec = {
  app: '여행 플래너',
  nav: ['내 여행', '일정', '예산', '예약'],
  navActive: '일정',
  title: '이탈리아 7박 9일',
  description: '로마 입국 · 베네치아 출국 · 3명',
  actions: [{ label: '일정 공유', variant: 'primary' }, 'PDF 저장'],
  sections: [
    {
      type: 'steps',
      title: '이동 경로',
      current: 0,
      items: [
        { label: '로마 3박', description: '테르미니 근처 숙소' },
        { label: '피렌체 2박', description: '우피치 · 와이너리' },
        { label: '베네치아 2박', description: '여행 마지막 도시' },
      ],
    },
    {
      type: 'columns',
      ratio: [3, 2],
      columns: [
        {
          sections: [
            {
              type: 'timeline',
              title: '주요 일정',
              items: [
                { date: '1일차', title: '로마 도착', description: '테르미니 근처 체크인', status: 'done' },
                { date: '2일차', title: '바티칸 박물관', description: '저녁은 트라스테베레', status: 'doing' },
                { date: '3일차', title: '콜로세움 · 포로 로마노', status: 'todo' },
                { date: '4~5일차', title: '피렌체', description: '우피치 · 두오모 · 와이너리', status: 'todo' },
                { date: '6~8일차', title: '베네치아', description: '부라노섬 반나절', status: 'hold' },
              ],
            },
          ],
        },
        {
          sections: [
            {
              type: 'bars',
              title: '1인 예산 (항공 제외 약 216만 원)',
              items: [
                { label: '식비·투어', value: 120, display: '120만 원' },
                { label: '숙소', value: 75, display: '75만 원' },
                { label: '기차·티켓', value: 21, display: '21만 원' },
              ],
            },
            {
              type: 'checklist',
              title: '사전 예약',
              items: [
                { label: '항공·숙소·기차', owner: '지훈', due: '이번 주 안', done: true },
                { label: '바티칸·콜로세움·우피치 티켓', owner: '서연', due: '다음 주 금요일' },
                { label: '와이너리·트라스테베레 식당', owner: '민재', due: '다음 주 금요일' },
              ],
            },
          ],
        },
      ],
    },
  ],
};

const shop: FormSpec = {
  app: '멍멍마켓',
  nav: ['홈', '사료', '간식', '산책용품', '정기배송'],
  navActive: '산책용품',
  breadcrumbs: ['홈', '산책용품'],
  title: '산책 준비물',
  description: '리드줄부터 외출용 물병까지, 자주 찾는 상품을 모았습니다.',
  sections: [
    { type: 'notice', status: 'info', title: '5만 원 이상 구매 시 무료 배송', description: '평일 오후 2시 이전 주문은 당일 출고됩니다.' },
    {
      type: 'catalog',
      filters: ['전체', '리드줄', '하네스', '물병'],
      search: '상품 이름 검색',
      action: '장바구니 담기',
      items: [
        { name: '데일리 리드줄', price: '18,000원', meta: '길이 1.8m · 10kg 이하', category: '리드줄', badges: ['베스트'] },
        { name: '가벼운 하네스', price: '29,000원', originalPrice: '34,000원', meta: 'S–L · 가슴둘레 조절', category: '하네스', badges: ['15% 할인'] },
        { name: '휴대용 물병', price: '16,000원', meta: '350ml · 잠금 레버', category: '물병' },
        { name: '반사 리드줄', price: '21,000원', meta: '야간 산책용 반사 띠', category: '리드줄', tags: ['야간'] },
      ],
    },
    {
      type: 'table',
      title: '배송·교환 안내',
      columns: ['항목', '조건', '비고'],
      rows: [
        ['국내 배송', '3,000원', '제주·도서 산간 추가'],
        ['무료 배송', '5만 원 이상', '쿠폰 적용 후 금액 기준'],
        ['교환 접수', '수령 후 7일 이내', '사용 흔적 없는 상품'],
      ],
    },
  ],
};

const operations: FormSpec = {
  app: '멍멍마켓 관리자',
  nav: ['대시보드', '주문', '상품', '고객'],
  navActive: '주문',
  user: '김운영',
  title: '오늘의 출고 현황',
  description: '출고를 기다리는 주문과 처리할 예외를 확인합니다.',
  actions: [{ label: '송장 일괄 출력', variant: 'primary' }, '엑셀 내려받기'],
  sections: [
    {
      type: 'metrics',
      items: [
        { label: '출고 대기', value: '14건', delta: '+3', trend: 'up', note: '오전 대비' },
        { label: '오늘 출고 완료', value: '28건' },
        { label: '확인 필요', value: '2건', delta: '주소 누락', trend: 'down' },
        { label: '오늘 매출', value: '1,284,000원', delta: '+8%', trend: 'up' },
      ],
    },
    {
      type: 'tabs',
      items: [
        {
          label: '주문 목록',
          sections: [
            {
              type: 'table',
              filters: ['전체', '대기', '확인 필요', '완료'],
              search: '주문번호·고객 검색',
              columns: ['주문번호', '고객', '상품', '금액', '상태'],
              rowActions: ['상세'],
              rows: [
                ['1042', '김지수', '하네스 외 1건', '47,000원', '확인 필요'],
                ['1047', '박민호', '데일리 리드줄', '18,000원', '부분 출고 대기'],
                ['1051', '이서연', '휴대용 물병 2개', '32,000원', '포장 대기'],
                ['1053', '최유나', '반사 리드줄', '21,000원', '출고 완료'],
                ['1055', '정하늘', '하네스', '29,000원', '주문 취소'],
              ],
            },
          ],
        },
        {
          label: '처리 보드',
          sections: [
            {
              type: 'kanban',
              columns: [
                { title: '접수', cards: [{ title: '주문 1055', meta: '하네스 · 29,000원' }] },
                { title: '확인 필요', cards: [{ title: '주문 1042', meta: '상세 주소 누락', badge: '긴급' }] },
                { title: '포장', cards: [{ title: '주문 1051', meta: '당일 출고 대상' }, { title: '주문 1047', meta: '하네스 입고 대기', badge: '보류' }] },
                { title: '출고 완료', cards: [{ title: '주문 1053', meta: '14:20 집하' }] },
              ],
            },
          ],
        },
      ],
    },
  ],
};

const intake: FormSpec = {
  app: '멍멍마켓 고객센터',
  breadcrumbs: ['고객센터', '주문 문의', '반품 신청'],
  title: '반품 신청',
  description: '주문 정보와 반품 사유를 입력해 주세요.',
  sections: [
    {
      type: 'columns',
      ratio: [3, 2],
      columns: [
        {
          sections: [
            {
              type: 'form',
              title: '신청 정보',
              columns: 2,
              submit: '반품 신청',
              secondary: '다시 쓰기',
              successMessage: '반품 신청이 접수되었습니다 (목업)',
              fields: [
                { label: '주문 번호', type: 'text', placeholder: '예: 1042', required: true, description: '주문 확인 이메일에서 찾을 수 있어요.' },
                { label: '이메일', type: 'email', required: true },
                { label: '반품 사유', type: 'select', options: ['사이즈가 맞지 않아요', '상품이 파손됐어요', '다른 상품이 왔어요', '단순 변심'] },
                { label: '회수 방법', type: 'radio', options: ['택배 기사 방문', '직접 발송'] },
                { label: '자세한 내용', type: 'textarea', placeholder: '상품 상태를 적어 주세요.' },
                { label: '환불 안내 문자 받기', type: 'switch' },
              ],
            },
          ],
        },
        {
          sections: [
            {
              type: 'timeline',
              title: '처리 순서',
              items: [
                { date: '접수 후', title: '접수 확인', description: '반품 가능 여부와 회수 방법 안내' },
                { date: '1~2일', title: '상품 회수', description: '상품 수령과 검수' },
                { date: '검수 후', title: '환불 요청', description: '기존 결제 수단으로 처리' },
              ],
            },
            {
              type: 'summary',
              title: '예상 환불 금액',
              items: [
                { label: '상품 금액', value: '29,000원' },
                { label: '회수 배송비', value: '-3,000원' },
              ],
              total: { label: '환불 예정', value: '26,000원' },
            },
          ],
        },
      ],
    },
  ],
};

export const mockupDemos = [
  { value: 'travel', label: '여행 플래너', spec: travel },
  { value: 'shop', label: '상품 목록', spec: shop },
  { value: 'operations', label: '주문 운영', spec: operations },
  { value: 'intake', label: '반품 신청', spec: intake },
].map(({ value, label, spec }) => ({ value, label, html: renderFormMockup(spec, templates, { silent: true }) }));
