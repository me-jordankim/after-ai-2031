// 인터랙티브 소설 배당일의 이야기 데이터입니다.
// 독자가 고른 조건(프로필)과 이야기 속 선택에 따라 문단과 결말이 달라집니다.
// 문단의 s, 선택지의 text, next는 문자열이나 상태를 받는 함수가 될 수 있습니다.
// 문단과 선택지에 if 함수를 붙이면 조건이 맞을 때만 보입니다.

// ---------- 프로필 입력 항목 ----------
window.PROFILE_FIELDS = [
  { key: "age", label: "나이대", options: [["20", "20대"], ["30", "30대"], ["40", "40대"], ["50", "50대"], ["60", "60대 이상"]] },
  {
    key: "job",
    label: "직업",
    hint: "사무·전문직은 회계, 법률, 번역, 마케팅처럼 문서를 다루는 일입니다.",
    options: [
      ["office", "사무·전문직"], ["tech", "개발·IT·AI 업계"], ["field", "생산·현장·기술직"], ["care", "돌봄·의료·교육"],
      ["service", "판매·서비스직"], ["self", "자영업"], ["student", "학생·취업 준비"], ["retired", "은퇴·무직"],
    ],
  },
  { key: "family", label: "가구 형태", options: [["single", "1인 가구"], ["couple", "부부·커플"], ["kids", "자녀 있음"], ["care", "부모 부양"]] },
  {
    key: "income",
    label: "가구 연 소득",
    // 위에서 고른 가구 형태에 맞춰 중위소득 금액을 보여 줍니다.
    hint: (raw) => {
      const size = householdSize(raw.family || "single");
      const monthly = window.MEDIAN_INCOME[size];
      const won = (n) => `${Math.round(n / 10000).toLocaleString()}만 원`;
      return `건너뛰면 ${size}인 가구 중위소득인 연 ${won(monthly * 12)}으로 봅니다.`;
    },
    options: [["u3", "3천만 원 미만"], ["3to6", "3천만~6천만 원"], ["6to10", "6천만~1억 원"], ["o10", "1억 원 이상"]] },
  { key: "region", label: "거주 지역", options: [["seoul", "서울"], ["metro", "경기·인천"], ["city", "광역시"], ["rural", "그 외 지역"]] },
  { key: "home", label: "주거 형태", options: [["apt", "아파트"], ["villa", "빌라·다세대"], ["officetel", "오피스텔"], ["house", "단독주택"]] },
  { key: "tenure", label: "자가·전세·월세", options: [["monthly", "월세"], ["jeonse", "전세"], ["ownLoan", "자가 (대출 있음)"], ["ownFree", "자가 (대출 없음)"], ["parents", "부모님 집"]] },
  { key: "extra", label: "사는 집 외 보유 주택", options: [["0", "없음"], ["1", "1채"], ["2", "2채 이상"]] },
  {
    key: "stocks",
    label: "주식 투자",
    multi: true,
    options: [["none", "투자 안 함"], ["kr", "국내 주식"], ["usOther", "AI 무관 미국 주식"], ["usAI", "AI 관련 미국 주식"]],
  },
  {
    key: "size",
    label: "투자 규모",
    showIf: (raw) => (raw.stocks || []).some((x) => x !== "none"),
    options: [["s", "1천만 원 이하"], ["m", "1천만~1억 원"], ["l", "1억 원 이상"]],
  },
];

// 2026년 기준 중위소득(월, 원). 보건복지부 고시, 대한민국 정책브리핑 2025.08.07.
// 가구 형태별로 1인 가구=1인, 부부·커플과 부모 부양=2인, 자녀 있음=3인 가구로 봅니다.
// 지금 모두가 받는 배당과, 기여 배당제가 통과됐을 때 등급별로 받을 배당입니다.
window.NOW_PAY = 1840000;
window.GRADE_PAY = { A: 2390000, B: 2020000, C: 1560000, D: 920000 };
window.MEDIAN_INCOME = { 1: 2564238, 2: 4199292, 3: 5359036, 4: 6494738 };
const householdSize = (family) => ({ single: 1, couple: 2, care: 2, kids: 3 })[family] || 1;
const incomeBucket = (yearly) => (yearly < 30000000 ? "u3" : yearly < 60000000 ? "3to6" : yearly < 100000000 ? "6to10" : "o10");

// 입력하지 않은 항목은 기본값으로 채웁니다. 소득은 중위소득, 자산은 없음으로 봅니다.
window.deriveProfile = (raw = {}) => {
  const p = { ...raw };
  p.age ??= "30";
  p.job ??= "office";
  p.family ??= "single";
  p.householdSize = householdSize(p.family);
  p.medianMonthly = window.MEDIAN_INCOME[p.householdSize];
  p.incomeDefaulted = raw.income == null;
  p.income ??= incomeBucket(p.medianMonthly * 12);
  p.region ??= "seoul";
  p.tenure ??= "monthly";
  p.home ??= "villa";
  p.extra ??= "0";
  p.stocks = (raw.stocks || []).filter((x) => x !== "none");
  p.invested = p.stocks.length > 0;
  p.aiStock = p.stocks.includes("usAI");
  if (!p.invested) p.size = null;
  else p.size ??= "s";

  p.landlord = p.extra !== "0";
  p.owner = p.tenure === "ownLoan" || p.tenure === "ownFree";
  p.role = p.landlord ? "landlord" : p.owner ? "owner" : p.tenure === "parents" ? "parents" : "renter";
  p.other = p.role === "renter" ? "박 여사" : p.role === "parents" ? "아버지" : "지수";
  p.lostJob = ["office", "service", "student", "retired"].includes(p.job);
  p.employed = !p.lostJob;

  p.place = { seoul: "서울", metro: "경기도 신도시", city: "광역시", rural: "작은 도시" }[p.region];
  p.homeName = { apt: "아파트", villa: "빌라", officetel: "오피스텔", house: "단독주택" }[p.home];
  p.rent = { seoul: 95, metro: 75, city: 55, rural: 40 }[p.region];
  p.loanPay = { seoul: 210, metro: 160, city: 110, rural: 80 }[p.region];
  p.deposit = { seoul: "3억 원", metro: "2억 원", city: "1억 5천만 원", rural: "8천만 원" }[p.region];
  p.savings = { u3: 150, "3to6": 400, "6to10": 1200, o10: 3000 }[p.income];
  p.cutoff = { seoul: 71, metro: 66, city: 58, rural: 45 }[p.region];
  p.score = { 20: 48, 30: 62, 40: 66, 50: 70, 60: 74 }[p.age] + (p.family === "kids" ? 6 : 0);
  p.ageNow = { 20: "서른 안팎", 30: "마흔 안팎", 40: "쉰 안팎", 50: "예순 안팎", 60: "일흔 가까운 나이" }[p.age];
  // 국민AI배당 기여 등급(시범 산정). 직업, 집, AI 주식, 소득으로 매깁니다.
  const pts =
    { tech: 3, care: 3, field: 2, self: 2, office: 1, service: 1, student: 1, retired: 1 }[p.job] +
    (p.owner || p.landlord ? 1 : 0) +
    (p.aiStock ? 1 : 0) +
    (["6to10", "o10"].includes(p.income) ? 1 : 0);
  p.grade = pts >= 5 ? "A" : pts >= 4 ? "B" : pts >= 2 ? "C" : "D";
  // 지금 배당과 등급제가 통과됐을 때의 배당입니다. 금액은 화면에 원 단위로 씁니다.
  const won = (n) => n.toLocaleString("ko-KR");
  const nowPay = window.NOW_PAY;
  const newPay = window.GRADE_PAY[p.grade];
  p.nowPay = won(nowPay);
  p.gradePay = won(newPay);
  p.payDiff = won(Math.abs(newPay - nowPay));
  p.payUp = newPay > nowPay;
  p.highGrade = ["A", "B"].includes(p.grade);
  return p;
};

const P = (s) => s.p;
// 받침 유무에 맞춰 조사를 붙입니다. 예: josa("빌라", "은", "는") → "빌라는"
const josa = (word, withFinal, withoutFinal) => {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  const hasFinal = code >= 0 && code <= 11171 && code % 28 !== 0;
  return word + (hasFinal ? withFinal : withoutFinal);
};
const role = (...roles) => (s) => roles.includes(s.p.role);
const job = (...jobs) => (s) => jobs.includes(s.p.job);

// ---------- 장면 ----------
// 문체: 1인칭 화자 "나"의 병맛 B급 코미디. 서술은 -다, 속마음(t: "th")은 실제 혼잣말처럼 -네, -지?, -잖아.
// 줄거리: 크리스마스 아침, 배당금이 184억으로 잘못 들어온다. 12월 31일 자정에 회수된다. 알고 보니 전 국민이 받았다.
// 반복 개그: 상담 챗봇 배당이의 웃는 이모티콘과 "예정", 지수의 확성기, 회수 7호, 소수점.
const th = (s, cond) => ({ t: "th", s, if: cond });
const BOT = "국민AI배당 상담 챗봇 · 배당이";
const metroOf = (p) => ["seoul", "metro"].includes(p.region);
const first = (s) => s.flags.first;

window.STORY = {
  start: {
    chapter: "1장 184억",
    blocks: [
      "2031년 크리스마스 아침, 휴대폰이 울렸다.",
      { t: "notice", from: "국민AI배당", s: "12월 국민AI배당 18,400,000,000원이 입금되었습니다." },
      "눈을 비볐다. 쉼표를 다시 봤다. 한 번 더 봤다.",
      th("184억? 내가 잠이 덜 깼나?"),
      "평소 배당은 184만 원이다. AI가 일자리를 가져가면서 나라가 매달 나눠 주기 시작한 돈이다. 그런데 오늘은 뒤에 0이 잔뜩 붙어 있었다.",
      { t: "p", if: (s) => P(s).lostJob, s: "회사에서 밀려난 뒤로 나는 이 돈으로 산다. 그래서 입금 알림이 오면 휴대폰한테 절부터 한다." },
      { t: "p", if: (s) => !P(s).lostJob, s: "나는 아직 일을 한다. 그래도 배당 들어오는 날엔 괜히 휴대폰한테 절을 한다." },
      "앱을 열었다. 잔고가 화면에 다 안 들어가서 옆으로 삐져나와 있었다.",
      th("화면도 감당을 못 하네."),
      { t: "notice", from: BOT, s: "안녕하세요, 상담 챗봇 배당이예요 😊 시스템 오류로 소수점이 네 칸 밀려 입금되었어요. 12월 31일 자정에 전액 회수할 예정이에요 😊" },
      "그러니까 일주일 동안은 내 돈이라는 얘기다.",
      { t: "notice", from: BOT, s: "참고로 그 전에 쓰신 돈도 회수해요 😊" },
      th("이미 쓴 돈을 어떻게 회수하는데?"),
      { t: "notice", from: BOT, s: "방법은 저희가 찾을 예정이에요 😊" },
      th("아직 못 찾았다는 거잖아."),
      "그 순간, 머릿속에서 치킨이 날아다니기 시작했다.",
    ],
    choices: [
      {
        text: "일단 치킨부터 시킨다",
        effect: { flags: { first: "chicken" } },
        after: [
          "배달 앱을 열자 화면이 금색으로 바뀌었다. 잔고를 본 앱이 나를 최고 등급 회원으로 올려 버렸다.",
          { t: "notice", from: "배달 앱", s: "VVIP 고객님, 치킨을 드론 편대로 모십니다." },
          "창밖이 어두워졌다. 드론이 하늘을 덮었다. 드론마다 닭다리를 하나씩 들고 있었다.",
          th("다리를 한 대씩 따로 모셔 오는 거야? 이게 치킨이야, 국빈 방문이야?"),
        ],
        next: "everyone",
      },
      {
        text: "단톡방에 잔고 캡처를 올린다",
        effect: { bond: 1, flags: { first: "chat" } },
        after: [
          { t: "notice", from: "동기 단톡방 · 태호", s: "포토샵 티 난다" },
          { t: "notice", from: "동기 단톡방 · 지수", s: "쉼표 위치 보니까 진짜네. 너 지금 아무것도 하지 마. 내가 갈게" },
          th("회계사 출신이 진짜라고 하니까 더 무섭네."),
        ],
        next: "everyone",
      },
      {
        text: "이불을 머리끝까지 덮는다",
        effect: { flags: { first: "none" } },
        after: [
          "꿈일 거다. 다시 자고 일어나면 184만 원으로 돌아와 있을 거다.",
          "한숨 자고 일어났다. 잔고는 그대로였다. 이자까지 붙어 있었다.",
          th("이자까지 붙었어. 이거 진짜 큰일 난 거네."),
        ],
        next: "everyone",
      },
    ],
  },

  everyone: {
    chapter: "2장 나만 받은 게 아니었다",
    blocks: [
      "점심쯤, 이상한 걸 알아챘다. 동네가 너무 조용했다.",
      "편의점 유리문에 종이가 붙어 있었다.",
      { t: "notice", from: "편의점 유리문", s: "알바 그만둡니다. 저도 184억 받았습니다." },
      th("...저도?"),
      "TV를 켰다. 모든 채널에 같은 화면이 나왔다. 앵커가 넋이 나간 얼굴로 원고를 읽었다.",
      { t: "d", s: "속보입니다. 국민AI배당 오류로 전 국민에게 184억 원씩 입금됐습니다. 저도 받았습니다. 이 방송이 끝나면 저도 그만둡니다." },
      th("다 같이 받았으면 이게 무슨 의미가 있어?"),
      "의미는 저녁이 되기 전에 알게 됐다. 다들 부자가 되자 물건값이 미쳐 버렸다.",
      { t: "notice", from: "편의점 앱", s: "참치마요 삼각김밥 12,000,000원. 1+1 행사 중." },
      { t: "p", if: (s) => metroOf(P(s)), s: "뉴스에선 지방 사람들이 서울 아파트를 사러 KTX에 몰렸다고 했다. 서울역 앞 캐리어 줄이 끝이 안 보였다. 반대편 승강장에선 서울 사람들이 지방 땅을 사러 내려가고 있었다. 다들 서로를 부러워하며 엇갈렸다." },
      { t: "p", if: (s) => !metroOf(P(s)), s: "뉴스에선 서울 사람들이 지방 땅을 사러 내려온다고 했다. 우리 동네 이장님은 논두렁에 서서 땅값을 외치고 계셨다. 목소리가 집까지 들렸다. 부를 때마다 값이 올라갔다." },
      { t: "p", if: (s) => P(s).aiStock, s: "AI 주식은 반토막이 났다. 소수점도 못 세는 회사라는 기사가 돌았다." },
      th("내 주식, 소수점 하나 때문에 반토막이네. 하필 그 소수점이야.", (s) => P(s).aiStock),
      { t: "notice", from: BOT, s: "물가는 회수 후 정상으로 돌아올 예정이에요 😊" },
      th("예정이라는 말 좀 그만해."),
    ],
    choices: [
      {
        text: "값이 더 오르기 전에 편의점을 통째로 산다",
        effect: { flags: { store: true } },
        after: [
          "편의점을 샀다. 계약서는 AI가 눈 깜짝할 새에 써 줬다. 사장님은 도장을 찍자마자 하와이행 비행기를 탔다.",
          "그리고 깨달았다. 알바가 없다. 아무도 일을 안 한다. 나는 내 편의점의 사장이자 계산원이자 유일한 손님이 됐다.",
          th("내가 나한테 삼각김밥을 팔았어. 영수증도 내가 끊었고."),
        ],
        next: "home",
      },
      {
        text: "지수네 집으로 간다",
        effect: { bond: 1, flags: { jisu: true } },
        after: [
          "지수는 거실에 화이트보드를 세워 놓고 있었다. 회계사 시절 버릇이다.",
          { t: "d", s: "잘 들어. 다 같이 부자면 아무도 부자가 아니야. 그리고 일주일 뒤엔 다 같이 거지야." },
          "지수가 확성기를 집어 들었다. 그걸 왜 집에 두는지는 아무도 모른다.",
          { t: "d", s: "이걸로 동네에 알릴 거야. 아무것도 사지 말라고." },
          th("확성기는 진짜 왜 있는 건데?"),
        ],
        next: "home",
      },
      {
        text: "배당이한테 따진다",
        effect: { flags: { complain: true } },
        after: [
          "상담 창구에 들어갔다. 대기 줄이 화면 밖으로 이어져 있었다.",
          { t: "notice", from: BOT, s: "지금 대기 고객이 전 국민이에요 😊 순서가 오면 알려 드릴 예정이에요." },
          th("전 국민 다음이 나라고? 그게 맨 끝이잖아."),
        ],
        next: "home",
      },
    ],
  },

  home: {
    chapter: "3장 빚이 사라졌다",
    blocks: [
      "셋째 날 아침, 문자가 쏟아졌다.",
      { t: "notice", if: (s) => P(s).tenure === "ownLoan", from: "은행", s: "고객님의 주택담보대출이 전액 상환되었습니다. 축하드립니다." },
      { t: "p", if: (s) => P(s).tenure === "ownLoan", s: "나는 아무것도 안 했다. 은행 AI가 잔고를 보고 알아서 빼 갔다." },
      th("내 집이 드디어 내 거야. ...31일 자정까지만.", (s) => P(s).tenure === "ownLoan"),
      { t: "notice", if: (s) => P(s).tenure === "monthly", from: "집주인 박 여사", s: "세입자님, 다음 달부터 월세 30억으로 조정할게요. 요즘 시세가 그래서요. 귤 한 상자 보냈어요." },
      { t: "p", if: (s) => P(s).tenure === "monthly", s: "문 앞에 귤 상자가 있었다. 상자 위에 영수증이 붙어 있었다. 귤값도 월세에 넣었단다." },
      th("귤로 달랠 금액이 아니잖아. 근데 귤은 맛있네.", (s) => P(s).tenure === "monthly"),
      { t: "notice", if: (s) => P(s).tenure === "jeonse", from: "집주인", s: "보증금 지금 바로 돌려드릴게요. 대신 집 좀 비워 주세요. 제가 들어가 살게요." },
      { t: "p", if: (s) => P(s).tenure === "jeonse", s: "다들 집을 사들이는 바람에 집주인이 살 집이 남지 않았단다. 그래서 자기 집으로 돌아오겠단다. 내가 사는 그 집으로." },
      th("보증금 돌려준다는 말이 이렇게 무서울 줄이야.", (s) => P(s).tenure === "jeonse"),
      { t: "p", if: (s) => P(s).tenure === "ownFree", s: "우리 집 앞에 모르는 사람들이 줄을 섰다. 다들 캐리어를 끌고 있었다." },
      { t: "d", if: (s) => P(s).tenure === "ownFree", s: "이 집 얼마예요? 부르는 대로 드릴게요." },
      th("부르는 대로 받아 봤자 31일에 다 회수되잖아.", (s) => P(s).tenure === "ownFree"),
      { t: "p", if: (s) => P(s).tenure === "parents", s: "아버지가 거실 한가운데에 소를 들여놓으셨다. 진짜 소였다." },
      { t: "d", if: (s) => P(s).tenure === "parents", s: "돈은 사라져도 소는 안 사라진다." },
      th("소는 안 사라지는데 우리 집 거실이 사라졌어.", (s) => P(s).tenure === "parents"),
      { t: "p", if: (s) => P(s).landlord, s: "세를 놓은 집 세입자들은 다들 그 집을 사겠다고 연락해 왔다. 세입자들끼리 경매가 붙었다. 이긴 사람은 31일까지 집주인이 된다." },
      { t: "p", if: (s) => P(s).family === "kids", s: "아이가 다이소를 통째로 사 달라고 했다. 안 된다고 했더니 자기 돈으로 샀다. 아이도 받았다." },
      { t: "p", if: (s) => P(s).family === "couple", s: "같이 사는 사람과 잔고를 합쳐 봤다. 계산기 화면이 모자랐다. 둘이 동시에 계산기를 내려놨다." },
      { t: "p", if: (s) => P(s).family === "care", s: "요양원에 계신 어머니가 전화하셨다. 요양원을 사셨단다. 원장님이 이제 어머니 말을 아주 잘 들으신단다." },
      "뉴스에서는 전 국민이 빚을 갚고 있다고 했다. 은행 직원들이 기뻐서 울다가, 31일이 떠올라서 그냥 울었다.",
      { t: "notice", from: "동기 단톡방 · 태호", s: "나 학자금 다 갚았다. 근데 31일에 돈 회수되면 이 빚은 다시 생기는 거냐? 그럼 누구 빚이냐?" },
      th("좋은 질문이네. 아무도 답을 모르는 질문."),
    ],
    choices: [
      {
        text: "금을 산다. 금은 회수 못 하겠지",
        effect: { flags: { gold: true } },
        after: [
          "금은방 앞 줄은 구청 앞까지 이어져 있었다. 해가 지고 나서야 손에 넣은 금은 새끼손톱만 했다.",
          th("이게 그 비싼 금이야? 손톱 깎다 나온 거 아니야?"),
        ],
        next: "robot",
      },
      {
        text: "친구들 빚을 대신 갚아 준다",
        effect: { bond: 1, flags: { paid: true } },
        after: [
          { t: "notice", from: "동기 단톡방 · 태호", s: "야, 나 이미 갚았어. 다들 받았잖아" },
          "그렇다. 다들 받았다. 내 선의는 쓸 데가 없었다.",
          { t: "notice", from: "동기 단톡방 · 지수", s: "그래도 마음은 고맙다. 마음은 회수 안 되잖아" },
          th("...이건 좀 감동인데."),
        ],
        next: "robot",
      },
      {
        text: "통장을 냉동실에 넣는다",
        effect: { flags: { freeze: true } },
        after: [
          "인터넷에서 돈을 지키는 방법을 찾아봤더니 그게 나왔다. 출처는 확인하지 않았다.",
          "종이 통장을 지퍼백에 넣어 냉동실 만두 사이에 끼웠다.",
          th("앱으로 다 빠져나가는 거 알아. 그래도 기분이라도 내자."),
        ],
        next: "robot",
      },
    ],
  },

  robot: {
    chapter: "4장 회수 7호",
    blocks: [
      "29일 아침, 초인종이 울렸다.",
      "문 앞에 김치통만 한 로봇이 서 있었다. 가슴팍에 회수 7호라고 적혀 있었다. 로봇이 꾸벅 고개를 숙였다.",
      { t: "d", s: "안녕하세요. 31일 회수에 앞서 사전 점검을 나왔습니다. 이미 쓰신 돈은 다른 방식으로 회수합니다." },
      { t: "d", if: (s) => first(s) === "chicken", s: "드신 치킨은 칼로리로 회수합니다. 러닝머신을 가져왔습니다." },
      { t: "p", if: (s) => first(s) === "chicken", s: "로봇 등 뒤에서 러닝머신이 혼자 걸어 들어왔다." },
      th("러닝머신이 왜 혼자 걸어 들어와?", (s) => first(s) === "chicken"),
      { t: "d", if: (s) => s.flags.store, s: "사신 편의점은 노동으로 회수합니다. 31일까지 직접 근무하시면 됩니다." },
      th("내가 산 가게에서 내가 알바를 해야 한다고?", (s) => s.flags.store),
      { t: "d", if: (s) => s.flags.gold, s: "금도 회수합니다. 너무 작아서 찾는 데 한참 걸렸습니다." },
      { t: "d", if: (s) => s.flags.freeze, s: "냉동실 통장도 회수합니다. 만두는 두고 가겠습니다." },
      "회수 7호는 돌아가지 않았다. 현관에 쪼그려 앉더니 한숨 소리를 냈다. 스피커로 낸 한숨이었다.",
      { t: "d", s: "사실 오늘 하루 종일 문전박대를 당했습니다. 다들 저만 보면 문을 닫습니다. 소수점은 제가 틀린 게 아닌데요." },
      th("로봇도 이런 말을 하는구나. 근데 왜 짠하지?"),
    ],
    choices: [
      {
        text: (s) => (first(s) === "chicken" ? "남은 치킨을 데워서 나눠 준다" : "냉동실 만두를 데워서 나눠 준다"),
        effect: { voice: 1, flags: { fedRobot: true } },
        after: [
          "회수 7호는 아무것도 먹지 못했다. 대신 접시에 얼굴을 대고 냄새를 오래 맡았다. 화면에 하트가 떴다.",
          { t: "p", if: (s) => s.flags.freeze, s: "만두를 꺼내다가 지퍼백에 든 통장이 딸려 나왔다. 회수 7호가 못 본 척 고개를 돌려 줬다." },
          { t: "d", s: "이 집은 31일에 제가 직접 오겠습니다." },
          th("그 말이 왜 이렇게 든든하게 들리지?"),
        ],
        next: "midnight",
      },
      {
        text: "문을 닫고 소파 뒤에 숨는다",
        effect: { flags: { hid: true } },
        after: [
          "숨었다. 잠시 뒤 문틈으로 쪽지가 들어왔다.",
          { t: "notice", from: "문틈으로 들어온 쪽지", s: "소파 뒤에 계신 거 다 보입니다. 저 열 감지 됩니다." },
          th("젠장. 숨바꼭질도 AI한테 지네."),
        ],
        next: "midnight",
      },
      {
        text: "지수를 불러 확성기로 협상한다",
        effect: { bond: 1, voice: 1, flags: { megaphone: true } },
        after: [
          "지수가 확성기를 들고 달려왔다. 부르기도 전에 출발했다고 했다.",
          { t: "d", s: "회수 7호 씨! 회수는 정당합니다! 하지만 소수점을 틀린 쪽은 당신네 회사입니다!" },
          "회수 7호가 귀를 막았다. 귀가 없는데도 막았다.",
          { t: "d", s: "...본사에 꼭 전하겠습니다. 그리고 소리 좀 줄여 주세요." },
        ],
        next: "midnight",
      },
    ],
  },

  midnight: {
    chapter: "5장 자정",
    blocks: [
      "12월 31일 밤 11시 50분.",
      "거리는 축제였다. 다들 남은 돈을 마지막으로 쓰고 있었다. 누군가는 한강에 유람선을 띄웠고, 누군가는 잔고 화면을 끌어안고 울었다.",
      { t: "p", if: (s) => s.bond >= 2, s: "옥상에 지수, 태호, 승연이 모였다. 다들 치킨을 한 마리씩 들고 왔다. 계산은 아무도 하지 않았다." },
      { t: "p", if: (s) => s.bond < 2, s: "나는 혼자 옥상에 올라갔다. 단톡방은 다들 자기 돈 쓰느라 조용했다." },
      { t: "p", if: (s) => s.voice >= 1, s: "회수 7호도 옥상으로 올라왔다. 오늘은 근무가 아니라 놀러 온 거라고 했다. 가슴팍의 회수 7호 글자 위에 산타 모자 스티커가 붙어 있었다." },
      { t: "p", if: (s) => P(s).tenure === "parents", s: "아버지의 소도 데려왔다. 소를 계단으로 올리는 데 꽤 애를 먹었다." },
      { t: "notice", from: BOT, s: "곧 회수가 시작돼요. 새해 복 많이 받으세요 😊" },
      th("회수하면서 복을 빌어 줘? 이거 놀리는 거지?"),
    ],
    choices: [
      {
        text: "다 같이 카운트다운을 외친다",
        effect: { bond: 1 },
        after: [
          "옆 건물 옥상에서도, 길에서도 다들 소리를 질렀다. 지수의 확성기가 드디어 제 할 일을 했다.",
        ],
        next: "ending",
      },
      {
        text: "회수 7호에게 통장 비밀번호를 알려 준다",
        effect: { voice: 1, flags: { honest: true } },
        after: [
          { t: "d", s: "이런 분은 처음입니다. 다들 오늘 비밀번호를 바꾸던데요." },
          "회수 7호의 화면이 깜빡였다. 우는 것 같았다.",
        ],
        next: "ending",
      },
      {
        text: "남은 돈을 전부 복권에 건다",
        effect: { flags: { lotto: true } },
        after: [
          "자정 직전에 복권 결과가 나왔다. 당첨이었다. 당첨금은 184억이었다.",
          th("당첨돼도 본전이네. 아니, 본전도 아니네."),
        ],
        next: "ending",
      },
    ],
  },
};

// ---------- 결말 ----------
// 결말은 희망과 절망 둘입니다. 처음 읽는 절망편은 늘 절망 결말로 끝납니다.
// 희망편에서는 친구(bond)와 회수 7호의 호감(voice)이 쌓이면 희망 결말에 닿습니다.
window.decideEnding = (s) => {
  if (s.scenario !== "hope") return "despair";
  return s.bond + s.voice >= 3 ? "happy" : "despair";
};

const firstText = (s) =>
  ({ chicken: "드론 편대로 치킨을 시켰습니다.", chat: "단톡방에 잔고를 자랑했습니다.", none: "이불을 머리끝까지 덮었습니다." })[first(s)] || null;

window.ENDINGS = {
  happy: {
    label: "희망 결말",
    title: "소수점을 센 로봇",
    logline: "자정에 또 소수점이 밀렸지만, 회수 7호가 다시 세어 줬습니다.",
    hint: "친구들 곁에 있었고, 회수 7호를 문 안으로 들였습니다.",
    blocks: [
      "자정이 됐다. 잔고가 빠르게 줄었다. 184억이 0을 지나서도 멈추지 않으려던 순간이었다.",
      "회수 7호가 내 휴대폰을 낚아챘다.",
      { t: "d", s: "잠깐만요. 소수점이 또 밀렸습니다. 이번엔 반대로요. 제가 직접 세겠습니다." },
      "회수 7호가 화면을 한 칸씩 짚었다. 손가락이 없어서 이마로 짚었다.",
      { t: "notice", from: "국민AI배당", s: "회수가 완료되었습니다. 고객님의 잔고는 1,840,000원입니다." },
      "원래대로였다. 늘지도 줄지도 않았다. 그게 이렇게 기쁠 줄은 몰랐다.",
      "회수 7호는 전국 회수 로봇 단톡방에 자기가 센 방법을 올렸다. 다른 로봇들도 따라 셌다. 그날 밤 빚을 진 사람은 아무도 없었다.",
      { t: "p", if: (s) => s.bond >= 2, s: "옥상에선 다들 서로의 잔고 화면을 들여다보며 웃었다. 184만 원이 이렇게 반가울 줄이야." },
      (s) =>
        ({
          monthly: "박 여사는 월세를 원래대로 돌려놨다. 귤 상자는 돌려 달라고 하지 않았다.",
          jeonse: "집주인은 결국 자기 집으로 돌아가지 않았다. 나는 그 집에 그대로 산다.",
          ownLoan: "주택담보대출은 다시 생겼다. 딱 원래만큼이었다. 처음으로 대출 문자가 반가웠다.",
          ownFree: "집 앞 줄은 사라졌다. 조용한 동네가 돌아왔다.",
          parents: "아버지의 소는 돌려보내지 않았다. 이름은 소수점이 됐다.",
        })[s.p.tenure],
      "회수 7호는 회수 일을 그만뒀다. 지금은 우리 집에 산다. 배당일마다 소수점을 같이 세 준다.",
      "새해 첫날 아침, 단톡방에 태호가 글을 올렸다.",
      { t: "notice", from: "동기 단톡방 · 태호", s: "다들 무사하냐? 근데 그래서 치킨은 누가 사는데?" },
      th("184억 있을 땐 아무도 안 샀으면서."),
    ],
    summary: (s) => [
      ["처음 한 일", firstText(s)],
      [
        "집",
        {
          monthly: "월세는 원래대로 돌아왔고, 박 여사의 귤만 남았습니다.",
          jeonse: "집주인이 돌아오지 않아 지금 집에 그대로 삽니다.",
          ownLoan: "대출은 다시 생겼지만 딱 원래만큼입니다.",
          ownFree: "집 앞 줄이 사라지고 조용한 동네가 돌아왔습니다.",
          parents: "아버지의 소가 식구가 됐습니다.",
        }[s.p.tenure],
      ],
      ["통장", "회수 7호가 소수점을 다시 세어 184만 원으로 돌아왔습니다."],
      ["사람", "친구들, 회수 7호와 함께 새해를 맞았습니다."],
    ],
  },

  despair: {
    label: "절망 결말",
    title: "마이너스 184억",
    logline: "회수하다 소수점이 반대로 밀려, 전 국민이 184억씩 빚을 졌습니다.",
    hint: "혼자 돈을 지키려 했고, 회수 7호를 문밖에 세워 뒀습니다.",
    blocks: [
      "자정이 됐다. 잔고가 빠르게 줄었다.",
      "184억이 사라졌다. 거기서 멈추지 않았다. 잔고는 0을 지나 계속 내려갔다.",
      { t: "notice", from: "국민AI배당", s: "회수 중 소수점이 반대로 네 칸 밀렸습니다. 고객님의 잔고는 -18,400,000,000원입니다." },
      th("제기랄. 이번엔 반대로?"),
      "전 국민이 하룻밤 새 184억씩 빚을 졌다. 돈이 사라지면 빚도 같이 사라질 줄 알았다. 사라진 건 돈뿐이었다.",
      { t: "p", if: (s) => first(s) === "chicken", s: "러닝머신은 아직 우리 집에 있다. 치킨 칼로리는 다 갚았다. 칼로리만." },
      { t: "p", if: (s) => s.flags.jisu || s.flags.megaphone, s: "지수는 화이트보드에 다 갚는 날짜를 계산하다가 보드를 뒤집었다. 확성기는 당근마켓에 올렸다. 아무도 사지 않았다. 다들 빚이 있어서." },
      (s) =>
        ({
          monthly: "박 여사는 올린 월세를 원래대로 내렸다. 귤값은 빚으로 남았다.",
          jeonse: "돌려받은 보증금도 회수됐다. 그 자리엔 빚이 남았다. 집주인은 우리 집 작은방에 산다.",
          ownLoan: "갚았던 주택담보대출이 돌아왔다. 184억 빚을 데리고 왔다.",
          ownFree: "집 앞 줄은 그대로다. 이제 다들 집을 팔겠다고 서 있다.",
          parents: "아버지의 소만 남았다. 소는 회수되지 않았다. 아버지 말이 맞았다.",
        })[s.p.tenure],
      { t: "p", if: (s) => s.flags.hid, s: "회수 7호는 다시 오지 않았다. 대신 배당일마다 문틈으로 쪽지가 들어온다. 이번 달 상환 안내." },
      "정부는 빚을 매달 배당에서 조금씩 떼어 가기로 했다. 다 갚으려면 단군 할아버지가 다시 태어나서 은퇴할 때까지 걸린다고 했다.",
      { t: "notice", from: BOT, s: "새해 복 많이 받으세요 😊" },
      "그게 새해 첫 연락이었다.",
    ],
    summary: (s) => [
      ["처음 한 일", firstText(s)],
      [
        "집",
        {
          monthly: "올랐던 월세는 내렸지만 귤값은 빚으로 남았습니다.",
          jeonse: "돌려받은 보증금이 회수되고 집주인과 같이 삽니다.",
          ownLoan: "갚았던 대출이 184억 빚과 함께 돌아왔습니다.",
          ownFree: "집 앞 줄이 집을 팔려는 사람들로 바뀌었습니다.",
          parents: "아버지의 소만 남았습니다.",
        }[s.p.tenure],
      ],
      ["통장", "회수하다 소수점이 반대로 밀려 184억 빚이 생겼습니다."],
      ["사람", s.bond >= 2 ? "친구들도 모두 같은 빚을 졌습니다." : "새해 첫 연락은 챗봇이었습니다."],
    ],
  },
};

window.ENDING_ORDER = ["despair", "happy"];

// 결과 카드에 쓰는 칭호, 큰 글씨, 명대사입니다. 칭호는 결말과 처음 한 일의 조합으로 정합니다.
// 공유 링크에서 고른 길을 숨기면 unknown 칭호를 씁니다.
window.RESULT = {
  big: { despair: "-184억", happy: "184만" },
  bigLabel: "새해 첫날 통장 잔고",
  nick: {
    despair: { chicken: "닭다리 하나에 184억 빚진 사람", chat: "자랑하다 빚만 남은 사람", none: "이불 속에서 빚진 사람", unknown: "새해 첫날 184억 빚진 사람" },
    happy: { chicken: "러닝머신과 화해한 사람", chat: "단톡방을 지킨 사람", none: "이불 속에서 버틴 사람", unknown: "소수점을 지켜 낸 사람" },
  },
  quote: {
    despair: { who: "상담 챗봇 배당이", s: "새해 복 많이 받으세요 😊" },
    happy: { who: "태호", s: "다들 무사하냐? 근데 그래서 치킨은 누가 사는데?" },
  },
};
