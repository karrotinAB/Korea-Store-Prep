import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, initializeAuth, inMemoryPersistence, onAuthStateChanged, signInWithEmailAndPassword, signOut, createUserWithEmailAndPassword,
  sendPasswordResetEmail, updatePassword, reauthenticateWithCredential, EmailAuthProvider } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, doc, addDoc, setDoc, updateDoc, deleteDoc, onSnapshot, query, orderBy, where, limit,
  writeBatch, serverTimestamp, arrayUnion, arrayRemove, deleteField, getDocs, getDoc, getCountFromServer, startAfter, documentId
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
// 지금 브라우저가 쓰는 app.js 버전: 화면 맨 아래 저작권 옆에 보임 (예전 파일을 쓰는지 확인용 · index.html의 ?v=와 같게)
const APP_VER = '20261229a';
document.querySelector('.copyright')?.append(` · ver ${APP_VER}`);
import { getStorage, ref as sRef, uploadBytes, getDownloadURL, deleteObject } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js";

// ★ 국내용 Firebase 프로젝트 설정값 (README 1단계). Firebase 콘솔 → 프로젝트 설정 → 내 앱(웹)의 firebaseConfig를 그대로 붙여넣기
//   Global Opening Prep와 데이터(POG·도면·매장)가 섞이지 않도록 새 프로젝트를 쓰세요
const firebaseConfig = {
  apiKey: "AIzaSyB-NK3AqrszXFBpFe5Nk9CB6cdtr4S5y7g",
  authDomain: "korea-store-prep.firebaseapp.com",
  projectId: "korea-store-prep",
  storageBucket: "korea-store-prep.firebasestorage.app",
  messagingSenderId: "1091211185066",
  appId: "1:1091211185066:web:978bec6c5b5cd513fa39d3"
};
const FB_READY = !firebaseConfig.apiKey.startsWith('여기에');

const fbApp = initializeApp(firebaseConfig);
const auth = getAuth(fbApp);
const db = getFirestore(fbApp);
const st = getStorage(fbApp);

/* ---------- 공통 ---------- */
// 국내용: 영어 번역·바이어·집기도면·초도 계산은 없음. 용어 사전은 POG 입력칸 선택지(한국어)로만 씀
const CATS = ['매대타입', '고리타입', '선반/파이프', '집기'];
// 계정 레벨. roles/{이메일} 문서가 없으면 'none' (아무것도 못 봄)
// 보기는 모두 가능. 편집은 VMD팀 = 도면만, POG팀 = POG만, MD = 피드백 POG 메모만. 매장 등록·바코드·용어 사전 고치기·계정은 관리자
const LEVELS = { admin: '관리자', pog: 'POG팀', vmd: 'VMD팀', md: 'MD', finder: '제품 찾기만', none: '권한 없음', blocked: '접속 막힘' };
const ASSIGNABLE = ['admin', 'pog', 'vmd', 'md', 'finder'];
// 레벨마다 볼 수 있는 화면(views)과 편집할 수 있는 부분(edit). 진짜 차단은 firestore.rules / storage.rules가 함
const STAFF_VIEWS = ['home', 'stores', 'barcodes', 'drawing', 'dw-up', 'dw-online', 'pog-home', 'pog-make', 'pog-online', 'pog-fb', 'glossary', 'finder'];
const ALL_EDIT = ['stores', 'barcodes', 'drawing', 'pog-make', 'pog-fb', 'glossary', 'glossary-add', 'glossary-make'];
// glossary-add = 용어 사전에 새 이름 넣기만, glossary-make = 선반/파이프·집기 '제작필요' 체크만 (POG팀: POG 만들 때 씀)
const ACCESS = {
  admin: { views: [...STAFF_VIEWS, 'accounts'], edit: ALL_EDIT },
  pog: { views: STAFF_VIEWS, edit: ['pog-make', 'glossary-add', 'glossary-make'] },
  vmd: { views: STAFF_VIEWS, edit: ['drawing'] },
  md: { views: STAFF_VIEWS, edit: ['pog-fb'] },
  finder: { views: ['finder'], edit: [] }, // 매장 계정: 제품 찾기만 (최종본만 읽음)
  none: { views: [], edit: [] },    // 관리자가 만들지 않은(레벨 문서가 없는) 계정: 아무것도 못 봄
  blocked: { views: [], edit: [] }, // 관리자가 접속을 막은 계정
};
const access = () => ACCESS[state.level] || ACCESS.none;
const canSee = v => access().views.includes(v);
const canEdit = area => access().edit.includes(area);
const isStaff = () => canSee('glossary'); // 내부 직원 (작성 중 POG·용어 사전을 볼 수 있음)
function applyAccess() {
  $$('[data-view], [data-go]').forEach(el => el.classList.toggle('hidden', !canSee(el.dataset.view || el.dataset.go)));
  $$('[data-edit]').forEach(el => el.classList.toggle('hidden', !canEdit(el.dataset.edit)));
  $('#subnav').classList.toggle('hidden', !canSee('pog-make'));
  $('#subnav-dw').classList.toggle('hidden', !canSee('dw-up'));
  $$('.tiles').forEach(t => t.classList.toggle('few', [...t.children].filter(c => c.classList.contains('tile') && !c.classList.contains('hidden')).length <= 2));
  $$('[data-staff]').forEach(el => el.classList.toggle('hidden', !isStaff()));
  $$('[data-admin]').forEach(el => el.classList.toggle('hidden', state.level !== 'admin')); // 관리자만 보이는 버튼
}
const CANVAS_W = 558, CANVAS_H = 930; // 폭 = 페이지 794 - 여백 28 - 간격 12 - 집기 칸 196 (양옆 빈 여백 없이 · 사용자)
// 집기 칸을 아래로 (가로) 놓은 페이지: 그림은 넓게·낮게 (사용자: 집기 입력 칸 세로/가로)
const CANVAS_HW = 766, CANVAS_HH = 720; // 폭 = 페이지 794 - 여백 28

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}
let toastTimer;
function toast(msg, action) { // action = [버튼 글자, 누르면 할 일] (예: 되돌리기)
  const t = $('#toast'); t.replaceChildren(msg);
  if (action) t.append(h('button', { class: 'toast-act', onclick: () => { t.classList.remove('on'); action[1](); } }, action[0]));
  t.classList.add('on'); t.classList.toggle('act', !!action);
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), action ? 7000 : 2600);
}
// 예 / 아니오 창 (닫으면 null)
function askYesNo(title, text) {
  return new Promise(res => {
    let done = false; const fin = v => { if (done) return; done = true; close(); res(v); };
    const close = modal(h('div', { class: 'yn-pop' }, h('h3', {}, title), text ? h('p', { class: 'mut', style: 'white-space:pre-line' }, text) : null,
      h('div', { class: 'modal-act' }, h('button', { class: 'btn ghost', onclick: () => fin(false) }, '아니오'), h('button', { class: 'btn primary', onclick: () => fin(true) }, '예'))));
    const bg = $$('#modal-root .modal-bg').at(-1); bg?.addEventListener('click', e => { if (e.target === bg) fin(null); });
    bg?.querySelector('.modal-x')?.addEventListener('click', () => fin(null));
  });
}
function modal(content, { wide = false } = {}) {
  const root = $('#modal-root');
  const close = () => wrap.remove();
  const wrap = h('div', { class: 'modal-bg', onclick: e => { if (e.target === wrap) close(); } },
    h('div', { class: 'modal' + (wide ? ' wide' : '') },
      h('button', { class: 'modal-x', onclick: close }, '×'), content));
  root.append(wrap);
  return close;
}
const catName = t => (t || '').replace(/^\d+\s*/, '');
/* 팀별 담당자 (사용자: PPT·PDF 페이지 머리줄 오른쪽에 '팀명 파트담당자(직급) 팀장(팀장)').
   settings/teamMgrs = { rows: [[팀, 담당파트, 담당자], …] } — POG팀·관리자가 고침. 없으면 아래 기본 목록(담당자 엑셀) */
const TEAM_MGR_DEFAULT = [["디자인지제", "달력/스케쥴러", "윤석재 팀장"], ["디자인지제", "쇼핑백", "윤석재 팀장"], ["디자인지제", "지함", "윤석재 팀장"], ["디자인지제", "포장지", "윤석재 팀장"], ["디자인지제", "크리스마스 카드/연하장", "윤석재 팀장"], ["디자인지제", "카드/편지지/봉투", "정현영 주임"], ["디자인지제", "스티커", "정현영 주임"], ["디자인지제", "앨범", "정현영 주임"], ["디자인지제", "포장소품", "정현영 주임"], ["디자인지제", "점착메모지", "송민지 MD"], ["디자인지제", "파일", "송민지 MD"], ["디자인지제", "노트/컬러링북/드로잉북", "송민지 MD"], ["디자인지제", "메모수첩, 기타 지제류", "송민지 MD"], ["디자인지제", "아동문구(아동노트, 아동스티커 등)", "송민지 MD"], ["패션잡화", "우산", "이윤희 팀장"], ["패션잡화", "인형/인형키링", "남우송 주임"], ["패션잡화", "목쿠션/방석/담요", "남우송 주임"], ["패션잡화", "양말/스타킹", "남우송 주임"], ["패션잡화", "겨울 시즌용품", "남우송 주임"], ["패션잡화", "X-MAS 시즌용품", "남우송 주임"], ["패션잡화", "SS/FW의류 (유니폼 포함)", "남우송 주임"], ["패션잡화", "필통", "박수현 MD"], ["패션잡화", "파우치", "박수현 MD"], ["패션잡화", "가방/모자", "박수현 MD"], ["패션잡화", "인형소품", "박수현 MD"], ["패션잡화", "여름 시즌용품", "박수현 MD"], ["패션잡화", "할로윈 시즌용품", "박수현 MD"], ["패션잡화", "지갑", "이선아 MD"], ["패션잡화", "사출카드케이스, 포토카드케이스", "이선아 MD"], ["패션잡화", "마스크", "이선아 MD"], ["패션잡화", "여행용품", "이선아 MD"], ["패션잡화", "헤어밴드/수면안대", "이선아 MD"], ["패션잡화", "와펜/뱃지/팔찌", "이선아 MD"], ["패션잡화", "노트북파우치", "이선아 MD"], ["디지털/문화(디지털)", "충전기기", "김원필 팀장"], ["디지털/문화(디지털)", "PC주변기기", "임정은 대리"], ["디지털/문화(디지털)", "이어폰/음향기기", "이준영 MD"], ["디지털/문화(디지털)", "스마트기기/키오스크/가챠기기", "손예원 MD"], ["디지털/문화(디지털)", "모바일/차량용 ACC", "손예원 MD"], ["디지털/문화(디지털)", "카메라/필름/프린터", "손예원 MD"], ["디지털/문화(디지털)", "K-POP", "손예원 MD"], ["홈&라이프", "가습기/ 미니청소기/보풀제거기/기타가전", "대지혜 팀장"], ["홈&라이프", "청소/욕실/정리함(리템,휴지통등)", "대지혜 팀장"], ["홈&라이프", "액자/공병류", "대지혜 팀장"], ["홈&라이프", "시계", "대지혜 팀장"], ["홈&라이프", "슬리퍼", "윤서인 주임"], ["홈&라이프", "프래그런스(디퓨져/방향제/캔들/섬유향수)", "윤서인 주임"], ["홈&라이프", "거울/브러쉬/인솔/라이터", "윤서인 주임"], ["홈&라이프", "헤어가전", "윤서인 주임"], ["홈&라이프", "조명", "홍석현 MD"], ["홈&라이프", "생활/위생소품 (구강/밴드/물티슈)", "홍석현 MD"], ["홈&라이프", "향수", "홍석현 MD"], ["홈&라이프", "마사지/헬스(체중계)/홈트", "홍석현 MD"], ["홈&라이프", "컵류(텀블러/머그/술잔)", "이희원 MD"], ["홈&라이프", "유아식기/기타 주방용품 일체", "이희원 MD"], ["생활잡화", "생활잡화 전반", "권경희 팀장"], ["생활잡화", "개인소품(교통카드, 온수팩, 도어사인 등)", "홍인소 주임"], ["생활잡화", "오락용품(밍싱, 추억의게임)", "홍인소 주임"], ["생활잡화", "아이디어(캔디머신, 심쿵펫, 말하는인형)", "홍인소 주임"], ["생활잡화", "시즌(크리스마스)", "홍인소 주임"], ["생활잡화", "개인소품(전자노트, 디피박스)", "홍인소 주임"], ["생활잡화", "생활소품(품수입, 수비니어)", "홍인소 주임"], ["생활잡화", "품(스티커, 메모지, 편지지, 카드, 봉투, 쇼핑백 등)", "홍인소 주임"], ["생활잡화", "패치매니아", "홍인소 주임"], ["생활잡화", "시즌(감사, 다이어리)", "홍인소 주임"], ["생활잡화", "자동차용품(주차알림판)", "최영규 MD"], ["생활잡화", "생활용품(건전지, 자물쇠, 금고, 공구)", "최영규 MD"], ["생활잡화", "생활소품(마우스패드, 키링/참류, 정리함, 케이스류)", "최영규 MD"], ["생활잡화", "핸드폰ACC(스마트홀더, 케이블바이트, 점착카드케이스)", "최영규 MD"], ["생활잡화", "시즌(여름)", "최영규 MD"], ["생활잡화", "품우산/우비", "성예지 MD"], ["생활잡화", "파티용품", "성예지 MD"], ["생활잡화", "디자인문구(산리오, 포켓몬, 몬치치, 리락쿠마)", "성예지 MD"], ["생활잡화", "아이디어(문답지)", "성예지 MD"], ["생활잡화", "오락용품(술게임)", "성예지 MD"], ["생활잡화", "시즌(할로윈)", "성예지 MD"], ["생활잡화", "디자인문구(산리오, 포켓몬, 몬치치, 리락쿠마 제외)", "권예린 MD"], ["생잡/뷰티&라이프", "화장품류(스킨/헤어/바디/색조) / 릴렉싱 패치", "이윤경 주임"], ["생잡/뷰티&라이프", "뷰티소품", "임지민 MD"], ["생잡/뷰티&라이프", "캐릭터헤어", "임지민 MD"], ["생잡/뷰티&라이프", "PET (애견,애묘)", "임지민 MD"], ["문구", "화방용품(DIY 포함)", "변은지 팀장"], ["문구", "필기구", "윤주원 주임"], ["문구", "필기구", "이유정 MD"], ["문구", "문구 (슬라임, 펀DIY, 데코덴, 레진 포함),오피스용품", "최지예 주임"], ["문구", "문구 (슬라임, 펀DIY, 데코덴, 레진 포함),오피스용품", "김승임 MD"], ["키덜트", "키덜트&식품 전체", "위요요 팀장"], ["키덜트", "각종 콜렉트카드(포켓몬카드 키오스크) / 소니엔젤 / 이치방쿠지", "안수지 주임"], ["키덜트", "굿즈(애니메이션,웹툰,게임 캐릭터etc) / 보드게임 및 각종 미니게임류", "김민지 주임"], ["키덜트", "스퀴시 / 완구(캐치티니핑) / 반프레스토", "권채윤 MD"], ["키덜트", "위탁판매상품 (DIY미니어처(대호 토이즈), 마리모, 제카JEKKA 블럭)", "권채윤 MD"], ["키덜트", "피규어", "권채윤 MD"], ["키덜트", "완구(RC카 / 모형 컬렉션 및 아동완구)", "유수현 MD"], ["키덜트", "위탁판매상품 (하비프러스 리멘트, 콜렉트카드 굿즈, 프라임위너스(adico), JLCC 플레잉카드/마술도구)", "유수현 MD"], ["식품", "롤리폴리 / 시즌식품", "김민지 주임"], ["식품", "일반식품", "박시은 MD"], ["상품개발실", "상품개발실", "이종일 팀장"], ["상품개발실", "상품개발실", "최혜윤 MD"], ["상품개발실", "상품개발실", "이상섭 MD"], ["상품개발실", "상품개발실", "백낙관 MD"], ["상품개발실", "상품개발실", "김현정 MD"], ["상품개발실", "상품개발실", "김영대 MD"], ["상품개발실", "상품개발실", "김영대 MD"]];
/* 세부 품목 → 담당파트 (사용자가 준 담당자 엑셀 Sheet2 세부 품목을 같은 팀 담당파트 중 가장 비슷한 것에 맞춤. 2026.12.04)
   POG 사이트 제품의 품목군(분류 '키즈뷰티_125_105_20'의 앞부분)이 이 품목과 같으면 그 담당파트의 담당자 (매대명으로 맞추는 것보다 먼저) */
const TEAM_ITEM_PART = [["디자인지제","달력/스케쥴러","(A)달력|(A)스케쥴러"],["디자인지제","쇼핑백","쇼핑백|타포린백"],["디자인지제","지함","지함/포장지(지함)"],["디자인지제","포장지","지함/포장지(포장지)"],["디자인지제","크리스마스 카드/연하장","(A)시즌(클카/연하장)"],["디자인지제","카드/편지지/봉투","카드|편지지|봉투|미니편지지아크릴|줄줄이(카드)|카드,엽서(수비니어)|봉투(수비니어)|인비테이션카드"],["디자인지제","스티커","스티커(일반스티커)|주차번호판(차량용스티커)|스티커(와펜스티커)|스티커(타투스티커)|씰스티커아크릴|스티커(마스킹스티커)|카드꾸미기스티커아크릴"],["디자인지제","앨범","앨범(기획매대)|앨범(본매대)"],["디자인지제","포장소품","포장소품|스타핑"],["디자인지제","점착메모지","ART점착메모(ART 점착메모지)|SYS점착메모(기본 점착메모지)|점착메모지(수비니어)"],["디자인지제","파일","화일(아트화일)|화일(거는화일)|화일(사입화일)|미니파일아크릴|줄줄이(서류정리용품)"],["디자인지제","노트/컬러링북/드로잉북","일반노트|스프링노트|(컬러링/드로잉)드로잉북|(컬러링/드로잉)컬러링북"],["디자인지제","메모수첩, 기타 지제류","메모수첩|메모수첩(기타지재)|메모수첩(수비니어)|(A)양식/서식류|색지아크릴"],["디자인지제","아동문구(아동노트, 아동스티커 등)","아동문구(아동노트)|아동문구(아동북)|아동문구(아동스티커)"],["패션잡화","우산","단우산(우산)|장우산|단우산(우양산)"],["패션잡화","인형/인형키링","인형|인형키링(소)|인형키링(중)"],["패션잡화","목쿠션/방석/담요","쿠션(목쿠션)|쿠션(방석)"],["패션잡화","양말/스타킹","양말"],["패션잡화","겨울 시즌용품","회전매대(겨울용품)"],["패션잡화","SS/FW의류 (유니폼 포함)","의류"],["패션잡화","필통","필통"],["패션잡화","파우치","파우치|미니키링파우치"],["패션잡화","가방/모자","가방(백팩)|가방(메신저백)|가방(미니가방)|가방(에코백)|모자|가방(줄줄이)"],["패션잡화","인형소품","인형소품"],["패션잡화","지갑","지갑(반지갑)|지갑(카드지갑)"],["패션잡화","사출카드케이스, 포토카드케이스","사출카드케이스|포토카드케이스"],["패션잡화","마스크","마스크|마스크스트랩"],["패션잡화","여행용품","여행|캐리어"],["패션잡화","헤어밴드/수면안대","수면안대|헤어밴드"],["패션잡화","와펜/뱃지/팔찌","와펜뱃지팔찌"],["패션잡화","노트북파우치","노트북케이스"],["디지털/문화(디지털)","충전기기","보조배터리|가정용충전기|차량용충전기|케이블"],["디지털/문화(디지털)","PC주변기기","게이밍ACC|게이밍마우스|게이밍키보드|일반마우스|일반키보드|USB/SD|허브리더기|공유기|(V)커스텀키캡(위드케이키)|게이밍헤드셋|키캡,키링"],["디지털/문화(디지털)","이어폰/음향기기","이어폰|BT이어폰|헤드폰|BT스피커|마이크"],["디지털/문화(디지털)","모바일/차량용 ACC","에어팟케이스|셀카봉/삼각대|차량용거치대|자바라거치대|(V)핸드폰케이스|맥세이프카드지갑|사입핸드폰케이스|(V)핸케(꼬부기)|(V)핸케(마이)|(V)핸케(신지모루)|(V)핸케(어프어프)|(V)핸케(에이치 스타일)|(V)핸케(케이스24)"],["디지털/문화(디지털)","카메라/필름/프린터","카메라기기|카메라(필름)|프린터기기"],["디지털/문화(디지털)","K-POP","(V)케이팝"],["홈&라이프","가습기/ 미니청소기/보풀제거기/기타가전","청소(미니청소기)|가습기|가전(주방)|멀티탭"],["홈&라이프","청소/욕실/정리함(리템,휴지통등)","청소(클리너류)|청소(세탁)|청소(청소소품)|청소(휴지통)|욕실후크|정리함|욕실용품(사입)|욕실용품(샤워타월)|리템|일반후크|화장품정리함"],["홈&라이프","액자/공병류","액자|화장품 용기(용기류)|화장품 용기(렌즈케이스)|화장품 용기(다용도케이스)|화장품 용기(향수공병)"],["홈&라이프","시계","벽시계|시계(아날로그)|시계(디지털)|스탑워치"],["홈&라이프","슬리퍼","슬리퍼(실내화)|슬리퍼(겨울)|슬리퍼(일반슬리퍼)|슬리퍼(욕실)|슬리퍼(여름)|지비츠"],["홈&라이프","프래그런스(디퓨져/방향제/캔들/섬유향수)","프래그런스(디퓨져)|프래그런스(방향제)|프래그런스(섬유향수)"],["홈&라이프","거울/브러쉬/인솔/라이터","아트인솔|라이터|탁상거울|휴대용거울|벽걸이거울|브러쉬|탱글엔젤|레인보우브러쉬|탱글티저"],["홈&라이프","헤어가전","헤어가전(고데기)|헤어가전(드라이기)"],["홈&라이프","조명","조명(스탠드)|조명(무드등)"],["홈&라이프","생활/위생소품 (구강/밴드/물티슈)","티슈/물티슈|기타 위생용품|칫솔살균기|구강|구강2(전동칫솔/기타잡화)|밴드/스팟패치"],["홈&라이프","향수","향수(제작)|향수(사입)"],["홈&라이프","마사지/헬스(체중계)/홈트","체중계|홈트(마사지)|마사지 디바이스|홈트(자세교정)|홈트(홈플레잉)|홈트(줄넘기)|홈트(아웃도어)|뷰티 디바이스(기기)"],["홈&라이프","컵류(텀블러/머그/술잔)","텀블러(스텐)|텀블러(일반)|텀블러(머그)|텀블러(술잔)"],["홈&라이프","유아식기/기타 주방용품 일체","유아식기|주방소품|제작수저|양은,분식|초콜릿몰드|수세미|제작도시락|식기|빨대/코스터|도시락꾸미기"],["생활잡화","개인소품(교통카드, 온수팩, 도어사인 등)","교통카드|도어사인"],["생활잡화","오락용품(밍싱, 추억의게임)","(추억)추억의게임|밍싱|(추억)게임기|(추억)미니카|(추억)버블/물총|(추억)말랑이|(추억)다트건/에어건|(추억)생잡완구|(추억)키캡키링"],["생활잡화","아이디어(캔디머신, 심쿵펫, 말하는인형)","말하는인형"],["생활잡화","시즌(크리스마스)","기획매대(크리스마스)"],["생활잡화","개인소품(전자노트, 디피박스)","전자노트"],["생활잡화","생활소품(품수입, 수비니어)","품수입(기타)|수비니어(생잡)|품수입(잡화류)|품수입(눈집게)"],["생활잡화","품(스티커, 메모지, 편지지, 카드, 봉투, 쇼핑백 등)","품스티커|품메모지|품앨범,파일|품쇼핑백|품 카드|알약편지지(미니벌집)"],["생활잡화","패치매니아","(V)패치매니아위탁"],["생활잡화","시즌(감사, 다이어리)","기획매대(감사)|시즌다이어리"],["생활잡화","자동차용품(주차알림판)","자동차용품|주차번호판"],["생활잡화","생활용품(건전지, 자물쇠, 금고, 공구)","건전지|자물쇠|공구|금고/저금통"],["생활잡화","생활소품(마우스패드, 키링/참류, 정리함, 케이스류)","기타케이스|마우스패드|키링/참류|정리함|카라비너"],["생활잡화","핸드폰ACC(스마트홀더, 케이블바이트, 점착카드케이스)","맥세이프카드지갑|핸드폰ACC|스마트홀더|전선정리,이어폰정리"],["생활잡화","품우산/우비","우비|우산"],["생활잡화","파티용품","파티용품"],["생활잡화","디자인문구(산리오, 포켓몬, 몬치치, 리락쿠마)","구데타마|(디자인)리락쿠마,도라에몽|(디자인)산리오친구들|(디자인)포켓몬|산리오 겨울용품|(디자인)몬치치"],["생활잡화","아이디어(문답지)","문답카드|문답지"],["생활잡화","오락용품(술게임)","술게임"],["생활잡화","디자인문구(산리오, 포켓몬, 몬치치, 리락쿠마 제외)","(디자인)마루는강쥐|(디자인)빵빵이|(디자인)월레스와그로밋|김토끼스튜됴|(디자인)와와일공구|(디자인)짱구는못말려|(디자인)다마고치|(디자인)미피|(디자인)피너츠|(디자인)조구만스튜디오|(디자인)캐치티니핑,위시캣|(디자인)먼작귀,빤쮸토끼|(디자인)담곰이|냐한남자|가비지타임"],["생잡/뷰티&라이프","화장품류(스킨/헤어/바디/색조) / 릴렉싱 패치","기초|클렌징|마스크시트(제작)|마스크시트(사입)|코팩|바디|여행용키트|핸드크림(제작)|핸드크림(사입)|핸드/풋|릴렉싱|헤어(염모제)|헤어(화장품)|립밤(제작)|립밤(사입)|색조(사입)|네일아트|키즈뷰티"],["생잡/뷰티&라이프","뷰티소품","뷰티소품(제작)|뷰티소품(사입)|뷰티소품(헤어)|뷰티소품(바디)|면봉/화장솜|네일소품|위생용품(면도/제모)"],["생잡/뷰티&라이프","캐릭터헤어","뷰티소품(캐릭터헤어)"],["생잡/뷰티&라이프","PET (애견,애묘)","애견(간식)|애견(위생/미용)|애견(액세서리)|애견(완구)|애묘(간식)|애묘(완구)"],["문구","화방용품(DIY 포함)","아이러브페인팅|ART페인팅(제작)|보석십자수|X DIY재료|X 지류|X DIY원단(제작)|X DIY(박스형)|X 화방(기타)|X 붓(화홍)|X 민화DIY|취미DIY(양모펠트)|X 준수가죽DIY|보석십자수(걸이형)|X 행사화방|X 스크래치북(문구)|V 드라이플라워"],["문구","필기구","X 펜(PEN)|X 펜(리필심)|X 펜(미쓰비시)|X 펜(제브라)|X 펜(파이롯트)|X 펜(펜텔)|X 펜(모나미)|X 펜(스테들러)|X 펜(파버)|X 펜(자바펜)|X 펜(빅)|X 펜(밀란)|펜(세트펜)|X 펜(카코)|X 펜(모리스)|X 펜(잉크조이)|X 펜(만년필라미)|X 펜(만년필제작)|X 펜(만년필파버)|X 펜(문화색연필)|X 펜(파버색연필)|X 펜(기타)|X 모나미마카|X 펜(모나미세트펜)|펜(형태펜)|X 펜(동아)|X 펜(티티경인색연필)|X 펜(스타빌로형광펜)|X 펜(만년필스타렛)|제브라한정반매대|미쓰비한정반매대|펜(상단 정사각)|X 펜(행사필기구)|X 캘리(1사입/제작캘리)|X 캘리(파버)|X 캘리상단장"],["문구","문구 (슬라임, 펀DIY, 데코덴, 레진 포함),오피스용품","문구소품|X 기타문구(파버)|문구(수정테이프)|문구(테이프)|문구(폼양면)|문구(접착제)|문구(스테플러/펀치)|문구(핀앤클립)|문구(칼가위)|마스킹테이프|메모보드|아동(문구)|슬라임|계산기|라벨기|X 돋보기|V 슬라임(위탁)|데코덴/레진|구슬꿰기 DIY|모루인형DIY|X 시스맥스|X 데코러쉬|X 블랙보드|모래놀이|볼꾸"],["키덜트","각종 콜렉트카드(포켓몬카드 키오스크) / 소니엔젤 / 이치방쿠지","피규어(소니엔젤)|카드게임(컬렉트카드)|카드게임(포켓몬카드)|이치방쿠지"],["키덜트","굿즈(애니메이션,웹툰,게임 캐릭터etc) / 보드게임 및 각종 미니게임류","게임(보드게임)|제작게임(제작게임)|게임(다트)|게임(홈플레잉게임)|게임(오락실게임기)|제작게임(큐브)|굿즈(캐릭터굿즈)|굿즈(게임)|굿즈(하이큐)|굿즈(웹툰)|굿즈(닌텐도)|넷플릭스굿즈|굿즈(하츠네미쿠)|카드게임(화투)|제작게임(피젯토이)|제작게임(키캡)"],["키덜트","스퀴시 / 완구(캐치티니핑) / 반프레스토","완구(티니핑)|완구(대형티니핑)|피규어(반프레스토)|스퀴시(스퀴시)"],["키덜트","위탁판매상품 (DIY미니어처(대호 토이즈), 마리모, 제카JEKKA 블럭)","(V)제카코리아|(V)포레스(미니어처)"],["키덜트","피규어","피규어(랜덤피규어)|피규어(플레이모빌)|피규어(제작피규어)|피규어(1:1피규어)|피규어(사입키링)|피규어(제작키링)|피규어(스미스키)|피규어(바스볼)|완구(포켓몬피규어)|완구(몬콜레)|피규어(프레젠스월드)|피규어(히퍼)|피규어/완구(실바니안)"],["키덜트","완구(RC카 / 모형 컬렉션 및 아동완구)","완구(RC/드론)|완구(자동차모형컬렉션)|토미카|완구(브랜드카)|완구(자동차)|완구(인형완구)|완구(아동완구)|완구(만들기완구)|완구/도서(아동놀이북)|토미카세트(집기미진열)|완구(로봇완구)|완구(월드스몰레스트)|완구(발굴탐험재배)"],["키덜트","위탁판매상품 (하비프러스 리멘트, 콜렉트카드 굿즈, 프라임위너스(adico), JLCC 플레잉카드/마술도구)","(V)하비프러스(랜덤)|(V)하비프러스(프라모델)|(V)JLCC마술카드|(V)하비프러스(DIY)|(V)프라임위너스|카드게임(플레잉카드)|(V)하비프러스(굿즈1)|(V)하비프러스(굿즈2)|제작게임(마술)"],["식품","롤리폴리 / 시즌식품","(A)시즌식품|(A)롤리폴리"],["식품","일반식품","식품(X)|민트매대|제작식품|아몬드|랜덤식품|낱개식품|식품_토이|식품_젤리|식품_젤리(수입)|식품_캔디|식품_캔디(수입)|식품_초콜릿|식품_초콜릿(수입)|식품_과자|식품_과자(수입)|식품_기타|식품_기타(수입)|식품_음료|식품_음료(수입)|식품_중국간식|식품_건강식품|식품_즉석식품|식품_K푸드"]];
const itemKey = s => String(s || '').replace(/\u00a0/g, ' ').trim().replace(/^(\([AVX]\)\s*|[XV]\s+)/, '').replace(/\s+/g, '');
let itemPartMap = null;
function detailPart(fx, team, rs) {
  if (!itemPartMap) { itemPartMap = []; for (const [t, p, list] of TEAM_ITEM_PART) itemPartMap.push({ t: tmNorm(t), p, items: new Set(list.split('|').map(itemKey)) }); }
  const k = tmNorm(catName(team)), items = fx.items || []; if (!k || !items.length) return '';
  const mine = itemPartMap.filter(x => x.t && (x.t === k || x.t.includes(k) || k.includes(x.t)) && rs.some(r => r[1] === x.p));
  if (!mine.length) return '';
  const cnt = new Map();
  for (const it of items) {
    const g = itemKey(String(it.group || it.data?.groupname || '').replace(/(_[\d.]+){3}$/, '')); if (!g) continue;
    const hit = mine.find(x => x.items.has(g)); if (hit) cnt.set(hit.p, (cnt.get(hit.p) || 0) + 1);
  }
  let best = '', n = 0; cnt.forEach((v, p) => { if (v > n) { n = v; best = p; } });
  return n / items.length >= 0.3 ? best : '';
}
// 직급 (사용자: MD는 '사원'으로 보이게, 담당자는 직급 낮은 순 → 팀장 맨 뒤)
const RANKS = ['사원', '주임', '대리', '과장', '차장', '부장', '팀장'];
const rankOf = m => { const r = String(m || '').trim().split(/\s+/).slice(1).join(' ').replace(/^MD$/i, '사원'); const i = RANKS.findIndex(x => r.includes(x)); return i < 0 ? 0 : i; };
const tmNorm = t => String(t || '').replace(/\(.*?\)/g, '').replace(/&/g, '앤').replace(/[\s\/·.,-]/g, '');
const tmRows = () => state.teamMgrRows || TEAM_MGR_DEFAULT;
function teamRowsOf(team) {
  const k = tmNorm(catName(team)); if (!k) return [];
  return tmRows().filter(r => { const t = tmNorm(r[0]); return t && (t === k || t.includes(k) || k.includes(t)); });
}
const mgrFmt = m => String(m || '').trim().replace(/^(\S+)\s+(.+)$/, '$1($2)').replace(/\(MD\)$/i, '(사원)'); // '윤서인 주임' → '윤서인(주임)', '송민지 MD' → '송민지(사원)' (사용자)
// 이 페이지 담당자: 직접 고른 사람(fx.mdMgr) → 없으면 매대명·품목군과 가장 비슷한 담당파트의 담당자, 그리고 팀장
function pageMgrs(fx, team) {
  const rs = teamRowsOf(team); if (!rs.length) return { rs, part: '', lead: '' };
  let lead = (rs.find(r => /팀장/.test(r[2])) || [])[2] || '';
  // 뷰티&라이프(생잡/뷰티&라이프)는 따로 팀장이 없고 생활잡화 팀장이 같이 맡음 (사용자) → 생활잡화 팀장 (목록에서 생활잡화 팀장이 바뀌면 같이 바뀜)
  if (!lead && /뷰티/.test(tmNorm(catName(team)) + rs.map(r => tmNorm(r[0])).join(''))) lead = (tmRows().find(r => tmNorm(r[0]) === '생활잡화' && /팀장/.test(r[2])) || [])[2] || '';
  let part = fx.mdMgr && rs.some(r => r[2] === fx.mdMgr) ? fx.mdMgr : '', auto2 = '';
  if (!part && !fx.mdMgr) { // 제품 품목군이 세부 품목과 맞으면 그 담당파트 먼저 (사용자: 담당자 엑셀 Sheet2)
    const dp = detailPart(fx, team, rs);
    if (dp) { const ps = rs.filter(r => r[1] === dp && r[2]); part = (ps.find(r => !/팀장/.test(r[2])) || ps[0])?.[2] || ''; auto2 = (ps.find(r => r[2] !== part && !/팀장/.test(r[2])) || [])[2] || ''; }
  }
  if (!part && !fx.mdMgr) {
    let best = null; for (const r of rs) { if (!r[1]) continue; const sc = nameScore(fx, r[1]); if (!best || sc > best.s) best = { s: sc, m: r[2], p: r[1] }; }
    if (best && best.s >= 0.34) { part = best.m; auto2 = (rs.find(r => r[1] === best.p && r[2] !== best.m && !/팀장/.test(r[2])) || [])[2] || ''; } // 같은 파트 담당자가 둘이면 같이
  }
  if (fx.mdMgr === '__none') part = '';
  const part2 = fx.mdMgr2 && rs.some(r => r[2] === fx.mdMgr2) ? fx.mdMgr2 : (fx.mdMgr2 === '__none' ? '' : auto2);
  return { rs, part, part2, lead };
}
// 머리줄 오른쪽: 팀명 + 담당자 최대 3명 (담당자 1·2 + 팀장 · 사용자)
// 기획실 담당자 이름 지우기 (사용자: 신규 POG 가져온 뒤 나중에 지울 수 있게) — POG 전체(pog.noMgr) 또는 페이지마다(fx.noMgr). 팀 이름만 남음, 다시 보이게 하면 그대로
const mgrHidden = (fx, pog) => !!(fx?.noMgr || (fx?._pog || pog || state.viewer?.pog || state.currentPog)?.noMgr);
const phCatEl = (fx, pog) => { const t = teamLine(fx, fx._cat ?? fx.teamName, pog); return h('div', { class: 'ph-cat' + (t.length > 34 ? ' many' : '') }, t); }; // 담당자가 많으면(키덜트) 글자를 작게
function teamLine(fx, team, pog) {
  if (mgrHidden(fx, pog)) return catName(team);
  const t = catName(team), { part, part2, lead } = pageMgrs(fx, team);
  let ppl = [...new Set([part, part2].filter(x => x && x !== lead))].slice(0, 2); // 팀장은 맨 뒤
  // 키덜트팀은 팀원 모두 (사용자). 목록 순서대로, 팀장은 맨 뒤. 직접 '팀장만'(__none)을 고른 페이지는 그대로
  // 키덜트·뷰티&라이프는 팀원 모두 (사용자) — 페이지에서 '팀장만'을 고르면 팀장만
  if (/키덜트|뷰티/.test(tmNorm(t)) && fx.mdMgr !== '__none') ppl = [...new Set(teamRowsOf(team).map(r => r[2]).filter(x => x && x !== lead))];
  ppl = ppl.map((m, i) => [m, i]).sort((a, b) => rankOf(a[0]) - rankOf(b[0]) || a[1] - b[1]).map(x => x[0]); // 직급 낮은 순 (사용자), 팀장은 맨 뒤
  return [t, ...[...ppl, lead].filter(Boolean).map(mgrFmt)].filter(Boolean).join(' ');
}
const fmtDate = ts => {
  const d = ts?.toDate ? ts.toDate() : (ts ? new Date(ts) : null);
  return d && !isNaN(d) ? `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}` : '';
};
// POG 원본 이름. 칸이 여러 개인 매대는 '(1/2)'처럼 몇 번째 칸인지 붙임
const origName = fx => (fx.mdName || '') + (fx.bayCount > 1 ? ` (${fx.bayNo}/${fx.bayCount})` : '');
// 카운터 매대 (사용자: 매대명에 '카운터'가 있으면 집기 입력 칸을 없앰 → 그림이 페이지 폭에 꽉, 고리·집기 수량 엑셀에서도 뺌)
// → 바뀜 (사용자): 카운터·줄줄 자동 대신, 페이지마다 오른쪽 패널 '집기 칸 없애기' 버튼으로 (fx.noInfo)
const isCounter = fx => fx.kind !== 'free' && !!fx.noInfo;
const displayName = fx => fx.kind === 'free' ? (fx.headerName || '추가 페이지') : (fx.headerName || origName(fx));
const LABELS_KO = { type: '매대 타입', hook: '고리타입/갯수', sp: '선반/파이프여부', other: '이외집기(8코드포함)', mgr: 'POG 담당자', team: 'POG 팀' }; // 페이지 고정 문구
const glossaryOf = cat => state.glossary.filter(g => g.cat === cat).sort((a, b) => (a.ko || '').localeCompare(b.ko || '', 'ko'));

const state = {
  user: null, level: null, myName: '', view: 'home', roles: [], glLang: '', stores: [], dwMap: new Map(),
  pogs: [], managers: [], glossary: [], glCat: CATS[0],
  currentPog: null, fixtures: new Map(), pageEls: new Map(), lockKey: null, unsubPog: null, unsubFx: null,
  viewer: { unsubPog: null, unsubFx: null, pog: null, fixtures: [] },
};

let edThumbs, vwThumbs; // 아래 썸네일 함수가 정의된 뒤 만들어짐

/* ---------- 로그인 ---------- */
let unsubRole = null;
onAuthStateChanged(auth, user => {
  state.user = user;
  unsubRole?.(); unsubRole = null;
  stopListeners(); setLevel(null);
  $('#login').classList.toggle('hidden', !!user);
  $('#app').classList.toggle('hidden', !user);
  if (!user) return;
  state.view = 'home'; // 로그인하면 늘 처음 화면부터 (로그아웃 전 화면이 남지 않게)
  state.myName = ''; showMe();
  // 내 레벨을 읽고, 관리자가 바꾸면 바로 반영
  unsubRole = onSnapshot(doc(db, 'roles', user.email.toLowerCase()),
    d => {
      const lv = d.data()?.level;
      if (!d.exists()) console.warn(`roles/${user.email.toLowerCase()} 문서가 없어서 아무 화면도 열지 않아요 (계정 관리에서 레벨을 받아야 해요)`);
      else if (!LEVELS[lv]) console.warn(`roles/${user.email.toLowerCase()}의 level 값 '${lv}'을 알 수 없어요`);
      state.myName = String(d.data()?.name || '').trim(); showMe();
      setLevel(LEVELS[lv] && d.exists() ? lv : 'none');
    },
    e => {
      setLevel('none');
      alert(`계정 레벨을 읽지 못했어요.\n(${e.code || e.message})\n\nFirebase 콘솔 → Firestore Database → 규칙 탭에 firestore.rules 내용이 게시돼 있는지 확인해주세요.`);
    });
});
function setLevel(lv) {
  if (lv === state.level) return;
  state.level = lv;
  document.body.dataset.level = lv || '';
  $('#me-level').textContent = lv ? LEVELS[lv] : '';
  if (!lv) return;
  applyAccess();
  stopListeners(); if (access().views.length) startListeners();
  $('#na-msg').textContent = lv === 'blocked' ? '관리자가 이 계정의 접속을 막았어요. 다시 쓰려면 관리자에게 말해주세요.' : '아직 사용 권한이 없는 계정이에요. 관리자에게 계정 관리에서 레벨을 받아주세요.';
  go(state.view);
}
if (!FB_READY) $('#login-err').textContent = 'Firebase 설정값이 아직 없어요. app.js 맨 위 firebaseConfig에 국내용 프로젝트 값을 넣어주세요 (README 참고).';
$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  if (!FB_READY) return;
  $('#login-err').textContent = '';
  try { await signInWithEmailAndPassword(auth, $('#login-email').value.trim(), $('#login-pw').value); }
  catch { $('#login-err').textContent = '로그인 실패: 이메일 또는 비밀번호를 확인해주세요.'; }
});
$('#logout').onclick = () => signOut(auth);
// 로그인 화면 우주선: 누르면 둥실
for (const ufo of $$('.login-ufo')) { // 로그인 화면·처음 화면 둘 다
  ufo.onclick = () => { ufo.classList.remove('fly'); void ufo.offsetWidth; ufo.classList.add('fly'); };
  ufo.onanimationend = e => { if (e.animationName === 'ufo-fly') ufo.classList.remove('fly'); };
}
auth.languageCode = 'ko'; // 비밀번호 재설정 메일을 한국어로
$('#login-forgot').onclick = async e => {
  e.preventDefault();
  const email = (prompt('가입한 이메일을 넣어주세요. 비밀번호를 바꾸는 메일을 보내드려요.', $('#login-email').value.trim()) || '').trim();
  if (!email) return;
  try { await sendPasswordResetEmail(auth, email); alert(`${email}(으)로 비밀번호 재설정 메일을 보냈어요.\n메일의 링크를 눌러 새 비밀번호를 정해주세요. (안 보이면 스팸함도 확인해주세요)`); }
  catch (err) { alert(err.code === 'auth/invalid-email' ? '이메일 형식이 맞지 않아요.' : '메일을 보내지 못했어요: ' + (err.code || err.message)); }
};
// 화면에 보일 이름 = roles 문서의 name. 없으면 이메일 앞부분
const myName = () => state.myName || me().split('@')[0];
// 기록에 보일 이름: 남길 때 저장한 이름 → (관리자는) 계정 목록의 이름 → 이메일 앞부분
const nameOf = (email, saved) => saved || state.roles.find(r => r.id === String(email || '').toLowerCase())?.name || String(email || '').split('@')[0];
function showMe() { $('#me-email').textContent = state.user ? myName() : ''; $('#me-email').title = state.user?.email || ''; }
// 이름은 관리자만 계정 관리 '이름' 칸에서 정함 (사용자: 일반 계정에는 '이름 바꾸기' 안 보이게)
// 내 비밀번호 바꾸기 (지금 비밀번호 확인 → 새 비밀번호)
$('#btn-pw').onclick = () => {
  const cur = h('input', { type: 'password', placeholder: '지금 비밀번호', autocomplete: 'current-password' });
  const n1 = h('input', { type: 'password', placeholder: '새 비밀번호 (6자 이상)', autocomplete: 'new-password' });
  const n2 = h('input', { type: 'password', placeholder: '새 비밀번호 한 번 더', autocomplete: 'new-password' });
  const err = h('div', { class: 'err' }), go_ = h('button', { class: 'btn primary', type: 'submit' }, '바꾸기');
  const form = h('form', { class: 'pw-form' }, h('h3', {}, '비밀번호 바꾸기'), cur, n1, n2, err, h('div', { class: 'modal-act' }, go_));
  const close = modal(form);
  form.onsubmit = async ev => {
    ev.preventDefault(); err.textContent = '';
    if (n1.value.length < 6) { err.textContent = '새 비밀번호는 6자 이상이에요.'; return; }
    if (n1.value !== n2.value) { err.textContent = '새 비밀번호 두 칸이 달라요.'; return; }
    go_.disabled = true;
    try {
      const u = auth.currentUser || state.user;
      await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, cur.value));
      await updatePassword(u, n1.value);
      close(); toast('비밀번호를 바꿨어요');
    } catch (e2) { err.textContent = /wrong-password|invalid-credential/.test(e2.code || '') ? '지금 비밀번호가 맞지 않아요.' : '바꾸지 못했어요: ' + (e2.code || e2.message); go_.disabled = false; }
  };
  cur.focus();
};

/* ---------- 실시간 구독 ---------- */
let unsubs = [];
function startListeners() {
  stopListeners();
  // 매장 계정(제품 찾기만)은 최종 POG·도면만 읽을 수 있음 (규칙도 같음). 정렬은 여기서 (색인 없이)
  const pq = isStaff() ? query(collection(db, 'pogs'), orderBy('createdAt', 'desc')) : query(collection(db, 'pogs'), where('status', '==', 'final'));
  if (!isStaff()) unsubs.push(onSnapshot(query(collection(db, 'drawings'), where('status', '==', 'final')), s => {
    state.dwMap = new Map(s.docs.map(d => [d.id, { id: d.id, ...d.data() }]));
    renderDwList(); renderFdStores();
  }, e => toast('도면 목록을 읽지 못했어요: ' + e.code)));
  unsubs.push(onSnapshot(pq, s => {
    state.pogs = s.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
    renderPogList(); renderOnlineList(); renderFbList(); renderFdStores();
  }, e => toast('POG 목록을 읽지 못했어요: ' + e.code)));
  if (state.level === 'admin') unsubs.push(onSnapshot(collection(db, 'roles'), s => {
    state.roles = s.docs.map(d => ({ id: d.id, ...d.data() }));
    renderAccounts();
  }));
  if (!isStaff()) return; // 매장 계정: 사전·담당자는 필요 없음
  unsubs.push(onSnapshot(collection(db, 'stores'), s => {
    state.stores = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.code).localeCompare(String(b.code)));
    renderStores(); renderDwList(); renderPogList(); renderOnlineList(); renderFbList();
  }, e => toast('매장 목록을 읽지 못했어요: ' + e.code)));
  unsubs.push(onSnapshot(collection(db, 'drawings'), s => {
    state.dwMap = new Map(s.docs.map(d => [d.id, { id: d.id, ...d.data() }]));
    renderStores(); renderDwList(); renderFdStores();
  }, () => { }));
  unsubs.push(onSnapshot(doc(db, 'settings', 'teamMgrs'), d => { // 팀별 담당자
    state.teamMgrRows = d.exists() && Array.isArray(d.data().rows) ? d.data().rows.map(r => [r.t || '', r.p || '', r.m || '']) : null;
    if (state.currentPog) renderEditorPages();
  }, () => { }));
  unsubs.push(onSnapshot(query(collection(db, 'managers'), orderBy('name')), s => {
    state.managers = s.docs.map(d => ({ id: d.id, ...d.data() }));
    refreshManagerSelect(); renderMgrAdmin();
  }));
  unsubs.push(onSnapshot(collection(db, 'glossary'), s => {
    state.glossary = s.docs.map(d => ({ id: d.id, ...d.data() }));
    refreshGlossaryLists(); renderGlossary();
  }));
}
function stopListeners() { unsubs.forEach(u => u()); unsubs = []; closePog(); closeViewer(); closeFb(); closeDw(); }

/* ---------- 메뉴 이동 ---------- */
const secOf = v => v.startsWith('dw-') ? 'dw' : v; // 도면 업로드·온라인 도면은 같은 화면(#v-dw)
function go(v) {
  if (!$('#v-' + secOf(v))) v = 'home';
  if (!canSee(v)) v = canSee('home') ? 'home' : canSee('finder') ? 'finder' : 'noaccess';
  state.view = v;
  $$('#nav button').forEach(b => b.classList.toggle('on', b.dataset.view === v || (!!b.dataset.group && v.startsWith(b.dataset.group))));
  { const on = [...$$('#nav button.on')].pop(), nav = $('#nav'); if (on && nav && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = Math.max(0, on.offsetLeft - nav.offsetLeft - nav.clientWidth / 2 + on.offsetWidth / 2); } // 메뉴가 화면보다 길면 지금 메뉴가 보이게
  // 1. 도면 / 2. POG를 누르면 (그 아래 화면 포함) 메뉴에 그 메뉴와 하위 메뉴만 보임 (예: 1. 도면 | 도면 업로드 | 온라인 도면). 홈은 왼쪽 'ARTBOX 국내 POG'로 (사용자)
  const gPog = v.startsWith('pog-'), gDw = v === 'drawing' || v.startsWith('dw-');
  $('#subnav').classList.toggle('on', gPog);
  $('#subnav-dw').classList.toggle('on', gDw);
  $('#nav').classList.toggle('grp-pog', gPog && !$('#subnav').classList.contains('hidden'));
  $('#nav').classList.toggle('grp-dw', gDw && !$('#subnav-dw').classList.contains('hidden'));
  // PC 왼쪽 메뉴: 처음 화면·POG 고르기에서만 보이고, 안쪽 화면(도면·POG 만들기 등)에 들어가면 숨김 → 위쪽 '☰ 메뉴'로 잠깐 열기 (사용자)
  document.body.classList.toggle('nav-hide', !['home', 'pog-home', 'drawing', 'noaccess'].includes(v));
  document.body.classList.remove('nav-peek');
  $$('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + secOf(v)));
  if (v.startsWith('dw-')) setDwMode({ 'dw-up': 'up', 'dw-online': 'on' }[v]);
  window.scrollTo(0, 0);
  if (v === 'finder') { fdStep(1); renderFdStores(); } // 제품 찾기는 늘 매장 고르기부터
  if (v === 'barcodes') { bcCount(); bcList(true); } else bcReport([], '', 0); // 건너뛴 줄 알림은 이 화면을 나가면 사라짐
}
$$('#nav button').forEach(b => b.onclick = () => go(b.dataset.view));
// 메뉴가 화면보다 길 때: 마우스 휠(위아래)로 옆으로 밀기 (스크롤바는 숨김)
$('#nav-toggle').onclick = e => { e.stopPropagation(); document.body.classList.toggle('nav-peek'); };
document.addEventListener('click', e => { if (document.body.classList.contains('nav-peek') && !e.target.closest('#nav, #nav-toggle')) document.body.classList.remove('nav-peek'); });
$('#nav').addEventListener('wheel', e => { const n = e.currentTarget; if (n.scrollWidth <= n.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; e.preventDefault(); n.scrollLeft += e.deltaY; }, { passive: false });
// 휴대폰: A4 페이지(794px)를 화면 폭에 맞게 줄이는 비율 (style.css의 zoom: var(--pz))
// 상단 메뉴 실제 높이 → CSS --top (휴대폰에서는 메뉴가 두 줄이라 52px보다 큼). 화면 높이 계산에 씀
{ const tb = document.querySelector('.topbar'); const setTop = () => { const hgt = tb && tb.offsetHeight; if (hgt) document.documentElement.style.setProperty('--top', hgt + 'px'); };
  if (tb && window.ResizeObserver) new ResizeObserver(setTop).observe(tb); window.addEventListener('resize', setTop); setTop(); }
/* 화면 높이 --vh를 실제 보이는 높이로 직접 잼 (사용자: 아이패드 가로에서 화면 전체가 위아래로 스크롤됨)
   PC 80% 크기(html zoom)일 때 100vh를 zoom으로 나누는 계산이 사파리에서는 맞지 않아 화면보다 길어졌음.
   화면에 딱 붙인 투명 칸(position: fixed; top·bottom 0)의 높이 = 지금 zoom 기준 화면 높이 → 브라우저와 상관없이 맞음 */
{ const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;top:0;bottom:0;left:0;width:0;visibility:hidden;pointer-events:none;';
  document.body.append(probe);
  const setVh = () => { const hgt = probe.offsetHeight; if (hgt > 100) document.documentElement.style.setProperty('--vh', hgt + 'px'); };
  setVh(); window.addEventListener('resize', setVh); window.addEventListener('orientationchange', () => setTimeout(setVh, 300));
  window.visualViewport?.addEventListener('resize', setVh); }
/* 좁은 화면(아이패드 세로·휴대폰, 900px 이하): 오른쪽 편집 패널을 화면 아래 서랍으로 (사용자: 세로로 보면 나누기·합치기가 없음)
   서랍 위 손잡이 '🛠 편집 도구 ▼/▲'로 접고 펴기 (body.drawer-closed, 브라우저에 기억). 보이는 패널이 있을 때만 body.has-drawer */
{ const tg = document.createElement('button'); tg.type = 'button'; tg.id = 'drawer-tg'; document.body.append(tg);
  let closed = true; try { closed = localStorage.getItem('drawerClosed') !== '0'; } catch { } // 처음엔 닫힘 (작은 버튼만)
  const paint = () => { document.body.classList.toggle('drawer-closed', closed); tg.textContent = closed ? '🛠 편집 도구' : '✕ 닫기'; };
  tg.onclick = () => { closed = !closed; try { localStorage.setItem('drawerClosed', closed ? '1' : '0'); } catch { } paint(); };
  const check = () => { const on = window.innerWidth <= 900 && [...document.querySelectorAll('.side-edit')].some(el => el.parentElement?.offsetParent && el.childElementCount && !el.classList.contains('hidden')); document.body.classList.toggle('has-drawer', on); };
  paint(); const mo = new MutationObserver(() => requestAnimationFrame(check));
  document.querySelectorAll('.side-edit').forEach(el => mo.observe(el, { childList: true, attributes: true, attributeFilter: ['class'] }));
  document.querySelectorAll('section.view, main > section, [id^="v-"]').forEach(el => mo.observe(el, { attributes: true, attributeFilter: ['class', 'hidden'] }));
  window.addEventListener('resize', check); setInterval(check, 1500); check(); }
const setPz = () => document.documentElement.style.setProperty('--pz', String(Math.min(1, (window.innerWidth - 16) / 794)));
setPz(); window.addEventListener('resize', setPz);
$$('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
$('#btn-accounts').onclick = () => go('accounts');

/* ---------- 저장 (디바운스) ---------- */
const timers = {}; let pending = 0;
function setSaving() {
  for (const el of [$('#ed-saving'), $('#dw-saving')]) if (el) el.textContent = pending > 0 ? '저장 중…' : '저장됨';
}
const queued = {}; // 기다리는 저장 (되돌리기 전에 먼저 저장해 둠)
function queueWrite(key, fn) {
  if (!timers[key]) { pending++; setSaving(); }
  clearTimeout(timers[key]);
  queued[key] = fn;
  timers[key] = setTimeout(() => runQueued(key), 500);
}
async function runQueued(key) {
  const fn = queued[key]; clearTimeout(timers[key]); delete timers[key]; delete queued[key];
  if (!fn) return;
  try { await fn(); } catch (e) { toast('저장 실패: ' + e.message); }
  pending--; setSaving();
}
const flushWrites = () => Promise.all(Object.keys(queued).map(runQueued));
const pendingKey = key => !!timers[key];
// gk = 되돌리기 묶음 이름 (여러 칸을 한 번에 바꿀 때 같은 이름이면 한 번에 되돌림)
const saveFx = (pogId, fxId, f, v, gk) => { track(pogId, fxId, [f], gk || `${fxId}|${f}`); queueWrite(`${fxId}|${f}`, () =>
  updateDoc(doc(db, 'pogs', pogId, 'fixtures', fxId), { [f]: v, updatedAt: serverTimestamp(), updatedBy: state.user.email })); };
const savePog = (pogId, f, v) => { track(pogId, '__pog', [f], `__pog|${f}`); queueWrite(`${pogId}|${f}`, () =>
  updateDoc(doc(db, 'pogs', pogId), { [f]: v, updatedAt: serverTimestamp() })); };

/* ---------- 수정 기록 (사용자): 누가 무엇을 무엇으로 고쳤는지 ----------
   pogs/{id}/logs = { fx: 페이지 id('__cover' = 표지·고정 문구), area: make|trans, lang?, field, act?, from, to, by, at }
   drawings/{id}/logs = { vId, gid?, x?, y?(SVG 단위, 도면 확대 구역 거르기용), area: up|dwtr, lang?, field, act?, from, to, by, at }
   같은 칸을 계속 고치면 4초 동안 모아서 한 줄 (처음 값 → 마지막 값). 같으면 안 남김 */
const LOG_F = {
  headerName: '매대명', fixtureType: '매대 타입', hookType: '고리타입', hookCount: '고리 갯수', sp: '선반/파이프', shelfPipe: '선반/파이프',
  extras: '이외집기', otherFixtures: '기타 메모', spMemo: '선반/파이프 메모', noInfo: '집기 칸 없애기', noMgr: '기획실 담당자 이름 지우기', manager: '담당자', notes: '메모 상자', itemZ: '제품 앞뒤', order: '페이지 순서', merged: '매대 붙이기',
  mergedInto: '붙인 곳', drawingRef: '도면 매대 연결', items: '제품', props: '집기', coverTitle: '표지 제목', hooks: '고리타입/갯수', cat: '카테고리',
  memo: '메모', crop: '저장 구역', tr: '번역', groups: '매대명 묶음', outsideItems: '매대 밖 제품', area: '평수',
  blocks: '매대 나누기 묶음', cut: '매대 자르기', base: '원래 매대 위치·크기', info: '집기 정보 칸', mdName: 'POG 사이트 매대', teamName: '카테고리(팀명)',
};
// 기록에 안 남기는 칸 (화면에 이름이 없는 내부 값 · 사용자: 기록이 너무 복잡하다고 함)
const LOG_HIDE = new Set(['order', 'frame', 'panels', 'board', 'src', 'mdidx', 'bayNo', 'bayCount', 'itemCount', 'shelfCount', 'pipeCount', 'shelfPipe', 'fixtureCount', 'regrabbedAt', 'updatedAt', 'updatedBy', 'outsideItems', 'kind']);
const logLabel = (f = '') => LOG_F[f] || LABELS_KO[f] || (f.startsWith('x_') ? '이외집기 줄' : f.startsWith('n_') ? '글상자' : f);
function logShort(f, v) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length) return '';
  if (Array.isArray(v) && !v.length) return '';
  if (typeof v === 'boolean') return v ? '넣음' : '뺌';
  if (f === 'items') return `제품 ${v.length}개`;
  if (f === 'props') return `선반·파이프 ${v.length}개`;
  if (f === 'blocks') return `묶음 ${v.length}개` + v.map((b, i) => { const kx = b.sx ?? b.s ?? 1, ky = b.sy ?? b.s ?? 1, t = [(b.dx || b.dy) ? '옮김' : '', kx !== 1 || ky !== 1 ? `크기 ${Math.round(kx * 100)}%` : ''].filter(Boolean).join('·'); return t ? ` · ${i + 1}: ${t}` : ''; }).join('');
  if (f === 'cut') return '잘라냄';
  if (f === 'itemZ') return `제품 ${Object.keys(v).length}개 순서 바꿈`;
  if (f === 'base') { const kx = v.sx ?? v.s ?? 1, ky = v.sy ?? v.s ?? 1; return [(v.dx || v.dy) ? '옮김' : '', kx !== 1 || ky !== 1 ? `크기 ${Math.round(kx * 100)}%` + (ky !== kx ? ` × ${Math.round(ky * 100)}%` : '') : ''].filter(Boolean).join(' · ') || '처음 상태'; }
  if (f === 'merged') return v.map(id => { const x = state.fixtures?.get(id); return x ? displayName(x) : '매대'; }).join(', ');
  if (f === 'mergedInto') { const x = state.fixtures?.get(v); return x ? displayName(x) : '다른 페이지'; }
  if (f === 'order') return `${Math.round(v * 10) / 10}번째`;
  if (f === 'teamName') return catName(v);
  if (f === 'notes' && Array.isArray(v)) return `${v.length}개 (글: ${v.filter(n => n.t === 'text').map(n => n.text).filter(Boolean).join(' / ').slice(0, 60)})`;
  if ((f === 'sp' || f === 'extras') && Array.isArray(v)) return v.map(x => `${x.name || ''}${x.qty ? ' × ' + x.qty : ''}`).join(', ');
  if (Array.isArray(v)) return `${v.length}개`;
  if (f === 'drawingRef') return v.ko || '';
  if (f === 'tr' && typeof v === 'object') return [v.text, (v.dx || v.dy) ? '위치 옮김' : '', v.sc && v.sc !== 1 ? `크기 ${Math.round(v.sc * 100)}%` : ''].filter(Boolean).join(' · ');
  if (f === 'crop' && typeof v === 'object') return '구역 정함';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return s.length > 120 ? s.slice(0, 117) + '…' : s;
}
const logBuf = new Map();
function logEdit(path, key, info, before, afterFn) {
  let b = logBuf.get(key);
  if (!b) { b = { path, info, before: structuredClone(before ?? null) }; logBuf.set(key, b); }
  b.afterFn = afterFn; clearTimeout(b.t);
  b.t = setTimeout(() => flushLog(key), 4000);
}
function flushLog(key) {
  const b = logBuf.get(key); if (!b) return; logBuf.delete(key); clearTimeout(b.t);
  const f = b.info.field, after = b.afterFn(), from = logShort(f, b.before), to = logShort(f, after);
  if (from === to) return;
  const det = logDetail(f, b.before, after);
  addLog(b.path, { ...b.info, from, to, ...(det ? { d: det } : {}) });
}
// 줄을 눌렀을 때 보여줄 자세한 내용 (사용자: 구글 문서 수정 기록처럼). 추가·빠짐 목록, 긴 글은 전체
function logDetail(f, a, b) {
  const cut = (arr, n = 40) => arr.slice(0, n);
  const lab = o => o?.name ? `${o.name}${o.code ? ` [${o.code}]` : ''}` : o?.kind || o?.text || '';
  if (['items', 'props', 'notes', 'sp', 'extras'].includes(f) && (Array.isArray(a) || Array.isArray(b))) {
    const A = Array.isArray(a) ? a : [], B = Array.isArray(b) ? b : [];
    const key = o => f === 'items' ? `${o.code}|${o.id}` : String(o.id ?? JSON.stringify(o));
    const ka = new Map(A.map(o => [key(o), o])), kb = new Map(B.map(o => [key(o), o]));
    const add = B.filter(o => !ka.has(key(o))), del = A.filter(o => !kb.has(key(o)));
    const chg = B.filter(o => ka.has(key(o)) && JSON.stringify(ka.get(key(o))) !== JSON.stringify(o));
    const show = o => f === 'notes' ? ({ box: '네모', text: `글상자 '${o.text || ''}'`, arrow: '화살표', img: '사진' }[o.t] || '메모') : f === 'sp' || f === 'extras' ? `${o.name || ''}${o.qty ? ' × ' + o.qty : ''}` : lab(o);
    // gone = 지워진 것 자체 (사용자: 기록을 누르면 사라진 것의 잔상을 보여주기)
    const gone = f === 'items' ? del.slice(0, 120).map(o => ({ code: o.code, name: o.name, img: o.img || '', x: o.x, y: o.y, w: o.w, h: o.h }))
      : f === 'props' ? del.slice(0, 60).map(o => ({ kind: o.kind || '', x: o.x, y: o.y, w: o.w, h: o.h || 4 }))
      : f === 'notes' ? del.slice(0, 30).map(o => ({ ...o, path: undefined })) : undefined;
    return { add: cut(add.map(show)), del: cut(del.map(show)), chg: chg.length, codes: f === 'items' ? cut(add.map(o => o.code), 80) : undefined, ...(gone?.length ? { gone } : {}) };
  }
  const s = v => v == null ? '' : typeof v === 'object' ? '' : String(v);
  if ((s(a).length > 110 || s(b).length > 110)) return { full: [s(a).slice(0, 2000), s(b).slice(0, 2000)] };
  return null;
}
// 지운 페이지의 잔상 (제품 사진·위치, 선반, 메모 글)
const ghostPage = f => ({ name: displayName(f), kind: f.kind || '', team: catName(f.teamName || ''), mdName: f.mdName || '',
  items: (f.items || []).slice(0, 250).map(o => ({ code: o.code, name: o.name, img: o.img || '', x: o.x, y: o.y, w: o.w, h: o.h })),
  props: (f.props || []).slice(0, 80).map(o => ({ kind: o.kind || '', x: o.x, y: o.y, w: o.w, h: o.h || 4, color: o.color || '' })),
  notes: (f.notes || []).filter(n => n.t === 'text' && n.text).slice(0, 20).map(n => n.text) });
// 잔상 그림: 지워진 제품·선반을 흐리게 + 빨간 점선 (기록 창 안)
function ghostView(items, props, label) {
  const fx = { id: 'ghost', items: items || [], props: props || [], panels: [] };
  const wrap = h('div', { class: 'ld-ghost' }, buildCanvas(fx, 300, 200, null, { lazy: true }), h('span', { class: 'ld-ghost-tag' }, label));
  return wrap;
}
function addLog(path, entry) {
  if (!state.user) return;
  if (entry.d) entry = { ...entry, d: JSON.parse(JSON.stringify(entry.d)) }; // 안쪽 undefined 빼기 (Firestore가 못 받음)
  addDoc(collection(db, ...path, 'logs'), { ...Object.fromEntries(Object.entries(entry).filter(([, v]) => v !== undefined)), by: me(), byName: myName(), at: serverTimestamp() }).catch(e => console.warn('수정 기록을 남기지 못했어요', e.code || e));
}
window.addEventListener('beforeunload', () => [...logBuf.keys()].forEach(flushLog));
const flushLogs = () => [...logBuf.keys()].forEach(flushLog);
// 기록 창: rows = 문서 데이터 배열 (최신 먼저)
const logVal = s => s === '{}' || s === '[]' ? '' : s; // 예전 기록의 빈 값
// 줄을 누르면 그 아래에 자세한 내용 (사용자: 구글 문서 수정 기록처럼). opt.where(r) = 어느 페이지인지 글, opt.go(r) = 그 자리로 가서 표시
function logDetailBox(r, opt) {
  const d = r.d || {}, kids = [];
  const list = (t, arr, cls) => arr?.length ? h('div', { class: 'ld-sec ' + cls }, h('b', {}, t), h('ul', {}, ...arr.map(x => h('li', {}, x)))) : null;
  if (opt.where) { const w = opt.where(r); if (w) kids.push(h('div', { class: 'ld-where' }, '📄 ', w)); }
  kids.push(h('div', { class: 'ld-what' }, (r.lang ? `[${r.lang}] ` : '') + (r.act || logLabel(r.field)) + (r.what ? ` · ${r.what}` : '')));
  if (d.full) kids.push(h('div', { class: 'ld-full' }, h('div', {}, h('span', { class: 'mut' }, '전: '), h('s', {}, d.full[0] || '(없음)')), h('div', {}, h('span', { class: 'mut' }, '후: '), h('b', {}, d.full[1] || '(없음)'))));
  else if (!(r.act && !r.from && !r.to)) kids.push(h('div', { class: 'ld-full' }, h('s', { class: 'mut' }, logVal(r.from) || '(없음)'), ' → ', h('b', {}, logVal(r.to) || '(없음)')));
  kids.push(list('추가', d.add, 'add'), list('빠짐', d.del, 'del'));
  // 잔상 (사용자): 지워진 제품·선반·메모·페이지를 흐리게 보여줌
  if (d.page) kids.push(h('div', { class: 'ld-sec del' }, h('b', {}, `지워진 페이지 '${d.page.name}'`), d.page.mdName ? h('div', { class: 'mut' }, `POG 원본: ${d.page.mdName}${d.page.team ? ' · ' + d.page.team : ''} · 제품 ${d.page.items.length}개`) : null,
    d.page.items.length || d.page.props.length ? ghostView(d.page.items, d.page.props, '삭제됨') : null,
    d.page.notes?.length ? h('div', { class: 'mut' }, '글상자: ' + d.page.notes.join(' / ')) : null,
    h('div', { class: 'mut' }, '되살리려면 POG 만들기에서 Ctrl+Z (그 자리에서 바로) 또는 \'↻ 다시 가져오기 → 추가하기\'')));
  if (d.gone?.length && (r.field === 'items' || r.field === 'props')) kids.push(ghostView(r.field === 'items' ? d.gone : [], r.field === 'props' ? d.gone : [], `지워진 ${r.field === 'items' ? '제품' : '선반·파이프'} ${d.gone.length}개`));
  if (d.gone?.length && r.field === 'notes') kids.push(h('div', { class: 'ld-ghost-notes' }, ...d.gone.map(n => h('span', { class: 'ld-gn' }, n.t === 'text' ? `글상자 '${n.text || ''}'` : n.t === 'img' ? '사진' : n.t === 'arrow' ? '화살표' : '네모'))));
  if (d.chg) kids.push(h('div', { class: 'mut' }, `위치·내용이 바뀐 것 ${d.chg}개`));
  if (!d.add && !d.full && ['items', 'props', 'notes'].includes(r.field)) kids.push(h('p', { class: 'mut' }, '예전 기록이라 무엇이 바뀌었는지 자세한 목록은 없어요.'));
  if (opt.go && opt.go(r, true)) kids.push(h('div', { class: 'se-btns' }, h('button', { class: 'btn small primary', onclick: () => opt.go(r) }, '이 자리로 가서 보기')));
  return h('div', { class: 'ld-box' }, ...kids.filter(Boolean));
}
function logModal(title, sub, rows, extra, opt = {}) {
  rows = rows.filter(r => !LOG_HIDE.has(r.field) || r.act); // 예전 기록 중 내부 값(틀 등)은 안 보임
  rows.sort((x, y) => (y.at?.toMillis?.() || 0) - (x.at?.toMillis?.() || 0));
  modal(h('div', { class: 'log-pop' }, h('h3', {}, title), sub ? h('p', { class: 'mut' }, sub) : null, extra || null,
    rows.length ? h('table', { class: 'gl-table log-table' }, h('thead', {}, h('tr', {}, h('th', {}, '언제'), h('th', {}, '누가'), h('th', {}, '무엇을'), h('th', {}, '바뀐 내용'))),
      h('tbody', {}, ...rows.map(r => h('tr', { class: 'log-row', title: '눌러서 자세히 보기', onclick: ev => {
        const tr0 = ev.currentTarget, nx = tr0.nextElementSibling;
        if (nx?.classList.contains('log-det')) { nx.remove(); tr0.classList.remove('on'); return; }
        tr0.closest('tbody').querySelectorAll('.log-det').forEach(x => { x.previousElementSibling?.classList.remove('on'); x.remove(); });
        tr0.classList.add('on'); tr0.after(h('tr', { class: 'log-det' }, h('td', { colspan: 4 }, logDetailBox(r, opt))));
      } },
        h('td', { class: 'nowrap' }, fmtTime(r.at)), h('td', {}, nameOf(r.by, r.byName)),
        h('td', {}, opt.page && opt.where ? h('div', { class: 'mut small' }, opt.where(r)) : null, (r.lang ? `[${r.lang}] ` : '') + (r.act || logLabel(r.field)) + (r.what ? ` · ${r.what}` : '')),
        h('td', {}, r.act && !r.from && !r.to ? '' : h('span', {}, h('s', { class: 'mut' }, logVal(r.from) || '(없음)'), ' → ', h('b', {}, logVal(r.to) || '(없음)')))))))
      : h('p', { class: 'mut pad' }, '아직 기록이 없어요.')), { wide: true });
}

/* ---------- 되돌리기 (POG 만들기: Ctrl+Z 되돌리기, Ctrl+Y 다시 하기, 툴바 ↶ ↷) ----------
   바꾸기 직전 값(state.fxRaw = 서버에서 받은 그대로)을 한 단계씩 기억. 같은 칸을 1.5초 안에 계속 고치면 한 단계.
   what = 바꾼 칸 이름들 | '*'(페이지 삭제: 문서 통째로) | 'new'(새로 만든 페이지). 되돌릴 때는 그 칸만 예전 값으로 씀 */
const undo = { steps: [], redo: [], pogId: null };
let undoBusy = false;
function track(pogId, docKey, what, gk) {
  if (undoBusy || !state.edEditable || state.currentPog?.id !== pogId) return;
  if (undo.pogId !== pogId) { undo.steps = []; undo.redo = []; undo.pogId = pogId; }
  const now = Date.now();
  let st = undo.steps.at(-1);
  if (!st || !gk || st.key !== gk || now - st.t > 1500) {
    st = { key: gk || now + Math.random(), t: now, ops: new Map() };
    undo.steps.push(st); if (undo.steps.length > 100) undo.steps.shift();
  }
  st.t = now; undo.redo = [];
  const raw = docKey === '__pog' ? state.pogRaw : state.fxRaw.get(docKey);
  logTrack(pogId, docKey, what, raw);
  let op = st.ops.get(docKey);
  if (!op) { op = what === 'new' ? { whole: true, before: null } : what === '*' ? { whole: true, before: raw || null } : { whole: false, before: {}, fields: new Set() }; st.ops.set(docKey, op); }
  if (!op.whole) for (const f of what) if (!op.fields.has(f)) { op.fields.add(f); op.before[f] = raw && f in raw ? structuredClone(raw[f]) : undefined; }
  updateUndoBtns();
}
const undoGroup = () => 'g' + Date.now() + Math.random();
function logTrack(pogId, docKey, what, raw) {
  const fx = docKey === '__pog' ? '__cover' : docKey;
  if (what === 'new') return addLog(['pogs', pogId], { fx, area: 'make', act: String(docKey).startsWith('free_') ? '빈 페이지 추가' : '매대 페이지 추가' });
  // 지운 페이지는 그 페이지 기록을 볼 수 없으니 표지 기록에 남김 (어느 페이지를 지웠는지 · 사용자)
  if (what === '*') return addLog(['pogs', pogId], { fx: '__cover', area: 'make', act: '페이지 삭제', what: raw ? displayName(raw) : '', ...(raw ? { d: { page: ghostPage(raw) } } : {}) });
  const cur = () => docKey === '__pog' ? state.pogRaw : state.fxRaw.get(docKey);
  for (const f of what) if (!LOG_HIDE.has(f)) // 내부 값(틀·페이지 수 등)은 기록 안 함 ('73'·{"x0":…}처럼 보여 헷갈림 · 사용자)
    logEdit(['pogs', pogId], `p|${pogId}|${docKey}|${f}`, { fx, area: 'make', field: f }, raw?.[f], () => cur()?.[f]);
}
async function applyStep(st) { // 이 단계 전 상태로 되돌리고, 반대로 갈 단계(지금 상태)를 돌려줌
  const pogId = undo.pogId, rev = { key: undoGroup(), t: 0, ops: new Map() }, b = writeBatch(db);
  for (const [k, op] of st.ops) {
    const ref = k === '__pog' ? doc(db, 'pogs', pogId) : doc(db, 'pogs', pogId, 'fixtures', k);
    const cur = k === '__pog' ? state.pogRaw : state.fxRaw.get(k);
    if (op.whole) {
      rev.ops.set(k, { whole: true, before: cur || null });
      if (op.before) b.set(ref, op.before); else if (cur) b.delete(ref);
    } else {
      const patch = {}, rb = {};
      for (const f of op.fields) { rb[f] = cur && f in cur ? structuredClone(cur[f]) : undefined; patch[f] = op.before[f] === undefined ? deleteField() : op.before[f]; }
      rev.ops.set(k, { whole: false, before: rb, fields: new Set(op.fields) });
      if (cur) b.update(ref, patch);
    }
  }
  await b.commit();
  return rev;
}
async function doUndo(redo = false) {
  if (undoBusy || !state.edEditable || undo.pogId !== state.currentPog?.id) return;
  const from = redo ? undo.redo : undo.steps, to = redo ? undo.steps : undo.redo;
  undoBusy = true;
  try {
    await flushWrites(); // 아직 안 보낸 저장을 먼저 보내고
    const st = from.pop();
    if (!st) { toast(redo ? '다시 할 것이 없어요' : '되돌릴 것이 없어요'); return; }
    to.push(await applyStep(st));
    toast(redo ? '다시 했어요 (Ctrl+Y)' : '되돌렸어요 (Ctrl+Z)');
  } catch (e) { alert('되돌리지 못했어요: ' + (e.code || e.message)); }
  finally { undoBusy = false; updateUndoBtns(); }
}
function updateUndoBtns() {
  const ok = undo.pogId === state.currentPog?.id && state.edEditable;
  const u = $('#ed-undo'), r = $('#ed-redo'); if (!u) return;
  u.disabled = !ok || !undo.steps.length; r.disabled = !ok || !undo.redo.length;
}
$('#ed-undo').onclick = () => doUndo(false);
$('#ed-redo').onclick = () => doUndo(true);
const clearUndo = () => { undo.steps = []; undo.redo = []; undo.pogId = state.currentPog?.id || null; updateUndoBtns(); };
document.addEventListener('keydown', e => {
  if (state.view !== 'pog-make' || !(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase(); if (k !== 'z' && k !== 'y') return;
  const a = document.activeElement;
  if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return; // 글 쓰는 중이면 그 칸의 되돌리기
  if ($('#modal-root')?.children.length) return;
  e.preventDefault();
  doUndo(k === 'y' || e.shiftKey);
});

/* ---------- 매대 그리기 ---------- */
// 겹친 제품의 앞뒤: POG 사이트 값(it.z), POG 만들기에서 '맨 앞으로/맨 뒤로' 한 값(fx.itemZ)이 우선
const itemZ = (fx, it) => 1000 + (fx.itemZ?.[it.id] ?? it.z ?? 0);
function applyItemZ(block, fx) {
  const byId = new Map((fx.items || []).map(it => [String(it.id), it]));
  block.querySelectorAll('.page .cv-item').forEach(el => { const it = byId.get(el.dataset.id); if (it) el.style.zIndex = itemZ(fx, it); });
}
/* 제품 사진 (img.artbox.kr): 가끔 늦거나 실패함 → 자동으로 다시 불러오기 (조금 기다렸다가 2번, 그다음 referrer를 바꿔서 1번).
   그래도 안 되면 깨진 아이콘 대신 제품명 글자 (PDF에도 글자로 나옴) */
// 사진이 없는 제품 칸 = 제품명 + 아래 흰 글상자에 제품코드 (사용자)
const noImgBox = (name, code) => h('span', { class: 'cv-noimg' }, h('span', { class: 'cv-ni-name' }, name || ''), code ? h('span', { class: 'cv-ni-code' }, code) : '');
function prodImg(src, name = '', { lazy = false, fallback = true, code = '' } = {}) {
  const img = h('img', { src, alt: '', referrerpolicy: 'no-referrer', loading: lazy ? 'lazy' : null });
  img.dataset.src0 = src; img.dataset.name = name; img.dataset.code = code; img.dataset.fb = fallback ? '1' : '';
  img.addEventListener('error', () => imgRetry(img));
  return img;
}
function imgRetry(img) {
  const n = +(img.dataset.try || 0), src = img.dataset.src0;
  img.dataset.try = n + 1;
  if (n < 2) { setTimeout(() => { img.src = src + (src.includes('?') ? '&' : '?') + 'r=' + Date.now(); }, 700 * (n + 1)); return; }
  if (n === 2) { img.referrerPolicy = 'strict-origin-when-cross-origin'; img.src = src; return; }
  img.dataset.failed = '1';
  if (img.dataset.fb) {
    // 글자 칸에 사진 주소를 남겨서 나중에 다시 불러올 수 있게 (사용자: 한번 깨진 사진도 복구)
    const sp = noImgBox(img.dataset.name, img.dataset.code); sp.title = '사진을 불러오지 못했어요 · 잠시 뒤 다시 불러와요';
    sp.dataset.src0 = img.dataset.src0; sp.dataset.name = img.dataset.name || ''; sp.dataset.code = img.dataset.code || ''; sp.dataset.round = String(+(img.dataset.round || 0) + 1);
    img.replaceWith(sp);
  } else img.style.visibility = 'hidden';
  img.dispatchEvent(new Event('gaveup'));
}
// 깨진 사진(제품명 글자 칸)을 다시 불러오기: 20초마다(칸마다 최대 6번), 창으로 돌아오거나 인터넷이 다시 연결될 때, PDF 저장 전
function retryBroken(root = document, force = false) {
  const spans = $$('.cv-noimg', root).filter(s => s.dataset.src0 && s.isConnected && (force || +(s.dataset.round || 0) < 6));
  spans.forEach(s => {
    const img = prodImg(s.dataset.src0 + (s.dataset.src0.includes('?') ? '&' : '?') + 'k=' + Date.now(), s.dataset.name || '', { code: s.dataset.code || '' });
    img.dataset.src0 = s.dataset.src0; img.dataset.round = s.dataset.round || '1';
    s.replaceWith(img);
  });
  return spans.length;
}
setInterval(() => { if (document.visibilityState === 'visible') retryBroken(); }, 20000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') retryBroken(); });
window.addEventListener('online', () => retryBroken(document, true));
function buildCanvas(fx, W, H, onItem, { lazy = false, blockUI = false, noCut = false, noBlockCut = null } = {}) {
  fx = withBlocks(jjNorm(fx));
  const cut = !noCut && okCut(fx.cut) ? fx.cut : null; // 매대 자르기 (사용자): 이 네모 밖은 안 보이게
  const items = fx.items || [], hasBlocks = !!fx._blocks;
  const wrap = h('div', { class: 'cv' + (hasBlocks ? ' has-blk' : ''), style: `width:${W}px;height:${H}px` });
  // 가로 범위 = 매대(선반·파이프·넓은 판) 폭 + 제품이 삐져나온 만큼만. 여러 칸에 걸친 긴 집기는 이 범위에서 자른다
  const core = objs => { const ws = objs.map(o => o.w).sort((a, b) => a - b), med = ws[Math.floor(ws.length / 2)]; return objs.filter(o => o.w <= med * 1.6); };
  const frameAll = [...(fx.props || []), ...(fx.panels || []).filter(p => p.w >= 40)];
  let wx0 = -Infinity, wx1 = Infinity;
  if (frameAll.length && !hasBlocks) { // 묶음이 있으면 자르지 않음 (옮긴 묶음이 잘리지 않게)
    const c = core(frameAll);
    wx0 = Math.min(...c.map(o => o.x), ...items.map(i => i.x));
    wx1 = Math.max(...c.map(o => o.x + o.w), ...items.map(i => i.x + i.w));
  }
  const clip = o => { const a = Math.max(o.x, wx0), b = Math.min(o.x + o.w, wx1); return b > a ? { ...o, x: a, w: b - a } : null; };
  const props = (fx.props || []).map(clip).filter(Boolean), panels = (fx.panels || []).map(clip).filter(Boolean);
  const objs = [...panels, ...props, ...items];
  if (!objs.length) { wrap.append(h('div', { class: 'cv-empty' }, '매대 데이터 없음')); return wrap; }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  if (hasBlocks && fx.frame) ({ x0, y0, x1, y1 } = fx.frame); // 묶음이 있으면 기억해 둔 틀로 (튀어나온 묶음 때문에 작아지지 않게)
  else for (const o of objs) {
    x0 = Math.min(x0, o.x); y0 = Math.min(y0, o.y);
    x1 = Math.max(x1, o.x + o.w); y1 = Math.max(y1, o.y + Math.max(o.h || 0, 4));
  }
  // 묶음이 있는 페이지는 자르기 해도 그림 크기(틀)를 그대로 두고 원래 매대만 그 자리에서 잘라 숨김 (사용자: 마우스로 자를 때 그림 전체가 확대돼 옮겨 온 매대가 밖으로 밀렸음)
  const cutFrame = !!cut && !(hasBlocks && fx.frame);
  if (cutFrame) ({ x0, y0, x1, y1 } = cut);
  const pad = cutFrame ? 0 : 8, bw = x1 - x0 + pad * 2, bh = y1 - y0 + pad * 2;
  const sc = Math.min(W / bw, H / bh);
  const inner = h('div', { class: 'cv-in', style: `width:${bw}px;height:${bh}px;left:${(W - bw * sc) / 2}px;transform:scale(${sc})` });
  inner._sc = sc; inner._x0 = x0; inner._y0 = y0; inner._x1 = x1; inner._y1 = y1; inner._pad = pad;
  // 매대 자르기: 원래 매대만 네모 안으로 자르고, 붙여넣은 묶음은 자르지 않음 → 그림 칸 어디든 따로 옮길 수 있음 (사용자)
  const clipEl = cutFrame ? h('div', { class: 'cv-cut', style: `position:absolute;left:0;top:0;width:${bw}px;height:${bh}px;overflow:hidden` }) : null;
  if (clipEl) inner.append(clipEl);
  const baseEl = clipEl || inner;
  // 매대 나누기로 만든 묶음이 있으면: 묶음마다·나머지마다 그 제품·집기를 감싸는 곳만 회색 바탕 (사용자). 묶음은 따로 한 층(.cv-bgrp)이라 끌어서 옮길 수 있음
  const grpOf = new Map(); // 묶음 id → 층
  const clipOf = new Map(); // 묶음 자르기: 묶음 id → 잘린 네모 안 층
  const layer = o => (o._b && (clipOf.get(o._b) || grpOf.get(o._b))) || baseEl;
  if (hasBlocks) {
    const sets = [{ id: null }, ...fx._blocks], zOn = fx._blocks.some(b => b.z != null); // 앞뒤 순서를 정한 페이지만 묶음마다 층 (사용자)
    for (const b of sets) {
      const mem = [...panels, ...props, ...items].filter(o => (o._b || null) === b.id);
      if (b.id) { const gEl = h('div', { class: 'cv-bgrp', 'data-b': b.id }); if (zOn) gEl.style.zIndex = blockZ(fx._blocks, b); grpOf.set(b.id, gEl); (b.base ? baseEl : inner).append(gEl); }
      if (!mem.length) continue;
      const bx0 = Math.min(...mem.map(o => o.x)), by0 = Math.min(...mem.map(o => o.y)), bx1 = Math.max(...mem.map(o => o.x + o.w)), by1 = Math.max(...mem.map(o => o.y + Math.max(o.h || 0, 4)));
      // 옮겨 온 매대(묶음)도 따로 자르기 (사용자): b.cut = 묶음 범위에서 남길 부분 비율 → 그 네모 밖은 숨김 (PPT도 되게 overflow로)
      const bf = b.id && !b.base && b.cut && b.id !== noBlockCut ? b.cut : null, baseCut = b.base && cut && !cutFrame;
      const bc = bf || baseCut;
      let fx0 = bx0, fy0 = by0, fx1 = bx1, fy1 = by1;
      if (bc) {
        if (bf) { fx0 = bx0 + (bx1 - bx0) * bf.l; fx1 = bx0 + (bx1 - bx0) * bf.r; fy0 = by0 + (by1 - by0) * bf.t; fy1 = by0 + (by1 - by0) * bf.b; }
        else { fx0 = Math.max(bx0, cut.x0); fy0 = Math.max(by0, cut.y0); fx1 = Math.max(fx0 + 4, Math.min(bx1, cut.x1)); fy1 = Math.max(fy0 + 4, Math.min(by1, cut.y1)); } // 원래 매대 자르기 (그림 좌표)
        const L = fx0 - x0 + pad, T = fy0 - y0 + pad, inB = h('div', { style: `position:absolute;left:${-L}px;top:${-T}px;width:${bw}px;height:${bh}px` });
        grpOf.get(b.id).append(h('div', { class: 'cv-bclip', style: `position:absolute;left:${L}px;top:${T}px;width:${fx1 - fx0}px;height:${fy1 - fy0}px;overflow:hidden` }, inB));
        clipOf.set(b.id, inB);
      }
      const back = h('div', { class: 'cv-back', style: bc ? `left:${fx0 - x0 + pad}px;top:${fy0 - y0 + pad}px;width:${fx1 - fx0}px;height:${fy1 - fy0}px` : `left:${bx0 - x0 + pad - 4}px;top:${by0 - y0 + pad - 4}px;width:${bx1 - bx0 + 8}px;height:${by1 - by0 + 8}px` });
      (b.id ? (clipOf.get(b.id) || grpOf.get(b.id)) : baseEl).append(back);
      if (b.id && blockUI) grpOf.get(b.id).append(h('div', { class: 'cv-blk no-print', 'data-b': b.id, style: `left:${fx0 - x0 + pad - 4}px;top:${fy0 - y0 + pad - 4}px;width:${fx1 - fx0 + 8}px;height:${fy1 - fy0 + 8}px` },
        h('span', { class: 'cv-blk-h', 'data-b': b.id, title: b.base ? '끌어서 원래 매대 옮기기 · 누르면 선택' : '끌어서 옮기기 · 누르면 선택 (Ctrl+X로 잘라내기)' }, b.base ? '✥ 매대' : `✥ 묶음 ${fx._blocks.filter(x => !x.base).indexOf(b) + 1}`),
        h('span', { class: 'cv-blk-r', 'data-b': b.id, title: '끌어서 크기 조절' }),
        ...['n', 's', 'e', 'w'].map(k => h('span', { class: 'cv-blk-c cv-blk-c-' + k, 'data-b': b.id, 'data-k': k, title: '안쪽으로 끌면 잘라내고, 바깥으로 끌면 다시 넓혀요' }))));
    }
  }
  // 매대 뒤 회색 바탕: 선반·파이프·배경판의 가로 범위 × 전체 높이 (붙인 매대는 매대마다 따로). 줄줄 매대는 판을 깔지 않음 (줄만 그림)
  const groups = new Map();
  if (!hasBlocks) for (const o of [...props.filter(p => !p.jj), ...panels.filter(p => p.w >= 40)]) { const g = o._g || 0; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(o); }
  for (const [g, frame] of groups) {
    const c = core(frame), fx0 = Math.min(...c.map(o => o.x)), fx1 = Math.max(...c.map(o => o.x + o.w));
    const back = h('div', { class: 'cv-back', style: `left:${fx0 - x0 + pad}px;top:${pad}px;width:${fx1 - fx0}px;height:${y1 - y0}px` });
    const part = (fx._parts || [fx])[g] || fx;
    if (!panels.some(p => p.bg && (p._g || 0) === g)) holesOn(back, perfOf(part, fx1 - fx0), fx0 - x0 + pad, pad); // 타공판: 매대 뒤에 구멍
    baseEl.append(back);
  }
  for (const p of panels) {
    // 배경판은 POG 사이트 색과 상관없이 연한 회색 (진하게 칠하면 선반·파이프와 구분이 안 됨 · 사용자). 무늬(타공판)가 있으면 그 간격대로 구멍
    const pe = h('div', { class: 'cv-panel', style: `left:${p.x - x0 + pad}px;top:${p.y - y0 + pad}px;width:${p.w}px;height:${p.h}px` });
    if (p.bg && isPerfBg(p.bg.img) && perfFx(fx)) holesOn(pe, bgPitch(p.bg), 0, 0, p.bg);
    else if (p.bg && p.bg.img && !isPerfBg(p.bg.img) && !isGridBg(p.bg.img) && !isJuljul(p)) // 그 밖의 매대 판 그림(스페이스월 가로줄 등)은 POG 사이트 그림 그대로
      Object.assign(pe.style, { backgroundImage: p.bg.img, backgroundSize: p.bg.size || 'auto', backgroundRepeat: p.bg.rep || 'repeat', backgroundPosition: p.bg.pos || '0 0' });
    layer(p).append(pe);
  }
  // 붙어 있는 매대 몸통(md-body…) 사이에 흰 세로줄 (사용자: POG 사이트처럼 매대끼리 나눠 보이게)
  const bodies = panels.filter(p => /^md-body/.test(p.id || ''));
  for (const p of bodies) {
    const q = bodies.find(o => o !== p && Math.abs(o.x + o.w - p.x) <= 3 && Math.min(o.y + o.h, p.y + p.h) - Math.max(o.y, p.y) > 10);
    if (!q) continue;
    const top = Math.max(p.y, q.y), bot = Math.min(p.y + p.h, q.y + q.h);
    layer(p).append(h('div', { class: 'cv-bay-sep', style: `left:${p.x - x0 + pad - 2}px;top:${top - y0 + pad}px;height:${bot - top}px` }));
  }
  for (const p of props) {
    // 선반 = 진한 회색, 파이프 = 연한 회색 (사용자: POG 사이트처럼 진하기로 구분)
    const color = isPipe(p) ? '#bdbdbd' : isShelf(p) ? '#5c5c5c' : p.color && !/rgba\(0, 0, 0, 0\)|transparent/.test(p.color) ? p.color : '#7d7d7d';
    const jr = Math.max(1, p.w * 0.12); // 줄줄 매대 줄: 가운데 구멍
    layer(p).append(h('div', { class: 'cv-prop' + (p.jj ? ' cv-strip' : ''), 'data-pid': p.id, title: p.kind || '',
      style: `left:${p.x - x0 + pad}px;top:${p.y - y0 + pad}px;width:${p.w}px;height:${Math.max(p.h || 0, 4)}px;background:${color}` + (p.jj ? `;background-image:radial-gradient(circle, #6f6f6f ${jr}px, transparent ${jr + 0.5}px);background-size:${p.w}px ${p.w * 1.5}px;background-position:center` : '') }));
  }
  for (const it of items) {
    const el = h('div', { class: 'cv-item' + (onItem ? ' click' : ''), 'data-code': it.code, 'data-id': it.id, title: `[${it.code}] ${it.name}`,
      style: `left:${it.x - x0 + pad}px;top:${it.y - y0 + pad}px;width:${it.w}px;height:${it.h}px;z-index:${itemZ(fx, it)}` },
      it.img ? prodImg(it.img, it.name, { lazy, code: code8(String(it.code || '').trim()) }) : noImgBox(it.name, code8(String(it.code || '').trim())));
    if (onItem) el.onclick = () => onItem(it, fx);
    if (it._b) el.dataset.b = it._b;
    layer(it).append(el);
  }
  wrap.append(inner);
  return wrap;
}

/* 줄줄 매대 (POG 사이트 매대 타입 C · 배경 그림 juljulbg…): 몸통 칸(140px = 280mm) 양쪽 끝에 세로 줄(20px)이 하나씩 있고 제품은 줄에 걸림 (사용자)
   넓은 회색 판 대신 POG 사이트처럼 양쪽 줄만 그림. 줄은 선반·파이프처럼 집기(props, kind '줄줄', jj)로 바꿔서
   매대 나누기 때 골라서 묶음과 같이 옮길 수 있음 (사용자). 줄 그림은 다른 사이트 것이라 직접 그림 (회색 줄 + 구멍) */
const isJuljul = p => /juljul/i.test(p?.bg?.img || '');
const jjFixed = new WeakSet(); // 판을 줄로 바꾼 매대 (저장할 때 panels도 같이 저장)
function jjNorm(fx) {
  if (!fx || !(fx.panels || []).some(isJuljul)) return fx;
  const have = new Set((fx.props || []).map(o => String(o.id)));
  const strips = [];
  for (const p of fx.panels.filter(isJuljul)) {
    const sw = Math.max(6, Math.min(20, p.w * 0.15));
    [['L', p.x], ['R', p.x + p.w - sw]].forEach(([k, x]) => {
      const id = `jj-${p.id || p.x + '_' + p.y}-${k}`;
      if (!have.has(id)) strips.push({ id, kind: '줄줄', jj: 1, color: '#a7a7a7', x, y: p.y, w: sw, h: p.h });
    });
  }
  const out = { ...fx, props: [...(fx.props || []), ...strips], panels: fx.panels.filter(p => !isJuljul(p)) };
  jjFixed.add(out);
  return out;
}
// 줄을 바꾼 매대를 저장할 때: 판(panels)도 줄로 바꾼 상태로 저장 (옮겨 간 줄이 다시 생기지 않게)
const jjSave = (pogId, fx, ug) => { if (jjFixed.has(fx)) { saveFx(pogId, fx.id, 'props', fx.props || [], ug); saveFx(pogId, fx.id, 'panels', fx.panels || [], ug); jjFixed.delete(fx); } };

/* 타공판 구멍: POG 사이트의 배경 무늬(타공판 그림) 크기를 구멍 간격으로 씀. 그림을 그대로 쓰지 않고 구멍을 직접 그림 (다른 사이트 그림이 막혀도 보이게)
   무늬를 못 읽은 예전 데이터는 매대명·매대 타입에 '타공'이 있으면 기본 간격으로 그림 */
const imgSize = new Map(); // 무늬 그림 주소 → { w, h } (크기가 'auto'일 때 그림 크기가 간격)
const bgUrl = img => (String(img || '').match(/url\(["']?(.*?)["']?\)/) || [])[1] || '';
function bgPitch(bg) {
  const m = String(bg?.size || '').match(/([\d.]+)px(?:\s+([\d.]+)px)?/);
  if (m) return { x: +m[1], y: +(m[2] || m[1]) };
  const u = bgUrl(bg?.img), z = u && imgSize.get(u);
  return z && z.w ? { x: z.w, y: z.h } : u ? { url: u } : null;
}
// 타공판 무늬 = POG 사이트 tagongbg… 그림만. canvasbg…는 POG 사이트 화면 바탕 모눈이라 타공이 아님 (사용자: 스페이스월이 타공으로 보였음)
const isPerfBg = img => /tagong/i.test(img || '');
// 타공 매대인지: POG 사이트 매대 종류(src.mdtype) B = 타공 (사용자: 타공이 아닌 매대도 타공으로 보였음). 종류를 모르면 무늬만 보고, 매대명·타입에 '타공'이 있으면 타공
const perfFx = f => !f?.src?.mdtype || f.src.mdtype === 'B' || /타공/.test(`${f.mdName || ''} ${f.fixtureType || ''} ${f.headerName || ''}`);
const isGridBg = img => /canvasbg/i.test(img || '');
function perfOf(f, frameW) {
  if (!perfFx(f)) return null;
  const bd = f.board && !isGridBg(f.board.img) ? f.board : null;
  const b = bd && (bd.holes ? { x: bd.holes.px, y: bd.holes.py } : isPerfBg(bd.img) ? bgPitch(bd) : null);
  if (b) return { ...b, bg: bd };
  if (/타공/.test(`${f.mdName || ''} ${f.fixtureType || ''} ${f.headerName || ''}`)) {
    const mm = +((f.mdName || '').match(/_(\d{3,4})(?:\D*)$/) || [])[1]; // 매대명 끝 숫자 = 폭(mm)일 때 25mm 간격으로
    const p = mm >= 300 && mm <= 3000 && frameW ? frameW / mm * 25 : 10;
    return { x: Math.max(5, Math.min(p, 30)), y: Math.max(5, Math.min(p, 30)) };
  }
  return null;
}
function holesOn(el, pitch, ox, oy, bg) {
  if (!pitch) return;
  if (pitch.url) { // 그림 크기를 아직 모름 → 불러와서 크기를 안 뒤에 그림
    const im = new Image();
    im.onload = () => { imgSize.set(pitch.url, { w: im.naturalWidth, h: im.naturalHeight }); holesOn(el, { x: im.naturalWidth, y: im.naturalHeight }, ox, oy, bg); };
    im.referrerPolicy = 'no-referrer'; im.src = pitch.url;
    return;
  }
  const px = Math.max(3, pitch.x), py = Math.max(3, pitch.y), r = Math.max(0.7, Math.min(px, py) * 0.16);
  el.classList.add('perf');
  el.style.backgroundImage = `radial-gradient(circle, #9e9e9e ${r}px, transparent ${r + 0.5}px)`;
  el.style.backgroundSize = `${px}px ${py}px`;
  el.style.backgroundPosition = bg?.pos && /px/.test(bg.pos) ? bg.pos : `${px / 2}px ${py / 2}px`;
}

/* ---------- 표지 (매장명 + POG) ---------- */
// 제목을 따로 안 적으면 지점명에서 끝의 '점'을 뺀 이름 (Keruen City점 → Keruen City)
const autoCoverTitle = pog => (pog.branchName || pog.storeName || '').trim().replace(/\s*점$/, '');
// 페이지 왼쪽 아래 매장명: 지점명, 없으면 POG 사이트의 매장명
const footStore = pog => pog.branchName || pog.storeName || '';
const coverTitle = pog => pog.coverTitle || autoCoverTitle(pog);
function buildCover(pog, { editable, L = LABELS_KO }) {
  const title = h('input', { class: 'f cover-title', title: '눌러서 표지 매장명 고치기' });
  // 표지 아래 매장명도 여기서 고침 (사용자) = branchName. 모든 페이지 아래 매장명도 같이 바뀜
  const store = h('input', { class: 'f cover-store', title: '눌러서 매장명 고치기 (모든 페이지 아래 매장명도 같이 바뀌어요)' });
  if (!editable) { title.disabled = true; store.disabled = true; }
  else { title.addEventListener('input', () => savePog(pog.id, 'coverTitle', title.value)); store.addEventListener('input', () => savePog(pog.id, 'branchName', store.value)); }
  // 표지의 담당자 글자는 'POG 팀' (사용자)
  const team = L.team || LABELS_KO.team;
  const page = h('div', { class: 'page cover' },
    h('div', { class: 'ph' }),
    h('div', { class: 'cover-gap' }),
    h('div', { class: 'cover-body' }, title, h('div', { class: 'cover-pog' }, 'POG')), // 아래 syncCover에서 '{팀} POG'
    h('div', { class: 'pf1' }, team + ' ', h('span', { class: 'pf-mgr' })),
    h('div', { class: 'pf2' }, store));
  return h('div', { class: 'page-block cover-block', 'data-id': '__cover' }, page);
}
function syncCover(block, pog) {
  const t = $('.cover-title', block);
  t.placeholder = autoCoverTitle(pog) || '매장명';
  if (t !== document.activeElement && t.value !== (pog.coverTitle || '')) t.value = pog.coverTitle || '';
  $('.pf-mgr', block).textContent = pog.manager || '';
  $('.cover-pog', block).textContent = pog?._merged ? 'POG 취합본' : pogTeam(pog) ? `${pogTeam(pog)} POG` : 'POG'; // 국내: 표지에 팀명, 취합본은 'POG 취합본' (사용자)
  const s = $('.cover-store', block);
  s.placeholder = pog.storeName || '매장명';
  if (s !== document.activeElement && s.value !== (pog.branchName || '')) s.value = pog.branchName || '';
}

/* ---------- 슬라이드 목록 (PPT처럼 왼쪽 썸네일) ---------- */
function makeThumbs(box, scroller, onActive, tools = null) { // tools = { can(), del(id), move(ids, dir), place(ids, beforeId) } : POG 만들기에서만
  const els = new Map();
  let active = null;
  // 여러 장 고르기 (POG 만들기): Shift+클릭 = 처음 누른 장부터 여기까지, Ctrl(⌘)+클릭 = 하나씩 넣고 빼기. 고른 장은 함께 끌거나 ▲▼로 옮김
  const sel = new Set(); let anchor = null;
  const fxIds = () => [...els.keys()].filter(k => els.get(k)._fxId);
  const paint = () => els.forEach((t, k) => t.classList.toggle('picked', sel.has(k)));
  const clearPick = () => { if (sel.size) { sel.clear(); paint(); } };
  const pick = (id, range) => {
    if (range && anchor && anchor !== id) {
      const ids = fxIds(), a = ids.indexOf(anchor), b = ids.indexOf(id);
      if (a >= 0 && b >= 0) { sel.clear(); ids.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(k => sel.add(k)); }
    } else { sel.has(id) ? sel.delete(id) : sel.add(id); anchor = id; }
    paint();
    if (sel.size > 1) toast(`${sel.size}장 골랐어요 · 끌어서 놓거나 ▲▼로 한꺼번에 옮겨요 (Esc = 고르기 풀기)`);
  };
  const group = id => sel.has(id) && sel.size > 1 ? fxIds().filter(k => sel.has(k)) : [id]; // 보이는 순서대로
  if (tools) document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && sel.size && box.isConnected && box.offsetParent) clearPick(); });
  const setActive = id => {
    els.forEach((t, k) => {
      const on = k === id;
      if (on && !t.classList.contains('on')) { // 썸네일 목록만 움직임 (페이지 화면은 그대로) · 지금 페이지 썸네일이 목록 가운데 오게 따라감 (사용자)
        const a = t.getBoundingClientRect(), b = box.getBoundingClientRect();
        if (b.height) box.scrollTop += ((a.top + a.height / 2) - (b.top + b.height / 2)) / ZM();
      }
      t.classList.toggle('on', on);
    });
    if (id !== active) { active = id; onActive?.(id); }
  };
  if (tools) { // 끌어다 놓을 자리: 마우스가 썸네일 위쪽 반이면 그 앞, 아래쪽 반이면 그 뒤
    const spot = ev => { const t = ev.target.closest('.thumb'); if (!t || !t._fxId) return null; const r = t.getBoundingClientRect(); return { t, after: ev.clientY > r.top + r.height / 2 }; };
    box.addEventListener('dragover', ev => {
      if (!ev.dataTransfer.types.includes('text/x-page')) return;
      ev.preventDefault(); const sp = spot(ev);
      $$('.thumb.drop-before, .thumb.drop-after', box).forEach(x => x.classList.remove('drop-before', 'drop-after'));
      if (sp) sp.t.classList.add(sp.after ? 'drop-after' : 'drop-before');
    });
    box.addEventListener('drop', ev => {
      const moving = ev.dataTransfer.getData('text/x-page').split(',').filter(Boolean), sp = spot(ev);
      $$('.thumb.drop-before, .thumb.drop-after', box).forEach(x => x.classList.remove('drop-before', 'drop-after'));
      if (!moving.length || !sp) return; ev.preventDefault();
      // 놓을 자리 = 끌고 있지 않은 페이지 중 그 자리 바로 다음 페이지 앞 (없으면 맨 뒤)
      const ids = fxIds(), i = ids.indexOf(sp.t._fxId) + (sp.after ? 1 : 0);
      tools.place(moving, ids.slice(i).find(k => !moving.includes(k)) ?? null);
    });
  }
  // 키보드 방향키로 페이지 넘기기 (사용자): ↓ → PageDown = 다음, ↑ ← PageUp = 앞. 글 쓰는 중·고르기 칸·매대 자르는 중에는 안 함
  document.addEventListener('keydown', ev => {
    if (!box.isConnected || !box.offsetParent || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey || ev.isComposing) return;
    const d = { ArrowDown: 1, ArrowRight: 1, PageDown: 1, ArrowUp: -1, ArrowLeft: -1, PageUp: -1 }[ev.key]; if (!d) return;
    const a = document.activeElement; if (typingEl() || a?.tagName === 'SELECT' || state.crop || $('#modal-root .modal-bg')) return;
    const list = [...els.entries()].filter(([, t]) => t.isConnected).sort(([, x], [, y]) => x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
    const i = list.findIndex(([k]) => k === active), nx = list[Math.max(0, Math.min(list.length - 1, (i < 0 ? 0 : i + d)))];
    if (!nx || nx[0] === active) return;
    ev.preventDefault(); nx[1]._block?.scrollIntoView({ block: 'start' }); setActive(nx[0]);
  });
  // 스크롤하면 지금 보고 있는 페이지를 표시
  let raf = 0;
  scroller.addEventListener('scroll', () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const top = scroller.getBoundingClientRect().top + 120;
      let cur = els.keys().next().value;
      for (const [id, t] of els) if (t._block?.getBoundingClientRect().top <= top) cur = id;
      setActive(cur);
    });
  });
  return {
    clear() { els.clear(); box.innerHTML = ''; active = null; },
    setActive,
    // entries: [{ id, block, name, fx }]  fx가 없으면 표지
    sync(entries) {
      const ids = new Set(entries.map(e => e.id));
      for (const [id, t] of els) if (!ids.has(id)) { t.remove(); els.delete(id); }
      entries.forEach((e, i) => {
        let t = els.get(e.id);
        if (!t) {
          const body = thCv(e.fx) ? buildCanvas(e.fx, 116, 150, null, { lazy: true }) : h('div', { class: 'th-cover' });
          t = h('div', { class: 'thumb', title: e.name },
            h('div', { class: 'th-no' }),
            h('div', { class: 'th-page' }, h('div', { class: 'th-head' }, h('span', { class: 'th-name' })), h('div', { class: 'th-body' }, body)));
          t.onclick = ev => {
            if (tools && e.fx && tools.can() && (ev.shiftKey || ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); pick(e.id, ev.shiftKey); return; }
            if (tools) { clearPick(); anchor = e.fx ? e.id : null; }
            t._block?.scrollIntoView({ behavior: 'smooth', block: 'start' }); setActive(e.id);
          };
          if (tools && e.fx) { // 페이지 위로·아래로·삭제 + 끌어서 순서 바꾸기
            const ab = (txt, title, fn, cls = '') => h('button', { type: 'button', class: cls, title, onclick: ev => { ev.stopPropagation(); fn(); } }, txt);
            $('.th-page', t).append(h('div', { class: 'th-act no-print' },
              ab('▲', '앞으로 (고른 장이 여럿이면 함께)', () => tools.move(group(e.id), -1)), ab('▼', '뒤로 (고른 장이 여럿이면 함께)', () => tools.move(group(e.id), 1)), ab('🗑', '이 페이지 삭제', () => tools.del(e.id), 'del')));
            t.draggable = true;
            t.addEventListener('dragstart', ev => {
              if (!tools.can()) { ev.preventDefault(); return; }
              const g = group(e.id); if (g.length === 1 && !sel.has(e.id)) clearPick();
              ev.dataTransfer.setData('text/x-page', g.join(',')); ev.dataTransfer.effectAllowed = 'move';
              g.forEach(k => els.get(k)?.classList.add('dragging'));
            });
            t.addEventListener('dragend', () => { $$('.thumb.dragging', box).forEach(x => x.classList.remove('dragging')); $$('.thumb.drop-before, .thumb.drop-after', box).forEach(x => x.classList.remove('drop-before', 'drop-after')); });
          }
          els.set(e.id, t);
        }
        t._block = e.block; t._fxId = e.fx ? e.id : null;
        t.title = e.name;
        const sig = e.fx ? itemSig(e.fx) : '';
        if (thCv(e.fx) && ((t._sig !== undefined && t._sig !== sig) || $('.th-cover', t))) $('.th-body', t).replaceChildren(buildCanvas(e.fx, 116, 150, null, { lazy: true }));
        t._sig = sig;
        $('.th-no', t).textContent = i + 1;
        t.classList.toggle('need', !!e.need); t.dataset.need = e.need || '';
        $('.th-name', t).textContent = e.fx ? e.name : '';
        if (!thCv(e.fx)) { let c = $('.th-cover', t); if (!c) $('.th-body', t).replaceChildren(c = h('div', { class: 'th-cover' })); c.innerHTML = ''; c.append(h('b', {}, e.name), e.fx ? h('small', {}, '추가 페이지') : h('b', {}, e.team ? (/POG/.test(e.team) ? e.team : `${e.team} POG`) : 'POG')); }
        if (box.children[i] !== t) box.insertBefore(t, box.children[i] || null);
      });
      if (!box.querySelector('.thumb.on') && entries[0]) setActive(entries[0].id);
      [...sel].forEach(k => { if (!ids.has(k)) sel.delete(k); }); if (!tools?.can()) sel.clear(); paint();
      box.classList.toggle('editing', !!tools?.can());
    },
  };
}
// 제품·집기가 바뀌었는지 (바뀌면 그림을 다시 그림): 개수 + 코드·위치를 짧게 줄인 값
const itemSig = fx => {
  const str = [...(fx.items || []).map(i => `${i.code}@${i.x},${i.y},${i.w},${i.h}`), ...(fx.props || []).map(p => `${p.x},${p.y},${p.w}`), ...(fx.panels || []).map(p => `${p.x},${p.y},${p.w},${p.h}`)].join('|');
  let hh = 0; for (let i = 0; i < str.length; i++) hh = (hh * 31 + str.charCodeAt(i)) | 0;
  return `${(fx.items || []).length}:${(fx.props || []).length}:${hh}:${JSON.stringify(fx.blocks || [])}:${JSON.stringify(fx.base || null)}:${fx.info ? 1 : 0}:${fx.infoH ? 1 : 0}:${isCounter(fx) ? 1 : 0}:${JSON.stringify(fx.cut || null)}:${state.crop?.id === fx.id ? 1 : 0}`;
};
/* 매대 붙이기: 얇은 매대(스페이스월 등) 두 개를 한 페이지에. 붙인 쪽 fixture.merged = [id…], 붙여진 쪽 .mergedInto = id.
   붙여진 페이지는 따로 안 나오고, 붙인 페이지 그림 오른쪽에 나란히 그린다 (입력칸·번역은 붙인 페이지 것) */
/* ---------- 매대 나누기 (사용자): fx.blocks = [{ id, items: [제품 id], props: [집기 id], dx, dy }]
   고른 제품(과 그 안의 집기)을 '묶음'으로 떼어 따로 회색 바탕을 칠하고, 끌어서 옮기거나(dx, dy = POG 사이트 px) 다른 페이지로 잘라 붙임.
   묶음에 없는 것 = 나머지. 그림은 withBlocks로 위치를 옮긴 복사본으로 그림 (원래 좌표는 그대로) */
// 매대 나누기 묶음 + 원래 매대(BASE) 옮기기·크기. 묶음 = fx.blocks[{id,items,props,dx,dy,s}], 원래 매대 = fx.base{dx,dy,s} (사용자)
// 크기(s)는 그 묶음의 왼쪽 위 모서리를 기준으로 키우거나 줄임. 묶음도 base도 없으면 그대로
const BASE = '__base';
function withBlocks(fx) {
  if (fx._blocks) return fx;
  const bl = (fx.blocks || []).filter(b => (b.items || []).length || (b.props || []).length);
  if (!bl.length && !fx.base) return fx;
  const ofI = new Map(), ofP = new Map();
  bl.forEach(b => { (b.items || []).forEach(id => ofI.set(String(id), b)); (b.props || []).forEach(id => ofP.set(String(id), b)); });
  const base = { id: BASE, base: true, dx: fx.base?.dx || 0, dy: fx.base?.dy || 0, s: fx.base?.s || 1, sx: fx.base?.sx, sy: fx.base?.sy, z: fx.base?.z };
  const raw = new Map(), add = (g, o) => { const r = raw.get(g.id) || { x0: Infinity, y0: Infinity }; r.x0 = Math.min(r.x0, o.x); r.y0 = Math.min(r.y0, o.y); raw.set(g.id, r); };
  const gI = o => ofI.get(String(o.id)) || base, gP = o => ofP.get(String(o.id)) || base;
  (fx.items || []).forEach(o => add(gI(o), o)); (fx.props || []).forEach(o => add(gP(o), o)); (fx.panels || []).forEach(o => add(base, o));
  // 가로·세로를 따로 바꾸면(사용자) 판·선반·제품 모두 그만큼 늘어남 (제품 사이 간격 없이. 비율 그대로는 Shift)
  const tr = (o, g, item) => {
    const r = raw.get(g.id), kx = g.sx ?? g.s ?? 1, ky = g.sy ?? g.s ?? 1, x = r.x0 + (o.x - r.x0) * kx + (g.dx || 0), y = r.y0 + (o.y - r.y0) * ky + (g.dy || 0);
    return { ...o, x, y, w: o.w * kx, h: (o.h || 0) * ky, _b: g.id }; // 제품도 판·선반과 같이 가로·세로 따로 커짐 (사용자: 작은 쪽 비율로 키우니 제품 사이에 간격이 생겼음)
  };
  return { ...fx, items: (fx.items || []).map(o => tr(o, gI(o), true)), props: (fx.props || []).map(o => tr(o, gP(o))), panels: (fx.panels || []).map(o => tr(o, base)), _blocks: [base, ...bl] };
}
// 매대 그림의 범위 (제품·집기·판, 묶음 위치 반영). 묶음을 처음 만들거나 붙여넣기 직전에 fx.frame으로 기억해 두고,
// 그 뒤에는 이 틀로만 그림 크기를 정함 → 묶음을 옮기거나 붙여넣어 매대 밖으로 튀어나와도 원래 매대가 작아지지 않음 (사용자)
function cvBox(fx) {
  const f = withBlocks(fx), objs = [...(f.panels || []), ...(f.props || []), ...(f.items || [])].filter(o => o.w > 0);
  if (!objs.length) return null;
  return { x0: Math.min(...objs.map(o => o.x)), y0: Math.min(...objs.map(o => o.y)), x1: Math.max(...objs.map(o => o.x + o.w)), y1: Math.max(...objs.map(o => o.y + Math.max(o.h || 0, 4))) };
}
const blkId = () => 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
function combineFx(host, kids) {
  const ext = f => { const xs = [...(f.props || []), ...(f.panels || []), ...(f.items || [])]; return xs.length ? [Math.min(...xs.map(o => o.x)), Math.max(...xs.map(o => o.x + o.w))] : [0, 0]; };
  let right = ext(host)[1];
  const out = { ...host, items: [...(host.items || [])], props: [...(host.props || [])], panels: [...(host.panels || [])], _kids: kids.map(k => k.id), _parts: [host, ...kids] };
  kids.forEach((k, gi) => {
    const [l, r] = ext(k), dx = right + 40 - l, sh = o => ({ ...o, x: o.x + dx, _g: gi + 1 });
    out.items.push(...(k.items || []).map(sh)); out.props.push(...(k.props || []).map(sh)); out.panels.push(...(k.panels || []).map(sh));
    right = r + dx;
  });
  return out;
}
function composeFx(list) {
  const byId = new Map(list.map(f => [f.id, f]));
  return list.filter(f => !(f.mergedInto && byId.has(f.mergedInto))).map(f => {
    const kids = (f.merged || []).map(id => byId.get(id)).filter(k => k && k.mergedInto === f.id);
    return kids.length ? combineFx(f, kids) : f;
  });
}
async function mergeNext(pogId, host, kid) {
  const b = writeBatch(db), ids = [kid.id, ...(kid.merged || [])], g = undoGroup();
  track(pogId, host.id, ['merged'], g); ids.forEach(id => track(pogId, id, ['mergedInto', 'merged'], g));
  b.update(doc(db, 'pogs', pogId, 'fixtures', host.id), { merged: [...(host.merged || []), ...ids], updatedAt: serverTimestamp() });
  ids.forEach(id => b.update(doc(db, 'pogs', pogId, 'fixtures', id), { mergedInto: host.id }));
  if ((kid.merged || []).length) b.update(doc(db, 'pogs', pogId, 'fixtures', kid.id), { merged: [] });
  await b.commit();
  toast(`'${displayName(kid)}'을(를) 이 페이지에 붙였어요`, ['↶ 되돌리기', () => undoMerge(pogId, host.id, ids, kid)]);
}
// 붙이기 되돌리기: 방금 붙인 매대(그 매대에 붙어 있던 것까지)를 원래대로
async function undoMerge(pogId, hostId, ids, kid) {
  const host = state.fixtures.get(hostId); if (!host) return;
  const b = writeBatch(db), g = undoGroup();
  track(pogId, hostId, ['merged'], g); [kid.id, ...(kid.merged || [])].forEach(id => track(pogId, id, ['mergedInto', 'merged'], g));
  b.update(doc(db, 'pogs', pogId, 'fixtures', hostId), { merged: (host.merged || []).filter(x => !ids.includes(x)), updatedAt: serverTimestamp() });
  b.update(doc(db, 'pogs', pogId, 'fixtures', kid.id), { mergedInto: '', merged: kid.merged || [] });
  (kid.merged || []).forEach(id => b.update(doc(db, 'pogs', pogId, 'fixtures', id), { mergedInto: kid.id }));
  await b.commit();
  toast('붙이기를 되돌렸어요');
}
async function unmerge(pogId, host, kidId) {
  const b = writeBatch(db), g = undoGroup();
  track(pogId, host.id, ['merged'], g); track(pogId, kidId, ['mergedInto'], g);
  b.update(doc(db, 'pogs', pogId, 'fixtures', host.id), { merged: (host.merged || []).filter(x => x !== kidId), updatedAt: serverTimestamp() });
  b.update(doc(db, 'pogs', pogId, 'fixtures', kidId), { mergedInto: '' });
  await b.commit();
  toast('떼어냈어요. 다시 따로 한 페이지가 돼요');
}

const slideEntries = (cover, pog, fixtures, blockOf) => [
  { id: '__cover', block: cover, name: coverTitle(pog) || '표지', team: pogTeam(pog) },
  ...fixtures.map(fx => ({ id: fx.id, block: blockOf(fx), name: displayName(fx), fx })),
];
edThumbs = makeThumbs($('#ed-thumbs'), $('#ed-pages'), id => {
  if (state.edPin && Date.now() < state.edPin.t && id !== state.edPin.id) return; // ▲▼로 옮기는 중: 옮긴 페이지를 그대로 '지금 페이지'로
  // 메모·묶음을 고른 페이지(또는 자르는 중)가 아직 화면에 보이면 스크롤해도 그 페이지 그대로 (사용자: 메모 서식이 나왔다가 사라짐 — 조금만 스크롤돼도 오른쪽 패널이 위 페이지로 넘어갔음)
  const cur = state.edActive && state.edActive !== id ? state.pageEls.get(state.edActive) : null;
  if (cur && (cur._sel || cur._selBlock || state.crop?.id === state.edActive)) {
    const r = cur.getBoundingClientRect(), sc = $('#ed-pages').getBoundingClientRect();
    if (r.bottom > sc.top + 40 && r.top < sc.bottom - 40) { const keep = state.edActive; queueMicrotask(() => edThumbs.setActive(keep)); return; }
  }
  state.edActive = id; renderSidePanel();
}, {
  can: () => !!state.edEditable,
  del: id => { const fx = state.fixtures.get(id); if (fx) deletePage(state.currentPog.id, fx); },
  move: (ids, dir) => movePage(state.currentPog.id, ids, dir),
  place: (ids, beforeId) => placePage(state.currentPog.id, ids, beforeId),
});
vwThumbs = makeThumbs($('#vw-thumbs'), $('#vw-pages'));
$$('.list-toggle').forEach(b => b.onclick = () => b.closest('.split').classList.toggle('list-off'));

/* ---------- POG 페이지 (A4 한 장 = 매대 하나) ---------- */
function buildPage(fx, pog, { editable, onItem, L = LABELS_KO }) {
  const pid = pog.id;
  const field = (f, el) => {
    el.dataset.f = f; el.classList.add('f');
    if (!editable) el.disabled = true;
    else {
      const fn = e => { if (e?.isComposing) return; saveFx(pid, fx.id, f, el.value); }; // 한글 조합 중엔 저장 안 함 → 조합이 끝나면 저장
      el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', fn);
      if (el.tagName !== 'SELECT') el.addEventListener('compositionend', () => fn());
    }
    return el;
  };
  const box = (label, ...c) => h('div', { class: 'sbox' }, h('div', { class: 'sbox-l' }, label), h('div', { class: 'sbox-c' }, ...c));

  if (fx.kind === 'free') return buildFreePage(fx, pog, { editable, field, L, box, onItem });
  const page = h('div', { class: 'page' },
    h('div', { class: 'ph' },
      field('headerName', h('input', { class: 'ph-name', placeholder: origName(fx) || '매대명',
        onclick: e => { if (editable && !e.target.value) openHeaderPicker(pog, fx); } })), // 비어 있으면 누를 때 도면이 뜸
      editable ? h('button', { class: 'ph-dw no-print', type: 'button', title: '도면에서 매대를 골라 헤더에 넣어요', onclick: () => openHeaderPicker(pog, fx) }, '📐 도면에서 고르기') : null,
      phCatEl(fx, pog)),
    isCounter(fx) ? h('div', { class: 'pb' }, h('div', { class: 'pcanvas' }, buildCanvas(fx, CANVAS_W + 208, CANVAS_H, onItem, { blockUI: editable && !(fx._parts), noCut: state.crop?.id === fx.id && !state.crop.bid, noBlockCut: state.crop?.id === fx.id ? state.crop.bid || null : null })))
    : h('div', { class: 'pb' + (fx.infoH ? ' info-h' : '') },
      h('div', { class: 'pcanvas' }, buildCanvas(fx, fx.infoH ? CANVAS_HW : CANVAS_W, fx.infoH ? CANVAS_HH : CANVAS_H, onItem, { blockUI: editable && !(fx._parts), noCut: state.crop?.id === fx.id && !state.crop.bid, noBlockCut: state.crop?.id === fx.id ? state.crop.bid || null : null })),
      infoSide(box, field, L, editable)),
    h('div', { class: 'pf1' }, L.mgr + ' ', h('span', { class: 'pf-mgr' }), editable ? mgrSelect(fx, pog) : null),
    h('div', { class: 'pf2' }, h('span', { class: 'pf-branch' })));

  return initInfo(finishBlock(fx, pog, page, editable), fx);
}
/* 매대 타입 = [매대] [사이즈] 두 칸 (사용자: 매대·사이즈를 따로). 저장은 예전처럼 한 글자(fixtureType, 예: 벽800·중앙 800·슬림/연장 800)
   → 숨은 칸(data-f="fixtureType")이 저장·불러오기를 그대로 하고, 보이는 두 칸은 그 값을 나눠 보여주고 합쳐서 넣음 */
// 매대 = 7가지 중에서 고름 (사용자). 예전 이름은 새 이름으로 맞춤: 슬림/연장·슬림 연장 → 연장/슬림, 중앙/연장 → 연장/중앙, 벽매대 → 벽
const FT_KINDS = ['슬림', '중앙', '벽', '타공', '스페이스월', '연장/슬림', '연장/중앙'];
const ftKindNorm = k => { const t = String(k || '').replace(/\s+/g, ''); if (!t) return '';
  if (/연장/.test(t)) return /슬림/.test(t) ? '연장/슬림' : /중앙/.test(t) || t === '연장' ? '연장/중앙' : k.trim();
  if (/^벽(매대)?$/.test(t)) return '벽'; if (/^스페이스월$/.test(t)) return '스페이스월'; return k.trim(); };
const ftParse = v => { const t = String(v || '').trim(), m = t.match(/^(.*?)\s*(\d[\d,]*)\s*$/); return m ? { k: ftKindNorm(m[1].trim()), z: m[2].replace(/,/g, '') } : { k: ftKindNorm(t), z: '' }; };
const ftNorm = v => { const { k, z } = ftParse(v); return ftJoin(k, z) || String(v || '').trim(); }; // 'POG 사이트·도면에서 온 이름'도 같은 모양으로
const ftJoin = (k, z) => { k = String(k || '').trim(); z = String(z || '').trim(); return !z ? k : !k ? z : k + (/(벽|타공)$/.test(k) ? '' : ' ') + z; }; // 벽800·타공450 / 중앙 800
function ftSplit(hid, editable) {
  hid.classList.remove('f'); // 보기 전용 글자 칸은 보이는 두 칸으로
  const kind = h('select', { class: 'f ft-kind', title: '매대 종류', disabled: !editable });
  const fillKind = cur => kind.replaceChildren(h('option', { value: '' }, editable ? '매대 고르기' : ''), ...[...FT_KINDS, ...(cur && !FT_KINDS.includes(cur) ? [cur] : [])].map(v => h('option', { value: v }, v)));
  fillKind('');
  const size = h('input', { class: 'f ft-size', list: 'dl-ftSize', inputmode: 'numeric', placeholder: editable ? '사이즈' : '', title: '사이즈 (예: 800)', disabled: !editable });
  const put = e => { if (e?.isComposing) return; hid.value = ftJoin(kind.value, size.value); hid.dispatchEvent(new Event('input')); };
  kind.addEventListener('change', () => { put(); if (editable && hid.value) addTypeGlossary(hid.value); });
  size.addEventListener('input', put); size.addEventListener('compositionend', () => put()); size.addEventListener('change', () => { if (editable && hid.value) addTypeGlossary(hid.value); });
  const wrap = h('div', { class: 'ft-split' }, hid, kind, size);
  // 고른 매대 이름이 끝까지 다 보이게 (사용자: '스페이스월'이 '스페이스'에서 잘렸음) → 칸이 좁으면 사이즈가 다음 줄로
  // 그 PC의 글꼴·화살표 그대로 재려고, 고른 이름 하나만 든 같은 고르기 칸을 잠깐 옆에 만들어 폭을 잼 (사용자: '연장/중앙'도 잘렸음)
  const fit = (n = 0) => { const t = kind.selectedOptions[0]?.text || ''; if (!t) { kind.style.minWidth = ''; return; }
    if (!kind.isConnected) { if (n < 20) requestAnimationFrame(() => fit(n + 1)); return; }
    const m = h('select', { class: kind.className, disabled: kind.disabled, style: 'position:absolute;visibility:hidden;width:auto;min-width:0;max-width:none;flex:none' }, h('option', {}, t));
    kind.parentNode.append(m); const w = m.offsetWidth; m.remove();
    if (!w) { if (n < 20) setTimeout(() => fit(n + 1), 500); return; } // 아직 안 보이는 페이지
    kind.style.minWidth = Math.ceil(w) + 2 + 'px'; };
  kind.addEventListener('change', () => fit());
  wrap._show = () => { const { k, z } = ftParse(hid.value); if (kind !== document.activeElement) { if (![...kind.options].some(o => o.value === k)) fillKind(k); kind.value = k; } if (size !== document.activeElement) size.value = z; fit(); };
  return wrap;
}
const ftShow = block => block?.querySelector('.ft-split')?._show?.();
// 오른쪽 집기 정보 칸 (매대 타입·고리·선반/파이프·이외집기)
const infoSide = (box, field, L, editable) => h('div', { class: 'pside' },
  box(L.type, ftSplit(field('fixtureType', h('input', { type: 'hidden' })), editable)),
  box(L.hook, h('div', { class: 'hook-list' })),
  box(L.sp, h('div', { class: 'sp-list' }), field('spMemo', h('textarea', { rows: 2, class: 'ex-memo', placeholder: editable ? '메모 (선택)' : '' }))), // 선반/파이프 메모 (사용자)
  box(L.other, h('div', { class: 'ex-list' }), field('otherFixtures', h('textarea', { rows: 2, class: 'ex-memo', placeholder: editable ? '기타 메모 (선택)' : '' }))));
function initInfo(block, fx) {
  if (!block.querySelector('.pside')) return block;
  block._extras = structuredClone(fx.extras || []);
  renderExtras(block);
  block._sp = spRows(fx); renderSp(block);
  block._hooks = hookRows(fx); renderHooks(block);
  return block;
}
/* 고리타입/갯수: 여러 줄 (사용자: 한 종류만 넣을 수 있었음). fixture.hooks = [{ id, name, qty }]
   예전 데이터(hookType·hookCount 한 칸)는 첫 줄로 읽음. 저장할 때 첫 줄을 hookType·hookCount에도 같이 맞춰 둠 */
function hookRows(fx) {
  if (Array.isArray(fx.hooks) && fx.hooks.length) return structuredClone(fx.hooks);
  return [{ id: 'h0', name: fx.hookType || '', qty: fx.hookCount ?? '' }];
}
// 직접 쓴 고리타입을 집기·고리·매대 등록 '고리타입'에도 넣기 (이미 있으면 그대로). 못 넣어도 이 페이지에는 저장돼 있음
// 매대 타입 직접 입력 (사용자): 새 이름이면 집기·고리·매대 등록 '매대타입'에도 넣어서 다음부터 목록에 나오게
async function addTypeGlossary(name) {
  name = (name || '').trim(); const n = norm(name); if (!n || glossaryOf('매대타입').some(g => norm(g.ko) === n)) return;
  const id = 'ft_' + name.replace(/[\/.#$\[\]]/g, '_');
  try {
    await setDoc(doc(db, 'glossary', id), { cat: '매대타입', ko: name, auto: true, createdAt: serverTimestamp(), createdBy: me() }, { merge: true });
    glLog({ id, cat: '매대타입', ko: name }, 'auto', []);
    toast(`'${name}'을 집기·고리·매대 등록 '매대타입'에도 넣었어요`);
  } catch (e) { console.warn('사전에 넣지 못했어요 (보안 규칙)', e.code || e); }
}
async function addHookGlossary(name) {
  const n = norm(name); if (!n || glossaryOf('고리타입').some(g => norm(g.ko) === n)) return;
  const id = 'hk_' + name.replace(/[\/.#$\[\]]/g, '_');
  try {
    await setDoc(doc(db, 'glossary', id), { cat: '고리타입', ko: name, auto: true, createdAt: serverTimestamp(), createdBy: me() }, { merge: true });
    glLog({ id, cat: '고리타입', ko: name }, 'auto', []);
    toast(`'${name}'을 집기·고리·매대 등록 '고리타입'에도 넣었어요`);
  } catch (e) { console.warn('사전에 넣지 못했어요 (보안 규칙)', e.code || e); }
}
function renderHooks(block) {
  const box = block.querySelector('.page .hook-list'); if (!box) return;
  const ed = block._editable, list = block._hooks;
  const save = () => { const g = `${block._fx}|hooks`, f = list[0] || {}; saveFx(block._pog, block._fx, 'hooks', structuredClone(list), g); saveFx(block._pog, block._fx, 'hookType', f.name || '', g); saveFx(block._pog, block._fx, 'hookCount', f.qty ?? '', g); };
  box.replaceChildren(...list.map(x => {
    const sel = h('select', { class: 'f hook-sel', disabled: !ed }); if (ed) sel.dataset.custom = '1'; fillHookSelect(sel, x.name || '');
    const qty = h('input', { class: 'f hook-cnt', type: 'number', min: 0, placeholder: '0', disabled: !ed });
    qty.value = x.qty ?? '';
    sel.addEventListener('change', async () => {
      if (sel.value === '__custom') { // 고리타입 직접 입력 (사용자). 집기·고리·매대 등록 '고리타입'에도 넣음
        const v = (prompt('고리타입 이름을 직접 써 주세요 (예: 월1선후크100(은색))', '') || '').trim();
        if (!v) { sel.value = x.name || ''; return; }
        x.name = v; save(); addHookGlossary(v); renderHooks(block); return;
      }
      x.name = sel.value; save();
    });
    qty.addEventListener('input', () => { x.qty = qty.value === '' ? '' : Number(qty.value); save(); });
    return h('div', { class: 'hook-row' }, sel, h('span', { class: 'x' }, '×'), qty,
      ed && list.length > 1 ? h('button', { class: 'ex-del no-print', title: '삭제', onclick: () => { list.splice(list.indexOf(x), 1); save(); renderHooks(block); } }, '×') : null);
  }), ...(ed ? [h('button', { class: 'ex-add no-print', onclick: () => { list.push({ id: uid(), name: '', qty: '' }); save(); renderHooks(block); } }, '+ 고리 추가')] : []));
  roFill(block);
}

/* 이외집기: 사전 '집기'에서 고르고 × 수량 (여러 줄). fixture.extras = [{ id, name, qty }]
   사전에 없는 이름을 직접 쓰면 2.2 번역에서 빨간 ! 로 표시됨 */
/* 선반/파이프여부: 고리타입처럼 [선반 ▾] × [수량] 줄들. fixture.sp = [{ id, name, qty }]
   가져올 때 POG 사이트 선반·파이프 수로 자동으로 채움. 예전 글자(shelfPipe '선반 3 / 파이프 12')만 있으면 읽어서 줄로 바꿈.
   저장할 때 shelfPipe 글자도 같이 맞춰 둠 */
const SP_DEFAULT = ['선반', '파이프'];
const autoSp = (sh, pi) => [...(sh ? [{ id: 'p0', name: '선반', qty: sh }] : []), ...(pi ? [{ id: 'p1', name: '파이프', qty: pi }] : [])];
// 선반/파이프 칸: 직접 고치지 않은(가져온 그대로인) 페이지는 그림의 선반·파이프로 다시 셈 → 다시 가져오기 없이 새로고침만으로 (사용자)
// 맨 아래 선반은 빼고, 파이프는 POG 사이트 옵션(Y)으로. 선반 이름이 있는 데이터만 (없으면 저장된 그대로)
// 그림 위쪽부터 같은 순서로 (사용자: 그림은 파이프 → 선반인데 칸은 늘 선반이 위였음) — 가져올 때·불러올 때 같이 씀
// POG 사이트 데이터에 '선반' 이름이 없으면 파이프가 아닌 집기 막대를 선반으로 보고 순서만 정함 (갯수는 그대로)
const spOrder = (rows, ps) => { ps = ps || []; const top = fn => Math.min(...ps.filter(fn).map(p => Number(p.y) || 0));
  const shf = ps.some(isShelf) ? isShelf : p => !isPipe(p);
  if (rows.length !== 2 || !ps.some(isPipe) || !ps.some(shf)) return rows;
  const pipeFirst = top(isPipe) < top(shf), isP = r => /파이프/.test(r.name || '');
  return pipeFirst === isP(rows[0]) ? rows : [rows[1], rows[0]]; };
const spIsAuto = (raw, fx) => { const a = JSON.stringify(autoSp(fx.shelfCount, fx.pipeCount)); return JSON.stringify(raw) === a || JSON.stringify([...raw].reverse()) === a; }; // 순서만 바뀐 것도 가져온 그대로
function spRows(fx) {
  const raw = spRowsRaw(fx);
  if (fx.kind === 'free' || fx.spManual) return raw;
  if (!spIsAuto(raw, fx)) return spOrder(raw, fx.props); // 저장된 갯수가 가져온 숫자와 달라도(직접 고친 표시가 없으면) 순서는 그림대로 (사용자: 새로 가져온 POG인데 선반이 위) // 직접 고친(지운) 칸은 그대로 (사용자: 마지막 줄을 지우면 다시 채워졌음)
  const ps = fx.props || [], sh = ps.filter(isShelf).length; if (!sh) return spOrder(raw, ps); // 선반 이름이 없는 데이터: 갯수는 저장된 그대로, 순서만 그림대로
  const rows = autoSp(Math.max(0, sh - 1), ps.some(isPipe) ? ps.filter(isPipe).length : (fx.pipeCount || 0));
  return spOrder(rows, ps);
}
function spRowsRaw(fx) {
  if (Array.isArray(fx.sp)) return structuredClone(fx.sp);
  const t = (fx.shelfPipe || '').trim();
  if (!t) return autoSp(fx.shelfCount, fx.pipeCount);
  const rows = []; let m, i = 0; const re = /([^\d\/,·]+?)\s*(\d+)/g;
  while ((m = re.exec(t))) rows.push({ id: 'p' + i++, name: m[1].trim(), qty: Number(m[2]) });
  return rows.length ? rows : [{ id: 'p0', name: t, qty: '' }];
}
const spText = rows => rows.filter(r => (r.name || '').trim()).map(r => `${r.name}${r.qty !== '' && r.qty != null ? ' ' + r.qty : ''}`).join(' / ');
function renderSp(block) {
  const box = block.querySelector('.page .sp-list'); if (!box) return;
  const ed = block._editable, list = block._sp;
  const save = () => { const g = `${block._fx}|sp`; saveFx(block._pog, block._fx, 'sp', structuredClone(list), g); saveFx(block._pog, block._fx, 'shelfPipe', spText(list), g); saveFx(block._pog, block._fx, 'spManual', true, g); }; // 직접 고친 표시 → 그림으로 다시 세지 않음
  // 선택지 = 선반·파이프 + 사전 '선반/파이프' + 이 POG에서 직접 넣은 이름. 없으면 '+ 직접 입력…' (사용자: POG팀이 옵션에 없는 것도 넣게)
  const used = () => [...(state.fixtures?.values?.() || [])].flatMap(f => Array.isArray(f.sp) ? f.sp.map(r => r.name) : []).filter(Boolean);
  // 사전 이름과 이 POG에서만 쓴 이름을 나눠 보여줌. 띄어쓰기·대소문자만 다른 이름은 하나로 (사용자: 'BK 거는화일집기'가 두 번 보였음)
  const opts = cur => {
    const seen = new Set(), dict = [], only = [];
    const put = (arr, v) => { const k = norm(v); if (!k || seen.has(k)) return; seen.add(k); arr.push(v); };
    [...SP_DEFAULT, ...glossaryOf('선반/파이프').map(g => g.ko)].forEach(v => put(dict, v));
    if (cur && !seen.has(norm(cur))) put(only, cur);
    used().forEach(v => put(only, v));
    return { dict, only };
  };
  const CUSTOM = '__custom';
  box.replaceChildren(...list.map(x => {
    const { dict, only } = opts(x.name), opt = o => h('option', { value: o }, o);
    // 지금 값이 사전 이름과 띄어쓰기만 다르면 그 칸은 지금 값 그대로 보여줌
    const curAlias = x.name && !dict.includes(x.name) && !only.includes(x.name) ? [opt(x.name)] : [];
    const sel = h('select', { class: 'f sp-sel', disabled: !ed }, h('option', { value: '' }, ''), ...curAlias,
      h('optgroup', { label: '집기·고리·매대 등록' }, ...dict.map(opt)),
      only.length ? h('optgroup', { label: '이 POG에서 직접 쓴 이름 (등록 안 됨)' }, ...only.map(opt)) : null,
      ed ? h('option', { value: CUSTOM }, '+ 직접 입력…') : null);
    sel.value = x.name || '';
    const qty = h('input', { class: 'f ex-qty', type: 'number', min: 0, placeholder: '0', disabled: !ed });
    qty.value = x.qty ?? '';
    // 사전에 없는 이름이면 ERP 질문 먼저. 창을 X로 닫으면 아무것도 저장 안 함 (사용자)
    sel.addEventListener('change', async () => {
      if (sel.value === CUSTOM) {
        const v = (prompt('선반/파이프 이름을 직접 써 주세요 (예: 걸이봉, 아크릴 선반)', '') || '').trim();
        if (!v) { sel.value = x.name || ''; return; }
        if (await addFxGlossary('선반/파이프', v) === null) { sel.value = x.name || ''; return; }
        x.name = v; save(); renderSp(block); return;
      }
      const v = sel.value;
      if (only.includes(v) && await addFxGlossary('선반/파이프', v) === null) { sel.value = x.name || ''; return; }
      x.name = v; save();
    });
    qty.addEventListener('input', () => { x.qty = qty.value === '' ? '' : Number(qty.value); save(); });
    return h('div', { class: 'ex-row' }, sel, h('span', { class: 'x' }, '×'), qty,
      ed ? h('button', { class: 'ex-del no-print', title: '삭제', onclick: () => { list.splice(list.indexOf(x), 1); save(); renderSp(block); } }, '×') : null);
  }), ...(ed ? [h('button', { class: 'ex-add no-print', onclick: () => { list.push({ id: uid(), name: '', qty: '' }); save(); renderSp(block); } }, '+ 추가')] : []));
  roFill(block);
}
// POG팀이 새로 넣은 선반/파이프·집기 이름은 사전에도 넣음. 넣기 전에 'ERP 주문이 되는 제품입니까?' → 아니오 = 제작필요 (사용자)
const fxAsked = new Set();
async function addFxGlossary(cat, name) {
  name = (name || '').trim();
  const n = norm(name); if (!n || (cat === '선반/파이프' && SP_DEFAULT.some(x => norm(x) === n)) || glossaryOf(cat).some(g => norm(g.ko) === n)) return;
  const key = cat + '|' + n; if (fxAsked.has(key)) return; fxAsked.add(key);
  const erp = await askYesNo('ERP 주문이 되는 제품입니까?', `'${name}' (${cat === '집기' ? '이외집기' : '선반/파이프'})은(는) 집기·고리·매대 등록에 없는 새 이름이에요.\n아니오를 누르면 집기·고리·매대 등록에 '제작필요'로 표시돼요.`);
  if (erp === null) { fxAsked.delete(key); return null; } // X·바깥 누름 = 취소 (사전에도, 페이지에도 저장 안 함)
  const make = erp === false;
  const id = (cat === '집기' ? 'ex_' : 'sp_') + name.replace(/[\/.#$\[\]]/g, '_');
  try {
    await setDoc(doc(db, 'glossary', id), { cat, ko: name, auto: true, ...(make ? { make: true } : {}), createdAt: serverTimestamp(), createdBy: me() }, { merge: true });
    glLog({ id, cat, ko: name }, 'auto', make ? [{ f: 'make', from: '', to: '○' }] : []);
    toast(`'${name}'을 집기·고리·매대 등록 '${cat}'에도 넣었어요` + (make ? ' (제작필요)' : ''));
  } catch (e) { fxAsked.delete(key); console.warn('사전에 넣지 못했어요 (보안 규칙)', e.code || e); }
}
function renderExtras(block) {
  const box = block.querySelector('.page .ex-list'); if (!box) return;
  const ed = block._editable, list = block._extras;
  const save = () => saveFx(block._pog, block._fx, 'extras', structuredClone(list));
  box.replaceChildren(...list.map(x => {
    const name = h('input', { class: 'f ex-name', list: 'dl-extras', placeholder: ed ? '고르거나 직접 입력' : '', title: '목록에서 고르거나 직접 써도 돼요. 새 이름은 ERP 질문 후 집기·고리·매대 등록 집기에도 들어가요', disabled: !ed });
    const qty = h('input', { class: 'f ex-qty', type: 'number', min: 0, placeholder: '0', disabled: !ed });
    name.value = x.name || ''; qty.value = x.qty ?? '';
    if (x.color) { name.style.color = x.color; qty.style.color = x.color; } // 수량에도 같은 색 (사용자)
    const col = ed ? h('input', { type: 'color', class: 'ex-color no-print', title: '글자 색', value: x.color || '#000000' }) : null;
    col?.addEventListener('input', () => { x.color = col.value; name.style.color = col.value; qty.style.color = col.value; save(); });
    name.addEventListener('input', () => { x.name = name.value; save(); });
    // 사전에 없는 새 집기면 ERP 질문 (사용자). 창을 X로 닫으면 고치기 전 이름으로 되돌림 (저장 안 함)
    let prev = x.name || '';
    name.addEventListener('focus', () => { prev = x.name || ''; });
    name.addEventListener('change', async () => {
      if (!ed) return;
      if (await addFxGlossary('집기', name.value) === null) { x.name = prev; name.value = prev; save(); toast('넣지 않았어요'); return; }
      prev = x.name || '';
    });
    qty.addEventListener('input', () => { x.qty = qty.value === '' ? '' : Number(qty.value); save(); });
    return h('div', { class: 'ex-row' }, col, name, h('span', { class: 'x' }, '×'), qty,
      ed ? h('button', { class: 'ex-del no-print', title: '삭제', onclick: () => { list.splice(list.indexOf(x), 1); save(); renderExtras(block); } }, '×') : null);
  }), ...(ed ? [h('button', { class: 'ex-add no-print', onclick: () => { list.push({ id: uid(), name: '', qty: '' }); save(); renderExtras(block); block.querySelector('.page .ex-row:last-of-type .ex-name')?.focus(); } }, '+ 집기 추가')] : []));
  roFill(block);
}
// 페이지 블록 마무리: 메모 층(네모·글상자·화살표·사진)과 편집 막대를 붙임
function finishBlock(fx, pog, page, editable) {
  const block = h('div', { class: 'page-block', 'data-id': fx.id });
  block._editable = editable;
  block._pog = pog.id; block._fx = fx.id;
  block._notes = structuredClone(fx.notes || []);
  block._sel = null;
  page.append(h('div', { class: 'anno' + (editable ? ' edit' : '') }));
  block._itemSig = itemSig(fx);
  if (editable) { block._bar = buildNoteBar(block); renderNoteBar(block); } // 오른쪽 패널에 붙여서 보여줌 (고른 메모가 없을 때 안내 글도)
  block.append(page);
  if (editable) page.addEventListener('pointerdown', e => {
    setEdActive(fx.id);
    if (e.target.closest('.nt, .nh')) return;
    if (state.split?.id === fx.id && e.target.closest('.pcanvas')) { splitPointer(e, block); return; }
    const rz = e.target.closest('.cv-blk-r');
    if (rz) { resizeBlock(e, block, rz.dataset.b); return; }
    const hd = e.target.closest('.cv-blk-h');
    if (hd) { dragBlock(e, block, hd.dataset.b); return; }
    const ce = e.target.closest('.cv-blk-c'); // 변 가운데 막대 = 바로 자르기 (사용자: 버튼 없이 마우스로)
    if (ce) { cropEdge(e, block, ce.dataset.b, ce.dataset.k); return; }
    selectNote(block, null);
    const item = e.target.closest('.cv-item');
    selectItem(block, item ? item.dataset.id : null);
    // 매대·옮겨 온 매대 그림 안을 누르면 그 매대를 고르고, 끌면 옮김 (사용자: 그림처럼 마우스로)
    const grp = e.target.closest('.pcanvas .cv-bgrp');
    if (grp && !state.crop && grp.querySelector(':scope > .cv-blk')) dragBlock(e, block, grp.dataset.b, false);
  });
  renderNotes(block);
  return block;
}

/* ---------- 추가 페이지 (POG 없이 사진·글·메모만) ---------- */
// 빈 페이지 팀명 선택지: 사전 '팀명' + 이 POG 페이지들의 팀명 (지금 값도 남겨 둠)
function teamOptions(cur) {
  const names = [...glossaryOf('팀명').map(g => g.ko), ...[...(state.fixtures?.values?.() || [])].filter(f => f.kind !== 'free').map(f => catName(f.teamName))].filter(Boolean);
  return ['', ...new Set([...names.sort((a, b) => a.localeCompare(b, 'ko')), ...(cur ? [catName(cur)] : [])])];
}
function fillTeamSelect(sel, v) {
  const opts = teamOptions(v), sig = opts.join('|');
  if (sel.dataset.sig !== sig) { sel.replaceChildren(...opts.map(t => h('option', { value: t }, t || '팀명 고르기'))); sel.dataset.sig = sig; }
  if (sel !== document.activeElement) sel.value = catName(v || '');
}
function buildFreePage(fx, pog, { editable, field, L = LABELS_KO, box, onItem }) {
  // 빈 페이지 (사용자): fx.info = 오른쪽 집기 정보 칸, 다른 페이지에서 잘라 붙인 매대(items·props)가 있으면 그림
  const hasCv = (fx.items || []).length || (fx.props || []).length;
  const body = hasCv || fx.info
    ? h('div', { class: 'pb' + (fx.info && fx.infoH ? ' info-h' : '') },
      hasCv ? h('div', { class: 'pcanvas' }, buildCanvas(fx, fx.info ? (fx.infoH ? CANVAS_HW : CANVAS_W) : CANVAS_W + 208, fx.info && fx.infoH ? CANVAS_HH : CANVAS_H, onItem, { blockUI: editable, noCut: state.crop?.id === fx.id && !state.crop.bid, noBlockCut: state.crop?.id === fx.id ? state.crop.bid || null : null })) : h('div', { class: 'pcanvas free-blank' }),
      fx.info ? infoSide(box, field, L, editable) : null)
    : h('div', { class: 'pb free-body' });
  const page = h('div', { class: 'page free' },
    h('div', { class: 'ph' }, field('headerName', h('input', { class: 'ph-name', placeholder: '제목 (예: 3단 각고리 참고사진)' })),
      // 빈 페이지도 도면 매대에 연결 (사용자). 고르면 제목에 도면 매대명이 들어감
      editable ? h('button', { class: 'ph-dw no-print', type: 'button', title: '도면에서 매대를 골라 제목에 넣어요', onclick: () => openHeaderPicker(pog, fx) }, '📐 도면에서 고르기') : null,
      // 팀명(카테고리): 있는 것 중에서만 고름 (사용자) — 사전 '팀명' + 이 POG에 있는 팀명
      editable ? field('teamName', h('select', { class: 'ph-cat ph-cat-sel', title: '팀명(카테고리) 고르기' }, ...teamOptions(fx.teamName).map(t => h('option', { value: t }, t || '팀명 고르기'))))
        : phCatEl(fx, pog)),
    body,
    h('div', { class: 'pf1' }, L.mgr + ' ', h('span', { class: 'pf-mgr' }), editable ? mgrSelect(fx, pog) : null),
    h('div', { class: 'pf2' }, h('span', { class: 'pf-branch' })));
  return initInfo(finishBlock(fx, pog, page, editable), fx);
}
// 썸네일에 매대 그림을 그릴지: 매대 페이지, 또는 매대를 붙여넣은 빈 페이지
const thCv = fx => !!fx && (fx.kind !== 'free' || !!(fx.items || []).length || !!(fx.props || []).length);
const sortedFx = () => [...state.fixtures.values()].sort((a, b) => a.order - b.order);
async function addFreePage(pogId, afterOrder) {
  const list = sortedFx(), next = list.find(f => f.order > afterOrder);
  const order = next ? (afterOrder + next.order) / 2 : afterOrder + 1; // 사이에 끼워 넣기
  const id = 'free_' + Date.now().toString(36);
  track(pogId, id, 'new');
  try {
    await setDoc(doc(db, 'pogs', pogId, 'fixtures', id), {
      kind: 'free', order, headerName: '', notes: [], items: [], props: [], memo: '', photos: [],
      teamName: '', mdName: '', createdAt: serverTimestamp(), createdBy: me(),
    });
    toast('빈 페이지를 추가했어요');
    setTimeout(() => { state.pageEls.get(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); setEdActive(id); }, 300);
  } catch (e) { toast('추가 실패: ' + e.message); }
}
// 페이지 순서 바꾸기 (화면에 보이는 페이지 기준. 붙인 매대는 붙은 페이지를 따라감). 바뀐 순서대로 order를 1, 2, 3… 다시 매김
// opt = { g: 되돌리기 묶음, act: 기록 글, fx: 기록할 페이지, what } — 순서 기록은 줄마다가 아니라 한 줄로 (사용자)
async function reorderPages(pogId, ids, opt = {}) {
  const changed = ids.map((id, i) => [id, i + 1]).filter(([id, o]) => state.fixtures.get(id)?.order !== o), g = opt.g || undoGroup();
  if (!changed.length) return;
  changed.forEach(([id]) => track(pogId, id, ['order'], g));
  addLog(['pogs', pogId], { fx: opt.fx || '__cover', area: 'make', act: opt.act || '페이지 순서 바꿈', what: opt.what || `${changed.length}장` });
  try {
    for (let i = 0; i < changed.length; i += 400) {
      const b = writeBatch(db);
      changed.slice(i, i + 400).forEach(([id, o]) => b.update(doc(db, 'pogs', pogId, 'fixtures', id), { order: o }));
      await b.commit();
    }
  } catch (e) { alert('순서를 바꾸지 못했어요: ' + (e.code || e.message)); }
}
const shownIds = () => [...(state.edComposed?.keys() || [])];
// fxIds = 페이지 하나 또는 여러 장 (썸네일에서 Shift·Ctrl로 고른 것). 여러 장이면 서로 순서는 그대로 두고 함께 움직임
function movePage(pogId, fxIds, dir, opt = {}) {
  const ids = shownIds(), mv = new Set([fxIds].flat());
  const idx = ids.map((x, i) => mv.has(x) ? i : -1).filter(i => i >= 0);
  if (!idx.length || (dir < 0 ? idx[0] === 0 : idx.at(-1) === ids.length - 1)) return;
  for (const i of dir < 0 ? idx : idx.reverse()) [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]];
  const names = [...mv].map(id => state.fixtures.get(id)).filter(Boolean).map(displayName);
  return reorderPages(pogId, ids, { act: dir < 0 ? '페이지 앞으로' : '페이지 뒤로', fx: mv.size === 1 ? [...mv][0] : '__cover', what: names.slice(0, 3).join(', ') + (names.length > 3 ? ` 외 ${names.length - 3}장` : ''), ...opt });
}
function placePage(pogId, fxIds, beforeId) { // beforeId 앞으로 (null이면 맨 뒤)
  const all = shownIds(), mv = new Set([fxIds].flat()), moving = all.filter(x => mv.has(x));
  if (!moving.length || mv.has(beforeId)) return;
  const ids = all.filter(x => !mv.has(x)), k = beforeId ? ids.indexOf(beforeId) : ids.length;
  ids.splice(k < 0 ? ids.length : k, 0, ...moving);
  if (ids.every((x, i) => x === all[i])) return;
  const names = moving.map(id => state.fixtures.get(id)).filter(Boolean).map(displayName);
  return reorderPages(pogId, ids, { act: '페이지 옮김', fx: moving.length === 1 ? moving[0] : '__cover', what: names.slice(0, 3).join(', ') + (names.length > 3 ? ` 외 ${names.length - 3}장` : '') });
}
// 페이지 삭제 (매대 페이지·추가 페이지 모두). 붙여 둔 매대가 있으면 떼어서 따로 페이지로 남김
// 제품이 하나도 없는 매대 페이지 (추가 페이지·붙여진 매대 제외, 붙인 페이지는 붙은 매대까지 합쳐서 봄)
const emptyPages = () => composeFx(sortedFx()).filter(f => f.kind !== 'free' && !(f.items || []).length);
async function deleteEmptyPages(pogId) {
  const list = emptyPages(); if (!list.length) return;
  if (!confirm(`제품이 하나도 없는 매대 페이지 ${list.length}장을 지울까요?\n${list.map(displayName).join(', ')}\n(Ctrl+Z로 되돌릴 수 있어요)`)) return;
  try {
    const g = undoGroup(), ids = list.flatMap(f => [f.id, ...((f._parts || []).map(p => p.id))]).filter((v, i, s) => s.indexOf(v) === i);
    let b = writeBatch(db), n = 0;
    for (const id of ids) { track(pogId, id, '*', g); b.delete(doc(db, 'pogs', pogId, 'fixtures', id)); if (++n >= 400) { await b.commit(); b = writeBatch(db); n = 0; } }
    track(pogId, '__pog', ['fixtureCount'], g);
    b.update(doc(db, 'pogs', pogId), { fixtureCount: Math.max(0, (state.currentPog?.fixtureCount || ids.length) - ids.length), updatedAt: serverTimestamp() });
    await b.commit();
    toast(`제품 없는 페이지 ${ids.length}장을 지웠어요 · Ctrl+Z로 되돌릴 수 있어요`);
  } catch (e) { alert('지우지 못했어요: ' + (e.code || e.message)); }
}
async function deletePage(pogId, fx) {
  const kids = (fx.merged || []).filter(id => state.fixtures.get(id)?.mergedInto === fx.id);
  const msg = fx.kind === 'free' ? `'${displayName(fx)}' 페이지를 삭제할까요?`
    : `'${displayName(fx)}' 페이지를 삭제할까요?\n입력한 매대명·고리·이외집기·메모도 함께 지워져요.${kids.length ? `\n붙여 둔 매대 ${kids.length}개는 떼어져서 따로 페이지로 남아요.` : ''}\n(나중에 POG 사이트에서 다시 가져오면 이 매대가 맨 뒤에 다시 생길 수 있어요)`;
  if (!confirm(msg)) return;
  const ord = [...(state.edComposed?.keys() || [])], pi = ord.indexOf(fx.id), prevId = pi > 0 ? ord[pi - 1] : null; // 지운 뒤 바로 앞 페이지로 (사용자: 첫 페이지로 돌아갔음)
  try {
    const b = writeBatch(db), g = undoGroup();
    kids.forEach(id => track(pogId, id, ['mergedInto'], g)); track(pogId, fx.id, '*', g); track(pogId, '__pog', ['fixtureCount'], g);
    kids.forEach(id => b.update(doc(db, 'pogs', pogId, 'fixtures', id), { mergedInto: '' }));
    b.delete(doc(db, 'pogs', pogId, 'fixtures', fx.id));
    if (fx.kind !== 'free') b.update(doc(db, 'pogs', pogId), { fixtureCount: Math.max(0, (state.currentPog?.fixtureCount || 1) - 1), updatedAt: serverTimestamp() });
    await b.commit();
    toast(`'${displayName(fx)}' 페이지를 삭제했어요 · Ctrl+Z로 되돌릴 수 있어요`); // 메모 사진 파일은 되돌릴 수 있게 남겨 둠
    const go = () => { const el = (prevId && state.pageEls.get(prevId)) || state.coverEl; if (!el) return; el.scrollIntoView({ block: 'start' }); state.edActive = prevId || '__cover'; renderSidePanel(); };
    setTimeout(go, 150); setTimeout(go, 600);
  } catch (e) { alert('삭제하지 못했어요: ' + (e.code || e.message)); }
}

/* 빈 페이지 한꺼번에 삭제 (사용자): 제품이 하나도 없는 페이지(빈 페이지는 그림도 없는 것)를 골라 한 번에. 메모가 있는 페이지는 목록에 보이되 처음엔 체크 안 함. Ctrl+Z로 되돌림 */
function openEmptyPages() {
  const pog = state.currentPog; if (!pog) return;
  if (!state.edEditable) { toast(pog.status === 'final' ? '최종 POG예요. 잠금 해제한 뒤 지울 수 있어요' : '편집 권한이 없어요'); return; }
  const ord = [...(state.edComposed?.values() || [])];
  const rows = ord.map((f, i) => ({ f, no: i + 2 })).filter(({ f }) => !f._parts && !(f.merged || []).length && !(f.items || []).length && (f.kind !== 'free' || !(f.props || []).length))
    .map(r => ({ ...r, memo: (r.f.notes || []).length }));
  if (!rows.length) { toast('제품이 없는 빈 페이지가 없어요'); return; }
  const pick = new Set(rows.filter(r => !r.memo).map(r => r.f.id));
  const go = h('button', { class: 'btn danger' });
  const paint = () => { go.textContent = `선택한 ${pick.size}장 삭제`; go.disabled = !pick.size; };
  const list = h('div', { class: 'pdl-list' }, ...rows.map(r => h('label', { class: 'pdl-row ep-row' },
    h('input', { type: 'checkbox', checked: pick.has(r.f.id), onchange: e => { e.target.checked ? pick.add(r.f.id) : pick.delete(r.f.id); paint(); } }),
    h('span', { class: 'pdl-no' }, r.no), h('span', { class: 'pdl-name' }, displayName(r.f) || '(이름 없음)'),
    h('span', { class: 'mut' }, r.f.kind === 'free' ? '빈 페이지' : '제품 없음'), h('span', { class: r.memo ? 'ep-memo' : 'mut' }, r.memo ? `메모 ${r.memo}개` : ''))));
  const close = modal(h('div', { class: 'pdl' }, h('h3', {}, '빈 페이지 삭제'),
    h('p', { class: 'se-help' }, '제품이 하나도 없는 페이지예요. 지울 페이지를 체크하세요. 메모가 있는 페이지는 처음에 체크가 빠져 있어요. 지운 뒤 Ctrl+Z로 되돌릴 수 있어요.'),
    list, h('div', { class: 'modal-act' }, h('button', { class: 'btn ghost', onclick: () => close() }, '닫기'), h('span', { class: 'grow' }), go)), { wide: true });
  paint();
  go.onclick = async () => {
    const del = rows.filter(r => pick.has(r.f.id)).map(r => r.f); if (!del.length) return;
    if (!confirm(`빈 페이지 ${del.length}장을 삭제할까요?\n(Ctrl+Z로 되돌릴 수 있어요)`)) return;
    go.disabled = true;
    try {
      await flushWrites();
      const g = undoGroup(); track(pog.id, '__pog', ['fixtureCount'], g);
      for (let i = 0; i < del.length; i += 400) {
        const b = writeBatch(db);
        del.slice(i, i + 400).forEach(f => { track(pog.id, f.id, '*', g); b.delete(doc(db, 'pogs', pog.id, 'fixtures', f.id)); });
        await b.commit();
      }
      const nReal = del.filter(f => f.kind !== 'free').length;
      if (nReal) await updateDoc(doc(db, 'pogs', pog.id), { fixtureCount: Math.max(0, (pog.fixtureCount || nReal) - nReal), updatedAt: serverTimestamp() });
      close(); toast(`빈 페이지 ${del.length}장을 삭제했어요 · Ctrl+Z로 되돌릴 수 있어요`);
    } catch (e) { alert('삭제하지 못했어요: ' + (e.code || e.message)); go.disabled = false; }
  };
}
$('#ed-empty').onclick = openEmptyPages;

/* ---------- 메모: 네모 박스 · 글상자 · 화살표 · 사진 ----------
   fixture.notes = [{ id, t:'box'|'circle'|'text'|'arrow'|'img', ... }]  좌표는 A4 페이지 안의 px
   글상자 글자(text)는 2.2 번역에서 id로 언어별 번역을 붙임 */
const NOTE_COLORS = ['#e60012', '#f7931e', '#ffd400', '#2e9e5b', '#0033ff', '#7b4fd6', '#222222', '#ffffff'];
const uid = () => Math.random().toString(36).slice(2, 9);
const rgba = (hex, a) => { const n = parseInt((hex || '#000000').slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
// 새 메모는 마지막으로 고른 서식(색·배경·테두리·크기·굵기)을 그대로 씀 (사용자: 서식 유지). 이 컴퓨터 브라우저에 기억
const NOTE_STYLE_KEYS = { box: ['color', 'fill', 'alpha', 'bw'], circle: ['color', 'fill', 'alpha', 'bw'], text: ['bg', 'color', 'border', 'fs'], arrow: ['color', 'bw'] };
const noteStyle = (() => { try { return JSON.parse(localStorage.getItem('noteStyle') || '{}') || {}; } catch { return {}; } })();
function rememberNoteStyle(n) {
  const keys = NOTE_STYLE_KEYS[n.t]; if (!keys) return;
  noteStyle[n.t] = Object.fromEntries(keys.filter(k => k in n).map(k => [k, n[k]]));
  try { localStorage.setItem('noteStyle', JSON.stringify(noteStyle)); } catch { }
}
const NOTE_NEW = {
  box: () => ({ t: 'box', x: 120, y: 320, w: 240, h: 120, color: '#e60012', fill: false, alpha: 0.3, bw: 3, ...noteStyle.box }),
  text: () => ({ t: 'text', x: 150, y: 360, w: 170, h: 30, text: '메모', bg: '#ffffff', color: '#222222', border: '', fs: 14, ...noteStyle.text }), // 글상자 처음 배경 = 흰색 (사용자)
  circle: () => ({ t: 'circle', x: 140, y: 300, w: 200, h: 160, color: '#e60012', fill: false, alpha: 0.3, bw: 3, ...noteStyle.circle }), // 동그라미 (사용자)
  arrow: () => ({ t: 'arrow', x1: 220, y1: 330, x2: 360, y2: 420, color: '#2e9e5b', bw: 3, ...noteStyle.arrow }),
};
const SVGNS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => { const el = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };
let noteSaveBlock = null; // Delete 키로 지울 때 쓰는, 지금 선택된 메모가 있는 페이지

function saveNotes(block) { saveFx(block._pog, block._fx, 'notes', structuredClone(block._notes)); }
// 메모 여러 개 고르기 (사용자): Shift·Ctrl+클릭으로 더하거나 빼기. block._msel = 고른 메모 id들, block._sel = 마지막으로 고른 것
const selIds = block => block._msel?.size ? [...block._msel].filter(id => block._notes.some(n => n.id === id)) : (block._sel ? [block._sel] : []);
function selectNote(block, id, { add = false } = {}) {
  if (block._cropNote && block._cropNote !== id) block._cropNote = null; // 다른 메모를 누르면 사진 자르기 끝
  if (id) setEdActive(block._fx);
  if (add && id) {
    const s2 = new Set(selIds(block)); s2.has(id) ? s2.delete(id) : s2.add(id);
    block._msel = s2; block._sel = s2.has(id) ? id : ([...s2].pop() || null); noteSaveBlock = s2.size ? block : null;
    renderNotes(block); renderNoteBar(block); return;
  }
  if (block._sel === id && (block._msel?.size || 0) <= 1) return;
  block._sel = id; block._msel = new Set(id ? [id] : []); noteSaveBlock = id ? block : null;
  renderNotes(block); renderNoteBar(block);
}
// 복사·붙여넣기 (사용자: 메모를 여러 개 골라 다른 페이지에). Ctrl+C / Ctrl+V 또는 메모 막대 버튼. 붙일 때 같은 자리에
function copyNotes(block) {
  const ids = new Set(selIds(block)); if (!ids.size) return;
  const src = block._notes.filter(n => ids.has(n.id));
  let marked = false; src.forEach(n => { if (n.t === 'img' && n.path && !n.shared) { n.shared = true; marked = true; } }); // 같은 사진 파일을 같이 쓰게 됨 → 지울 때 파일은 남김
  if (marked) saveNotes(block);
  state.noteClip = src.map(n => { const c = structuredClone(n); delete c.id; if (c.t === 'img') { delete c.path; c.shared = true; } return c; });
  state.lastClip = 'notes';
  toast(`메모 ${src.length}개를 복사했어요. 붙일 페이지를 보고 Ctrl+V (또는 메모 막대 '📋 붙여넣기')`);
  state.pageEls?.forEach(b => { if (b._bar) renderNoteBar(b); });
}
function pasteNotes(block) {
  const clip = state.noteClip; if (!clip?.length || !block?._editable) return;
  const ids = clip.map(c => { const n = structuredClone(c); n.id = uid(); block._notes.push(n); return n.id; });
  saveNotes(block);
  block._msel = new Set(ids); block._sel = ids.at(-1); noteSaveBlock = block; setEdActive(block._fx);
  renderNotes(block); renderNoteBar(block);
  toast(`메모 ${ids.length}개를 붙였어요. 끌어서 자리를 맞추세요 (Ctrl+Z로 되돌릴 수 있어요)`);
}
function renderNotes(block) {
  const layer = $('.anno', block); if (!layer) return;
  layer.innerHTML = '';
  const ed = block._editable;
  for (const n of block._notes) {
    const msel = selIds(block), sel = ed && msel.includes(n.id), handles = sel && n.id === block._sel && msel.length <= 1;
    if (n.t === 'arrow') {
      const svg = svgEl('svg', { class: 'nt-svg' }), mid = 'm' + uid();
      const mk = svgEl('marker', { id: mid, viewBox: '0 0 10 10', refX: 7, refY: 5, markerWidth: 4, markerHeight: 4, orient: 'auto-start-reverse' });
      mk.append(svgEl('path', { d: 'M0,0 L10,5 L0,10 z', fill: n.color }));
      const defs = svgEl('defs'); defs.append(mk); svg.append(defs);
      svg.append(svgEl('line', { x1: n.x1, y1: n.y1, x2: n.x2, y2: n.y2, stroke: n.color, 'stroke-width': n.bw || 3, 'marker-end': `url(#${mid})`, 'stroke-linecap': 'round' }));
      if (ed) {
        const hit = svgEl('line', { x1: n.x1, y1: n.y1, x2: n.x2, y2: n.y2, class: 'nt nt-hit' + (sel ? ' sel' : ''), 'data-id': n.id });
        hit.addEventListener('pointerdown', e => startNoteDrag(e, block, n, 'move'));
        svg.append(hit);
      }
      layer.append(svg);
      if (handles) for (const k of ['1', '2']) {
        const hd = h('div', { class: 'nh nh-pt', style: `left:${n['x' + k]}px;top:${n['y' + k]}px` });
        hd.addEventListener('pointerdown', e => startNoteDrag(e, block, n, 'p' + k));
        layer.append(hd);
      }
      continue;
    }
    const st = `left:${n.x}px;top:${n.y}px;width:${n.w}px;height:${n.h}px;` + (n.t === 'img' && n.ang ? `transform:rotate(${n.ang}deg);` : ''); // 사진 회전 (사용자: 손잡이로 돌리기)
    let el;
    if (n.t === 'box' || n.t === 'circle') { // 네모·동그라미 (사용자: 안쪽은 비워 두고 테두리만 잡히게 → 안에 있는 글상자·제품을 누를 수 있음)
      const b = n.bw || 3, g = b / 2, round = n.t === 'circle';
      el = h('div', { class: 'nt nt-box nt-shape' + (round ? ' nt-circle' : ''), style: st + `border:${b}px solid ${n.color};background:${n.fill ? rgba(n.color, n.alpha ?? 0.3) : 'transparent'}` });
      const rim = svgEl('svg', { class: 'nt-svg nt-rim-svg', style: `left:${-b}px;top:${-b}px;width:${n.w}px;height:${n.h}px` });
      rim.append(round ? svgEl('ellipse', { class: 'nt-rim', cx: n.w / 2, cy: n.h / 2, rx: Math.max(1, n.w / 2 - g), ry: Math.max(1, n.h / 2 - g) })
        : svgEl('rect', { class: 'nt-rim', x: g, y: g, width: Math.max(1, n.w - b), height: Math.max(1, n.h - b) }));
      el.append(rim);
    }
    else if (n.t === 'text') el = h('div', { class: 'nt nt-text', style: st + `background:${n.bg || 'transparent'};color:${n.color || '#222'};border:${n.border ? '2px solid ' + n.border : '0'}` },
      h('div', { class: 'nt-tx', style: `font-size:${n.fs || 14}px` }, n.text || '')); // 글은 안쪽 칸에 (모서리 점이 잘리지 않게)
    else if (n.t === 'img') { // 자른 사진(n.crop = 원래 사진에서 보이는 부분 x·y·w·h, 0~1)은 넘치는 부분을 숨김. 자르는 중엔 원래 사진 전체를 흐리게
      const c = n.crop, cropping = block._cropNote === n.id;
      const pos = c ? `position:absolute;max-width:none;width:${100 / c.w}%;height:${100 / c.h}%;left:${-c.x / c.w * 100}%;top:${-c.y / c.h * 100}%` : '';
      // 회전(n.rot = 0·90·180·270, 사용자): 상자(x·y·w·h)는 보이는 모양 그대로, 안의 사진만 돌림 (90·270이면 가로·세로를 바꿔서)
      const rot = ((n.rot || 0) % 360 + 360) % 360, sw = rot === 90 || rot === 270;
      const inner = h('img', { src: n.url, alt: '', draggable: 'false', style: pos });
      // 사진이 안 열리면 파일 자리(path)로 주소를 다시 받아 봄 → 그래도 없으면 안내 글 (사용자: 다른 POG에서 가져온 사진이 안 보였음)
      inner.addEventListener('error', async () => {
        if (!inner.dataset.re && n.path) { inner.dataset.re = '1'; try { const u = await getDownloadURL(sRef(st, n.path)); if (u && u !== inner.src) { inner.src = u; return; } } catch { } }
        if (inner.dataset.gone) return; inner.dataset.gone = '1';
        inner.replaceWith(h('div', { class: 'nt-img-gone' }, '사진을 찾을 수 없어요', h('br'), h('small', {}, '원본 사진 파일이 지워졌을 수 있어요 · 다시 첨부해 주세요')));
      });
      el = h('div', { class: 'nt nt-img' + (cropping ? ' cropping' : ''), style: st },
        cropping && c ? h('img', { class: 'nt-ghost', src: n.url, alt: '', draggable: 'false', style: pos }) : '',
        h('div', { class: 'nt-clip' }, rot ? h('div', { class: 'nt-rot', style: `position:absolute;left:50%;top:50%;width:${sw ? n.h : n.w}px;height:${sw ? n.w : n.h}px;transform:translate(-50%,-50%) rotate(${rot}deg);overflow:hidden` }, inner) : inner));
    }
    else continue;
    el.dataset.id = n.id;
    if (sel) el.classList.add('sel');
    if (ed) {
      el.addEventListener('pointerdown', e => startNoteDrag(e, block, n, 'move'));
      if (n.t === 'text') el.addEventListener('dblclick', e => { e.stopPropagation(); editNoteText(block, n, el); }); // 더블클릭 = 상자 안에서 바로 고치기 (사용자)
      if (handles && n.t === 'img' && block._cropNote !== n.id) { const hr = h('div', { class: 'nh nh-rot', title: '끌어서 돌리기 (Shift = 15°씩)' }); hr.addEventListener('pointerdown', e => startNoteDrag(e, block, n, 'rot')); el.append(hr); }
      if (handles) for (const c of ['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w']) { const hd = h('div', { class: 'nh nh-' + c }); hd.addEventListener('pointerdown', e => startNoteDrag(e, block, n, 'r-' + c)); el.append(hd); }
    }
    layer.append(el);
    if (n.t === 'text') fitText(el.querySelector('.nt-tx'), n.fs || 14);
  }
}
// 글상자 안에서 바로 글 고치기: 다 쓰고 밖을 누르거나 Esc
function editNoteText(block, n, el) {
  const tx = el.querySelector('.nt-tx'); if (!tx || tx.isContentEditable) return;
  tx.contentEditable = 'plaintext-only'; if (tx.contentEditable !== 'plaintext-only') tx.contentEditable = 'true';
  el.classList.add('editing'); tx.style.fontSize = (n.fs || 14) + 'px';
  tx.focus(); const r = document.createRange(); r.selectNodeContents(tx); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r);
  const stop = e => e.stopPropagation();
  tx.addEventListener('pointerdown', stop); tx.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') tx.blur(); });
  tx.addEventListener('input', e => { n.text = tx.innerText.replace(/\n$/, ''); autoSizeText(block, n); const ta = block._bar?.querySelector('.nb-text'); if (ta) ta.value = n.text; if (!e.isComposing) saveNotes(block); });
  tx.addEventListener('compositionend', () => saveNotes(block));
  tx.addEventListener('blur', () => { tx.contentEditable = 'false'; el.classList.remove('editing'); renderNotes(block); }, { once: true });
}
/* 글상자 크기 = 글 길이에 맞게 (사용자: 글자 크기는 그대로, 네모가 커지고 작아짐). 글·글자 크기를 바꿀 때만 (불러올 때는 안 바꿈 → 예전 메모 그대로)
   왼쪽 위 모서리는 제자리. 한 줄이 TEXT_MAX_W보다 길면 줄바꿈하고 세로로 늘어남.
   모서리 점으로 직접 크기를 바꾼 글상자(n.fixW)는 가로는 그대로, 세로만 글이 다 보이게 늘림 */
const TEXT_MAX_W = 420;
function autoSizeText(block, n) {
  const layer = $('.anno', block); if (!layer || n.t !== 'text') return false;
  const fs = n.fs || 14, pad = 16 + (n.border ? 4 : 0), padV = 4 + (n.border ? 4 : 0);
  const m = h('div', { class: 'nt-tx', style: `position:absolute;left:-9999px;top:0;visibility:hidden;display:block;width:auto;height:auto;white-space:pre;font-weight:700;font-size:${fs}px` });
  m.textContent = (n.text || '') + (/\n$/.test(n.text || '') || !n.text ? '\u200b' : '');
  layer.append(m);
  let w, hh;
  if (n.fixW) { m.style.whiteSpace = 'pre-wrap'; m.style.width = Math.max(1, n.w - pad) + 'px'; w = n.w; hh = Math.max(n.h, Math.ceil(m.scrollHeight) + padV); }
  else {
    const nat = Math.ceil(m.scrollWidth) + 2;
    if (nat + pad > TEXT_MAX_W) { m.style.whiteSpace = 'pre-wrap'; m.style.width = (TEXT_MAX_W - pad) + 'px'; w = TEXT_MAX_W; }
    else w = Math.max(30, nat + pad);
    hh = Math.max(16, Math.ceil(m.scrollHeight) + padV);
  }
  m.remove();
  if (w === n.w && hh === n.h) return false;
  n.w = w; n.h = hh;
  const el = layer.querySelector(`.nt[data-id="${n.id}"]`);
  if (el) { el.style.width = w + 'px'; el.style.height = hh + 'px'; }
  return true;
}
// 글상자: 상자 크기는 그대로 두고, 글이 넘치면 글자를 줄여서 맞춤 (화면에 보일 때만 잴 수 있음)
function fitText(el, fs) {
  if (!el.isConnected || !el.clientHeight) return;
  let f = fs;
  while (f > 7 && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)) { f -= 1; el.style.fontSize = f + 'px'; }
}
function startNoteDrag(e, block, n, mode) {
  if (e.target?.isContentEditable) return; // 글상자 안에서 글 고치는 중
  const z = ZP();
  e.preventDefault(); e.stopPropagation();
  if ($('#ed-side')?.contains(document.activeElement)) document.activeElement.blur(); // 패널에서 글 쓰던 중이면 끝내고 이 페이지로
  if (mode === 'move' && (e.shiftKey || e.ctrlKey || e.metaKey)) { selectNote(block, n.id, { add: true }); return; } // 여러 개 고르기
  const group = mode === 'move' && selIds(block).length > 1 && selIds(block).includes(n.id); // 고른 메모 여럿을 같이 옮김
  if (!group) selectNote(block, n.id);
  const sx = e.clientX, sy = e.clientY, o = { ...n };
  const others = group ? block._notes.filter(x => x !== n && selIds(block).includes(x.id)).map(x => [x, { ...x }]) : [];
  let moved = false;
  block._dragging = true;
  const ang = n.t === 'img' ? (n.ang || 0) : 0, ra = ang * Math.PI / 180, ca = Math.cos(ra), sa = Math.sin(ra);
  const ctr = mode === 'rot' ? (() => { const r = e.currentTarget.parentElement.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })() : null;
  const mv = ev => {
    let dx = (ev.clientX - sx) / z, dy = (ev.clientY - sy) / z;
    if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
    if (mode === 'rot') { // 회전: 사진 가운데 기준, Shift = 15°씩, 0·90·180·270 근처는 딱 맞춤
      let a = Math.atan2(ev.clientY - ctr.y, ev.clientX - ctr.x) * 180 / Math.PI + 90;
      a = ((a % 360) + 360) % 360;
      if (ev.shiftKey) a = Math.round(a / 15) * 15; else { const q = Math.round(a / 90) * 90; if (Math.abs(a - q) < 4) a = q; }
      n.ang = Math.round(a) % 360; if (!n.ang) delete n.ang;
      renderNotes(block); return;
    }
    if (ang && mode.startsWith('r-')) { const lx = ca * dx + sa * dy, ly = -sa * dx + ca * dy; dx = lx; dy = ly; } // 화면 방향 → 사진 방향
    const mvOne = (m, oo) => { if (m.t === 'arrow') { m.x1 = oo.x1 + dx; m.y1 = oo.y1 + dy; m.x2 = oo.x2 + dx; m.y2 = oo.y2 + dy; } else { m.x = Math.round(oo.x + dx); m.y = Math.round(oo.y + dy); } };
    if (mode === 'move') { mvOne(n, o); others.forEach(([m, oo]) => mvOne(m, oo)); }
    else if (mode.startsWith('r-')) { // 네 모서리: 반대쪽 모서리는 그대로
      const c = mode.slice(2), west = c.includes('w'), north = c.includes('n'), horiz = /[ew]/.test(c), vert = /[ns]/.test(c);
      let w = horiz ? Math.max(16, Math.round(west ? o.w - dx : o.w + dx)) : o.w;
      let hh = vert ? Math.max(16, Math.round(north ? o.h - dy : o.h + dy)) : o.h;
      const crop = n.t === 'img' && block._cropNote === n.id;
      if (n.t === 'img' && c.length === 2 && !crop) hh = Math.max(16, Math.round(w * o.h / o.w)); // 사진: 모서리 = 비율 유지, 변 = 가로·세로 따로 늘리기
      if (crop) { // 자르기: 사진 크기·자리는 그대로, 보이는 네모만 바뀜 (원래 사진 밖으로는 못 넓힘)
        const c0 = o.crop || { x: 0, y: 0, w: 1, h: 1 }, fw = o.w / c0.w, fh = o.h / c0.h, ox = o.x - c0.x * fw, oy = o.y - c0.y * fh;
        let x0 = west ? o.x + o.w - w : o.x, y0 = north ? o.y + o.h - hh : o.y, x1 = x0 + w, y1 = y0 + hh;
        x0 = Math.max(ox, x0); y0 = Math.max(oy, y0); x1 = Math.min(ox + fw, x1); y1 = Math.min(oy + fh, y1);
        n.x = x0; n.y = y0; n.w = x1 - x0; n.h = y1 - y0;
        n.crop = { x: (x0 - ox) / fw, y: (y0 - oy) / fh, w: (x1 - x0) / fw, h: (y1 - y0) / fh };
      } else {
      n.w = w; n.h = hh; if (n.t === 'text' && horiz) n.fixW = true; // 직접 가로를 정한 글상자는 가로 그대로 (세로만 글에 맞춰 늘어남)
      n.x = west ? o.x + o.w - w : o.x;
      n.y = north ? o.y + o.h - hh : o.y;
      }
      if (ang) { // 돌린 사진: 가운데가 바뀐 만큼 돌려서 옮김 → 끄는 반대쪽 모서리가 제자리
        const c0x = o.x + o.w / 2, c0y = o.y + o.h / 2, ddx = n.x + n.w / 2 - c0x, ddy = n.y + n.h / 2 - c0y;
        n.x = c0x + ca * ddx - sa * ddy - n.w / 2; n.y = c0y + sa * ddx + ca * ddy - n.h / 2;
      }
    }
    else { n['x' + mode[1]] = o['x' + mode[1]] + dx; n['y' + mode[1]] = o['y' + mode[1]] + dy; }
    renderNotes(block);
  };
  const up = () => {
    window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
    block._dragging = false;
    if (moved) saveNotes(block);
  };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}
function addNote(block, n) {
  n.id = uid();
  block._notes.push(n);
  if (n.t === 'text') autoSizeText(block, n); // 새 글상자도 글에 맞게
  saveNotes(block); selectNote(block, n.id);
}
function removeNote(block, id) {
  const ids = new Set(id ? [id] : []);
  const gone = block._notes.filter(x => ids.has(x.id)); if (!gone.length) return;
  block._notes = block._notes.filter(x => !ids.has(x.id));
  gone.forEach(n => { if (n.path && !n.shared) deleteObject(sRef(st, n.path)).catch(() => { }); }); // 복사해서 같이 쓰는 사진 파일은 남김
  block._sel = null; block._msel = new Set(); noteSaveBlock = null;
  saveNotes(block); renderNotes(block); renderNoteBar(block);
}
async function addImageNote(block, file, at = null) {
  toast('사진 올리는 중…');
  try {
    const blob = await resizeImage(file, 1400);
    const bmp = await createImageBitmap(blob);
    const path = `pogs/${block._pog}/${block._fx}/notes/${Date.now()}_${uid()}.jpg`;
    await uploadBytes(sRef(st, path), blob, { contentType: 'image/jpeg' });
    const url = await getDownloadURL(sRef(st, path));
    const w = 240, hh = Math.round(w * bmp.height / bmp.width);
    addNote(block, { t: 'img', x: at ? Math.max(0, Math.round(at.x - w / 2)) : 140, y: at ? Math.max(0, Math.round(at.y - hh / 2)) : 300, w, h: hh, url, path });
  } catch (e) { toast('사진 올리기 실패: ' + e.message); }
}
// 사진 끌어다 놓기 (사용자): POG 만들기 페이지 위에 그림 파일을 놓으면 놓은 자리에 사진 메모로 (여러 장이면 조금씩 비켜서)
const imgFilesOf = dt => [...(dt?.files || [])].filter(f => /^image\//.test(f.type));
const dropBlockOf = e => { const b = e.target.closest?.('#ed-pages .page-block'); return b && b._editable && $('.anno', b) ? b : null; };
const clearDropMark = keep => $$('#ed-pages .page-block.img-drop').forEach(x => { if (x !== keep) x.classList.toggle('img-drop', false); });
document.addEventListener('dragover', e => {
  if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
  const b = dropBlockOf(e); if (!b) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
  clearDropMark(b); b.classList.add('img-drop');
});
document.addEventListener('dragleave', e => { if (!e.relatedTarget || !e.relatedTarget.closest?.('#ed-pages')) clearDropMark(null); });
document.addEventListener('drop', e => {
  clearDropMark(null);
  const b = dropBlockOf(e); if (!b) return;
  const files = imgFilesOf(e.dataTransfer); e.preventDefault();
  if (!files.length) { toast('그림 파일(JPG·PNG 등)만 놓을 수 있어요'); return; }
  const layer = $('.anno', b), r = layer.getBoundingClientRect(), k = layer.offsetWidth / (r.width || 1);
  const x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k;
  files.forEach((f, i) => addImageNote(b, f, { x: x + i * 20, y: y + i * 20 }));
});

// 편집 막대: 추가 버튼 + 선택한 메모의 색·채우기·글 등
function buildNoteBar(block) {
  const file = h('input', { type: 'file', accept: 'image/*', class: 'hidden' });
  file.onchange = () => { if (file.files[0]) addImageNote(block, file.files[0]); file.value = ''; };
  return h('div', { class: 'nbar no-print' },
    h('div', { class: 'nb-add' }, h('span', { class: 'mut' }, '메모 추가'),
      h('button', { class: 'btn small', onclick: () => addNote(block, NOTE_NEW.box()) }, '▭ 네모'),
      h('button', { class: 'btn small', onclick: () => addNote(block, NOTE_NEW.circle()) }, '◯ 동그라미'),
      h('button', { class: 'btn small', onclick: () => addNote(block, NOTE_NEW.text()) }, '✎ 글상자'),
      h('button', { class: 'btn small', onclick: () => addNote(block, NOTE_NEW.arrow()) }, '↗ 화살표'),
      h('button', { class: 'btn small', onclick: () => file.click() }, '🖼 사진'), file),
    h('div', { class: 'nb-props' }));
}
function swatches(cur, onPick, { none = false } = {}) {
  return h('span', { class: 'sw-row' },
    none ? h('button', { class: 'sw sw-none' + (!cur ? ' on' : ''), title: '없음', onclick: () => onPick('') }, '×') : null,
    ...NOTE_COLORS.map(c => h('button', { class: 'sw' + (cur === c ? ' on' : ''), style: `background:${c}`, title: c, onclick: () => onPick(c) })),
    h('input', { type: 'color', class: 'sw-pick', value: cur || '#000000', title: '다른 색', onchange: e => onPick(e.target.value) }));
}
function renderNoteBar(block) {
  const box = block._bar?.querySelector('.nb-props'); if (!box) return;
  if (box.contains(document.activeElement) && document.activeElement.tagName === 'TEXTAREA') return; // 글 쓰는 중
  box.innerHTML = '';
  const pasteBtn = state.noteClip?.length ? h('button', { class: 'btn small', title: 'Ctrl+V', onclick: () => pasteNotes(block) }, `📋 붙여넣기 (${state.noteClip.length}개)`) : ''; // null이면 'null' 글자가 보였음
  const ids = selIds(block);
  if (ids.length > 1) { // 여러 개 고름
    box.append(h('b', {}, `메모 ${ids.length}개 고름`), h('span', { class: 'mut' }, ' · 하나를 끌면 같이 옮겨져요'), h('span', { class: 'nb-sp' }),
      h('button', { class: 'btn small', title: 'Ctrl+C', onclick: () => copyNotes(block) }, '📄 복사'), pasteBtn,
      h('button', { class: 'btn small ghost', onclick: () => selectNote(block, null) }, '고르기 풀기'),
      h('button', { class: 'btn small ghost danger', onclick: () => { if (confirm(`메모 ${ids.length}개를 지울까요?`)) removeSelNotes(block); } }, '삭제'));
    return;
  }
  const n = block._notes.find(x => x.id === block._sel);
  if (!n) { box.append(h('span', { class: 'mut' }, '메모를 누르면 색·채우기를 바꿀 수 있어요. Shift(또는 Ctrl)+클릭으로 여러 개 골라 복사(Ctrl+C)·붙여넣기(Ctrl+V)해요.'),
    block._notes.length > 1 ? h('button', { class: 'btn small ghost', onclick: () => { block._msel = new Set(block._notes.map(x => x.id)); block._sel = block._notes.at(-1).id; noteSaveBlock = block; setEdActive(block._fx); renderNotes(block); renderNoteBar(block); } }, `이 페이지 메모 모두 고르기 (${block._notes.length}개)`) : '',
    pasteBtn); return; }
  const set = (patch) => { Object.assign(n, patch); if (n.t === 'text' && ('fs' in patch || 'border' in patch)) autoSizeText(block, n); rememberNoteStyle(n); saveNotes(block); renderNotes(block); renderNoteBar(block); };
  const lab = t => h('span', { class: 'nb-l' }, t);
  const sel = (v, opts, on) => { const s = h('select', { class: 'nb-sel' }, ...opts.map(([k, t]) => h('option', { value: k }, t))); s.value = String(v); s.onchange = () => on(s.value); return s; };
  if (n.t === 'box' || n.t === 'circle') box.append(
    lab('색'), swatches(n.color, c => set({ color: c || n.color })),
    h('label', { class: 'nb-chk' }, h('input', { type: 'checkbox', checked: !!n.fill, onchange: e => set({ fill: e.target.checked }) }), ' 채우기'),
    n.fill ? sel(n.alpha ?? 0.3, [['0.25', '연하게'], ['0.5', '중간'], ['1', '진하게']], v => set({ alpha: Number(v) })) : '',
    lab('굵기'), sel(n.bw || 3, [['1', '1'], ['2', '2'], ['3', '3'], ['5', '5']], v => set({ bw: Number(v) })));
  if (n.t === 'text') {
    const ta = h('textarea', { class: 'nb-text', rows: 2 });
    ta.value = n.text || '';
    const onText = e => {
      n.text = ta.value; autoSizeText(block, n); // 상자 크기 = 글에 맞게 (사용자)
      const tx = block.querySelector(`.anno .nt[data-id="${n.id}"] .nt-tx`); // 메모 전체를 다시 그리면 버벅여서 그 글만 바꿈 (사용자)
      if (tx) { tx.textContent = n.text; tx.style.fontSize = (n.fs || 14) + 'px'; fitText(tx, n.fs || 14); } else renderNotes(block);
      if (!e?.isComposing) saveNotes(block); // 한글 조합 중엔 화면만 바꾸고, 글자가 완성되면 저장
    };
    ta.addEventListener('input', onText); ta.addEventListener('compositionend', () => onText());
    box.append(ta,
      lab('배경'), swatches(n.bg, c => set({ bg: c }), { none: true }),
      lab('글자'), swatches(n.color, c => set({ color: c || '#222222' })),
      lab('테두리'), swatches(n.border, c => set({ border: c }), { none: true }),
      lab('크기'), sel(n.fs || 14, [['10', '10'], ['12', '12'], ['14', '14'], ['18', '18'], ['24', '24'], ['32', '32']], v => set({ fs: Number(v) })));
  }
  if (n.t === 'arrow') box.append(lab('색'), swatches(n.color, c => set({ color: c || n.color })),
    lab('굵기'), sel(n.bw || 3, [['2', '2'], ['3', '3'], ['5', '5'], ['8', '8']], v => set({ bw: Number(v) })));
  if (n.t === 'img') {
    const on = block._cropNote === n.id;
    const rotNote = d => { // 가운데를 그대로 두고 90° 돌림 → 상자 가로·세로가 바뀜
      const cx = n.x + n.w / 2, cy = n.y + n.h / 2, w = n.h, hh = n.w;
      n.rot = (((n.rot || 0) + d) % 360 + 360) % 360; n.w = w; n.h = hh; n.x = Math.round(cx - w / 2); n.y = Math.round(cy - hh / 2);
      rememberNoteStyle(n); saveNotes(block); renderNotes(block); renderNoteBar(block);
    };
    const endCropN = () => { block._cropNote = null; if (n.crop && n.crop.x <= 0.001 && n.crop.y <= 0.001 && n.crop.w >= 0.999 && n.crop.h >= 0.999) delete n.crop; saveNotes(block); renderNotes(block); renderNoteBar(block); };
    box.append(on ? h('span', { class: 'mut' }, '✂ 자르는 중: 모서리·변의 점을 안쪽으로 끌면 그만큼 잘려요 (흐린 부분 = 잘려 나가는 곳)') : h('span', { class: 'mut' }, '모서리 점 = 비율 그대로 크기 바꾸기 · 변 가운데 점 = 가로만·세로만 늘리고 줄이기'),
      on ? '' : h('span', { class: 'mut' }, `· 위쪽 동그라미를 끌면 돌아가요 (Shift = 15°씩)${n.ang ? ` · 지금 ${n.ang}°` : ''}`),
      !on && (n.ang || n.rot) ? h('button', { class: 'btn small ghost', onclick: () => { if (n.rot) rotNote(-n.rot); delete n.ang; saveNotes(block); renderNotes(block); renderNoteBar(block); } }, '회전 없애기') : '',
      on ? h('button', { class: 'btn small primary', onclick: endCropN }, '✓ 자르기 끝') : h('button', { class: 'btn small', onclick: () => { if (((n.rot || 0) % 360 + 360) % 360) { toast('사진을 자를 때는 회전을 처음 방향(0°)으로 돌려 주세요'); return; } block._cropNote = n.id; if (!n.crop) n.crop = { x: 0, y: 0, w: 1, h: 1 }; renderNotes(block); renderNoteBar(block); } }, '✂ 사진 자르기'),
      n.crop && !on ? h('button', { class: 'btn small ghost', onclick: () => {
        const c = n.crop, r = ((n.rot || 0) % 360 + 360) % 360;
        if (!r) { const fw = n.w / c.w, fh = n.h / c.h; n.x -= c.x * fw; n.y -= c.y * fh; n.w = fw; n.h = fh; }
        else { const sw = r === 90 || r === 270, uw = (sw ? n.h : n.w) / c.w, uh = (sw ? n.w : n.h) / c.h, cx = n.x + n.w / 2, cy = n.y + n.h / 2; n.w = sw ? uh : uw; n.h = sw ? uw : uh; n.x = cx - n.w / 2; n.y = cy - n.h / 2; }
        delete n.crop; saveNotes(block); renderNotes(block); renderNoteBar(block); } }, '자르기 없애기') : '');
  }
  if (n.t === 'text' && n.fixW) box.append(h('button', { class: 'btn small ghost', onclick: () => { delete n.fixW; autoSizeText(block, n); saveNotes(block); renderNotes(block); renderNoteBar(block); } }, '↔ 글에 맞게'));
  if (n.t === 'text') box.append(h('span', { class: 'mut nb-tip' }, n.fixW ? '가로는 직접 정한 크기 그대로, 글이 늘면 세로로 늘어나요.' : '글을 쓰면 상자가 글 길이에 맞게 커지고 작아져요 (글자 크기는 그대로). 점을 끌어 가로를 직접 정할 수도 있어요.'));
  box.append(h('span', { class: 'nb-sp' }),
    n.t !== 'img' ? h('button', { class: 'btn small ghost', onclick: () => { const c = structuredClone(n); delete c.id; if (c.t === 'arrow') { c.x1 += 20; c.y1 += 20; c.x2 += 20; c.y2 += 20; } else { c.x += 20; c.y += 20; } addNote(block, c); } }, '복제') : '', // null이면 'null' 글자가 보였음
    h('button', { class: 'btn small', title: 'Ctrl+C', onclick: () => copyNotes(block) }, '📄 복사'), ...(pasteBtn ? [pasteBtn] : []), // 붙여넣을 게 없으면 'null' 글자가 보였음
    h('button', { class: 'btn small ghost danger', onclick: () => removeNote(block, n.id) }, '삭제'));
}
function removeSelNotes(block) {
  const ids = new Set(selIds(block)); if (!ids.size) return;
  const gone = block._notes.filter(x => ids.has(x.id));
  block._notes = block._notes.filter(x => !ids.has(x.id));
  gone.forEach(n => { if (n.path && !n.shared) deleteObject(sRef(st, n.path)).catch(() => { }); });
  block._sel = null; block._msel = new Set(); noteSaveBlock = null;
  saveNotes(block); renderNotes(block); renderNoteBar(block);
}
document.addEventListener('keydown', e => {
  const b = noteSaveBlock; if (!b || !b._sel || !b.isConnected) return;
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable) return;
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); selIds(b).length > 1 ? removeSelNotes(b) : removeNote(b, b._sel); }
  if (e.key === 'Escape') selectNote(b, null);
});

function fillHookSelect(sel, v) {
  if (sel === document.activeElement) return;
  // 고리타입 칸 = 집기·고리·매대 등록의 고리 전부 (표지의 '이 POG에서 쓸 고리' 고르기는 없앰 · 사용자)
  const opts = glossaryOf('고리타입').map(g => g.ko);
  if (v && !opts.includes(v)) opts.push(v);
  const sig = opts.join('\u0001');
  if (sel.dataset.sig !== sig) {
    sel.innerHTML = '';
    sel.append(h('option', { value: '' }, ''), ...opts.map(o => h('option', { value: o }, o)), ...(sel.dataset.custom ? [h('option', { value: '__custom' }, '+ 직접 입력…')] : []));
    sel.dataset.sig = sig;
  }
  sel.value = v || '';
}

function syncPage(block, fx, pog) {
  $$('[data-f]', block).forEach(el => {
    const v = fx[el.dataset.f] ?? '';
    if (el.dataset.f === 'teamName' && el.tagName === 'SELECT') fillTeamSelect(el, v); // 빈 페이지 팀명
    else if (el.tagName === 'SELECT') fillHookSelect(el, v);
    else if (el !== document.activeElement && el.value !== String(v)) el.value = v;
  });
  ftShow(block); // 매대 타입 → [매대] [사이즈]
  $('.pf-mgr', block).textContent = fx.manager || pog.manager || ''; // 페이지마다 다른 담당자를 정할 수 있음 (비우면 POG 담당자)
  const ms = $('.pf-mgr-sel', block); if (ms) fillMgrSelect(ms, fx, pog);
  $('.pf-branch', block).textContent = footStore(pog);
  { const pc = $('.ph > div.ph-cat', block); if (pc) { pc.textContent = teamLine(fx, fx._cat ?? fx.teamName, pog); pc.classList.toggle('many', pc.textContent.length > 34); } } // 팀별 담당자
  if (!pendingKey(`${fx.id}|itemZ`)) applyItemZ(block, fx);
  const spBox = block.querySelector('.page .sp-list'), spNow = spRows(fx);
  if (spBox && !spBox.contains(document.activeElement) && !pendingKey(`${fx.id}|sp`) && JSON.stringify(spNow) !== JSON.stringify(block._sp)) {
    block._sp = spNow; renderSp(block);
  }
  const exBox = block.querySelector('.page .ex-list');
  if (exBox && !exBox.contains(document.activeElement) && !pendingKey(`${fx.id}|extras`) && JSON.stringify(fx.extras || []) !== JSON.stringify(block._extras)) {
    block._extras = structuredClone(fx.extras || []); renderExtras(block);
  }
  const typing = (!!block._bar && block._bar.querySelector('.nb-text') === document.activeElement) || (document.activeElement?.isContentEditable && block.contains(document.activeElement));
  if (!block._dragging && !typing && !pendingKey(`${fx.id}|notes`) && JSON.stringify(fx.notes || []) !== JSON.stringify(block._notes)) {
    block._notes = structuredClone(fx.notes || []);
    if (!block._notes.some(n => n.id === block._sel)) block._sel = null;
    renderNotes(block); renderNoteBar(block);
  }
  roFill(block);
}
// 보기 전용 페이지(최종·번역·온라인 POG·PDF): 오른쪽 칸 값을 글자로 바꿔 보여줌. 긴 글은 줄바꿈, 수량 0·빈칸은 비워 둠 (× 도 숨김)
function roFill(block) {
  if (block._editable) return;
  $$('.page .pside .f', block).forEach(el => {
    if (el.tagName === 'TEXTAREA') return;
    const qty = el.type === 'number';
    let v = el.tagName === 'SELECT' ? (el.selectedOptions[0]?.textContent || el.value || '') : el.value;
    if (qty && (v === '' || Number(v) === 0)) v = '';
    let t = el._ro;
    if (!t) { t = el._ro = h('div', { class: 'ro-v' + (qty ? ' q' : '') }); el.after(t); el.classList.add('ro-hide'); }
    t.textContent = v; t.style.color = el.style.color || '';
    const x = el.previousElementSibling?.classList.contains('x') ? el.previousElementSibling : null;
    if (x) x.style.display = v ? '' : 'none';
  });
}

async function resizeImage(file, max = 1600) {
  try {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = h('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
  } catch { return file; }
}
/* ---------- 2.1 POG 목록 (매장마다 묶고, 그 안에 팀별 POG) ---------- */
$('#pog-search').addEventListener('input', renderPogList);
// 이 POG의 팀 (국내: POG 하나 = 매장 하나의 팀 하나)
const pogTeam = p => (p?.team ?? (Array.isArray(p?.teams) && p.teams.length === 1 ? p.teams[0] : '')) || '';
const pogStore = p => p ? (p.branchName || p.storeName || p.storeCode || '') : '';
// 저장 파일 이름 (사용자): POG = '키덜트-강남점 POG(26.11.25)', 엑셀 = '키덜트-강남점_제품리스트(26.11.25)'. 날짜 = 저장하는 날(작성일자, 연.월.일 두 자리씩). 팀 이름의 &는 '앤'(홈앤라이프)
const fileName = (p, kind, ext) => {
  const d = new Date(), dt = [d.getFullYear() % 100, d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('.');
  const store = String(pogStore(p)).replace(/\s*\(\s*\d{2,4}[.\-\/]\d{1,2}[.\-\/]\d{1,2}\s*\)/g, '').trim(); // 매장 이름에 붙은 오픈일 '(26.12.18)'은 뺌 (사용자)
  if (p?._merged) return `${store || 'POG'} ${kind === 'POG' ? 'POG 취합본' : '전체_' + kind}(${dt})`.replace(/[\\/:*?"<>|]/g, '').trim() + (ext ? '.' + ext : ''); // 매장 전체 취합본
  const who = [String(pogTeam(p)).replace(/&/g, '앤'), store].filter(Boolean).join('-') || 'POG';
  return `${who}${kind === 'POG' ? ' ' : '_'}${kind}(${dt})`.replace(/[\\/:*?"<>|]/g, '').trim() + (ext ? '.' + ext : '');
};
const pogTitle = p => [pogStore(p), pogTeam(p)].filter(Boolean).join(' · ');
const teamNo = p => { const m = String(p.teamName || '').match(/^\s*(\d+)/); return m ? Number(m[1]) : 999; }; // POG 사이트 팀 번호 순서 (01 디자인지제 …)
function pogListItem(p, active, onClick) {
  return h('div', { class: 'pitem pitem-team' + (active ? ' on' : ''), onclick: onClick },
    h('div', { class: 'pi-top' }, h('b', {}, pogTeam(p) || '(팀 없음)'),
      h('span', { class: 'badge ' + (p.status === 'final' ? 'final' : 'draft') }, p.status === 'final' ? '최종' : '작성 중')),
    h('div', { class: 'pi-sub one', title: `매대 ${p.fixtureCount || 0}개 · ${fmtDate(p.createdAt)}${p.manager ? ' · ' + p.manager : ''}` }, `매대 ${p.fixtureCount || 0}개 · ${fmtDate(p.createdAt)}${p.manager ? ' · ' + p.manager : ''}`)); // 한 줄로 (사용자): 목록 칸을 넓힘
}
// 매장마다 머리줄 + 팀 POG들 (팀 번호 순)
// 매장 폴더 (사용자: 매장명 기준으로 POG 폴더링). 매장 머리줄을 누르면 펼치고 접음. 펼친 매장은 브라우저에 기억(pogOpen), 검색 중이거나 지금 연 POG의 매장은 저절로 펼침
const pogOpen = (() => { try { return new Set(JSON.parse(localStorage.getItem('pogOpen') || '[]')); } catch { return new Set(); } })();
const savePogOpen = () => { try { localStorage.setItem('pogOpen', JSON.stringify([...pogOpen])); } catch { } };
function groupedPogList(list, rows, activeId, onOpen, onStore = null, q = '') {
  list.innerHTML = '';
  const groups = new Map();
  for (const p of rows) { const k = String(p.storeCode || p.id); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); }
  // 매장 순서 = 오픈일 빠른 순 (사용자). 매장 등록에 오픈일이 없는 매장은 맨 뒤(원래 순서)
  const openOf = ps => String(storeForPog(ps[0])?.openDate || '');
  const sorted = [...groups.values()].map((ps, i) => [ps, i]).sort((a, b) => { const x = openOf(a[0]), y = openOf(b[0]); return (!x) - (!y) || x.localeCompare(y) || a[1] - b[1]; }).map(x => x[0]);
  // 세 칸으로 (사용자): 오픈 예정(오픈일이 오늘보다 뒤) · TEST POG(매장 등록에 오픈일이 없는 매장) · 오픈 완료(오픈일 당일부터 · 사용자)
  // 오픈 예정은 처음에 펼침, 나머지는 접힘. 펼치고 접은 것은 브라우저에 기억(pogOpen '__sec_…'). 검색 중이거나 지금 연 POG가 들어 있으면 저절로 펼침
  const d = new Date(), today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const secOf = ps => { const k = storeKind(storeForPog(ps[0]), ps[0]); if (k) return k; const o = openOf(ps); return !o ? 'test' : o <= today ? 'done' : 'soon'; }; // 매장 구분(TEST·기획매대)이 먼저 (사용자)
  const SECS = [['soon', '오픈 예정', true], ['done', '오픈 완료', false], ['plan', '기획매대', false], ['test', 'TEST POG', false]]; // TEST POG는 맨 아래 (사용자), 기획매대는 따로 (사용자)
  const boxes = {};
  for (const [k, title, def] of SECS) {
    const mine = sorted.filter(ps => secOf(ps) === k); if (!mine.length) continue;
    const saved = pogOpen.has('__sec_' + k) ? true : pogOpen.has('__secx_' + k) ? false : def;
    const open = !!q || saved || mine.some(ps => ps.some(p => p.id === activeId) || activeId === '__book_' + ps[0].storeCode);
    const box = h('div', { class: 'psec-list' + (open ? '' : ' hidden') }), arrow = h('span', { class: 'pstore-arrow' }, open ? '▾' : '▸');
    list.append(h('div', { class: 'psec-head psec-' + k, title: '눌러서 펼치기 · 접기', onclick: () => {
      const hid = box.classList.toggle('hidden'); arrow.textContent = hid ? '▸' : '▾';
      pogOpen.delete('__sec_' + k); pogOpen.delete('__secx_' + k); pogOpen.add((hid ? '__secx_' : '__sec_') + k);
      try { localStorage.setItem('pogOpen', JSON.stringify([...pogOpen])); } catch { } } },
      arrow, k === 'test' ? h('img', { class: 'pstore-ic', src: 'img/folder-duck.png', alt: '' }) : k === 'plan' ? h('span', { class: 'psec-plus' }, '✚') : h('img', { class: 'pstore-ic', src: 'img/sec-alien.png', alt: '' }), h('b', {}, title), h('span', { class: 'mut' }, ` 매장 ${mine.length}개`)), box); // 캐릭터 그림은 TEST POG 칸 앞에만 (사용자)
    boxes[k] = box;
  }
  for (const ps of sorted) {
    const into = boxes[secOf(ps)];
    ps.sort((a, b) => teamNo(a) - teamNo(b) || pogTeam(a).localeCompare(pogTeam(b), 'ko') || (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
    const p0 = ps[0], st = storeForPog(p0);
    const key = String(p0.storeCode || p0.id), open = !!q || pogOpen.has(key) || ps.some(p => p.id === activeId) || activeId === '__book_' + p0.storeCode;
    const fold = h('div', { class: 'pfold' + (open ? '' : ' hidden') }, ...ps.map(p => pogListItem(p, activeId === p.id, () => onOpen(p.id))));
    const arrow = h('span', { class: 'pstore-arrow' }, open ? '▾' : '▸');
    const head = h('div', { class: 'pstore pstore-fold', title: '눌러서 펼치기 · 접기', onclick: e => { if (e.target.closest('button')) return; const on = fold.classList.toggle('hidden'); arrow.textContent = on ? '▸' : '▾'; on ? pogOpen.delete(key) : pogOpen.add(key); savePogOpen(); } },
      arrow, h('b', {}, ((st && storeName(st)) || pogStore(p0) || '(이름 없음)') + (p0.storeCode ? `(${p0.storeCode})` : '')), h('span', { class: 'mut pstore-info' }, `팀 ${ps.length}개${st?.openDate ? ` · 오픈 ${String(st.openDate).slice(2).replace(/-/g, '.')}` : ''}`),
      onStore ? h('button', { type: 'button', class: 'btn small ghost pstore-book' + (activeId === '__book_' + p0.storeCode ? ' on' : ''), title: '이 매장 팀별 최종 POG를 도면 매대 순서로 한 권에 (보기 전용)', onclick: () => onStore(p0.storeCode) }, '📚 POG 취합본') : null);
    into.append(head, fold);
  }
}
const pogMatch = (p, q) => !q || [p.storeName, p.branchName, p.storeCode, p.manager, p.team, p.teamName, storeName(storeForPog(p))].join(' ').toLowerCase().includes(q);
function renderPogList() {
  const q = $('#pog-search').value.trim().toLowerCase();
  const list = $('#pog-list');
  const rows = state.pogs.filter(p => pogMatch(p, q));
  groupedPogList(list, rows, state.currentPog?.id, openPog, null, q);
  if (!rows.length) list.append(h('div', { class: 'mut pad' }, 'POG가 없어요.'));
}

/* ---------- 2.1 편집기 ---------- */
function closePog() {
  state.unsubPog?.(); state.unsubFx?.();
  state.unsubPog = state.unsubFx = null;
  state.currentPog = null; state.fixtures = new Map(); state.fxRaw = new Map(); state.pogRaw = null; clearUndo(); state.pageEls = new Map(); state.lockKey = null; state.coverEl = null; state.edActive = null;
  $('#ed-side')?.replaceChildren();
  edThumbs.clear();
  $('#editor-body')?.classList.add('hidden'); $('#editor-empty')?.classList.remove('hidden');
  $('#v-pog-make .split')?.classList.remove('list-off');
}
function openPog(id) {
  closePog();
  $('#editor-empty').classList.add('hidden'); $('#editor-body').classList.remove('hidden');
  $('#v-pog-make .split').classList.add('list-off'); // 페이지를 넓게 보도록 목록은 접어둠
  $('#ed-pages').innerHTML = '<div class="mut pad">불러오는 중…</div>';
  state.currentPog = { id };
  renderPogList();
  state.unsubPog = onSnapshot(doc(db, 'pogs', id), d => {
    if (!d.exists()) { closePog(); renderPogList(); return; }
    state.currentPog = { id: d.id, ...d.data() }; state.pogRaw = d.data();
    applyPogDoc(); updateUndoBtns();
  });
  let fxFirst = true;
  state.unsubFx = onSnapshot(query(collection(db, 'pogs', id, 'fixtures'), orderBy('order')), s => {
    const ids = new Set();
    // 글자 하나 고쳐도 모든 페이지를 다시 그려서 입력이 버벅였음 (사용자) → 내용만 바뀐 페이지만 다시 맞춤.
    // 페이지가 생기거나 지워지거나 순서·붙이기가 바뀌면 전부
    const ch = fxFirst ? null : s.docChanges();
    const only = ch && ch.every(c => c.type === 'modified' && (() => { const a = state.fxRaw.get(c.doc.id), b = c.doc.data();
      return a && a.order === b.order && a.mergedInto === b.mergedInto && JSON.stringify(a.merged || []) === JSON.stringify(b.merged || []); })()) ? new Set(ch.map(c => c.doc.id)) : null;
    fxFirst = false;
    state.fxRaw = new Map(s.docs.map(d => [d.id, d.data()])); // 되돌리기용 서버 원본
    s.docs.forEach(d => { ids.add(d.id); if (!only || only.has(d.id)) state.fixtures.set(d.id, jjNorm(autoType(dropOutside({ id: d.id, ...d.data() })))); }); // 줄줄 매대: 판 → 줄 집기 · 판 밖 제품 숨김
    [...state.fixtures.keys()].forEach(k => { if (!ids.has(k)) state.fixtures.delete(k); });
    if (only && !only.size) return;
    renderEditorPages(only);
  });
}
function applyPogDoc() {
  const p = state.currentPog;
  $('#ed-title').textContent = `${pogTitle(p)} ${p.storeCode ? '(' + p.storeCode + ')' : ''}`;
  refreshManagerSelect();
  const final = p.status === 'final';
  $('#ed-pdf').classList.toggle('hidden', !final); $('#ed-products').classList.toggle('hidden', !final); /* 제품리스트 엑셀 = 최종 POG만 (사용자) */
  $('#ed-counts').classList.toggle('hidden', !final || !isStaff()); $('#ed-ppt').classList.toggle('hidden', !final || !canPpt()); // POG 만들기의 엑셀 2개·PDF·PPT = 최종 POG 내보내기 뒤에만 (사용자)
  const editable = !final && canEdit('pog-make'); // POG팀·관리자만 편집, 나머지는 보기
  state.edEditable = editable;
  $('#ed-status').textContent = final ? '최종' : canEdit('pog-make') ? '작성 중' : '작성 중 · 보기 전용';
  $('#ed-status').className = 'badge ' + (final ? 'final' : canEdit('pog-make') ? 'draft' : 'ro');
  $('#ed-final').textContent = final ? '잠금 해제 (다시 수정)' : '최종 POG 내보내기';
  $('#ed-final').classList.toggle('primary', !final);
  { const m = $('#ed-manager'); if (m) m.disabled = !editable; } // 담당자 칸이 잠깐 화면에 없을 때도 (오른쪽 패널을 다시 그리는 중)
  const key = editable ? 'rw' : 'ro';
  if (state.lockKey !== key) {
    state.lockKey = key;
    state.pageEls.forEach(el => el.remove()); state.pageEls = new Map();
    state.coverEl?.remove(); state.coverEl = null;
  }
  renderEditorPages();
}
/* 직접 입력 중에는 그 칸이 있는 페이지·패널을 다시 그리지 않음 (사용자: 일부 PC에서 치는 중에 커서가 사라지거나 입력이 끝난 것처럼 넘어감 — 한글 조합 중에 다시 그려져서).
   글 쓰기를 끝내면(Enter·다른 곳 누르기) 밀린 것을 한 번에 맞춤 */
const typingEl = () => { const a = document.activeElement; if (!a) return null; if (a.isContentEditable) return a; if (a.tagName === 'TEXTAREA') return a; if (a.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|color|range|file)$/.test(a.type)) return a; return null; };
const edLater = new Set(); let edLaterAll = false, glLater = false;
document.addEventListener('focusout', () => setTimeout(() => {
  if (typingEl()) return;
  if (glLater) { glLater = false; refreshGlossaryLists(); }
  if (state.view === 'pog-make' && (edLaterAll || edLater.size)) { const o = edLaterAll ? null : new Set(edLater); edLater.clear(); edLaterAll = false; renderEditorPages(o); }
}, 0));
// 한 줄 입력 칸은 Enter = 입력 끝 (사용자: Enter 전까지는 커서 유지)
document.addEventListener('keydown', e => {
  const a = e.target; if (e.key !== 'Enter' || e.isComposing || e.shiftKey || e.ctrlKey || e.altKey) return;
  if (a?.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|file)$/.test(a.type) && a.closest('#ed-pages, #ed-side, .pdl, #fb-side')) { if (a.closest('form')) return; e.preventDefault(); a.blur(); }
}, true);
function renderEditorPages(only = null) { // only = 내용만 바뀐 페이지 id들 (그 페이지만 다시 맞춤)
  const pog = state.currentPog;
  if (!pog || pog.status === undefined) return; // 문서 본체가 아직 안 왔으면 대기
  const wrap = $('#ed-pages');
  wrap.querySelector(':scope > .pad')?.remove();
  if (!state.coverEl) state.coverEl = buildCover(pog, { editable: state.edEditable });
  syncCover(state.coverEl, pog);
  if (wrap.firstElementChild !== state.coverEl) wrap.prepend(state.coverEl);
  const order = composeFx([...state.fixtures.values()].sort((a, b) => a.order - b.order));
  const shown = new Set(order.map(f => f.id));
  for (const [id, el] of state.pageEls) if (!shown.has(id)) { el.remove(); state.pageEls.delete(id); }
  state.edComposed = new Map(order.map(f => [f.id, f]));
  const hit = fx => !only || only.has(fx.id) || (fx.merged || []).some(k => only.has(k));
  const done = [], tEl = typingEl();
  order.forEach((fx, i) => {
    let el = state.pageEls.get(fx.id);
    if (el && hit(fx) && tEl && el.contains(tEl)) { // 이 페이지에서 글 쓰는 중 → 끝난 뒤에 맞춤
      if (only) edLater.add(fx.id); else edLaterAll = true;
      if (wrap.children[i + 1] !== el) wrap.insertBefore(el, wrap.children[i + 1] || null); return;
    }
    if (el && !hit(fx)) { if (wrap.children[i + 1] !== el) wrap.insertBefore(el, wrap.children[i + 1] || null); return; }
    let old = null;
    if (el && el._itemSig !== itemSig(fx)) { old = el; el.remove(); el = null; }
    if (!el) { el = buildPage(fx, pog, { editable: state.edEditable }); state.pageEls.set(fx.id, el); }
    // 페이지를 다시 그려도 고른 메모는 그대로 (사용자: 메모를 누르고 가만히 있어도 저장이 끝나면 서식이 사라졌음)
    const keepSel = old && (old._sel || old._msel?.size) ? old : null;
    if (keepSel) { el._sel = keepSel._sel; el._msel = new Set(keepSel._msel || []); el._cropNote = keepSel._cropNote || null; }
    syncPage(el, fx, pog); done.push(el);
    if (keepSel) { if (noteSaveBlock === keepSel) noteSaveBlock = el; renderNotes(el); renderNoteBar(el); }
    if (wrap.children[i + 1] !== el) wrap.insertBefore(el, wrap.children[i + 1] || null); // 0번은 표지
  });
  edThumbs.sync(slideEntries(state.coverEl, pog, order, fx => state.pageEls.get(fx.id)));
  renderSidePanel();
  if ($('#ed-find')?.value) edFind(); // 다시 그린 뒤에도 찾기 표시 유지
  requestAnimationFrame(() => done.forEach(b => { fitHandles(b); paintCrop(b); }));
}
// 묶음·매대가 페이지 밖으로 나가도 '✥' 손잡이와 크기 네모는 페이지 안 보이는 곳에 붙여 둠 (사용자: 밖으로 나가면 잡을 수 없었음)
function fitHandles(block) {
  const page = block?.querySelector('.page'); if (!page) return;
  const hs = block.querySelectorAll('.cv-blk-h, .cv-blk-r'); if (!hs.length) return;
  const pr = page.getBoundingClientRect(); if (!pr.width) return;
  const box = { l: pr.left + 2, t: pr.top + 2, r: pr.right - 2, b: pr.bottom - 2 };
  hs.forEach(el => {
    el.style.transform = '';
    const r = el.getBoundingClientRect(), k = r.width / (el.offsetWidth || 1) || 1;
    const x = Math.min(Math.max(r.left, box.l), box.r - r.width) - r.left, y = Math.min(Math.max(r.top, box.t), box.b - r.height) - r.top;
    el.classList.toggle('pinned', Math.abs(x) > 1 || Math.abs(y) > 1);
    if (Math.abs(x) > 1 || Math.abs(y) > 1) el.style.transform = `translate(${x / k}px, ${y / k}px)`;
  });
}
/* POG 만들기 안에서 찾기 (사용자): 매대명(헤더·POG 원래 이름)·카테고리(팀명)·매대 타입·제품명·제품코드·추가 페이지 제목.
   온라인 POG 찾기(vwFind)와 같은 방식 — 맞는 페이지는 빨간 테두리, 제품은 깜빡임, 썸네일도 빨간 테두리, ◀ ▶·Enter로 이동 */
const ef = { hits: [], i: -1 };
function edFind(jump = 0) {
  const q = findNorm($('#ed-find').value), pages = $('#ed-pages'), mode = $('#ed-find-mode').value; // page = 매대명(페이지명), item = 제품명·제품코드
  $$('.fd-dim', pages).forEach(x => x.classList.remove('fd-dim'));
  $$('.fd-hit', pages).forEach(x => x.classList.remove('fd-hit'));
  $$('.find-page', pages).forEach(x => x.classList.remove('find-page'));
  $$('#ed-thumbs .thumb.find-hit').forEach(x => x.classList.remove('find-hit'));
  const n = $('#ed-find-n'), prev = ef.hits[ef.i];
  ef.hits = []; ef.i = -1;
  $('#ed-find-prev').classList.toggle('hidden', !q); $('#ed-find-next').classList.toggle('hidden', !q);
  if (!q) { n.textContent = ''; return; }
  let items = 0;
  for (const f of composeFx(sortedFx())) {
    const blk = state.pageEls.get(f.id); if (!blk) continue;
    const fxHit = mode === 'page' && findNorm(f.headerName ? f.headerName : [displayName(f), f.mdName].join('|')).includes(q); // 매대명을 바꿨으면 바꾼 이름으로만 (사용자)
    const its = mode === 'item' ? (f.items || []).filter(it => findNorm(it.name).includes(q) || findNorm(it.code).includes(q)) : [];
    if (!fxHit && !its.length) continue;
    ef.hits.push(f.id); items += its.length;
    if (fxHit) blk.classList.add('find-page');
    const cv = $('.pcanvas .cv', blk);
    if (its.length && cv) { cv.classList.add('fd-dim'); its.forEach(it => cv.querySelector(`.cv-item[data-id="${CSS.escape(String(it.id))}"]`)?.classList.add('fd-hit')); }
  }
  $$('#ed-thumbs .thumb').forEach(t => { if (ef.hits.includes(t._fxId)) t.classList.add('find-hit'); });
  n.textContent = ef.hits.length ? `${ef.hits.length}쪽${items ? ` · 제품 ${items}개` : ''}` : '없어요';
  n.classList.toggle('none', !ef.hits.length);
  ef.i = Math.max(0, ef.hits.indexOf(prev));
  if (jump && ef.hits.length && !ef.hits.includes(prev)) ef.i = -1; // 새로 찾으면 첫 쪽부터
  if (jump && ef.hits.length) {
    ef.i = prev && ef.hits.includes(prev) ? (ef.hits.indexOf(prev) + jump + ef.hits.length) % ef.hits.length : 0;
    const id = ef.hits[ef.i];
    state.pageEls.get(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setEdActive(id);
  }
}
let edFindT = 0;
$('#ed-find').addEventListener('input', () => { clearTimeout(edFindT); edFindT = setTimeout(() => { ef.hits = []; edFind(1); }, 250); });
$('#ed-find').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); edFind(e.shiftKey ? -1 : 1); } });
$('#ed-find-mode').addEventListener('change', e => {
  $('#ed-find').placeholder = e.target.value === 'item' ? '제품명·제품코드 찾기' : '매대명(페이지) 찾기';
  ef.hits = []; edFind(1); $('#ed-find').focus();
});
$('#ed-find-next').onclick = () => edFind(1);
$('#ed-find-prev').onclick = () => edFind(-1);

// 제품 선택 (앞뒤 순서 바꾸기용)
function selectItem(block, id) {
  if ((block._selItem || null) === (id || null)) return;
  block._selItem = id || null;
  block.querySelectorAll('.cv-item.isel').forEach(el => el.classList.remove('isel'));
  if (id) block.querySelector(`.page .cv-item[data-id="${CSS.escape(id)}"]`)?.classList.add('isel');
  renderSidePanel();
}
function moveItemZ(pogId, fx, id, dir) {
  const zs = (fx.items || []).map(it => fx.itemZ?.[it.id] ?? it.z ?? 0);
  const map = { ...(fx.itemZ || {}), [id]: dir > 0 ? Math.max(...zs) + 1 : Math.min(...zs) - 1 };
  fx.itemZ = map; // 바로 보이게
  const block = state.pageEls.get(fx.id); if (block) applyItemZ(block, fx);
  saveFx(pogId, fx.id, 'itemZ', map);
}

// 오른쪽 패널 '매대 나누기' 칸
function splitSection(pog, fx, block) {
  const btn = (t, fn, cls = '') => h('button', { class: 'btn small ' + cls, onclick: fn }, t);
  const sec = (t, ...k) => h('section', { class: 'se-sec' }, h('h4', {}, t), ...k);
  if (fx.merged?.length) return sec('매대 나누기', h('p', { class: 'se-help' }, '매대를 붙인 페이지는 나눌 수 없어요. 붙이기를 취소하고 나눠 주세요.'));
  const bl = fx.blocks || [], selBase = block._selBlock === BASE && (bl.length || fx.base), sel = !selBase && block._selBlock && bl.find(b => b.id === block._selBlock);
  const pct = g => { const x = Math.round((g?.sx ?? g?.s ?? 1) * 100), y = Math.round((g?.sy ?? g?.s ?? 1) * 100); return x === y ? `${x}%` : `가로 ${x}% · 세로 ${y}%`; };
  if (state.split?.id === fx.id) {
    const n = state.split.items.size;
    return sec('매대 나누기', h('p', { class: 'se-help' }, HAS_TOUCH
        ? '손가락으로 제품 위를 쓱 긁으면 지나간 제품이 골라져요 (여러 번 긁으면 더해져요). 잘못 고른 제품·넣을 선반·줄은 톡 눌러서 빼거나 넣어요. 고른 제품과 선반·파이프·줄(줄줄 매대)이 한 묶음이 되고, 나머지는 그대로 남아요.'
        : '제품 위에서 시작해 끌면 지나간 제품이 골라지고(긁기), 빈 곳에서 시작해 끌면 네모로 골라요. 여러 번 하면 더해져요. 톡 누르면 그 제품·선반을 빼거나 넣어요. 고른 제품과 선반·파이프·줄(줄줄 매대)이 한 묶음이 되고, 나머지는 그대로 남아요.'),
      h('div', { class: 'se-btns' }, btn(`✂ 고른 ${n}개를 묶음으로 나누기`, () => makeBlock(pog.id, fx, block), 'primary'), btn('다시 고르기', () => { state.split.items.clear(); state.split.props.clear(); paintSplit(block); renderSidePanel(); }, 'ghost'), btn('취소', () => { state.split = null; paintSplit(block); renderSidePanel(); }, 'ghost')));
  }
  return sec('매대 나누기', h('p', { class: 'se-help' }, '제품 일부를 떼어 따로 묶음으로 만들어요. 묶음은 회색 바탕을 따로 칠하고, ✥를 끌어 옮기거나 Ctrl+X → 다른 페이지에서 Ctrl+V로 옮길 수 있어요.'),
    h('div', { class: 'se-btns' }, btn('✂ 매대 나누기', () => { if (state.crop) endCrop(state.crop.id); state.split = { id: fx.id, items: new Set(), props: new Set() }; block._selBlock = null; paintSplit(block); renderSidePanel(); }),
      btn('↔ 매대 위치·크기 조정', () => { if (!bl.length && !fx.base) saveGroup(pog.id, fx, BASE, {}); else { block._selBlock = BASE; paintBlockSel(block); renderSidePanel(); } }, 'ghost')), // 늘 보임 (사용자)
    bl.length || fx.base ? h('p', { class: 'se-help' }, "그림의 '✥' 표시를 끌면 옮겨지고, 오른쪽 아래 작은 네모를 끌면 가로·세로가 따로 바뀌어요 (Shift를 누르고 끌면 비율 그대로). 제품 사진은 찌그러지지 않게 비율을 지켜요. 누르면 골라져요.") : null,
    selBase ? h('div', { class: 'se-kid' }, h('span', {}, '선택: ', h('b', {}, '원래 매대'), ` · 크기 ${pct(fx.base)}`)) : null,
    selBase ? sizeInputs(pog, fx, BASE, fx.base) : null,
    selBase && bl.length ? zBtns(pog, fx, BASE) : null,
    selBase ? h('div', { class: 'se-btns' }, btn('제자리로', () => saveGroup(pog.id, fx, BASE, { dx: 0, dy: 0 }), 'ghost'), btn('원래 크기', () => saveGroup(pog.id, fx, BASE, { s: 1, sx: 1, sy: 1 }), 'ghost'),
      fx.base ? btn('처음 상태로', () => resetBase(pog.id, fx), 'ghost') : null) : null,
    sel ? h('div', { class: 'se-kid' }, h('span', {}, '선택한 묶음: ', h('b', {}, `묶음 ${bl.indexOf(sel) + 1}`), ` · 제품 ${(sel.items || []).length}개 · 크기 ${pct(sel)}`)) : null,
    sel ? sizeInputs(pog, fx, sel.id, sel) : null,
    sel ? zBtns(pog, fx, sel.id) : null,
    sel && state.crop?.bid === sel.id ? h('div', { class: 'se-btns' }, h('p', { class: 'se-help' }, '파란 네모 안만 남아요. 다 맞추면 [✓ 자르기] (Enter), 그만두려면 Esc.'),
      h('button', { class: 'btn small primary', onclick: () => applyCrop(pog.id, fx) }, '✓ 자르기'),
      sel.cut ? h('button', { class: 'btn small ghost', onclick: () => clearCrop(pog.id, fx, sel.id) }, '자르기 없애기') : null,
      h('button', { class: 'btn small ghost', onclick: () => endCrop(fx.id) }, '취소'))
      : sel ? h('div', { class: 'se-btns' }, h('button', { class: 'btn small', onclick: () => startCrop(fx, sel.id) }, sel.cut ? '⬚ 이 매대 자르기 고치기' : '⬚ 이 매대만 자르기'),
        sel.cut ? h('button', { class: 'btn small ghost', onclick: () => clearCrop(pog.id, fx, sel.id) }, '자르기 없애기') : null) : null,
    sel ? h('div', { class: 'se-btns' }, btn('✂ 잘라내기 (Ctrl+X)', () => cutBlock(pog.id, fx, sel)), btn('📄 복사 (Ctrl+C)', () => copyBlock(pog.id, fx, sel)), btn('제자리로', () => saveGroup(pog.id, fx, sel.id, { dx: 0, dy: 0 }), 'ghost'),
      btn('원래 크기', () => saveGroup(pog.id, fx, sel.id, { s: 1, sx: 1, sy: 1 }), 'ghost'),
      btn('묶음 풀기', () => saveBlocks(pog.id, fx, bl.filter(b => b.id !== sel.id), sel), 'ghost'), btn('🗑 삭제 (Delete)', () => deleteBlock(pog.id, fx, sel), 'ghost danger')) : null);
}
// 고른 매대 앞뒤 순서 버튼 (사용자)
const zBtns = (pog, fx, bid) => h('div', { class: 'se-btns' },
  h('button', { class: 'btn small', title: '겹치면 이 매대가 다른 매대를 덮어요', onclick: () => setBlockZ(pog.id, fx, bid, 1) }, '⬆ 맨 앞으로'),
  h('button', { class: 'btn small ghost', title: '겹치면 다른 매대 뒤로 가려져요', onclick: () => setBlockZ(pog.id, fx, bid, -1) }, '⬇ 맨 뒤로'));
// 가로 %·세로 % 숫자로 맞추기 (사용자: 가로·세로 각각 크기 조절)
function sizeInputs(pog, fx, bid, g) {
  const cur = k => Math.round(((k === 'x' ? g?.sx : g?.sy) ?? g?.s ?? 1) * 100);
  const inp = k => { const el = h('input', { type: 'number', min: 20, max: 500, step: 5, value: cur(k), class: 'sz-in' });
    el.addEventListener('change', () => { const v = Math.min(500, Math.max(20, Number(el.value) || 100)) / 100, o = { sx: (g?.sx ?? g?.s ?? 1), sy: (g?.sy ?? g?.s ?? 1) }; o[k === 'x' ? 'sx' : 'sy'] = v; saveGroup(pog.id, fx, bid, { ...o, s: o.sx }); });
    return el; };
  return h('div', { class: 'se-btns sz-row' }, h('label', {}, '가로 ', inp('x'), ' %'), h('label', {}, '세로 ', inp('y'), ' %'));
}
// 나누기: 끌어서 네모 → 걸친 제품(과 완전히 들어간 선반·파이프)을 고름
function splitBand(e, block) {
  e.preventDefault();
  const cvIn = block.querySelector('.pcanvas .cv-in'); if (!cvIn) return;
  const host = block.querySelector('.pcanvas'), r0 = host.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
  const band = h('div', { class: 'split-band' }); host.append(band);
  const box = ev => ({ l: Math.min(sx, ev.clientX), t: Math.min(sy, ev.clientY), r: Math.max(sx, ev.clientX), b: Math.max(sy, ev.clientY) });
  const mv = ev => { const b = box(ev), z = ZP(); Object.assign(band.style, { left: (b.l - r0.left) / z + 'px', top: (b.t - r0.top) / z + 'px', width: (b.r - b.l) / z + 'px', height: (b.b - b.t) / z + 'px' }); };
  const up = ev => {
    window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); band.remove();
    const b = box(ev); if (b.r - b.l < 3 && b.b - b.t < 3) return;
    cvIn.querySelectorAll('.cv-item').forEach(el => { const q = el.getBoundingClientRect(); if (q.right >= b.l && q.left <= b.r && q.bottom >= b.t && q.top <= b.b) state.split.items.add(el.dataset.id); });
    // 집기는 네모 안에 다 들어간 것만
    cvIn.querySelectorAll('.cv-prop').forEach(el => { const q = el.getBoundingClientRect(); if (el.dataset.pid && q.left >= b.l - 1 && q.right <= b.r + 1 && q.top >= b.t - 1 && q.bottom <= b.b + 1) state.split.props.add(el.dataset.pid); });
    paintSplit(block); renderSidePanel();
  };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}
function paintSplit(block) {
  const on = state.split?.id === block._fx;
  block.classList.toggle('splitting', on);
  block.querySelectorAll('.cv-item').forEach(el => el.classList.toggle('split-pick', on && state.split.items.has(el.dataset.id)));
  block.querySelectorAll('.cv-prop').forEach(el => el.classList.toggle('split-pick', on && !!el.dataset.pid && state.split.props.has(el.dataset.pid)));
}
/* 매대 나누기에서 고르기 (사용자: 손가락으로 긁으면 지나간 제품이 한 묶음)
   - 긁기: 손가락(터치)은 늘, 마우스는 제품 위에서 시작했을 때. 지나간 제품을 더함 (선반·파이프는 긁어도 안 골라짐 — 얇아서 자꾸 걸림)
   - 네모: 마우스로 빈 곳에서 시작해 끌 때 (예전 방식)
   - 톡 누르기: 그 자리의 제품(없으면 선반·파이프)을 넣거나 뺌
   - 두 손가락이 닿으면 긁기 멈춤 */
/* 아이패드 사파리: 매대 나누기 중 그림 위에서 손가락을 대면 기본 스크롤을 바로 막음.
   touch-action만으로는 사파리가 스크롤을 먼저 시작해서 긁기가 중간에 끊겼음 (pointercancel → 처음 몇 개만 잡힘 · 사용자)
   두 손가락은 막지 않음 (확대·화면 이동) */
{
  const inSplit = e => e.touches.length === 1 && e.target.closest?.('.page-block.splitting .pcanvas');
  document.addEventListener('touchstart', e => { if (inSplit(e)) e.preventDefault(); }, { passive: false });
  document.addEventListener('touchmove', e => { if (inSplit(e)) e.preventDefault(); }, { passive: false });
}
function splitPointer(e, block) {
  const cvIn = block.querySelector('.pcanvas .cv-in'); if (!cvIn) return;
  const touch = e.pointerType === 'touch', tol = touch ? 12 : 2; // 손가락은 굵어서 넓게
  const items = [...cvIn.querySelectorAll('.cv-item')].map(el => ({ id: el.dataset.id, r: el.getBoundingClientRect() }));
  const props = [...cvIn.querySelectorAll('.cv-prop')].filter(el => el.dataset.pid).map(el => ({ id: el.dataset.pid, r: el.getBoundingClientRect() }));
  const hitAt = (list, x, y, t) => list.filter(o => x >= o.r.left - t && x <= o.r.right + t && y >= o.r.top - t && y <= o.r.bottom + t);
  if (!touch && !hitAt(items, e.clientX, e.clientY, 0).length) { splitBand(e, block); return; } // 마우스로 빈 곳 → 네모
  e.preventDefault();
  const host = block.querySelector('.pcanvas'), r0 = host.getBoundingClientRect(), pid = e.pointerId, z = ZP();
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'split-trail');
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'); svg.append(line); host.append(svg);
  const pts = [[e.clientX, e.clientY]]; let moved = false, stop = false, last = [e.clientX, e.clientY];
  const drawTrail = () => line.setAttribute('points', pts.map(([x, y]) => `${(x - r0.left) / z},${(y - r0.top) / z}`).join(' '));
  const grab = (x, y) => { let n = 0; for (const o of hitAt(items, x, y, tol)) if (!state.split.items.has(o.id)) { state.split.items.add(o.id); n++; } return n; };
  const others = new Set();
  const down2 = ev => { if (ev.pointerType === 'touch' && ev.pointerId !== pid) { others.add(ev.pointerId); stop = true; } };
  const mv = ev => {
    if (ev.pointerId !== pid || stop) return;
    const x = ev.clientX, y = ev.clientY;
    if (!moved && Math.hypot(x - pts[0][0], y - pts[0][1]) < 5) return;
    if (!moved) { moved = true; grab(pts[0][0], pts[0][1]); }
    const [lx, ly] = last, steps = Math.max(1, Math.ceil(Math.hypot(x - lx, y - ly) / 5)); // 빨리 긁어도 작은 제품을 건너뛰지 않게 5px마다
    let n = 0; for (let k = 1; k <= steps; k++) n += grab(lx + (x - lx) * k / steps, ly + (y - ly) * k / steps);
    last = [x, y]; pts.push([x, y]); drawTrail();
    if (n) paintSplit(block);
  };
  const up = ev => {
    if (ev.pointerId !== pid) return;
    window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); window.removeEventListener('pointerdown', down2, true);
    svg.classList.add('fade'); setTimeout(() => svg.remove(), 350);
    if (!moved && !stop) { // 톡: 넣거나 빼기
      const it0 = hitAt(items, e.clientX, e.clientY, 2)[0], pr = !it0 && hitAt(props, e.clientX, e.clientY, 10)[0], it = it0 || (!pr && hitAt(items, e.clientX, e.clientY, tol)[0]); // 톡: 바로 그 제품 → 선반·파이프 → 근처 제품
      if (it) state.split.items.has(it.id) ? state.split.items.delete(it.id) : state.split.items.add(it.id);
      else if (pr) state.split.props.has(pr.id) ? state.split.props.delete(pr.id) : state.split.props.add(pr.id);
    }
    paintSplit(block); renderSidePanel();
  };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  window.addEventListener('pointerdown', down2, true);
}
/* 매대(묶음) 앞뒤 순서 (사용자: 고른 매대를 맨 앞으로) — 묶음 b.z · 원래 매대 fx.base.z. 정한 적 없으면 원래 매대 0, 묶음은 만든 순서(1, 2…).
   한 번이라도 정하면 묶음마다 한 층(z-index)이 되어, 앞 묶음의 제품이 뒤 묶음 제품을 모두 덮음 */
const blockZ = (all, b) => b.z ?? (b.base ? 0 : all.filter(x => !x.base).indexOf(b) + 1);
function setBlockZ(pogId, fx, bid, dir) {
  const all = withBlocks(fx)._blocks || []; if (all.length < 2) return toast('앞뒤를 바꿀 다른 매대가 없어요');
  const order = all.map((b, i) => ({ id: b.id, z: blockZ(all, b), i })).sort((a, b) => a.z - b.z || a.i - b.i).map(o => o.id).filter(id => id !== bid);
  if (dir > 0) order.push(bid); else order.unshift(bid);
  const zOf = id => order.indexOf(id) + 1, ug = undoGroup();
  const list = (fx.blocks || []).map(b => ({ ...b, z: zOf(b.id) }));
  if (!fx.frame) { const fr = cvBox(fx); saveFx(pogId, fx.id, 'frame', fr, ug); fx.frame = fr; }
  const nb = { dx: 0, dy: 0, s: 1, ...(fx.base || {}), z: zOf(BASE) };
  saveFx(pogId, fx.id, 'blocks', list, ug); fx.blocks = list;
  saveFx(pogId, fx.id, 'base', nb, ug); fx.base = nb;
  rebuildPage(fx.id, bid);
}
function saveBlocks(pogId, fx, list, unbake, keepSel = null) {
  const ug = undoGroup();
  jjSave(pogId, fx, ug);
  if (unbake && (unbake.dx || unbake.dy || (unbake.s && unbake.s !== 1))) { // 묶음 풀기: 옮긴 자리·크기 그대로 두기
    const ids = new Set((unbake.items || []).map(String)), pids = new Set((unbake.props || []).map(String)), T = withBlocks(fx);
    const bake = (list, tl, set) => list.map((o, i) => { if (!set.has(String(o.id))) return o; const { _b, ...t } = tl[i]; return t; });
    const items = bake(fx.items || [], T.items, ids), props = bake(fx.props || [], T.props, pids);
    saveFx(pogId, fx.id, 'items', items, ug); saveFx(pogId, fx.id, 'props', props, ug); fx.items = items; fx.props = props;
  }
  if (list.length && !fx.frame) { const fr = cvBox(fx); saveFx(pogId, fx.id, 'frame', fr, ug); fx.frame = fr; } // 처음 나눌 때의 매대 범위를 기억
  if (!list.length && fx.frame) { saveFx(pogId, fx.id, 'frame', null, ug); fx.frame = null; }
  saveFx(pogId, fx.id, 'blocks', list, ug); fx.blocks = list;
  rebuildPage(fx.id, keepSel);
}
/* ---------- 매대 자르기 (사용자: 가져온 매대 그림도 자를 수 있게)
   fx.cut = { x0, y0, x1, y1 } (그림 좌표 = 묶음 위치를 반영한 뒤, cvBox·frame과 같음). 이 네모만 보이고 그 안을 페이지 칸에 꽉 차게 그림.
   자르는 중(state.crop)에는 그 페이지를 자르기 전 그림으로 다시 그리고 파란 네모(.crop-box)를 올림. 네모 안을 끌면 옮기고, 가장자리·모서리를 끌면 크기 */
const okCut = c => !!c && c.x1 - c.x0 > 4 && c.y1 - c.y0 > 4;
function startCrop(fx, bid = null) { // bid = 옮겨 온 매대(묶음) 자르기
  state.split = null;
  state.crop = { id: fx.id, box: null, bid };
  rebuildPage(fx.id, bid); renderSidePanel(); // 묶음 자르기는 그 묶음을 고른 채로 (오른쪽 패널에 ✓ 자르기)
}
function endCrop(id) { state.crop = null; rebuildPage(id, null); renderSidePanel(); }
// 묶음의 지금 범위 (그림 좌표)
function blockBox(fx, bid) {
  const T = withBlocks(fx), mem = [...(T.panels || []), ...(T.props || []), ...(T.items || [])].filter(o => o._b === bid && o.w > 0);
  if (!mem.length) return null;
  return { x0: Math.min(...mem.map(o => o.x)), y0: Math.min(...mem.map(o => o.y)), x1: Math.max(...mem.map(o => o.x + o.w)), y1: Math.max(...mem.map(o => o.y + Math.max(o.h || 0, 4))) };
}
function applyCrop(pogId, fx) {
  const c = state.crop; if (!c?.box) return;
  if (c.bid) { // 옮겨 온 매대: 묶음 범위에 대한 비율로 저장 (옮기거나 키워도 같은 부분이 남게)
    const bb = blockBox(fx, c.bid), g = (fx.blocks || []).find(x => x.id === c.bid); if (!bb || !g) { endCrop(fx.id); return; }
    const W = bb.x1 - bb.x0 || 1, H = bb.y1 - bb.y0 || 1, cl = v => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
    const cut = { l: cl((c.box.x0 - bb.x0) / W), t: cl((c.box.y0 - bb.y0) / H), r: cl((c.box.x1 - bb.x0) / W), b: cl((c.box.y1 - bb.y0) / H) };
    if (cut.r - cut.l < 0.02 || cut.b - cut.t < 0.02) { toast('자를 네모가 너무 작아요'); return; }
    state.crop = null;
    saveGroup(pogId, fx, c.bid, { cut: cut.l <= 0 && cut.t <= 0 && cut.r >= 1 && cut.b >= 1 ? null : cut }, c.bid); renderSidePanel();
    toast('옮겨 온 매대를 잘랐어요 (Ctrl+Z로 되돌릴 수 있어요)'); return;
  }
  const r = v => Math.round(v * 10) / 10, b = { x0: r(c.box.x0), y0: r(c.box.y0), x1: r(c.box.x1), y1: r(c.box.y1) };
  if (!okCut(b)) { toast('자를 네모가 너무 작아요'); return; }
  saveFx(pogId, fx.id, 'cut', b); fx.cut = b;
  endCrop(fx.id);
  toast('매대 그림을 잘랐어요. 다시 넓히려면 ‘매대 자르기’를 다시 누르세요 (Ctrl+Z로 되돌릴 수 있어요)');
}
function clearCrop(pogId, fx, bid = state.crop?.bid) {
  if (bid) { state.crop = null; saveGroup(pogId, fx, bid, { cut: null }, bid); renderSidePanel(); toast('옮겨 온 매대 자르기를 없앴어요'); return; }
  if (fx.cut) { saveFx(pogId, fx.id, 'cut', null); fx.cut = null; }
  endCrop(fx.id);
  toast('자르기를 없앴어요. 원래 매대 그림 그대로 보여요');
}
function paintCrop(block) {
  block?.querySelector('.crop-box')?.remove();
  const c = state.crop; if (!block || !c || c.id !== block._fx) return;
  const cv = block.querySelector('.pcanvas .cv'), inn = cv?.querySelector(':scope > .cv-in'); if (!inn || !inn._sc) return;
  const sc = inn._sc, L = parseFloat(inn.style.left) || 0, p = inn._pad;
  const toPx = (x, y) => ({ x: L + (x - inn._x0 + p) * sc, y: (y - inn._y0 + p) * sc });
  const fromPx = (x, y) => ({ x: (x - L) / sc + inn._x0 - p, y: y / sc + inn._y0 - p });
  if (!c.box) {
    const fx = state.fixtures.get(block._fx);
    if (c.bid) { // 옮겨 온 매대: 지금 자른 부분(없으면 묶음 전체)부터
      const bb = fx && blockBox(fx, c.bid), g = fx && (fx.blocks || []).find(x => x.id === c.bid); if (!bb) return;
      const k = g?.cut, W = bb.x1 - bb.x0, H = bb.y1 - bb.y0;
      c.box = k ? { x0: bb.x0 + W * k.l, y0: bb.y0 + H * k.t, x1: bb.x0 + W * k.r, y1: bb.y0 + H * k.b } : { ...bb };
    } else c.box = okCut(fx?.cut) ? { ...fx.cut } : { x0: inn._x0 - p, y0: inn._y0 - p, x1: inn._x1 + p, y1: inn._y1 + p };
  }
  const lo = fromPx(0, 0), hi = fromPx(cv.clientWidth, cv.clientHeight); // 그림 칸 밖으로는 못 나가게
  const el = h('div', { class: 'crop-box no-print', title: '안을 끌면 옮겨지고, 가장자리·모서리를 끌면 크기가 바뀌어요' },
    ...['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map(k => h('span', { class: 'crop-h crop-' + k, 'data-k': k })));
  const place = () => { const a = toPx(c.box.x0, c.box.y0), b = toPx(c.box.x1, c.box.y1); Object.assign(el.style, { left: a.x + 'px', top: a.y + 'px', width: (b.x - a.x) + 'px', height: (b.y - a.y) + 'px' }); };
  place(); cv.append(el); block.classList.add('cropping');
  el.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation();
    const k = e.target.dataset.k || 'm', s0 = { ...c.box }, sx = e.clientX, sy = e.clientY, z = sc * ZP(), min = 10 / sc;
    try { el.setPointerCapture(e.pointerId); } catch { }
    const mv = ev => {
      const dx = (ev.clientX - sx) / z, dy = (ev.clientY - sy) / z, b = { ...s0 };
      if (k === 'm') {
        const mx = Math.min(Math.max(dx, lo.x - s0.x0), hi.x - s0.x1), my = Math.min(Math.max(dy, lo.y - s0.y0), hi.y - s0.y1);
        b.x0 += mx; b.x1 += mx; b.y0 += my; b.y1 += my;
      } else {
        if (k.includes('w')) b.x0 = Math.max(lo.x, Math.min(s0.x0 + dx, s0.x1 - min));
        if (k.includes('e')) b.x1 = Math.min(hi.x, Math.max(s0.x1 + dx, s0.x0 + min));
        if (k.includes('n')) b.y0 = Math.max(lo.y, Math.min(s0.y0 + dy, s0.y1 - min));
        if (k.includes('s')) b.y1 = Math.min(hi.y, Math.max(s0.y1 + dy, s0.y0 + min));
      }
      c.box = b; place();
    };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  });
}
document.addEventListener('keydown', e => {
  if (!state.crop || state.view !== 'pog-make') return;
  const fx = state.fixtures.get(state.crop.id);
  if (e.key === 'Escape') { e.preventDefault(); endCrop(state.crop.id); }
  else if (e.key === 'Enter' && fx && !/TEXTAREA|INPUT|SELECT/.test(document.activeElement?.tagName || '')) { e.preventDefault(); applyCrop(state.currentPog.id, fx); }
});
// 오른쪽 패널 '매대 자르기' 칸
function cropSection(pog, fx, block) {
  const btn = (t, fn, cls = '') => h('button', { class: 'btn small ' + cls, onclick: fn }, t);
  const sec = (t, ...k) => h('section', { class: 'se-sec' }, h('h4', {}, t), ...k);
  if (state.crop?.id === fx.id && state.crop.bid) return sec('매대 자르기', h('p', { class: 'se-help' }, '옮겨 온 매대를 자르는 중이에요. 위쪽 고른 묶음 칸에서 [✓ 자르기]를 누르세요.'));
  if (state.crop?.id === fx.id) return sec('매대 자르기',
    h('p', { class: 'se-help' }, '파란 네모 안만 남아요. 네모 안을 끌면 옮겨지고, 가장자리·모서리의 작은 네모를 끌면 크기가 바뀌어요. 다 맞추면 [✓ 자르기] (Enter), 그만두려면 Esc.'),
    h('div', { class: 'se-btns' }, btn('✓ 자르기', () => applyCrop(pog.id, fx), 'primary'),
      fx.cut ? btn('자르기 없애기 (원래대로)', () => clearCrop(pog.id, fx), 'ghost') : null,
      btn('취소', () => endCrop(fx.id), 'ghost')));
  return sec('매대 자르기', h('p', { class: 'se-help' }, '가져온 매대 그림에서 필요 없는 부분(빈 회색 바탕 등)을 잘라내요. 남긴 부분은 페이지 칸에 맞게 커져요.'),
    h('div', { class: 'se-btns' }, btn(fx.cut ? '⬚ 자르기 고치기' : '⬚ 매대 자르기', () => startCrop(fx)),
      fx.cut ? btn('자르기 없애기', () => clearCrop(pog.id, fx), 'ghost') : null));
}
// 페이지 그림 다시 그리기 (묶음이 바뀌었을 때)
function rebuildPage(id, selBlock) { const el = state.pageEls.get(id); if (el) el._itemSig = null; renderEditorPages(); const nb = state.pageEls.get(id); if (nb && selBlock !== undefined) { nb._selBlock = selBlock; paintBlockSel(nb); } }
function makeBlock(pogId, fx, block) {
  const s = state.split; if (!s?.items.size) { toast('먼저 매대 그림 위를 끌어서 제품을 골라 주세요'); return; }
  // 줄줄 매대: 고른 제품이 걸린 줄(위 칸·아래 칸)은 따로 안 눌러도 같이 묶음으로 (사용자)
  const picked = (fx.items || []).filter(o => s.items.has(String(o.id)));
  (fx.props || []).filter(p => p.jj && picked.some(o => o.x < p.x + p.w && o.x + o.w > p.x && o.y < p.y + p.h && o.y + o.h > p.y)).forEach(p => s.props.add(String(p.id)));
  const ids = [...s.items], pids = [...s.props];
  // 다른 묶음에 있던 것은 그 묶음에서 빼서 새 묶음으로 (옮겨 둔 위치는 그대로)
  let bl = (fx.blocks || []).map(b => ({ ...b, items: (b.items || []).filter(i => !s.items.has(String(i))), props: (b.props || []).filter(i => !s.props.has(String(i))) }));
  const moved = (fx.blocks || []).find(b => (b.items || []).some(i => s.items.has(String(i))));
  bl = bl.filter(b => (b.items || []).length || (b.props || []).length);
  const nb = { id: blkId(), items: ids, props: pids, dx: moved?.dx || 0, dy: moved?.dy || 0 };
  state.split = null;
  saveBlocks(pogId, fx, [...bl, nb], null, nb.id);
  toast(`제품 ${ids.length}개를 묶음으로 나눴어요. ✥를 끌어 옮기거나 Ctrl+X로 잘라낼 수 있어요`);
}
// 묶음·원래 매대의 위치·크기 저장 (patch = {dx, dy, s})
const groupOf = (fx, bid) => bid === BASE ? { id: BASE, base: true, dx: 0, dy: 0, s: 1, ...(fx.base || {}) } : (fx.blocks || []).find(x => x.id === bid);
function saveGroup(pogId, fx, bid, patch, keepSel = bid) {
  if (bid !== BASE) { saveBlocks(pogId, fx, (fx.blocks || []).map(x => x.id === bid ? { ...x, ...patch } : x), null, keepSel); return; }
  const ug = undoGroup();
  if (!fx.frame) { const fr = cvBox(fx); saveFx(pogId, fx.id, 'frame', fr, ug); fx.frame = fr; } // 처음 옮길 때의 매대 범위를 틀로
  const nb = { dx: 0, dy: 0, s: 1, ...(fx.base || {}), ...patch };
  moveBaseCut(pogId, fx, nb, ug);
  saveFx(pogId, fx.id, 'base', nb, ug); fx.base = nb;
  rebuildPage(fx.id, keepSel);
}
function moveBaseCut(pogId, fx, nb, ug) {
  // 원래 매대를 잘라 둔 네모(fx.cut, 그림 좌표)도 매대와 같이 옮기고 키움 (사용자: 자른 매대를 옮기거나 크기를 바꾸면 메인 매대가 엉뚱하게 잘렸음)
  if (okCut(fx.cut)) {
    const inB = new Set([...(fx.blocks || []).flatMap(b => [...(b.items || []), ...(b.props || [])].map(String))]);
    const raw = [...(fx.items || []), ...(fx.props || [])].filter(o => !inB.has(String(o.id))).concat(fx.panels || []);
    if (raw.length) {
      const ox = Math.min(...raw.map(o => o.x)), oy = Math.min(...raw.map(o => o.y)), og = groupOf(fx, BASE);
      const k = (g, a) => g[a] ?? g.s ?? 1, mapX = v => ox + ((v - (og.dx || 0) - ox) / k(og, 'sx')) * k(nb, 'sx') + (nb.dx || 0), mapY = v => oy + ((v - (og.dy || 0) - oy) / k(og, 'sy')) * k(nb, 'sy') + (nb.dy || 0);
      const rd = v => Math.round(v * 10) / 10, c = fx.cut, nc = { x0: rd(mapX(c.x0)), y0: rd(mapY(c.y0)), x1: rd(mapX(c.x1)), y1: rd(mapY(c.y1)) };
      saveFx(pogId, fx.id, 'cut', nc, ug); fx.cut = nc;
    }
  }
}
// 원래 매대 처음 상태로 (위치·크기 조정 없애기)
function resetBase(pogId, fx) {
  const ug = undoGroup();
  moveBaseCut(pogId, fx, { dx: 0, dy: 0, s: 1 }, ug);
  saveFx(pogId, fx.id, 'base', null, ug); fx.base = null;
  if (!(fx.blocks || []).length) { saveFx(pogId, fx.id, 'frame', null, ug); fx.frame = null; }
  rebuildPage(fx.id, null);
}
// 크기 조절: 묶음 오른쪽 아래 손잡이를 끌면 왼쪽 위 기준으로 커지고 작아짐
function resizeBlock(e, block, bid) {
  e.preventDefault(); e.stopPropagation();
  const fx = state.fixtures.get(block._fx), b = fx && groupOf(fx, bid); if (!b) return;
  const cvIn = block.querySelector('.pcanvas .cv-in'), sc = (cvIn?._sc || 1) * ZP();
  const g = cvIn?.querySelector(`.cv-bgrp[data-b="${CSS.escape(bid)}"]`), box = cvIn?.querySelector(`.cv-blk[data-b="${CSS.escape(bid)}"]`); if (!g || !box) return;
  const l = parseFloat(box.style.left) + 4, t = parseFloat(box.style.top) + 4, w0 = Math.max(10, parseFloat(box.style.width) - 8), h0 = Math.max(10, parseFloat(box.style.height) - 8);
  g.style.transformOrigin = `${l}px ${t}px`;
  const sx = e.clientX, sy = e.clientY, lim = v => Math.min(5, Math.max(0.2, v)); let kx = 1, ky = 1;
  // 가로·세로를 따로 (사용자: 매대 그림 가로·세로 각각). Shift를 누르고 끌면 비율 그대로
  const mv = ev => {
    kx = (w0 + (ev.clientX - sx) / sc) / w0; ky = (h0 + (ev.clientY - sy) / sc) / h0;
    if (ev.shiftKey) kx = ky = (kx + ky) / 2;
    kx = lim(kx); ky = lim(ky); g.style.transform = `scale(${kx}, ${ky})`;
  };
  const up = () => {
    window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
    if (Math.abs(kx - 1) < 0.01 && Math.abs(ky - 1) < 0.01) { g.style.transform = ''; return; }
    const r3 = v => Math.round(v * 1000) / 1000, bx = b.sx ?? b.s ?? 1, by = b.sy ?? b.s ?? 1;
    saveGroup(state.currentPog.id, fx, bid, { sx: r3(bx * kx), sy: r3(by * ky), s: r3(bx * kx) });
  };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}
// 변 가운데 막대를 끌어 바로 자르기: 원래 매대 = fx.cut(그림 좌표), 옮겨 온 매대 = blocks[].cut(묶음 범위 비율). 바깥으로 끌면 원래 범위까지 다시 넓힘
function cropEdge(e, block, bid, k) {
  e.preventDefault(); e.stopPropagation();
  const fx = state.fixtures.get(block._fx); if (!fx) return;
  const cvIn = block.querySelector('.pcanvas .cv-in'), sc = (cvIn?._sc || 1) * ZP(), frame = cvIn?.querySelector(`.cv-blk[data-b="${CSS.escape(bid)}"]`);
  const bb = blockBox(fx, bid); if (!frame || !bb) return;
  block._selBlock = bid; paintBlockSel(block);
  let s0;
  if (bid === BASE) { const c = okCut(fx.cut) ? fx.cut : null; s0 = c ? { x0: Math.max(bb.x0, c.x0), y0: Math.max(bb.y0, c.y0), x1: Math.min(bb.x1, c.x1), y1: Math.min(bb.y1, c.y1) } : { ...bb }; }
  else { const g = (fx.blocks || []).find(x => x.id === bid), q = g?.cut, W = bb.x1 - bb.x0, H = bb.y1 - bb.y0; s0 = q ? { x0: bb.x0 + W * q.l, y0: bb.y0 + H * q.t, x1: bb.x0 + W * q.r, y1: bb.y0 + H * q.b } : { ...bb }; }
  const f0 = { l: parseFloat(frame.style.left), t: parseFloat(frame.style.top), w: parseFloat(frame.style.width), h: parseFloat(frame.style.height) };
  const sx = e.clientX, sy = e.clientY, min = 10, cl = (v, a, b) => Math.min(b, Math.max(a, v)); let r = { ...s0 };
  const mv = ev => {
    const dx = (ev.clientX - sx) / sc, dy = (ev.clientY - sy) / sc; r = { ...s0 };
    if (k === 'w') r.x0 = cl(s0.x0 + dx, bb.x0, s0.x1 - min); if (k === 'e') r.x1 = cl(s0.x1 + dx, s0.x0 + min, bb.x1);
    if (k === 'n') r.y0 = cl(s0.y0 + dy, bb.y0, s0.y1 - min); if (k === 's') r.y1 = cl(s0.y1 + dy, s0.y0 + min, bb.y1);
    Object.assign(frame.style, { left: f0.l + (r.x0 - s0.x0) + 'px', top: f0.t + (r.y0 - s0.y0) + 'px', width: f0.w + (r.x1 - r.x0) - (s0.x1 - s0.x0) + 'px', height: f0.h + (r.y1 - r.y0) - (s0.y1 - s0.y0) + 'px' });
  };
  const up = () => {
    window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
    if (['x0', 'y0', 'x1', 'y1'].every(q => Math.abs(r[q] - s0[q]) < 0.5)) return;
    const full = r.x0 <= bb.x0 + 0.5 && r.y0 <= bb.y0 + 0.5 && r.x1 >= bb.x1 - 0.5 && r.y1 >= bb.y1 - 0.5, pogId = state.currentPog.id;
    if (bid === BASE) {
      const rd = v => Math.round(v * 10) / 10, nc = full ? null : { x0: rd(r.x0), y0: rd(r.y0), x1: rd(r.x1), y1: rd(r.y1) };
      saveFx(pogId, fx.id, 'cut', nc); fx.cut = nc; rebuildPage(fx.id, bid); renderSidePanel();
    } else {
      const W = bb.x1 - bb.x0 || 1, H = bb.y1 - bb.y0 || 1, c3 = v => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
      saveGroup(pogId, fx, bid, { cut: full ? null : { l: c3((r.x0 - bb.x0) / W), t: c3((r.y0 - bb.y0) / H), r: c3((r.x1 - bb.x0) / W), b: c3((r.y1 - bb.y0) / H) } }, bid);
    }
  };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}
// 묶음 끌어 옮기기 (그림 위 ✥). 살짝만 누르면 선택
function dragBlock(e, block, bid, toggle = true) { // toggle = ✥를 다시 누르면 고르기 풀기 (그림 안을 누를 땐 늘 고름)
  e.preventDefault(); e.stopPropagation();
  const fx = state.fixtures.get(block._fx), b = fx && groupOf(fx, bid); if (!b) return;
  const cvIn = block.querySelector('.pcanvas .cv-in'), g = cvIn?.querySelector(`.cv-bgrp[data-b="${CSS.escape(bid)}"]`), sc = (cvIn?._sc || 1) * ZP();
  const sx = e.clientX, sy = e.clientY; let moved = false, ddx = 0, ddy = 0;
  const mv = ev => { ddx = (ev.clientX - sx) / sc; ddy = (ev.clientY - sy) / sc; if (Math.abs(ddx) + Math.abs(ddy) > 2) moved = true; if (g) g.style.transform = `translate(${ddx}px, ${ddy}px)`; };
  const up = () => {
    window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
    if (!moved) { block._selBlock = toggle && block._selBlock === bid ? null : bid; paintBlockSel(block); renderSidePanel(); return; }
    saveGroup(state.currentPog.id, fx, bid, { dx: Math.round((b.dx || 0) + ddx), dy: Math.round((b.dy || 0) + ddy) });
  };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}
function paintBlockSel(block) { block.querySelectorAll('.cv-blk').forEach(el => el.classList.toggle('on', el.dataset.b === block._selBlock)); }
// 잘라내기 → 다른 페이지에서 붙여넣기 (붙여넣을 때 실제로 옮김)
// 묶음 지우기 (사용자: 붙여넣은 포맥스 그림도 메모처럼 Delete 키로). 묶음과 그 안 제품·집기를 이 페이지에서 뺌. Ctrl+Z로 되돌림
function deleteBlock(pogId, fx, b) {
  if (!b.pasted && !confirm('이 묶음은 붙여넣은 매대가 아니라 이 POG 원래 제품이에요. 묶음 안 제품까지 이 페이지에서 지울까요?\n(Ctrl+Z로 되돌릴 수 있어요)')) return;
  const ids = new Set((b.items || []).map(String)), pids = new Set((b.props || []).map(String));
  const fI = (fx.items || []).filter(o => !ids.has(String(o.id))), fP = (fx.props || []).filter(o => !pids.has(String(o.id)));
  const fB = (fx.blocks || []).filter(x => x.id !== b.id), z = Object.fromEntries(Object.entries(fx.itemZ || {}).filter(([k]) => !ids.has(k)));
  const ug = undoGroup();
  saveFx(pogId, fx.id, 'items', fI, ug); saveFx(pogId, fx.id, 'props', fP, ug); saveFx(pogId, fx.id, 'blocks', fB, ug); saveFx(pogId, fx.id, 'itemZ', z, ug);
  Object.assign(fx, { items: fI, props: fP, blocks: fB, itemZ: z });
  if (state.clip && !state.clip.copy && state.clip.from === fx.id && state.clip.bid === b.id) state.clip = null;
  rebuildPage(fx.id, null); renderSidePanel();
  toast(`묶음(제품 ${ids.size}개)을 지웠어요 · Ctrl+Z로 되돌릴 수 있어요`);
}
document.addEventListener('keydown', e => {
  if (e.key !== 'Delete') return; // Backspace는 안 씀 (사용자)
  if (state.view !== 'pog-make' || !state.edEditable || e.ctrlKey || e.metaKey || e.altKey) return;
  const a = document.activeElement;
  if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return;
  if ($('#modal-root')?.children.length || state.crop) return;
  if (noteSaveBlock && noteSaveBlock._sel && noteSaveBlock.isConnected) return; // 메모를 골랐으면 메모 지우기
  const pog = state.currentPog, fx = state.fixtures.get(state.edActive), block = state.pageEls.get(state.edActive);
  const b = pog && fx && block?._selBlock && (fx.blocks || []).find(x => x.id === block._selBlock); if (!b) return;
  e.preventDefault(); deleteBlock(pog.id, fx, b);
});
function cutBlock(pogId, fx, b) {
  state.lastClip = 'block'; // Ctrl+V = 매대 묶음 붙여넣기 (메모 복사보다 나중이면)
  state.clip = { pogId, from: fx.id, bid: b.id, n: (b.items || []).length };
  toast(`묶음(제품 ${state.clip.n}개)을 잘라냈어요. 옮길 페이지를 보고 Ctrl+V (또는 오른쪽 '여기에 붙여넣기')`);
  renderSidePanel();
}
// 묶음 복사 (사용자: 매대 나누기한 그림도 복사+붙여넣기). 원래 묶음은 그대로 두고, 지금 모양(옮긴 자리·크기·자른 모양·앞뒤 순서)을 기억
function copyBlock(pogId, fx, b) {
  const ids = new Set((b.items || []).map(String)), pids = new Set((b.props || []).map(String)), F = withBlocks(fx), strip = ({ _b, ...o }) => o;
  const tI = F.items.filter(o => ids.has(String(o.id))).map(strip), tP = F.props.filter(o => pids.has(String(o.id))).map(strip);
  if (!tI.length && !tP.length) return;
  const z = Object.fromEntries(Object.entries(fx.itemZ || {}).filter(([k]) => ids.has(k)));
  state.lastClip = 'block';
  state.clip = { copy: true, pogId, from: fx.id, n: tI.length, snap: structuredClone({ tI, tP, z, cut: b.cut || null }) };
  toast(`묶음(제품 ${tI.length}개)을 복사했어요. 붙일 페이지(같은 페이지·다른 POG도 돼요)를 보고 Ctrl+V — 여러 번 붙일 수 있어요`);
  renderSidePanel();
}
function pasteBlock(pogId, to) {
  const c = state.clip; if (!c || (!c.copy && c.pogId !== pogId)) return;
  if (to.merged?.length) { toast('매대를 붙인 페이지에는 붙여넣을 수 없어요'); return; } // 빈 페이지에도 붙일 수 있음 (사용자)
  let from = null, b = null, ids, pids, tI, tP, zSrc;
  if (c.copy) { ({ tI, tP } = structuredClone(c.snap)); zSrc = c.snap.z || {}; ids = new Set(tI.map(o => String(o.id))); pids = new Set(tP.map(o => String(o.id))); }
  else {
    from = state.fixtures.get(c.from); b = (from?.blocks || []).find(x => x.id === c.bid);
    if (!from || !b) { state.clip = null; toast('잘라낸 묶음을 찾지 못했어요'); renderSidePanel(); return; }
    if (to.id === from.id) { toast('다른 페이지에서 붙여넣어 주세요'); return; }
    ids = new Set((b.items || []).map(String)); pids = new Set((b.props || []).map(String));
    const mvI = (from.items || []).filter(o => ids.has(String(o.id))), mvP = (from.props || []).filter(o => pids.has(String(o.id)));
    if (!mvI.length && !mvP.length) { state.clip = null; return; }
    const F = withBlocks(from), strip = ({ _b, ...o }) => o;
    tI = F.items.filter(o => ids.has(String(o.id))).map(strip); tP = F.props.filter(o => pids.has(String(o.id))).map(strip); // 옮긴 자리·크기 반영
    zSrc = from.itemZ || {};
  }
  // 붙일 자리: 붙일 페이지 매대 틀 안 오른쪽 끝에 맞춰서 (화면 안에 보여야 끌어서 옮길 수 있음 · 사용자). 높이는 틀 안으로
  // 매대 자르기를 한 페이지는 보이는 네모(cut) 안에 붙임 — 밖에 붙으면 잘려서 안 보였음 (사용자: 이 페이지만 붙여넣기가 안 됨)
  const fr = to.cut || to.frame || cvBox(to), mv = [...tI, ...tP];
  const left = Math.min(...mv.map(o => o.x)), bw = Math.max(...mv.map(o => o.x + o.w)) - left, top = Math.min(...mv.map(o => o.y));
  // 기존 매대 오른쪽 바깥에 따로 놓음 (사용자: 매대 안으로 들어가서 따로 움직이기 어려웠음).
  // 자르기한 페이지는 네모를 넓혀서 보이게, 아니면 그림 칸 오른쪽 빈자리에 들어갈 때만 바깥 (안 들어가면 예전처럼 매대 오른쪽 끝 안쪽)
  let outside = false;
  if (fr) {
    const pd = to.cut ? 0 : 16, W = isCounter(to) ? CANVAS_W + 208 : to.infoH ? CANVAS_HW : CANVAS_W, H = to.infoH ? CANVAS_HH : CANVAS_H, bw0 = fr.x1 - fr.x0 + pd, bh0 = fr.y1 - fr.y0 + pd, sc = Math.min(W / bw0, H / bh0);
    outside = (W - bw0 * sc) / 2 / sc >= bw + 14;
  }
  const shift = fr ? (outside ? fr.x1 + 10 : Math.max(fr.x0, fr.x1 - bw)) - left + (c.copy && to.id === c.from ? 12 : 0) : -left;
  const vshift = fr ? Math.min(Math.max(top, fr.y0), Math.max(fr.y0, fr.y1 - 30)) - top : 0;
  const used = new Set([...(to.items || []), ...(to.props || [])].map(o => String(o.id)));
  const uid = id => { let s = String(id), k = 1; while (used.has(s)) s = `${id}~${k++}`; used.add(s); return s; };
  const nI = tI.map(o => ({ ...o, id: uid(o.id), x: o.x + shift, y: o.y + vshift }));
  const nP = tP.map(o => ({ ...o, id: uid(o.id), x: o.x + shift, y: o.y + vshift }));
  const cutKeep = c.copy ? c.snap.cut : b?.cut; // 자른 모양도 같이 (묶음 범위 비율이라 그대로 맞음)
  const nb = { id: blkId(), items: nI.map(o => o.id), props: nP.map(o => o.id), dx: 0, dy: 0, pasted: true, ...(cutKeep ? { cut: cutKeep } : {}) }; // pasted = 다시 가져오기에서도 남김
  const zFrom = { ...zSrc }, zTo = { ...(to.itemZ || {}) };
  tI.forEach((o, i) => { if (zFrom[o.id] != null) { zTo[nI[i].id] = zFrom[o.id]; delete zFrom[o.id]; } });
  const ug = undoGroup();
  if (c.copy) { // 복사: 원래 것은 그대로, 붙일 페이지에만 더함
    jjSave(pogId, to, ug);
    const toFrame = to.frame || cvBox(to) || cvBox({ items: nI, props: nP });
    saveFx(pogId, to.id, 'items', [...(to.items || []), ...nI], ug); saveFx(pogId, to.id, 'props', [...(to.props || []), ...nP], ug);
    saveFx(pogId, to.id, 'frame', toFrame, ug); saveFx(pogId, to.id, 'blocks', [...(to.blocks || []), nb], ug); saveFx(pogId, to.id, 'itemZ', zTo, ug);
    Object.assign(to, { items: [...(to.items || []), ...nI], props: [...(to.props || []), ...nP], blocks: [...(to.blocks || []), nb], itemZ: zTo, frame: toFrame });
    rebuildPage(to.id, nb.id); renderSidePanel();
    toast(`'${displayName(to)}'에 복사해 붙였어요. ✥를 끌어 자리를 맞추세요 (Ctrl+Z로 되돌릴 수 있어요 · 또 붙이려면 Ctrl+V)`);
    return;
  }
  jjSave(pogId, from, ug); jjSave(pogId, to, ug);
  const fI = (from.items || []).filter(o => !ids.has(String(o.id))), fP = (from.props || []).filter(o => !pids.has(String(o.id)));
  const fB = (from.blocks || []).filter(x => x.id !== b.id);
  saveFx(pogId, from.id, 'items', fI, ug); saveFx(pogId, from.id, 'props', fP, ug); saveFx(pogId, from.id, 'blocks', fB, ug); saveFx(pogId, from.id, 'itemZ', zFrom, ug);
  saveFx(pogId, to.id, 'items', [...(to.items || []), ...nI], ug); saveFx(pogId, to.id, 'props', [...(to.props || []), ...nP], ug);
  const toFrame = to.frame || cvBox(to) || cvBox({ items: nI, props: nP }), fromFrame = fB.length ? from.frame || null : null; // 붙일 페이지는 붙이기 전 매대 범위를 틀로
  saveFx(pogId, to.id, 'frame', toFrame, ug); saveFx(pogId, from.id, 'frame', fromFrame, ug);
  saveFx(pogId, to.id, 'blocks', [...(to.blocks || []), nb], ug); saveFx(pogId, to.id, 'itemZ', zTo, ug);
  Object.assign(from, { items: fI, props: fP, blocks: fB, itemZ: zFrom, frame: fromFrame });
  Object.assign(to, { items: [...(to.items || []), ...nI], props: [...(to.props || []), ...nP], blocks: [...(to.blocks || []), nb], itemZ: zTo, frame: toFrame });
  state.clip = null;
  rebuildPage(from.id, null); rebuildPage(to.id, nb.id);
  toast(`'${displayName(to)}'에 붙였어요. ✥를 끌어 자리를 맞추세요 (Ctrl+Z로 되돌릴 수 있어요)`);
}
document.addEventListener('keydown', e => {
  if (state.view !== 'pog-make' || !state.edEditable || !(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase(); if (k !== 'x' && k !== 'v' && k !== 'c') return;
  const a = document.activeElement;
  if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return;
  if ($('#modal-root')?.children.length) return;
  const pog = state.currentPog, fx = state.fixtures.get(state.edActive), block = state.pageEls.get(state.edActive);
  if (!pog || !fx) return;
  if (k === 'c') { const nb = noteSaveBlock && noteSaveBlock.isConnected && selIds(noteSaveBlock).length ? noteSaveBlock : null;
    if (nb) { e.preventDefault(); copyNotes(nb); return; } // 메모 복사
    const b = block?._selBlock && (fx.blocks || []).find(x => x.id === block._selBlock); if (!b) return; e.preventDefault(); copyBlock(pog.id, fx, b); return; } // 묶음 복사
  if (k === 'x') { const b = block?._selBlock && (fx.blocks || []).find(x => x.id === block._selBlock); if (!b) return; e.preventDefault(); state.lastClip = 'block'; cutBlock(pog.id, fx, b); }
  else if (state.lastClip === 'notes' && state.noteClip?.length && block) { e.preventDefault(); pasteNotes(block); } // 메모 붙여넣기 (지금 보고 있는 페이지에)
  else if (state.clip) { e.preventDefault(); pasteBlock(pog.id, fx); }
});

/* ---------- 오른쪽 편집 패널: 지금 보고 있는 페이지의 메모 도구·메모·사진·페이지 버튼 ---------- */
// 오른쪽 패널 ▲▼: 옮긴 페이지를 계속 따라감 (화면이 그 페이지로 같이 움직이고, 패널도 그 페이지 그대로).
// 예전엔 화면은 제자리라 그 자리에 새로 온 페이지가 '지금 페이지'가 돼서, 다시 누르면 다른 페이지가 움직였음 (사용자)
async function moveFollow(pogId, id, dir) {
  // 옆 페이지와 도면 연결(매대명·도면 매대)도 바꿀지 (사용자): 예 → 순서를 바꾸면서 도면 자리는 그대로 (예: 블박1 자리 페이지 ↔ 블박2 자리 페이지)
  const ids = shownIds(), i = ids.indexOf(id), nb = ids[i + dir] && state.fixtures.get(ids[i + dir]), me0 = state.fixtures.get(id);
  let swap = false; const a0 = me0 ? displayName(me0) : '', b0 = nb ? displayName(nb) : '';
  if (nb && me0 && (nb.drawingRef || me0.drawingRef)) {
    swap = await askYesNo(`${dir < 0 ? '앞' : '뒤'} 페이지의 도면 위치와 바꾸시겠습니까?`,
      `'${displayName(me0)}' ↔ '${displayName(nb)}'\n예: 순서를 바꾸면서 매대명·도면 연결도 서로 바꿔요 (도면 자리 순서는 그대로).\n아니오: 순서만 바꿔요.`);
    if (swap === null) return;
  }
  state.edPin = { id, t: Date.now() + 2500 };
  const g = undoGroup();
  if (swap) {
    const a = { ref: me0.drawingRef || null, name: me0.headerName || '' }, b = { ref: nb.drawingRef || null, name: nb.headerName || '' };
    saveFx(pogId, me0.id, 'drawingRef', b.ref, g); saveFx(pogId, me0.id, 'headerName', b.name, g);
    saveFx(pogId, nb.id, 'drawingRef', a.ref, g); saveFx(pogId, nb.id, 'headerName', a.name, g);
    me0.drawingRef = b.ref; me0.headerName = b.name; nb.drawingRef = a.ref; nb.headerName = a.name;
    [[me0, b.name], [nb, a.name]].forEach(([f, n]) => { const inp = state.pageEls.get(f.id)?.querySelector('[data-f="headerName"]'); if (inp) inp.value = n; });
  }
  await movePage(pogId, id, dir, swap ? { g, act: `페이지 ${dir < 0 ? '앞으로' : '뒤로'} + 도면 위치 바꿈`, what: `${a0} ↔ ${b0}` } : { g });
  const go = () => { state.pageEls.get(id)?.scrollIntoView({ block: 'start' }); state.edActive = null; setEdActive(id); };
  setTimeout(go, 250); setTimeout(go, 800);
}
function setEdActive(id) {
  if (state.edActive === id) return;
  state.edActive = id;
  edThumbs.setActive(id);
  renderSidePanel();
}
const NARROW = matchMedia('(max-width: 900px)');
// 사이트 전체 크기 (style.css의 html zoom: PC에서 80% · 사용자). 마우스로 끌 때 화면 px → 사이트 안 px로 바꿀 때 나눔
const ZM = () => parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
/* 아이패드 가로 화면: POG 페이지(A4 세로)를 화면 높이에 딱 맞게 줄임 (사용자: 가로로 보면 페이지가 자꾸 위아래로 스크롤됨)
   body.pfit + --pf (페이지에만 zoom). 페이지 안에서 끄는 기능은 ZM() 대신 ZP()(= 사이트 zoom × 페이지 zoom)로 나눔 */
let PF = 1;
const ZP = () => ZM() * PF;
function setPf() {
  const box = ['#ed-pages', '#tr-pages', '#vw-pages'].map(s => $(s)).find(el => el && el.clientHeight > 0);
  const on = HAS_TOUCH && window.innerWidth > window.innerHeight && window.innerWidth > 700 && !!box;
  const pf = on ? Math.max(0.3, Math.min(1, (box.clientHeight - 36) / 1123)) : 1;
  document.body.classList.toggle('pfit', on && pf < 1);
  if (pf === PF) return;
  PF = on && pf < 1 ? pf : 1; document.documentElement.style.setProperty('--pf', String(PF));
}
window.addEventListener('resize', () => setPf());
{ const ro = new ResizeObserver(() => setPf()); ['#ed-pages', '#tr-pages', '#vw-pages'].forEach(s => { const el = $(s); if (el) ro.observe(el); }); }
const HAS_TOUCH = matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0; // 터치 화면(아이패드·휴대폰)
NARROW.addEventListener?.('change', () => renderSidePanel());
function renderSidePanel() {
  const box = $('#ed-side'), pog = state.currentPog;
  if (!box || !pog?.status) return;
  const a = document.activeElement;
  if (box.contains(a) && /TEXTAREA|INPUT|SELECT/.test(a.tagName)) return; // 입력 중이면 그대로 둠
  const id = state.edActive || '__cover', ed = state.edEditable;
  const sec = (title, ...kids) => h('section', { class: 'se-sec' }, h('h4', {}, title), ...kids);
  const btn = (t, fn, cls = '') => h('button', { class: 'btn small ' + cls, onclick: fn }, t);
  const nodes = [];
  // 대표 담당자 칸은 표지를 볼 때 오른쪽 패널에 (사용자: 위 막대가 복잡해서 옮김).
  // 화면 폭이 좁아(900px 이하) 오른쪽 패널이 안 보이면 위 막대에 그대로 보여줌 (예전에 여기서 담당자 칸이 사라졌음 · 사용자)
  const mgrBox = $('#ed-mgr-box'), holder = $('#ed-mgr-holder'), narrow = NARROW.matches;
  holder.append(mgrBox); holder.classList.toggle('hidden', !narrow);
  if (id === '__cover') {
    nodes.push(h('div', { class: 'se-head' }, h('b', {}, '표지'), h('span', { class: 'mut' }, '매장명은 표지에서 바로 눌러 고쳐도 돼요')));
    // 표지 매장명 (가운데 큰 글씨) · 아래 매장명 (모든 페이지 아래) (사용자)
    const inp = (f, ph) => { const el = h('input', { class: 'se-input', value: pog[f] || '', placeholder: ph }); el.disabled = !ed; el.addEventListener('input', () => { savePog(pog.id, f, el.value); const c = state.coverEl && $(f === 'coverTitle' ? '.cover-title' : '.cover-store', state.coverEl); if (c) c.value = el.value; }); return el; };
    nodes.push(sec('매장명', h('label', { class: 'se-lab' }, '표지 가운데 큰 글씨'), inp('coverTitle', autoCoverTitle(pog) || '매장명'),
      h('label', { class: 'se-lab' }, '표지·모든 페이지 아래'), inp('branchName', pog.storeName || '매장명'),
      h('p', { class: 'se-help' }, '비우면 POG 사이트 매장명이 들어가요.')));
    // 오른쪽 패널 담당자 칸은 매번 새로 만듦 (사용자: 위 막대 칸을 옮겨 쓰다가 칸이 사라져 지정이 안 됐음)
    if (!narrow) {
      const names = [...new Set([...state.managers.map(m => m.name), pog.manager].filter(Boolean))];
      const ms = h('select', { class: 'se-input', disabled: !ed }, h('option', { value: '' }, '선택'), ...names.map(n => h('option', { value: n }, n)));
      ms.value = pog.manager || '';
      ms.addEventListener('change', () => setPogManager(ms.value));
      nodes.push(sec('대표 POG 담당자', h('p', { class: 'se-help' }, '모든 페이지 아래 \'POG 담당자\'에 들어가요. 페이지마다 다르면 그 페이지 아래 칸에서 따로 고를 수 있어요.'), ms,
        names.length ? null : h('p', { class: 'se-help' }, '담당자 목록이 비어 있어요. 관리자가 계정 관리에서 POG 담당자를 넣어야 해요.')));
    }
    if (ed) { // 기획실 담당자 이름 지우기 (사용자) — 모든 페이지 머리줄에서 담당자 이름을 빼고 팀 이름만
      const setNo = v => { savePog(pog.id, 'noMgr', v); pog.noMgr = v; for (const [fid, b2] of state.pageEls) { const f2 = state.fixtures.get(fid); if (f2 && fid !== '__cover') syncPage(b2, state.edComposed?.get(fid) || f2, pog); } renderSidePanel(); toast(v ? '모든 페이지에서 기획실 담당자 이름을 지웠어요' : '기획실 담당자 이름을 다시 보여줘요'); };
      nodes.push(sec('팀 담당자', h('p', { class: 'se-help' }, pog.noMgr ? '이 POG는 모든 페이지 머리줄에 팀 이름만 보여요 (기획실 담당자 이름 지움).' : '모든 페이지 머리줄 오른쪽의 기획실 담당자 이름을 한꺼번에 지울 수 있어요. 팀 이름은 남아요. 다시 보이게 할 수도 있어요.'),
        h('div', { class: 'se-btns' }, pog.noMgr ? btn('👤 담당자 이름 다시 보이기', () => setNo(false)) : btn('🗑 모든 페이지 담당자 이름 지우기', () => { if (confirm('모든 페이지 머리줄에서 기획실 담당자 이름을 지울까요? (팀 이름은 남아요, 나중에 다시 보이게 할 수 있어요)')) setNo(true); }, 'ghost'))));
    }
    const emp = emptyPages();
    if (ed) nodes.push(sec('페이지', h('div', { class: 'se-btns' }, btn('+ 표지 뒤에 빈 페이지 추가', () => addFreePage(pog.id, (sortedFx()[0]?.order ?? 0) - 1)),
      emp.length ? btn(`🧹 제품 없는 매대 페이지 지우기 (${emp.length}장)`, () => deleteEmptyPages(pog.id), 'danger') : null)));
    if (ed) nodes.push(sec('도면', h('p', { class: 'se-help' }, '페이지마다 도면 매대를 한꺼번에 연결하고, 온라인 도면에서 매긴 번호 순서로 페이지를 바꿀 수 있어요.'), h('div', { class: 'se-btns' }, btn('📐 POG랑 도면 연결하기', () => openPogDwLink(pog)))));
  } else {
    const fx = state.fixtures.get(id), block = state.pageEls.get(id);
    if (!fx || !block) { box.replaceChildren(); return; }
    const free = fx.kind === 'free', out = (fx.outsideItems || []).length;
    nodes.push(h('div', { class: 'se-head' }, h('b', {}, displayName(fx)),
      h('span', { class: 'mut' }, free ? '추가 페이지' : `POG 원본: ${origName(fx)} · 제품 ${(fx.items || []).length}개`)));
    if (out) nodes.push(h('div', { class: 'se-warn' }, `매대 밖이라 뺀 제품 ${out}개`,
      ed ? btn('되살리기', () => restoreOutside(pog.id, fx), 'ghost') : null));
    const view = state.edComposed?.get(id) || fx; // 붙인 매대까지 합친 것
    const selIt = block._selItem && (view.items || []).find(it => String(it.id) === block._selItem);
    if (ed && selIt) nodes.push(sec('선택한 제품', h('div', { class: 'se-item' }, selIt.img ? prodImg(selIt.img, '', { fallback: false }) : null,
      h('div', {}, h('b', {}, selIt.name), h('div', { class: 'mut' }, selIt.code))),
      h('div', { class: 'se-btns' }, btn('맨 앞으로', () => moveItemZ(pog.id, view, selIt.id, 1)), btn('맨 뒤로', () => moveItemZ(pog.id, view, selIt.id, -1)),
        btn('선택 해제', () => selectItem(block, null), 'ghost')),
      h('p', { class: 'se-help' }, '겹친 제품 중 어느 것이 앞에 보일지만 바꿔요. 위치는 그대로예요.')));
    if (ed && block._bar) nodes.push(sec('메모 넣기', block._bar));
    if (ed && free) nodes.push(sec('집기 정보', h('p', { class: 'se-help' }, fx.info ? '오른쪽에 매대 타입·고리·선반/파이프·이외집기 칸이 있어요.' : '매대 페이지처럼 오른쪽에 매대 타입·고리·선반/파이프·이외집기 칸을 넣어요.'),
      h('div', { class: 'se-btns' }, fx.info ? btn('집기 정보 빼기', () => { if (confirm('집기 정보 칸을 뺄까요? (입력한 값은 남아 있어서 다시 넣으면 보여요)')) saveFx(pog.id, fx.id, 'info', false); }, 'ghost')
        : btn('🧾 집기 정보 추가하기', () => saveFx(pog.id, fx.id, 'info', true)))));
    if (ed && !free) { // 집기 칸 없애기 (사용자: 카운터·줄줄 매대 등) — 입력한 값은 남아서 다시 보이게 하면 그대로
      const setNo = v => { saveFx(pog.id, fx.id, 'noInfo', v); fx.noInfo = v; rebuildPage(fx.id); renderSidePanel(); };
      nodes.push(sec('집기 칸', h('p', { class: 'se-help' }, fx.noInfo ? '이 페이지는 집기 칸이 없어요 (그림이 넓게, 선반·고리·집기 수량 엑셀에서 빠져요). 제품리스트에는 그대로 들어가요.' : '카운터·줄줄 매대처럼 집기 입력이 필요 없는 페이지는 집기 칸을 없앨 수 있어요. 이 페이지만 바뀌어요.'),
        h('div', { class: 'se-btns' }, fx.noInfo ? btn('🧾 집기 칸 다시 보이기', () => setNo(false)) : btn('🗑 집기 칸 없애기', () => setNo(true), 'ghost'))));
    }
    if (ed && (!free || fx.info) && !fx.noInfo) { // 집기 칸 위치: 세로(오른쪽) / 가로(위) (사용자)
      const setH = v => { if (!!fx.infoH === v) return; saveFx(pog.id, fx.id, 'infoH', v); fx.infoH = v; rebuildPage(fx.id); renderSidePanel(); };
      nodes.push(sec('집기 칸 위치', h('p', { class: 'se-help' }, '매대 타입·고리·선반/파이프·이외집기 칸을 그림 오른쪽(세로) 또는 그림 위(가로)에 놓아요. 이 페이지만 바뀌어요.'),
        h('div', { class: 'se-btns' }, btn('↕ 세로 (오른쪽)', () => setH(false), fx.infoH ? 'ghost' : ''), btn('↔ 가로 (위)', () => setH(true), fx.infoH ? '' : 'ghost'),
          btn('모든 페이지 같게', () => { const list = [...state.fixtures.values()].filter(f => (f.kind !== 'free' || f.info) && !!f.infoH !== !!fx.infoH); if (!list.length) { toast('이미 모든 페이지가 같아요'); return; } if (!confirm(`다른 페이지 ${list.length}장도 ${fx.infoH ? '가로(위)' : '세로(오른쪽)'}로 바꿀까요?`)) return; const ug = undoGroup(); list.forEach(f => { saveFx(pog.id, f.id, 'infoH', !!fx.infoH, ug); f.infoH = !!fx.infoH; }); list.forEach(f => rebuildPage(f.id)); toast(`${list.length}장을 바꿨어요 (Ctrl+Z로 되돌릴 수 있어요)`); }, 'ghost'))));
    }
    if (ed && free && ((fx.items || []).length || (fx.props || []).length)) { nodes.push(splitSection(pog, fx, block)); nodes.push(cropSection(pog, fx, block)); } // 붙여넣은 매대: 옮기기·크기
    if (state.level === 'admin') nodes.push(sec('페이지 데이터 (관리자)', h('p', { class: 'se-help' }, '이 페이지에 저장된 그대로(제품 위치·묶음·자른 네모 등)를 파일로 받아요. 제품리스트에서 왜 빠졌는지 확인할 때 개발 쪽에 보내 주세요. 아무것도 바꾸지 않아요.'),
      h('div', { class: 'se-btns' }, btn('🔍 이 페이지 데이터 저장', () => savePageData(pog, fx), 'ghost')))); // 진단용 (사용자: 언제든 뺄 수 있음 — 이 줄 + savePageData)
    if (ed && !free) {
      const list = [...state.edComposed.values()], i = list.findIndex(f => f.id === id), next = list.slice(i + 1).find(f => f.kind !== 'free');
      const kids = (fx.merged || []).map(k => state.fixtures.get(k)).filter(Boolean);
      // '다음 매대 붙이기'는 없앰 (사용자). 예전에 붙인 매대만 떼어낼 수 있게 남김
      if (kids.length) nodes.push(sec('붙인 매대', ...kids.map(k => h('div', { class: 'se-kid' }, h('span', {}, '붙인 매대: ', h('b', {}, displayName(k))), btn('↶ 떼어내기', () => unmerge(pog.id, fx, k.id), 'ghost')))));
      nodes.push(splitSection(pog, fx, block));
      if ((fx.items || []).length || (fx.props || []).length || (fx.panels || []).length) nodes.push(cropSection(pog, fx, block));
    }
    if (ed && !fx.merged?.length && state.clip && (state.clip.copy || (state.clip.pogId === pog.id && state.clip.from !== fx.id)))
      nodes.push(sec('붙여넣기', h('p', { class: 'se-help' }, free ? `${state.clip.copy ? '복사한' : '잘라낸'} 묶음(제품 ${state.clip.n}개)을 이 빈 페이지에 매대로 붙여요.` : `${state.clip.copy ? '복사한' : '잘라낸'} 묶음(제품 ${state.clip.n}개)을 이 페이지 오른쪽에 붙여요.`), h('div', { class: 'se-btns' }, btn('📋 여기에 붙여넣기 (Ctrl+V)', () => pasteBlock(pog.id, fx)), btn(state.clip.copy ? '복사 취소' : '잘라내기 취소', () => { state.clip = null; renderSidePanel(); }, 'ghost'))));
    if (!free) { // 팀별 담당자 (머리줄 오른쪽): 자동 = 매대명·품목군과 비슷한 담당파트
      const team = fx._cat ?? fx.teamName, pm = pageMgrs(fx, team), people = [...new Set(pm.rs.map(r => r[2]).filter(Boolean))];
      const sel = h('select', { class: 'se-input', disabled: !ed },
        h('option', { value: '' }, `자동${pm.part && !fx.mdMgr ? ` (${mgrFmt(pm.part)})` : ''}`), ...people.map(m => h('option', { value: m }, mgrFmt(m))), h('option', { value: '__none' }, '팀장만'));
      sel.value = fx.mdMgr || '';
      const sel2 = h('select', { class: 'se-input', disabled: !ed },
        h('option', { value: '' }, `자동${pm.part2 && !fx.mdMgr2 ? ` (${mgrFmt(pm.part2)})` : ' (없음)'}`), ...people.map(m => h('option', { value: m }, mgrFmt(m))), h('option', { value: '__none' }, '없음'));
      sel2.value = fx.mdMgr2 || '';
      const put = (f, el) => { saveFx(pog.id, fx.id, f, el.value, `${fx.id}|${f}`); fx[f] = el.value; const b2 = state.pageEls.get(fx.id); if (b2) syncPage(b2, fx, pog); renderSidePanel(); };
      sel.onchange = () => put('mdMgr', sel); sel2.onchange = () => put('mdMgr2', sel2);
      const hideP = ed ? h('div', { class: 'se-btns' }, pog.noMgr ? null : fx.noMgr
        ? btn('👤 이 페이지 담당자 이름 다시 보이기', () => { saveFx(pog.id, fx.id, 'noMgr', false); fx.noMgr = false; const b2 = state.pageEls.get(fx.id); if (b2) syncPage(b2, fx, pog); renderSidePanel(); })
        : btn('🗑 이 페이지 담당자 이름 지우기', () => { saveFx(pog.id, fx.id, 'noMgr', true); fx.noMgr = true; const b2 = state.pageEls.get(fx.id); if (b2) syncPage(b2, fx, pog); renderSidePanel(); }, 'ghost')) : null;
      if (mgrHidden(fx, pog)) nodes.push(sec('팀 담당자 (머리줄 오른쪽 · 팀장 포함 최대 3명)', h('p', { class: 'se-help' }, pog.noMgr ? '이 POG는 기획실 담당자 이름을 지웠어요 (팀 이름만). 표지 오른쪽 패널에서 다시 보이게 할 수 있어요.' : '이 페이지는 기획실 담당자 이름을 지웠어요 (팀 이름만).'), hideP));
      else nodes.push(sec('팀 담당자 (머리줄 오른쪽 · 팀장 포함 최대 3명)', hideP, pm.rs.length ? h('div', {}, h('label', { class: 'se-lab' }, '담당자 1'), sel, h('label', { class: 'se-lab' }, '담당자 2'), sel2, h('p', { class: 'se-help' }, '팀장은 자동으로 들어가요.')) : h('p', { class: 'se-help' }, `'${catName(team) || '팀 없음'}' 팀 담당자가 목록에 없어요.`),
        canEdit('pog-make') ? h('div', { class: 'se-btns' }, btn('👥 팀별 담당자 목록 고치기', openTeamMgrs, 'ghost')) : null));
    }
    if (ed) nodes.push(sec('페이지', h('div', { class: 'se-btns' },
      btn('▲ 앞으로', () => moveFollow(pog.id, fx.id, -1), 'ghost'),
      btn('▼ 뒤로', () => moveFollow(pog.id, fx.id, 1), 'ghost'),
      btn('+ 이 뒤에 빈 페이지 추가', () => addFreePage(pog.id, fx.order), 'ghost'),
      btn('이 페이지 삭제', () => deletePage(pog.id, fx), 'ghost danger'))));
  }
  if (!ed) nodes.push(h('p', { class: 'se-help' }, pog.status === 'final' ? '최종 POG라 잠겨 있어요.' : '보기 전용이에요.'));
  box.replaceChildren(...nodes);
  mergeSecs(box);
  foldSecs(box, id);
}
// 칸 합치기·이름 바꾸기 (사용자): 집기 = 집기 칸 + 집기 칸 위치, 매대 = 매대 나누기 + 매대 자르기, 팀 담당자 → 기획실 담당자(맨 아래)
function mergeSecs(box) {
  const secs = [...box.querySelectorAll(':scope > .se-sec')], titleOf = sc => sc.querySelector(':scope > h4')?.textContent.trim() || '';
  const find = re => secs.find(sc => re.test(titleOf(sc)));
  const join = (name, parts) => {
    const have = parts.map(([re, sub]) => [find(re), sub]).filter(([sc]) => sc); if (!have.length) return;
    const first = have[0][0]; first.querySelector(':scope > h4').textContent = name;
    have.forEach(([sc, sub], i) => {
      const kids = [...sc.children].filter(k => k.tagName !== 'H4');
      if (have.length > 1) first.append(h('div', { class: 'se-sub' }, sub)); // 작은 제목
      if (i) { first.append(...kids); sc.remove(); } else first.append(...kids); // 첫 칸은 작은 제목 뒤로 다시 붙임
    });
  };
  join('집기', [[/^집기 칸$/, '집기 칸'], [/^집기 칸 위치$/, '집기 칸 위치']]);
  join('매대', [[/^매대 나누기$/, '매대 나누기'], [/^매대 자르기$/, '매대 자르기']]);
  const tm = find(/^팀 담당자/); if (tm) { tm.querySelector(':scope > h4').textContent = '기획실 담당자'; box.append(tm); } // 맨 아래
}
/* 오른쪽 패널 접기 (사용자: 글이 너무 많음) — 제목(굵은 글씨)을 누르면 아래 내용이 펼쳐짐. 펼친 것은 이 컴퓨터에 기억.
   지금 쓰는 중인 것은 저절로 펼침: 붙여넣기·선택한 제품, 묶음을 골랐을 때 '매대 나누기', 자르는 중 '매대 자르기', 메모를 골랐을 때 '메모 넣기' */
const seOpen = (() => { try { return new Set(JSON.parse(localStorage.getItem('seOpen') || '[]')); } catch { return new Set(); } })();
function foldSecs(box, id) {
  const blk = state.pageEls.get(id), auto = new Set(['붙여넣기', '선택한 제품', '매장명', '대표 POG 담당자']);
  if (blk?._selBlock || state.crop?.id === id) auto.add('매대'); // 묶음을 골랐거나 자르는 중
  if (blk?._sel || selIds(blk || {}).length) auto.add('메모 넣기');
  box.querySelectorAll(':scope > .se-sec').forEach(sc => {
    const hd = sc.querySelector(':scope > h4'); if (!hd) return;
    const key = hd.textContent.replace(/\s*\(.*\)\s*$/, '').trim();
    sc.classList.add('foldable'); sc.classList.toggle('fold', !seOpen.has(key) && !auto.has(key));
    hd.onclick = () => { const open = sc.classList.toggle('fold') === false; open ? seOpen.add(key) : seOpen.delete(key); try { localStorage.setItem('seOpen', JSON.stringify([...seOpen])); } catch { } };
  });
}
// 매대 밖이라 뺀 제품을 이 페이지에 다시 넣기
async function restoreOutside(pogId, fx) {
  const out = fx.outsideItems || [];
  if (!out.length || !confirm(`매대 밖이라 뺀 제품 ${out.length}개를 이 페이지에 되살릴까요?`)) return;
  const items = [...(fx.items || []), ...out];
  track(pogId, fx.id, ['items', 'outsideItems', 'itemCount']);
  await updateDoc(doc(db, 'pogs', pogId, 'fixtures', fx.id), { items, outsideItems: [], itemCount: items.length, updatedAt: serverTimestamp(), updatedBy: me() });
  toast(`${out.length}개를 되살렸어요`);
}

// 페이지 아래 'POG 담당자' 옆에서 이 페이지 담당자를 바로 고름 (비우면 위쪽 담당자)
function mgrSelect(fx, pog) {
  const sel = h('select', { class: 'pf-mgr-sel no-print', title: '이 페이지 POG 담당자' });
  sel.addEventListener('change', async () => {
    let v = sel.value;
    fx.manager = v; saveFx(pog.id, fx.id, 'manager', v);
    const blk = sel.closest('.page-block'), sp = blk && $('.pf-mgr', blk); if (sp) sp.textContent = v || state.currentPog?.manager || '';
    fillMgrSelect(sel, fx, state.currentPog || pog);
  });
  fillMgrSelect(sel, fx, pog);
  return sel;
}
function fillMgrSelect(sel, fx, pog) {
  if (sel === document.activeElement) return;
  const names = [...new Set([...state.managers.map(m => m.name), fx.manager].filter(Boolean))];
  const sig = [pog.manager || '', ...names].join('\u0001'); // 같으면 다시 만들지 않음 (입력 버벅임 줄이기)
  if (sel.dataset.sig === sig) { sel.value = fx.manager || ''; return; }
  sel.dataset.sig = sig;
  sel.replaceChildren(h('option', { value: '' }, pog.manager ? `${pog.manager} (전체)` : '(전체 담당자)'), ...names.map(n => h('option', { value: n }, n))); // 담당자 추가는 관리자만 (계정 관리 화면 · 사용자)
  sel.value = fx.manager || '';
}
function refreshManagerSelect() {
  const sel = $('#ed-manager'); if (!sel) return;
  const cur = state.currentPog?.manager || '';
  const names = state.managers.map(m => m.name);
  if (cur && !names.includes(cur)) names.push(cur);
  sel.innerHTML = '';
  sel.append(h('option', { value: '' }, '선택'), ...names.map(n => h('option', { value: n }, n)));
  sel.value = cur;
  state.pageEls?.forEach((blk, id) => { const ms = $('.pf-mgr-sel', blk), fx = state.fixtures.get(id); if (ms && fx && state.currentPog) fillMgrSelect(ms, fx, state.currentPog); });
  if (state.view === 'pog-make' && (state.edActive || '__cover') === '__cover') renderSidePanel(); // 담당자 목록이 늦게 오면 오른쪽 칸도 다시
}
async function setPogManager(v) {
  const p = state.currentPog; if (!p) return;
  track(p.id, '__pog', ['manager']);
  p.manager = v; const top = $('#ed-manager'); if (top) top.value = v;
  try { await updateDoc(doc(db, 'pogs', p.id), { manager: v, updatedAt: serverTimestamp() }); toast(v ? `대표 POG 담당자: ${v}` : '대표 POG 담당자를 비웠어요'); }
  catch (e) { alert('담당자를 저장하지 못했어요: ' + (e.code || e.message)); }
}
$('#ed-manager').addEventListener('change', e => setPogManager(e.target.value));
$('#ed-final').onclick = async () => {
  const p = state.currentPog; if (!p) return;
  if (p.status === 'final') {
    if (!confirm('잠금을 풀고 다시 수정할 수 있게 할까요? 온라인 POG 목록에서는 빠져요.')) return;
    await updateDoc(doc(db, 'pogs', p.id), { status: 'draft', updatedAt: serverTimestamp() }); addLog(['pogs', p.id], { fx: '__cover', area: 'make', act: '잠금 해제 (다시 편집)' });
    return;
  }
  const miss = [];
  if (!p.manager) miss.push('담당자');
  const noName = [...state.fixtures.values()].filter(f => f.kind !== 'free' && !f.mergedInto && !f.headerName).length;
  if (noName) miss.push(`매대명 미입력 ${noName}개 (POG 원본 이름으로 표시돼요)`);
  const msg = (miss.length ? '확인 필요: ' + miss.join(', ') + '\n\n' : '') + '최종 POG로 내보낼까요? 내보내면 수정이 잠기고 온라인 POG·제품 찾기에서 쓸 수 있어요.';
  if (!confirm(msg)) return;
  await updateDoc(doc(db, 'pogs', p.id), { status: 'final', finalizedAt: serverTimestamp(), finalizedBy: state.user.email, updatedAt: serverTimestamp() });
  addLog(['pogs', p.id], { fx: '__cover', area: 'make', act: '최종 POG 내보내기' });
  toast('최종 POG로 내보냈어요');
  autoBarcodes({ fixtures: [...state.fixtures.values()] }); // 최종 POG 제품의 POG 사이트 바코드 → 바코드 등록 (새것만)
};
$('#ed-delete').onclick = async () => {
  const p = state.currentPog; if (!p) return;
  if (!confirm(`'${pogTitle(p)}' POG를 삭제할까요? 되돌릴 수 없어요.`)) return;
  try { await deletePogAll(p.id); } catch (e) { alert('삭제하지 못했어요: ' + (e.code || e.message)); return; }
  closePog(); renderPogList(); toast('삭제했어요');
};
// 문서 여러 개 지우기 (400개씩)
async function deleteDocs(refs) {
  for (let i = 0; i < refs.length; i += 400) { const b = writeBatch(db); refs.slice(i, i + 400).forEach(r => b.delete(r)); await b.commit(); }
}
// POG 통째로: 페이지(사진·메모 사진 파일 포함)·POG 문서
async function deletePogAll(pogId) {
  const fxs = await getDocs(collection(db, 'pogs', pogId, 'fixtures'));
  for (const d of fxs.docs) for (const ph of [...(d.data().photos || []), ...(d.data().notes || []).filter(n => n.path && !n.shared)]) { if (ph.path) try { await deleteObject(sRef(st, ph.path)); } catch { } } // 다른 POG와 같이 쓰는 사진(shared)은 남김 (사용자: 메모 가져오기 한 사진이 사라졌음)
  await deleteDocs(fxs.docs.map(d => d.ref));
  try { const f = await getDocs(collection(db, 'pogs', pogId, 'feedback')); await deleteDocs(f.docs.map(d => d.ref)); } catch { } // 피드백 (관리자만 지울 수 있음)
  await dropLogs(['pogs', pogId]);
  await deleteDoc(doc(db, 'pogs', pogId));
}
// 도면 통째로: 모든 버전(SVG 파일 포함)·도면 문서
async function deleteDrawingAll(storeId) {
  const vs = await getDocs(collection(db, 'drawings', storeId, 'versions'));
  for (const d of vs.docs) for (const pth of [d.data().path, d.data().basePath]) { if (pth) try { await deleteObject(sRef(st, pth)); } catch { } }
  await deleteDocs(vs.docs.map(d => d.ref));
  await dropLogs(['drawings', storeId]);
  try { const s = await getDocs(collection(db, 'drawings', storeId, 'seq')); await deleteDocs(s.docs.map(d => d.ref)); } catch { }
  await deleteDoc(doc(db, 'drawings', storeId));
}
// 수정 기록도 지움 (규칙상 POG팀·VMD팀 등은 못 지움 → 그냥 남김)
async function dropLogs(path) { try { const s = await getDocs(collection(db, ...path, 'logs')); await deleteDocs(s.docs.map(d => d.ref)); } catch { } }
$('#ed-pdf').onclick = () => printPages($('#ed-pages'), state.currentPog); // 인쇄 창 PDF (글자 검색 됨 · 사용자)

/* ---------- PDF (인쇄) ---------- */
/* 저장 진행 표시 (사용자: PDF·PPT 저장할 때 사진 몇 장·몇 쪽까지 됐는지) — 화면 아래 가운데 상자, 끝나면 몇 초 뒤 사라짐. 인쇄엔 안 나옴 */
function saveProg() {
  let el = $('#save-prog'); if (!el) { el = h('div', { id: 'save-prog' }); document.body.append(el); }
  clearTimeout(el._t); el.className = ''; el.hidden = false;
  return {
    set: (t, n, m, pct = false) => { el.replaceChildren(h('span', {}, t), m ? h('span', { class: 'sp-bar' }, h('i', { style: `width:${Math.min(100, Math.round(n / m * 100))}%` })) : '', m ? h('b', {}, pct ? ` ${n}%` : ` ${n} / ${m}`) : ''); },
    done: (t, ok = true) => { el.className = ok ? 'ok' : 'bad'; el.replaceChildren(h('span', {}, t)); el._t = setTimeout(() => { el.hidden = true; }, ok ? 5000 : 8000); },
    close: () => { el.hidden = true; },
  };
}
// 사진이 다 불러와질 때까지(최대 3분) 기다리며 진행 표시 — 남은 수를 돌려줌
async function waitImgsProg(container, pr, label) {
  retryBroken(container, true); // 깨진 사진도 한 번 더
  const imgs = $$('img', container);
  imgs.forEach(i => { i.loading = 'eager'; if (i.complete && !i.naturalWidth && i.dataset.src0 && !i.dataset.failed) imgRetry(i); });
  const wait = imgs.filter(i => !(i.complete && i.naturalWidth) && !i.dataset.failed && i.isConnected);
  if (!wait.length) return 0;
  const all = imgs.length; let got = all - wait.length;
  pr.set(`${label} · 사진 불러오는 중`, got, all);
  await Promise.race([
    Promise.all(wait.map(i => new Promise(r => {
      const fin = () => { pr.set(`${label} · 사진 불러오는 중`, ++got, all); r(); };
      i.addEventListener('load', fin, { once: true }); i.addEventListener('gaveup', fin, { once: true });
    }))),
    new Promise(r => setTimeout(r, 180000)), // 취합본처럼 페이지가 많으면 사진이 수천 장 → 최대 3분
  ]);
  return wait.filter(i => i.isConnected && !(i.complete && i.naturalWidth) && !i.dataset.failed).length;
}
// PDF 용량 줄이기 (사용자: 취합본 PDF가 너무 커서 열기 힘듦) — 크롬은 PDF에 사진을 화면 크기가 아니라 원래 파일 그대로 넣음
// (제품 사진 평균 약 470KB·최대 1500px인데 페이지에서는 40px 남짓) → 인쇄하는 동안만 사진을 보이는 크기의 3배 픽셀로 줄인 그림으로 바꿈, 끝나면 되돌림
const SHRINK_X = 3;
async function shrinkImgs(root, pr) {
  const imgs = $$('img', root).filter(i => i.complete && i.naturalWidth && !/^data:/.test(i.src) && i.offsetWidth && i.offsetHeight);
  const cache = new Map(), back = []; let k = 0, saved = 0;
  const conv = (src, w, h) => { const key = src + '|' + w + 'x' + h; if (!cache.has(key)) cache.set(key, new Promise(res => {
    const im = new Image(); im.crossOrigin = 'anonymous'; im.referrerPolicy = 'no-referrer';
    const t = setTimeout(() => res(null), 15000);
    im.onload = () => { clearTimeout(t); try {
      if (im.naturalWidth <= w * 1.2 && im.naturalHeight <= h * 1.2) return res(null); // 이미 작음
      const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, w, h);
      // 투명한 곳이 있으면 PNG(바탕이 비쳐 보이게), 없으면 JPEG
      const px = g.getImageData(0, 0, w, h).data; let alpha = false; for (let a = 3; a < px.length; a += 16) if (px[a] < 250) { alpha = true; break; }
      res(alpha ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.88)); } catch { res(null); } };
    im.onerror = () => { clearTimeout(t); res(null); };
    im.src = src; })); return cache.get(key); };
  const one = async i => { const w = Math.min(i.naturalWidth, Math.max(8, Math.round(i.offsetWidth * SHRINK_X))), h = Math.min(i.naturalHeight, Math.max(8, Math.round(i.offsetHeight * SHRINK_X)));
    const d = await conv(i.currentSrc || i.src, w, h); pr.set('PDF 저장 · 사진 크기 줄이는 중 (파일 용량)', ++k, imgs.length);
    if (!d) return; back.push([i, i.src]); i.src = d; try { await i.decode(); } catch {} saved++; };
  const q = imgs.slice(); await Promise.all(Array.from({ length: 6 }, async () => { while (q.length) await one(q.shift()); }));
  return { saved, restore: () => back.forEach(([i, src]) => { i.src = src; }) };
}
async function printPages(container, pog) {
  const old = document.title;
  document.title = fileName(pog || {}, 'POG'); // PDF 저장 이름
  const done = () => { document.title = old; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  // 아직 안 불러온 사진·실패한 사진: 다시 불러오고, 끝날 때까지(최대 3분) 기다렸다가 인쇄
  const pr = saveProg();
  const still = await waitImgsProg(container, pr, 'PDF 저장');
  if (still && !confirm(`사진 ${still}장을 아직 불러오는 중이에요.\n지금 인쇄하면 그 사진은 빈칸으로 나와요. 그래도 인쇄할까요?\n(취소하고 잠시 뒤 다시 'PDF 저장'을 누르면 이어서 불러와요)`)) { pr.done('PDF 저장을 취소했어요', false); done(); return; }
  const shr = await shrinkImgs(container, pr);
  pr.set(`PDF 저장 · 인쇄 창을 여는 중 (${$$('.page', container).length}쪽) — 이제부터는 크롬 인쇄 창이 PDF를 만들어요`);
  const bad = $$('.cv-noimg', container).length;
  if (bad) toast(`사진 ${bad}장은 불러오지 못해서 제품명으로 나와요`);
  // A4에 꽉 차게 (사용자: 취합본 PDF가 종이의 2/3 크기로 나옴) — 화면 어딘가에 A4보다 넓은 것이 있으면 브라우저가 모든 페이지를 줄여 인쇄함.
  // 무엇이 넓은지 몰라도 되게, 인쇄하는 동안만 POG 페이지(.page, A4 크기·밖은 잘림)만 따로 한 칸(#print-root)에 옮겨 두고 나머지 화면은 인쇄에서 뺌. 끝나면 제자리로
  const moved = $$('.page', container).map(pg => [pg, pg.parentNode, pg.nextSibling]);
  const root = h('div', { id: 'print-root' });
  moved.forEach(([pg]) => root.append(pg));
  // 타공 구멍 (사용자: PDF에서만 구멍이 크고 듬성듬성하게 나옴, 화면은 괜찮음) → 인쇄하는 동안만 radial-gradient 무늬를 같은 크기의 SVG 그림 한 칸으로 바꿔 반복, 끝나면 되돌림
  const perfOld = $$('.perf', root).map(e => { const bs = (e.style.backgroundSize || '').match(/([\d.]+)px\s+([\d.]+)px/), rr = (e.style.backgroundImage || '').match(/(?:#9e9e9e|rgb\(158,\s*158,\s*158\))\s+([\d.]+)px/); if (!bs || !rr) return null;
    const px = +bs[1], py = +bs[2], r = +rr[1] + 0.25, old = e.style.backgroundImage;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${py}" viewBox="0 0 ${px} ${py}"><circle cx="${px / 2}" cy="${py / 2}" r="${r}" fill="#9e9e9e"/></svg>`;
    e.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`; return [e, old]; }).filter(Boolean);
  document.body.append(root); document.body.classList.add('printing');
  let back = false;
  const putBack = () => { if (back) return; back = true; window.removeEventListener('afterprint', putBack);
moved.forEach(([pg, par, nx]) => par.insertBefore(pg, nx && nx.parentNode === par ? nx : null)); shr.restore(); perfOld.forEach(([e, old]) => { e.style.backgroundImage = old; }); root.remove(); document.body.classList.remove('printing'); };
  window.addEventListener('afterprint', putBack);
  try { window.print(); } finally { setTimeout(putBack, 500); pr.done(`✅ PDF 인쇄 창이 닫혔어요 · ${moved.length}쪽 (저장했으면 내려받기 폴더에 있어요)`); }
}

/* ---------- PPT 저장 (시험 · 사용자: 방법 A) ----------
   페이지마다 화면 그대로 그림 한 장 → 슬라이드 한 장 (A4 세로). PPT에서 글상자·도형을 얹을 수 있지만 그림 속 글자는 못 고침.
   빼려면: index.html의 ed-ppt·fb-ppt·vw-ppt 버튼과 이 묶음(savePpt…)만 지우면 됨
   누가: POG팀·관리자만 (사용자). 작성 중 POG로 만든 PPT는 슬라이드마다 '작성 중' 표시 */
const canPpt = () => ['pog', 'admin'].includes(state.level);
// 도구 파일은 이 사이트 lib/ 폴더에 같이 둠 (바깥 CDN에서 못 불러오는 일이 있어서 · 사용자). pptxgenjs 3.12.0 · html2canvas 1.4.1 (MIT)
const PPT_URL = 'lib/pptxgen.bundle.js';
const H2C_URL = 'lib/html2canvas.min.js';
const JSPDF_URL = 'lib/jspdf.umd.min.js'; // jsPDF 2.5.1 (MIT) — PDF 저장을 인쇄 창 없이 파일로 (사용자)
const loadScript = (url, name) => new Promise((ok, no) => {
  if (window[name]) return ok(window[name]);
  const sc = h('script', { src: url }); sc.onload = () => ok(window[name]); sc.onerror = () => no(new Error('PPT 도구를 불러오지 못했어요. 인터넷 연결을 확인해주세요.'));
  document.head.append(sc);
});
// 사진을 이 사이트 안의 그림(dataURL)으로 바꿔 둠 (다른 사이트 사진은 그대로는 그림으로 못 뜸). 바꾸지 못한 사진 수를 돌려줌
async function inlineImgs(container) {
  const imgs = $$('img', container).filter(i => i.complete && i.naturalWidth && !/^data:/.test(i.src));
  const cache = new Map(); let bad = 0;
  const conv = src => cache.get(src) || cache.set(src, new Promise(res => {
    const im = new Image(); im.crossOrigin = 'anonymous'; im.referrerPolicy = 'no-referrer';
    im.onload = () => { try { const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
      // 거의 다 검은 그림 = 사진 등록 오류로 깨진 사진 (사용자) → 못 받은 사진처럼 제품명 + 코드로
      const px = g.getImageData(0, 0, c.width, c.height).data; let n = 0, dark = 0; const step = Math.max(4, Math.floor(px.length / 4 / 4000)) * 4;
      for (let k = 0; k < px.length; k += step) { n++; if (px[k + 3] > 200 && px[k] < 25 && px[k + 1] < 25 && px[k + 2] < 25) dark++; }
      res(n && dark / n > 0.9 ? null : c.toDataURL('image/png')); } catch { res(null); } };
    im.onerror = () => res(null); setTimeout(() => res(null), 15000);
    im.src = src;
  })).get(src);
  const back = [];
  await Promise.all(imgs.map(async i => { const d = await conv(i.currentSrc || i.src); if (d) { back.push([i, i.src]); i.src = d; } else bad++; }));
  return { bad, restore: () => back.forEach(([i, src]) => { i.src = src; }) };
}
// PDF 저장 (사용자: 인쇄 창의 'PDF로 저장'은 배율이 기본값이어도 종이의 2/3 크기로 나옴 → 인쇄 창을 안 거침)
// PPT 저장과 같은 방법으로 페이지마다 그림 한 장을 찍어 A4 세로 한 쪽에 꽉 차게 → PDF 파일을 바로 내려받음. 그림 속 글자는 고르거나 찾을 수 없음
const savePdf = (container, pog) => savePpt(container, pog, true);
async function savePpt(container, pog, asPdf = false) {
  if (!pog) return;
  const pages = $$('.page-block .page', container);
  if (!pages.length) { toast('저장할 페이지가 없어요'); return; }
  let restore = null, z0 = null, prog = null;
  try {
    const KIND = asPdf ? 'PDF' : 'PPT';
    const pr = saveProg(); prog = pr;
    pr.set(`${KIND} 저장 · 준비 중`);
    const [H2C, PPT] = await Promise.all([loadScript(H2C_URL, 'html2canvas'), asPdf ? loadScript(JSPDF_URL, 'jspdf').then(m => m.jsPDF) : loadScript(PPT_URL, 'PptxGenJS')]);
    // 사진 다 불러오기 (PDF 저장과 같게)
    await waitImgsProg(container, pr, `${KIND} 저장`);
    pr.set(`${KIND} 저장 · 사진 준비 중`);
    const inl = await inlineImgs(container); restore = inl.restore;
    // PC 화면 축소(zoom .8)를 잠깐 끄고 찍음 (그림이 어긋나지 않게)
    z0 = document.documentElement.style.zoom; document.documentElement.style.zoom = '1';
    const ppt = asPdf ? null : new PPT(); if (ppt) { ppt.defineLayout({ name: 'A4P', width: 8.27, height: 11.69 }); ppt.layout = 'A4P'; ppt.title = pogTitle(pog); }
    const pdf = asPdf ? new PPT({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true }) : null;
    if (pdf) pdf.setProperties({ title: fileName(pog, 'POG') });
    for (let k = 0; k < pages.length; k++) {
      pr.set(`${KIND} 저장 · 페이지 만드는 중`, k + 1, pages.length);
      const orig = $$('input, textarea, select', pages[k]).filter(o => !o.closest('.no-print') || o.closest('.page')); // 찍을 때 빠지는 칸은 빼고 (복제본과 순서를 맞춤)
      const cv = await H2C(pages[k], { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false,
        // 입력칸은 그림으로 찍으면 글자가 잘려서, 찍을 때만 같은 모양의 글자 칸으로 바꿈
        onclone: (d, el) => { el.querySelectorAll('.page .no-print').forEach(x => { x.style.visibility = 'hidden'; });
          // 타공 구멍(radial-gradient 무늬)은 PPT 도구가 못 그려서 사라졌음 (사용자) → 같은 모양의 작은 그림 한 칸으로 바꿔 반복
          el.querySelectorAll('.perf').forEach(e => { const bs = (e.style.backgroundSize || '').match(/([\d.]+)px\s+([\d.]+)px/), rr = (e.style.backgroundImage || '').match(/(?:#9e9e9e|rgb\(158,\s*158,\s*158\))\s+([\d.]+)px/); if (!bs || !rr) return;
            const px = +bs[1], py = +bs[2], r = +rr[1], S = 4, c = d.createElement('canvas'); c.width = Math.max(1, Math.round(px * S)); c.height = Math.max(1, Math.round(py * S));
            const g = c.getContext('2d'); g.fillStyle = '#9e9e9e'; g.beginPath(); g.arc(c.width / 2, c.height / 2, (r + 0.25) * S, 0, Math.PI * 2); g.fill();
            e.style.backgroundImage = `url(${c.toDataURL('image/png')})`; });
          // 사진을 못 받은 제품(사진 서버가 막음·사진 없음)은 검은 칸 대신 화면처럼 제품명 + 코드 글상자로 (사용자)
          el.querySelectorAll('img').forEach(c => { if (c.dataset.src0 && !/^data:/.test(c.getAttribute('src') || '')) { const sp = d.importNode(noImgBox(c.dataset.name || '', c.dataset.code || ''), true); sp.className = c.className ? 'cv-noimg ' + c.className : 'cv-noimg'; c.replaceWith(sp); } }); [...el.querySelectorAll('input, textarea, select')].forEach((c, i) => {
          const o = orig[i]; if (!o) return; const cs = getComputedStyle(o);
          const val = o.tagName === 'SELECT' ? (o.selectedOptions[0]?.value ? o.selectedOptions[0].text : '') : (o.type === 'checkbox' ? (o.checked ? '☑' : '☐') : o.value);
          const dv = d.createElement('div'); dv.textContent = val || (o.matches('.ph-name, .cover-title, .cover-store') ? o.placeholder : ''); // 비어 있으면 자동 이름 (PDF 인쇄와 같게)
          for (const k2 of ['font', 'color', 'textAlign', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'backgroundColor', 'borderTop', 'borderRight', 'borderBottom', 'borderLeft', 'borderRadius', 'letterSpacing', 'boxSizing', 'margin']) dv.style[k2] = cs[k2];
          Object.assign(dv.style, { width: o.offsetWidth + 'px', height: o.offsetHeight + 'px', overflow: 'hidden', whiteSpace: o.tagName === 'TEXTAREA' ? 'pre-wrap' : 'nowrap', display: o.tagName === 'TEXTAREA' ? 'block' : 'flex', alignItems: 'center', justifyContent: cs.textAlign === 'center' ? 'center' : cs.textAlign === 'right' ? 'flex-end' : 'flex-start', lineHeight: o.tagName === 'TEXTAREA' ? cs.lineHeight : 'normal' });
          if (cs.display === 'none') dv.style.display = 'none';
          if (cs.position === 'absolute') Object.assign(dv.style, { position: 'absolute', left: cs.left, top: cs.top, right: cs.right, bottom: cs.bottom });
          c.replaceWith(dv);
        }); },
        // 페이지 안 편집용 버튼(+ 고리 추가 등)은 빼지 않고 안 보이게만 → 자리가 그대로라 메모 위치가 화면과 같음 (사용자: 메모가 아래로 내려갔음)
        ignoreElements: el => el.classList && ((el.classList.contains('no-print') && !el.closest?.('.page')) || el.classList.contains('fb-badge') || el.classList.contains('cv-blk') || el.classList.contains('log-btn')) });
      if (pdf) { if (k) pdf.addPage('a4', 'portrait'); pdf.addImage(cv.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, 210, 297, undefined, 'FAST'); cv.width = cv.height = 0; await new Promise(r => setTimeout(r)); continue; } // A4(210×297mm)에 꽉 차게
      const sl = ppt.addSlide(); sl.addImage({ data: cv.toDataURL('image/jpeg', 0.92), x: 0, y: 0, w: 8.27, h: 11.69 });
      { // 매대명 찾기 (사용자: PPT에서 매대명으로 검색) → 그림 위 매대명 자리에 안 보이는(투명) 글상자
        const nm = pages[k].querySelector('.ph-name, .cover-title'), txt = nm && (nm.value || nm.placeholder || '').trim();
        if (txt) { const pr0 = pages[k].getBoundingClientRect(), r = nm.getBoundingClientRect(), sx = 8.27 / pr0.width, sy = 11.69 / pr0.height;
          sl.addText(txt, { x: Math.max(0, (r.left - pr0.left) * sx), y: Math.max(0, (r.top - pr0.top) * sy), w: Math.max(0.5, r.width * sx), h: Math.max(0.2, r.height * sy), fontFace: 'Malgun Gothic', fontSize: 12, color: 'FFFFFF', transparency: 100, margin: 0, valign: 'middle' }); } }
      if (pog.status !== 'final') sl.addText(`작성 중 · ${fmtDate(new Date())}`, { x: 5.6, y: 0.08, w: 2.55, h: 0.32, align: 'center', fontFace: 'Malgun Gothic', fontSize: 11, bold: true, color: 'E53935', fill: { color: 'FFFFFF' }, line: { color: 'E53935', width: 1 } }); // 최종본이 아닌 걸 알 수 있게
    }
    document.documentElement.style.zoom = z0; z0 = null;
    restore(); restore = null;
    pr.set(`${KIND} 저장 · 파일 만드는 중 (${pages.length}쪽)`);
    // PPT 파일 만드는 중에도 몇 %인지 (사용자: PDF처럼 진행 표시) → PPT 도구 안의 zip 만들기(JSZip generateAsync)의 진행을 받아 막대로
    const JZ = !pdf && window.JSZip?.prototype, gen0 = JZ?.generateAsync;
    if (gen0) JZ.generateAsync = function (opts, cb) { return gen0.call(this, opts, m => { pr.set(`${KIND} 저장 · 파일 만드는 중 (${pages.length}쪽)`, Math.round(m.percent), 100, true); cb?.(m); }); };
    let blob; try { blob = pdf ? pdf.output('blob') : await ppt.write({ outputType: 'blob' }); } finally { if (gen0) JZ.generateAsync = gen0; }
    const a = h('a', { href: URL.createObjectURL(blob), download: fileName(pog, 'POG', pdf ? 'pdf' : 'pptx') });
    document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
    toast(`${KIND}를 저장했어요 · ${pages.length}쪽` + (inl.bad ? ` · 사진 ${inl.bad}장은 사진 서버가 막아서 빠졌을 수 있어요` : ''));
    pr.done(`✅ ${KIND} 저장 완료 · ${pages.length}쪽`);
  } catch (e) { prog?.done(`${asPdf ? 'PDF' : 'PPT'}를 만들지 못했어요`, false); alert(`${asPdf ? 'PDF' : 'PPT'}를 만들지 못했어요: ` + (e.message || e)); }
  finally { if (z0 !== null) document.documentElement.style.zoom = z0; restore?.(); }
}
$('#ed-ppt').onclick = () => savePpt($('#ed-pages'), state.currentPog);
$('#fb-ppt').onclick = () => savePpt($('#fb-pages'), fb.pog);
$('#vw-ppt').onclick = () => savePpt($('#vw-pages'), state.viewer.pog);

/* ---------- 팀별 담당자 목록 (POG팀·관리자가 고침 · 사용자) ---------- */
function openTeamMgrs() {
  let rows = tmRows().map(r => [...r]);
  const body = h('div', { class: 'tm-list' });
  const paint = () => body.replaceChildren(h('div', { class: 'tm-row tm-head' }, h('b', {}, '팀'), h('b', {}, '담당파트'), h('b', {}, '담당자 (예: 윤서인 주임)'), h('span', {})),
    ...rows.map((r, i) => h('div', { class: 'tm-row' },
      ...[0, 1, 2].map(k => { const el = h('input', { value: r[k] || '' }); el.oninput = () => { r[k] = el.value; }; return el; }),
      h('button', { class: 'btn small ghost danger', title: '이 줄 지우기', onclick: () => { rows.splice(i, 1); paint(); } }, '×'))));
  paint();
  const close = modal(h('div', { class: 'tm-modal' }, h('h3', {}, '👥 팀별 담당자'),
    h('p', { class: 'se-help' }, "POG 페이지 머리줄 오른쪽에 '팀명 파트 담당자 팀장'으로 나와요. 팀장은 담당자에 '팀장'이 들어간 사람이에요. 페이지마다 매대명·제품 품목군과 가장 비슷한 담당파트의 담당자가 자동으로 들어가고, 오른쪽 패널에서 바꿀 수 있어요."),
    body, h('div', { class: 'modal-act' },
      h('button', { class: 'btn', onclick: () => { rows.push([rows.at(-1)?.[0] || '', '', '']); paint(); body.scrollTop = body.scrollHeight; } }, '+ 줄 추가'),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn primary', onclick: async () => {
        const clean = rows.map(r => r.map(x => String(x || '').trim())).filter(r => r[0] && r[2]);
        try { await setDoc(doc(db, 'settings', 'teamMgrs'), { rows: clean.map(([t, p, m]) => ({ t, p, m })), updatedAt: serverTimestamp(), updatedBy: me() }); toast('팀별 담당자를 저장했어요'); close(); }
        catch (e) { alert('저장하지 못했어요: ' + (e.code || e.message) + '\n(Firebase 규칙을 새로 게시해야 할 수 있어요)'); }
      } }, '저장'))), { wide: true });
}

/* 진단용: 페이지 데이터 저장 (관리자 · 사용자: 제품리스트에서 코드가 빠진 이유 찾기). 지우려면 이 함수 + 오른쪽 패널 '페이지 데이터 (관리자)' 줄만 지우면 됨.
   raw = Firestore에 저장된 그대로, shown = 화면에 보이는 제품(판 밖 숨김 뒤), listed = 지금 버전 제품리스트에 들어가는 제품 */
async function savePageData(pog, fx) {
  try {
    const d = await getDoc(doc(db, 'pogs', pog.id, 'fixtures', fx.id));
    const view = state.edComposed?.get(fx.id) || fx, parts = view._parts || [view];
    const lab = o => `${code8(String(o.code || o.data?.item || '').trim())} ${o.name || ''}`;
    const listed = parts.flatMap(f => productRows(cutVisible(f)).map(r => lab(r.it)));
    const shown = parts.flatMap(f => (f.items || []).map(lab));
    const out = { app: APP_VER, savedAt: new Date().toISOString(), pog: { id: pog.id, storeCode: pog.storeCode, storeName: pog.storeName, team: pog.team, status: pog.status },
      page: { id: fx.id, name: displayName(fx), order: fx.order }, shown, listed, notListed: shown.filter(x => !listed.includes(x)),
      merged: (view._parts || []).map(f => f.id), raw: d.exists() ? d.data() : null,
      rawMerged: await Promise.all((view._parts || []).filter(f => f.id !== fx.id).map(async f => { const x = await getDoc(doc(db, 'pogs', pog.id, 'fixtures', f.id)); return { id: f.id, ...(x.exists() ? x.data() : {}) }; })) };
    const blob = new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `페이지데이터_${(pog.storeName || '').replace(/\(.*?\)/g, '')}_${pog.team || ''}_${displayName(fx)}.json`.replace(/[\\/:*?"<>|]/g, '_') });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast(`페이지 데이터를 저장했어요 · 화면 제품 ${shown.length}개 · 리스트 ${listed.length}개`);
  } catch (e) { console.error(e); alert('페이지 데이터를 저장하지 못했어요: ' + (e.message || e)); }
}
/* ---------- 고유번호로 불러오기 (IT실 연결 · 사용자: 북마크 대신) ----------
   POG 사이트 매대 목록 '고유번호복사' → 붙여넣기 → pog.artbox.kr/md_scraping.aspx(POST: adminid·adminpw·key·iv_mdidx)를 매대마다 불러
   결과(북마크와 같은 JSON 양식)를 하나로 합쳐 아래 붙여넣기 칸(ta)에 넣음. 아이디·비밀번호·key는 코드·Firebase에 저장하지 않음 (그 PC 브라우저에만, 고를 때만).
   우리 사이트(github.io)에서 부르려면 POG 사이트가 CORS를 허용해야 함 → 막히면 안내 */
const POG_API = 'https://pog.artbox.kr/md_scraping.aspx';
/* IT실 데이터는 회색 매대 몸통(bodies·md-body 판·bays)이 선반·제품과 다른 기준 좌표로 옴 (사용자: 대구신매점 910155 — 몸통이 오른쪽 50·아래 190 어긋나
   맨 윗단 제품 9개가 '몸통 밖'으로 버려졌음). 북마크 데이터는 몸통 왼쪽 = 선반 왼쪽, 몸통 아래 = 맨 아래 선반 아래. 그래서 몸통 전체를 옮겨 왼쪽 끝·아래 끝을 선반에 맞춤.
   옮긴 뒤 몸통에 걸치는 제품이 줄어들면 옮기지 않음 */
function fixApiFrame(f) {
  const src = f.src || {}, props = (f.props || []).filter(p => p.w > 0), items = f.items || [];
  const isBody = p => /^md-body/.test(p.id || '');
  const bodies = (f.panels || []).filter(p => isBody(p) && p.w > 0 && p.h > 0).map(p => ({ x: p.x, y: p.y, w: p.w, h: p.h }));
  const bs = bodies.length ? bodies : (src.bodies || []).filter(b => b.w > 0 && b.h > 0).map(b => ({ x: b.left, y: b.top, w: b.w, h: b.h }));
  if (src.frameFixed || !props.length || !bs.length) return f;
  const dx = Math.min(...props.map(p => p.x)) - Math.min(...bs.map(b => b.x));
  const dy = Math.max(...props.map(p => p.y + (p.h || 0))) - Math.max(...bs.map(b => b.y + b.h));
  if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return f;
  const hits = (ox, oy) => items.filter(o => bs.some(b => o.x < b.x + ox + b.w + 2 && o.x + (o.w || 0) > b.x + ox - 2 && o.y < b.y + oy + b.h + 2 && o.y + (o.h || 0) > b.y + oy - 2)).length;
  if (hits(dx, dy) <= hits(0, 0)) return f; // 옮겨서 몸통에 걸치는 제품이 늘 때만 (사용자: 대학로점 고데기 드라이기 — 맞는 데이터를 위로 192 옮겨 몸통이 위로 올라감)
  return { ...f,
    panels: (f.panels || []).map(p => isBody(p) ? { ...p, x: p.x + dx, y: p.y + dy } : p),
    src: { ...src, frameFixed: { dx, dy },
      bodies: (src.bodies || []).map(b => ({ ...b, left: b.left + dx, top: b.top + dy })),
      bays: (src.bays || []).map(b => b.left == null ? b : { ...b, left: b.left + dx, top: b.top + dy }) } };
}
function apiBox(ta) {
  const LS = 'pogApi';
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(LS) || '{}'); } catch {}
  const nums = h('textarea', { class: 'import-ta api-nums', placeholder: "POG 사이트 매대 목록에서 매대를 체크하고 '고유번호복사'를 누른 뒤 여기에 붙여넣기 (예: #516652 #415752)" });
  const inp = (ph, type, v) => h('input', { class: 'se-input', type, placeholder: ph, value: v || '', autocomplete: 'off' });
  const id = inp('POG 사이트 아이디', 'text', saved.id), pw = inp('비밀번호', 'password', saved.pw), key = inp('key (IT실에서 받은 값)', 'password', saved.key);
  const keep = h('input', { type: 'checkbox' }); keep.checked = !!saved.id;
  const msg = h('div', { class: 'mut api-msg' });
  const go = h('button', { class: 'btn' }, '불러오기');
  go.onclick = async () => {
    const list = [...new Set((nums.value.match(/\d{4,}/g) || []))];
    if (!list.length) { toast('고유번호를 붙여넣어 주세요'); return; }
    if (!id.value.trim() || !pw.value || !key.value) { toast('아이디·비밀번호·key를 넣어 주세요'); return; }
    try { keep.checked ? localStorage.setItem(LS, JSON.stringify({ id: id.value.trim(), pw: pw.value, key: key.value })) : localStorage.removeItem(LS); } catch {}
    go.disabled = true;
    const res = new Array(list.length), bad = []; let done = 0, i = 0, blocked = false;
    const one = async mdidx => {
      const body = new URLSearchParams({ adminid: id.value.trim(), adminpw: pw.value, key: key.value, iv_mdidx: mdidx });
      let r;
      try { r = await fetch(POG_API, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString(), credentials: 'omit' }); }
      catch { blocked = true; throw new Error('연결 막힘'); }
      const text = await r.text();
      if (!r.ok) throw new Error(`HTTP ${r.status} ${text.slice(0, 60)}`);
      let d; try { d = JSON.parse(text); } catch { throw new Error(text.replace(/\s+/g, ' ').slice(0, 80) || '빈 응답'); }
      if (!d || d.source !== 'pog.artbox.kr' || !Array.isArray(d.fixtures)) throw new Error(String(d?.message || d?.error || 'POG 데이터가 아님').slice(0, 80));
      return { ...d, fixtures: d.fixtures.map(fixApiFrame) }; // 몸통 좌표를 선반·제품 기준으로 (fixApiFrame)
    };
    const worker = async () => {
      while (i < list.length && !blocked) {
        const k = i++;
        try { res[k] = await one(list[k]); } catch (e) { bad.push(`#${list[k]}: ${e.message}`); }
        msg.textContent = `불러오는 중… ${++done} / ${list.length}`;
      }
    };
    msg.textContent = `불러오는 중… 0 / ${list.length}`;
    await Promise.all([worker(), worker(), worker()]);
    go.disabled = false;
    if (blocked) {
      msg.textContent = '';
      alert('POG 사이트에 연결하지 못했어요.\n\n이 사이트(https://karrotinab.github.io)에서 POG 사이트로 요청하는 것을 POG 사이트가 막고 있을 수 있어요(CORS).\nIT실에 \'karrotinab.github.io에서 md_scraping.aspx를 부를 수 있게 CORS 허용\'을 요청해 주세요.\n인터넷 연결이 끊겼을 때도 이렇게 나와요.');
      return;
    }
    const ok = res.filter(Boolean);
    if (!ok.length) { msg.textContent = '불러온 매대가 없어요'; alert('불러온 매대가 없어요.\n\n' + bad.slice(0, 10).join('\n')); return; }
    const first = ok[0], codes = [...new Set(ok.map(d => d.storeCode || ''))];
    const merged = { source: 'pog.artbox.kr', ver: first.ver || 1, storeCode: first.storeCode || '', storeName: first.storeName || '', saup: first.saup || '00',
      grabbedAt: new Date().toISOString(), fixtures: ok.flatMap(d => d.fixtures) };
    ta.value = JSON.stringify(merged);
    const items = merged.fixtures.reduce((a, f) => a + (f.items || []).length, 0);
    msg.textContent = `✓ 매대 ${merged.fixtures.length}개 · 제품 ${items}개를 아래 칸에 넣었어요` + (bad.length ? ` · 못 불러온 것 ${bad.length}개` : '');
    if (codes.length > 1) alert(`서로 다른 매장 매대가 섞여 있어요 (${codes.join(', ')}). 첫 매장(${first.storeName || first.storeCode})으로 가져와요. 한 매장씩 불러오는 게 좋아요.`);
    if (bad.length) alert('못 불러온 매대가 있어요:\n\n' + bad.slice(0, 15).join('\n') + (bad.length > 15 ? `\n… 외 ${bad.length - 15}개` : ''));
  };
  return h('details', { class: 'api-box', open: true },
    h('summary', {}, '🔢 고유번호로 불러오기'),
    nums,
    h('div', { class: 'api-row' }, id, pw, key),
    h('label', { class: 'api-keep' }, keep, ' 이 PC에 아이디·비밀번호·key 기억하기'),
    h('div', { class: 'api-row' }, go, msg),
    h('p', { class: 'mut' }, '불러오면 아래 칸에 자동으로 들어가요. 결과(JSON)를 직접 붙여넣어도 돼요.'));
}
/* ---------- 새 POG 가져오기 ---------- */
$('#btn-import').onclick = openImport;
function openImport() {
  const ta = h('textarea', { class: 'import-ta', placeholder: '여기에 붙여넣기 (Ctrl+V)' });
  const go = h('button', { class: 'btn primary' }, '가져오기');
  const close = modal(h('div', {},
    h('h3', {}, '새 POG 가져오기'),
    h('ol', { class: 'steps' },
      h('li', {}, "POG 사이트 매대 목록에서 가져올 매대를 체크하고 '고유번호복사'를 누르세요."),
      h('li', {}, "아래 '🔢 고유번호로 불러오기' 칸에 붙여넣고 아이디·비밀번호·key를 넣은 뒤 '불러오기'를 누르세요."),
      h('li', {}, "불러온 내용이 그 아래 칸에 들어가면 '가져오기'를 누르세요.")),
    apiBox(ta), ta,
    h('p', { class: 'mut' }, '팀이 여러 개면 팀마다 POG가 따로 생겨요. 매대 옆으로 완전히 벗어난 제품(매대 밖에 빼둔 제품)은 가져오지 않아요.'),
    h('div', { class: 'modal-act' }, go)));
  go.onclick = async () => {
    go.disabled = true; go.textContent = '가져오는 중…';
    const ok = await doImport(ta.value);
    if (ok) close(); else { go.disabled = false; go.textContent = '가져오기'; }
  };
}
/* POG 사이트의 매대 한 줄에 칸(매대)이 좌우로 여러 개 있으면 칸마다 나눈다.
   칸 기준: 선반·파이프와 넓은 배경판(panels, 예: 옆의 회색 판). 가로 범위가 **반 이상 겹치는 것끼리** 한 칸.
   맞닿기만 한 것은 다른 칸이다 (예전엔 맞닿아도 합쳐서, 칸 3개가 붙어 있는 매대가 한 페이지로 뭉쳤음).
   여러 칸에 걸친 긴 집기는 칸을 정하는 데 쓰지 않고, 가운데 위치로 한 칸에 넣는다.
   expected = 목록의 '매대수' (집기로 못 나눌 때만 제품 사이 빈 곳으로 나누는 데 씀) */
function clusterX(objs) {
  if (!objs.length) return [];
  const ws = objs.map(o => o.w).sort((a, b) => a - b), med = ws[Math.floor(ws.length / 2)];
  // 여러 칸에 걸친 긴 집기는 뺌. 단 POG 사이트 매대 몸통(md-body…)은 폭이 달라도 그대로 칸 (사용자: 100·1000·130mm 타공매대 3개에서 가운데 넓은 칸이 빠져 반으로 잘렸음)
  const iv = objs.filter(o => o._body || o.w <= med * 1.6).map(o => [o.x, o.x + o.w]).sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [a, b] of iv) {
    const last = out[out.length - 1];
    if (last && Math.min(last[1], b) - Math.max(last[0], a) > 0.5 * Math.min(b - a, last[1] - last[0])) { last[1] = Math.max(last[1], b); continue; }
    out.push([a, b]);
  }
  return out;
}
function splitBays(items, props, expected, panels = [], src = null) {
  let base = [...props, ...panels.filter(p => p.w >= 40).map(p => ({ ...p, _body: /^md-body/.test(p.id || '') }))].filter(o => o.w > 0);
  // 회색 몸통 판이 없으면 POG 사이트 칸 크기(src.bays = 매대 사이 빨간 선)를 몸통처럼 씀 (사용자: 매대 사이즈 기준)
  if (!base.some(o => o._body)) (src?.bays || []).filter(b => b.left != null && b.w > 0).forEach(b => base.push({ x: b.left, y: b.top, w: b.w, h: b.h, _body: true, _bay: true }));
  // 회색 매대 몸통(md-body)이 있으면 칸 = 몸통. 몸통에 걸친 집기는 칸 나누기에 안 씀 (사용자: 광주충장NC점 디문-미피 — 1번 칸 맨 위 파이프가 옆 칸으로 50px 넘어가서 옆 칸 제품이 1번 페이지로 들어가고 숨겨졌음)
  const basic = String(src?.mdtype || '').toUpperCase() === 'A'; // 몸통 기준 칸·넘친 파이프 자르기는 A 기본형 매대만 (사용자: 줄줄이·타공은 예전 그대로)
  if (!basic) base = base.filter(o => !o._bay);
  const bodies = base.filter(o => o._body);
  if (basic && bodies.length) base = base.filter(o => o._body || !bodies.some(b => Math.min(b.x + b.w, o.x + o.w) - Math.max(b.x, o.x) > 1));
  let bays = clusterX(base);
  // 집기로 못 나누면 제품 위치로 (칸 사이가 40px 이상 비어 있을 때만)
  if (bays.length < 2 && expected > 1 && items.length) {
    const iv = items.filter(o => o.w > 0).map(o => [o.x, o.x + o.w]).sort((a, b) => a[0] - b[0]), merged = [];
    for (const x of iv) { const last = merged[merged.length - 1]; if (last && x[0] - last[1] < 40) last[1] = Math.max(last[1], x[1]); else merged.push([...x]); }
    if (merged.length > 1) bays = merged;
  }
  if (bays.length < 2) return [{ items, props, panels }];
  const at = o => {
    const cx = o.x + (o.w || 0) / 2;
    let best = 0, bd = Infinity;
    bays.forEach(([a, b], i) => { const d = cx < a ? a - cx : cx > b ? cx - b : 0; if (d < bd) { bd = d; best = i; } });
    return best;
  };
  let groups = bays.map(() => ({ items: [], props: [], panels: [] }));
  items.forEach(o => groups[at(o)].items.push(o));
  props.forEach(o => groups[at(o)].props.push(o));
  panels.forEach(o => groups[at(o)].panels.push(o));
  // 좁은 조각(옆에 붙은 작은 집기, 넓은 매대 옆의 좁은 측면 타공판 등)은 바로 옆 넓은 칸에 합쳐서 한 페이지로 (사용자: POG 사이트처럼 한 장에)
  const maxW = Math.max(...bays.map(([a, b]) => b - a));
  for (let i = groups.length - 1; i >= 0 && groups.length > 1; i--) {
    if (bays[i][1] - bays[i][0] >= maxW * 0.4) continue;
    const wide = k => k >= 0 && k < bays.length && k !== i && bays[k][1] - bays[k][0] >= maxW * 0.4;
    const j = wide(i - 1) ? i - 1 : wide(i + 1) ? i + 1 : (groups[i].items.length ? -1 : (i > 0 ? i - 1 : 1));
    if (j < 0) continue; // 옆에 넓은 칸이 없고 제품이 있으면 따로 둠
    groups[j].items.push(...groups[i].items); groups[j].props.push(...groups[i].props); groups[j].panels.push(...groups[i].panels);
    bays[j] = [Math.min(bays[j][0], bays[i][0]), Math.max(bays[j][1], bays[i][1])];
    groups.splice(i, 1); bays.splice(i, 1);
  }
  groups.forEach((g, i) => { g.range = bays[i]; });
  return groups;
}

/* 매대 밖에 놓인 제품 골라내기 (POG 사이트에서 매대 옆에 빼둔 제품 등)
   매대 전체(모든 선반·파이프)의 가로 범위에서 **완전히 벗어난** 제품만 밖으로 본다.
   위아래는 보지 않는다: 파이프에 거는 제품은 집기보다 한참 아래로 내려오고, 쌓아 진열하면 위로 올라감.
   (처음엔 아래쪽도 봤는데, 실제 거는화일 매대에서 24개 중 14개를 잘못 뺐음)
   배경판(panels, 예: 옆의 회색 판)도 매대로 본다. 집기가 없거나 전부 밖으로 판정되면 그대로 둔다. */
const HANG_BELOW = 30; // 회색 몸통 아래 끝에서 이만큼 안에서 시작하는 제품(가로 가운데가 몸통 안)은 매대 안
function splitOutside(items, props, panels = [], src = null) {
  // POG 사이트 회색 매대 몸통(md-body…)에 조금이라도 걸친 제품만 매대 안 (사용자: 회색 영역에 걸쳐진 제품만, 매대 밖 제품은 가져오지 않음).
  // 줄줄 매대(제품이 몸통 아래로 늘어짐)는 예전 방식
  const jj = panels.some(p => /juljul/i.test(p?.bg?.img || '')) || src?.mdtype === 'C';
  let bodies = panels.filter(p => /^md-body/.test(p.id || '') && p.w > 0 && p.h > 0);
  if (!bodies.length && src?.bodies?.length) bodies = src.bodies.filter(b => b.w > 0 && b.h > 0).map(b => ({ x: b.left, y: b.top, w: b.w, h: b.h }));
  if (!jj && bodies.length && items.length) {
    const hit = o => bodies.some(b => (o.x < b.x + b.w + 2 && o.x + (o.w || 0) > b.x - 2 && o.y < b.y + b.h + 2 && o.y + (o.h || 0) > b.y - 2)
      || (o.x + (o.w || 0) / 2 >= b.x && o.x + (o.w || 0) / 2 <= b.x + b.w && o.y >= b.y + b.h && o.y <= b.y + b.h + HANG_BELOW)); // 몸통 바로 아래(30 안)에 매달린 제품도 매대 안 (사용자: 맨 아래 세로로 걸쳐진 제품)
    const inside = items.filter(hit);
    if (inside.length) return { inside, outside: items.filter(o => !hit(o)) };
  }
  const ps = [...props, ...panels.filter(p => p.w >= 40)].filter(p => p.w > 0); // 회색 배경판 위 제품은 매대 안
  if (!ps.length || !items.length) return { inside: items, outside: [] };
  const left = Math.min(...ps.map(p => p.x)) - 10, right = Math.max(...ps.map(p => p.x + p.w)) + 10;
  // 위아래도 봄 (사용자: 낮은 매대 위 허공에 떠 있는 제품까지 들어왔음). 제품 가운데 바로 위·아래에 있는 선반·파이프·판의
  // 높이 범위와 겹치거나 맞닿은(30px 이내) 제품만 매대 안. 선반 위에 올려둔 제품(밑면 ≈ 선반)·파이프에 건 제품은 그대로 들어옴
  const offV = o => {
    const cx = o.x + (o.w || 0) / 2, col = ps.filter(p => cx >= p.x - 10 && cx <= p.x + p.w + 10);
    if (!col.length) return false; // 칸 사이 틈 등: 예전처럼 가로만 봄
    const top = Math.min(...col.map(p => p.y)), bottom = Math.max(...col.map(p => p.y + (p.h || 0)));
    return o.y + (o.h || 0) < top - 30 || o.y > bottom + 30;
  };
  // 회색 판(POG 사이트 매대 몸통·배경판)이 있으면 제품 가운데가 판 안에 있는 것만 매대 안 (사용자: 회색 매대 안에 있는 제품만)
  const boards = panels.filter(p => p.w >= 40 && (p.h || 0) >= 40);
  // 줄줄 매대는 제품이 몸통 아래로 늘어져서 가운데가 판 밖이어도 판에 걸쳐 있으면 매대 안 (사용자: 광주충장NC점 사입랜덤6 맨 아래 레고 드래곤 — 가운데가 판 아래 8px 밖이라 버려졌음)
  const onBoard = o => { const cx = o.x + (o.w || 0) / 2, cy = o.y + (o.h || 0) / 2; return boards.some(p => (cx >= p.x - 5 && cx <= p.x + p.w + 5 && cy >= p.y - 5 && cy <= p.y + p.h + 5)
    || (jj && cx >= p.x - 5 && cx <= p.x + p.w + 5 && o.y < p.y + p.h && o.y + (o.h || 0) > p.y)); };
  const useBoard = boards.length && items.filter(onBoard).length >= items.length * 0.5; // 판이 매대 일부만 덮는 경우(작은 판)는 예전 방식
  const out = o => useBoard ? !onBoard(o) : (o.x + (o.w || 0) < left || o.x > right || offV(o));
  const outside = items.filter(out);
  if (outside.length === items.length) return { inside: items, outside: [] };
  return { inside: items.filter(o => !out(o)), outside };
}

/* 매대 타입 자동 (사용자: 도면이 없거나 연결 안 돼도 POG 사이트 매대 사이즈로) — 매대 타입 칸이 비어 있을 때만, 화면에서만 채움(직접 쓰거나 도면에서 넣으면 그 값).
   종류 + 폭: POG 사이트 매대 종류 B = 타공, C = 줄줄, 그 밖은 비고에 '슬림'이 있으면 슬림·없으면 중앙, 높이 1630이면 '/연장' (사용자). 예: 슬림/연장 800, 중앙 400, 타공 210 */
function siteTypeOf(fx) {
  const src = fx?.src, bays = src?.bays || []; if (!bays.length) return '';
  const bodies = src.bodies || [], mine = (fx.panels || []).filter(p => /^md-body/.test(p.id || ''));
  let bay = null;
  if (mine.length) { // 이 페이지의 가장 넓은 매대 몸통 → POG 사이트의 몇 번째 매대인지
    const w = mine.reduce((a, b) => b.w > a.w ? b : a), i = bodies.findIndex(b => Math.abs(b.left - w.x) < 3 && Math.abs(b.w - w.w) < 3);
    bay = i >= 0 ? bays[i] : null;
  }
  if (!bay) bay = bays[Math.max(0, (fx.bayNo || 1) - 1)] || bays[0];
  const wmm = Math.round(+bay?.wmm || 0), hmm = Math.round(+bay?.hmm || 0); if (!wmm) return '';
  // 기본 매대: 비고에 '슬림'이 있으면 슬림, 없으면 중앙 · 높이 1630이면 뒤에 '/연장' (사용자) → 슬림 800 · 슬림/연장 800 · 중앙 800 · 중앙/연장 800
  // 높이 1850 이상 = 벽매대 → '벽800'·'벽1000' (사용자)
  // POG 사이트 매대 종류 B(타공) = 높이와 상관없이 '타공450'·'타공786' (사용자)
  const t = src.mdtype === 'B' ? '타공' : hmm >= 1850 ? '벽' : src.mdtype === 'C' ? '줄줄' : (hmm === 1630 ? '연장/' : '') + (/슬림/.test(src.note || '') ? '슬림' : '중앙');
  const name = t === '벽' || t === '타공' ? `${t}${wmm}` : `${t} ${wmm}`, key = name.replace(/\s+/g, '');
  return glossaryOf('매대타입').map(x => x.ko).find(x => String(x || '').replace(/\s+/g, '') === key) || name;
}
function autoType(fx) {
  if (!fx || fx.kind === 'free' || String(fx.fixtureType || '').trim()) return fx;
  const t = siteTypeOf(fx); return t ? { ...fx, fixtureType: t, _autoType: true } : fx;
}
// 이미 가져온 페이지도 회색 판 밖 제품은 안 보이게 (사용자: 다시 가져오기 없이). 붙여넣은 묶음 제품은 그대로
// POG 사이트 메모(노란 글상자, id 'memo…')는 매대 판이 아님 (사용자: 메모가 매대처럼 회색 판으로 들어와 매대가 넓어졌음)
const isMemoPanel = p => /^memo/i.test(p?.id || '') || /memo/i.test(p?.cls || '');
// 메모 자리와 겹치는 판을 메모로 보던 것은 뺌 (사용자: 광명스타필드마켓점 애니굿즈2·실바니안 — 메모가 올라앉은 매대 위쪽 판까지 빠져 그림이 늘어나고 메모가 어긋남). 판 이름(id·클래스)에 memo가 있을 때만
const memoPanelOf = () => isMemoPanel;
const noMemoPanels = fx => { if (!fx?.panels?.length) return fx; const bad = memoPanelOf(fx); return fx.panels.some(bad) ? { ...fx, panels: fx.panels.filter(p => !bad(p)) } : fx; };
function dropOutside(fx) {
  fx = noMemoPanels(fx);
  if (!fx || fx.kind === 'free' || !(fx.items || []).length) return fx;
  // 판단은 이 페이지 원래 제품 모두로 (사용자: 매대 나누기 후 숨겨져 있던 제품이 나타남 — 묶음 제품을 빼고 남은 몇 개로만 보면 '전부 밖 → 그대로 둠'이 돼서 숨김이 풀렸음).
  // 저장된 제품 자리는 묶음으로 옮기기 전 자리라 그대로 비교 가능. 다른 페이지에서 붙여넣은 묶음 제품은 판단에서 빼고, 묶음 제품은 숨기지 않음
  const blk = new Set((fx.blocks || []).flatMap(b => (b.items || []).map(String)));
  const pst = new Set((fx.blocks || []).filter(b => b.pasted).flatMap(b => (b.items || []).map(String)));
  const base = fx.items.filter(o => !pst.has(String(o.id)));
  const { outside } = splitOutside(base, fx.props || [], fx.panels || [], fx.src);
  const out = new Set(outside.map(o => String(o.id)).filter(id => !blk.has(id)));
  if (!out.size) return fx;
  return { ...fx, items: fx.items.filter(o => !out.has(String(o.id))) };
}
// 북마클릿이 읽은 매대 한 줄 → POG 페이지 목록 (칸 나누기·매대 밖 제품 빼기). 처음 가져오기·다시 가져오기에서 같이 씀
// 파이프 = POG 사이트 집기 옵션 'Y'(data-propoption) 또는 이름에 '파이프' (POG 사이트는 선반·파이프 이름이 둘 다 '선반'일 때가 있음 · 사용자: 색이 같게 나왔음)
const isPipe = p => p.opt === 'Y' || /파이프/.test(p.kind || '');
const isShelf = p => !isPipe(p) && /선반/.test(p.kind || '');
const autoShelfPipe = (sh, pi) => [sh ? `선반 ${sh}` : '', pi ? `파이프 ${pi}` : ''].filter(Boolean).join(' / ');
function pagesFromGrab(f, i) {
  f = noMemoPanels(f); const panels = f.panels || []; // POG 사이트 노란 메모는 판 아님
  const { inside, outside } = splitOutside(f.items || [], f.props || [], panels, f.src); // 매대 밖 제품은 버림 (사용자 결정: 아예 안 가져옴)
  // 제품이 하나도 없는 칸은 페이지를 만들지 않음 (사용자)
  const bays = splitBays(inside, f.props || [], f.bayCount ?? null, panels, f.src).filter(b => b.items.length);
  // 칸(매대 사이 빨간 선)을 넘어간 파이프·선반은 그 칸 폭까지만 (사용자: 파이프 길이가 아니라 매대 사이즈 기준으로 그림)
  if (bays.length > 1 && String(f.src?.mdtype || '').toUpperCase() === 'A') bays.forEach(b => { const [a0, a1] = b.range || []; if (a0 == null) return;
    b.props = b.props.map(p => { const x0 = Math.max(p.x, a0), x1 = Math.min(p.x + p.w, a1); return (x0 > p.x + 2 || x1 < p.x + p.w - 2) && x1 - x0 > 10 ? { ...p, x: x0, w: x1 - x0 } : p; }); });
  const shelf = f.shelfCount ?? 0, pipe = f.pipeCount ?? 0;
  const kinds = (f.props || []).some(p => isPipe(p) || isShelf(p));
  const shNamed = (f.props || []).some(isShelf);
  const base = String(f.mdidx || 'fx' + i);
  const pages = bays.map((bay, k) => {
    const count = (fn, total) => bays.length === 1 ? total
      : kinds ? bay.props.filter(fn).length : Math.round(total / bays.length);
    // 선반 갯수: 맨 아래 선반(바닥)은 빼고 셈 (사용자). 집기 이름이 있으면 그 칸 선반을 직접 세고, 없으면 POG 사이트 숫자에서 하나 뺌
    const shelves = (bays.length === 1 ? (f.props || []) : bay.props).filter(isShelf);
    const sh = shNamed ? Math.max(0, shelves.length - 1) : Math.max(0, (bays.length === 1 ? shelf : Math.round(shelf / bays.length)) - 1), pi = count(isPipe, pipe);
    return {
      id: bays.length > 1 ? `${base}-${k + 1}` : base,
      mdidx: String(f.mdidx || ''), bayNo: k + 1, bayCount: bays.length,
      teamName: f.teamName || '', mdName: f.mdName || '',
      shelfCount: sh, pipeCount: pi,
      itemCount: bays.length > 1 ? bay.items.length : (f.itemCount ?? bay.items.length),
      items: bay.items, props: bay.props, panels: bay.panels || [], board: f.board || null, src: f.src || f.note ? { ...(f.src || {}), note: f.note || '' } : null, // src = POG 계산기용 원본 정보 (매대 크기 mm·메모 등) + POG 사이트 매대 목록 '비고'(note, 예: 슬림)
      shelfPipe: autoShelfPipe(sh, pi), sp: spOrder(autoSp(sh, pi), bay.props), // 저장도 그림 순서로 (사용자)
    };
  });
  return { pages, outN: outside.length };
}

// 국내는 매장 하나에 팀마다 POG가 따로 (POG 사이트 팀명 기준). 붙여넣은 데이터에 팀이 여러 개면 팀마다 POG를 하나씩 만듦
/* POG 사이트에서 같이 가져온 제품바코드를 바코드 등록에 자동으로 넣기 (사용자). 최종 POG 내보내기 때만 (사용자: 가져오기·열기 때는 안 넣음). 이미 있는 바코드는 그대로 두고 새것만 넣음 (POG팀도 새로 넣기만 가능 · 규칙) */
async function autoBarcodes(data, { quiet = false } = {}) { // 돌려줌: { found: POG 바코드 수, added: 새로 넣은 수 } (실패면 null)
  const map = new Map();
  for (const f of data.fixtures || []) for (const it of f.items || []) {
    const bc = String(it.barcode || '').trim(), code = code8(String(it.code || '').trim());
    if (/^\d{6,14}$/.test(bc) && code && !map.has(bc)) map.set(bc, { code, name: String(it.name || '').slice(0, 100) });
  }
  if (!map.size) return { found: 0, added: 0 };
  try {
    const bcs = [...map.keys()], have = new Set();
    for (let i = 0; i < bcs.length; i += 30) {
      const snap = await getDocs(query(collection(db, 'barcodes'), where(documentId(), 'in', bcs.slice(i, i + 30))));
      snap.docs.forEach(d => have.add(d.id));
    }
    const add = bcs.filter(b => !have.has(b));
    if (!add.length) return { found: bcs.length, added: 0 };
    for (let i = 0; i < add.length; i += 400) {
      const b = writeBatch(db);
      add.slice(i, i + 400).forEach(bc => { const r = map.get(bc); b.set(doc(db, 'barcodes', bc), { code: r.code, ...(r.name ? { name: r.name } : {}), auto: true, updatedAt: serverTimestamp(), updatedBy: me() }); });
      await b.commit();
    }
    toast(`POG 사이트 바코드 ${add.length}개를 바코드 등록에 넣었어요`);
    return { found: bcs.length, added: add.length };
  } catch (e) { if (!quiet) toast('바코드 등록에 자동으로 넣지 못했어요: ' + (e.code || e.message)); return null; }
}
// 바코드 등록 화면 (관리자): 모든 POG를 훑어서 한꺼번에
async function syncAllPogBarcodes() {
  const btn = $('#bc-frompog'), t0 = btn.textContent; btn.disabled = true;
  try {
    const fixtures = [], ps = state.pogs.filter(p => p.status === 'final'); // 최종 POG만
    for (let i = 0; i < ps.length; i++) {
      btn.textContent = `POG 읽는 중… ${i + 1} / ${ps.length}`;
      const s2 = await getDocs(collection(db, 'pogs', ps[i].id, 'fixtures'));
      s2.docs.forEach(d => fixtures.push({ items: d.data().items || [] }));
    }
    btn.textContent = '바코드 넣는 중…';
    const r = await autoBarcodes({ fixtures });
    if (r) alert(r.found ? `최종 POG ${ps.length}개에서 POG 사이트 바코드 ${r.found.toLocaleString()}개를 찾았어요.\n새로 넣은 것: ${r.added.toLocaleString()}개 (나머지는 이미 등록돼 있어요)` : `최종 POG ${ps.length}개에 POG 사이트 바코드가 없어요.\n바코드 기능 전에 가져온 POG는 POG 사이트에서 ↻ 다시 가져오기를 해야 바코드가 들어와요.`);
    bcCount();
  } catch (e) { alert('POG를 읽지 못했어요: ' + (e.code || e.message)); }
  finally { btn.textContent = t0; btn.disabled = false; }
}
$('#bc-frompog').onclick = syncAllPogBarcodes;
async function doImport(text) {
  let data;
  try { data = JSON.parse(text.trim()); } catch { toast('붙여넣은 내용이 올바르지 않아요'); return false; }
  if (!data || data.source !== 'pog.artbox.kr' || !Array.isArray(data.fixtures) || !data.fixtures.length) {
    toast('POG 데이터가 아니에요'); return false;
  }
  const empty = f => !(f.items || []).length && !(f.props || []).length && !(f.panels || []).length;
  const skipped = data.fixtures.filter(empty);
  // 팀마다 매대 줄 나누기 (POG 사이트 목록 순서 그대로)
  const byTeam = new Map();
  data.fixtures.forEach((f, i) => {
    if (empty(f)) return; // 제품·집기가 하나도 없는 줄 (목록의 '★1차POG/리스트 전달완료★' 같은 표시 줄)
    const raw = String(f.teamName || '').trim(), key = catName(raw) || '(팀 없음)';
    const g = byTeam.get(key) || { team: catName(raw), teamName: raw, rows: [] };
    g.rows.push([f, i]); byTeam.set(key, g);
  });
  if (!byTeam.size) { toast('가져올 매대가 없어요'); return false; }
  // 같은 매장·같은 팀 POG가 이미 있으면 물어봄
  const dup = [...byTeam.values()].filter(g => state.pogs.some(p => String(p.storeCode) === String(data.storeCode || '') && pogTeam(p) === g.team));
  if (dup.length && !confirm(`이 매장에 이미 있는 팀이에요: ${dup.map(g => g.team || '(팀 없음)').join(', ')}\n\n그래도 새 POG로 하나 더 만들까요?\n(기존 POG를 최신으로 바꾸려면 취소하고, 그 POG를 열어 '↻ 다시 가져오기'를 써주세요)`)) return false;
  const made = [];
  try {
    let splitN = 0, outN = 0, total = 0;
    for (const g of byTeam.values()) {
      // 매대 줄마다 칸을 나눠서 페이지 목록 만들기
      const pages = [];
      for (const [f, i] of g.rows) {
        const r = pagesFromGrab(f, i);
        const pg = r.pages.filter(p => (p.items || []).length); // 페이지로 나눈 뒤 제품 없는 페이지는 버림 (사용자)
        pages.push(...pg); outN += r.outN; if (pg.length > 1) splitN++;
      }
      if (!pages.length) continue;
      const ref = await addDoc(collection(db, 'pogs'), {
        storeCode: data.storeCode || '', storeName: data.storeName || '', saup: data.saup || '00',
        team: g.team, teamName: g.teamName, teams: g.team ? [g.team] : [],
        branchName: '', manager: '', status: 'draft', fixtureCount: pages.length,
        grabbedAt: data.grabbedAt || '', createdAt: serverTimestamp(), createdBy: state.user.email, updatedAt: serverTimestamp(),
      });
      made.push(ref);
      let b = writeBatch(db), n = 0;
      for (const [i, { id, ...pg }] of pages.entries()) {
        b.set(doc(db, 'pogs', ref.id, 'fixtures', id), {
          order: i, ...pg,
          headerName: '', fixtureType: '', hookType: '', hookCount: '', hooks: [],
          otherFixtures: '', memo: '', photos: [],
        });
        if (++n >= 400) { await b.commit(); b = writeBatch(db); n = 0; }
      }
      await b.commit();
      total += pages.length;
    }
    if (!made.length) { toast('제품이 있는 매대가 없어요'); return false; }
    const teams = [...byTeam.values()].map(g => g.team || '(팀 없음)');
    toast((made.length > 1 ? `팀 ${made.length}개(${teams.join(', ')})로 나눠서 ` : `${teams[0]} · `) + `매대 ${total}개를 가져왔어요`
      + (splitN ? ` · 칸이 여러 개인 매대 ${splitN}개는 칸마다 나눴어요` : '') + (outN ? ` · 매대 밖 제품 ${outN}개는 뺐어요` : '')
      + (skipped.length ? ` · 빈 줄 ${skipped.length}개(${skipped.map(f => f.mdName).join(', ').slice(0, 40)})는 건너뛰었어요` : ''));
    openPog(made[0].id);
    return true;
  } catch (e) {
    for (const ref of made) { try { await deleteDoc(ref); } catch { } } // 반쯤 만들어진 POG는 지움
    if (e.code === 'permission-denied') {
      alert('저장 권한이 없어요 (Missing or insufficient permissions).\n\n' +
        'Firebase 콘솔 → Firestore Database → 규칙 탭에서 firestore.rules 내용이 게시돼 있는지 확인해주세요.\n' +
        '(처음 만들 때 고른 기본 규칙이 남아 있거나, 테스트 모드 기간이 끝나면 이 오류가 나요.)');
    } else toast('가져오기 실패: ' + e.message);
    return false;
  }
}

/* ---------- 고리·집기 수량 엑셀: 페이지마다 넣은 고리타입×갯수, 이외집기×수량을 제품코드와 함께 합계 ---------- */
// 시트 1 '선반·파이프·제작비품' = 사전에서 '제작필요' 체크한 선반/파이프·집기 (+ 사전에 없는 기본 선반·파이프)
// 시트 2 '관리부 비품·집기·고리' = 고리 전부 + 나머지 선반/파이프·집기 (사용자). 엑셀 시트 이름에는 '/'를 못 써서 '·'
async function exportCounts(pog, fixtures) {
  if (!pog) return;
  try {
    const X = await loadXLSX();
    const glOf = (cat, name) => state.glossary.find(x => x.cat === cat && norm(x.ko) === norm(name));
    const isMake = (kind, name) => { if (kind === '고리') return false; const g = glOf(kind, name); return g ? !!g.make : kind === '선반/파이프' && SP_DEFAULT.some(x => norm(x) === norm(name)); };
    const KORD = { '선반/파이프': 0, '집기': 1, '고리': 2 };
    const pages = composeFx([...fixtures].sort((a, b) => a.order - b.order));
    const CAT = { '고리': '고리타입', '집기': '집기', '선반/파이프': '선반/파이프' }; // 구분 → 사전 분류
    const codeOf = (kind, name) => CODE_CATS.includes(CAT[kind]) ? glOf(CAT[kind], name)?.code || '' : '';
    const sum = new Map();
    pages.forEach((f, i) => {
      if ((f.kind === 'free' && !f.info) || isCounter(f)) return; // 카운터 매대는 집기 칸이 없음
      const no = i + 2; // 1번은 표지
      const add = (kind, name, qty) => {
        name = (name || '').trim(); if (!name) return;
        const q = Number(qty) || 0, k = kind + '|' + norm(name);
        const r = sum.get(k) || { kind, code: codeOf(kind, name), name, qty: 0, pages: new Map(), make: isMake(kind, name) };
        r.qty += q; r.pages.set(no, (r.pages.get(no) || 0) + q); sum.set(k, r);
      };
      spRows(f).forEach(x => add('선반/파이프', x.name, x.qty));
      hookRows(f).forEach(x => add('고리', x.name, x.qty));
      (f.extras || []).forEach(x => add('집기', x.name, x.qty));
    });
    if (!sum.size) { toast('입력된 선반/파이프·고리·집기가 없어요'); return; }
    const all = [...sum.values()].sort((a, b) => KORD[a.kind] - KORD[b.kind] || a.name.localeCompare(b.name, 'ko'));
    const pageTxt = r => [...r.pages].map(([p, q]) => `${p}쪽(${q})`).join(', ');
    const noCodeTxt = r => CODE_CATS.includes(CAT[r.kind]) ? '(등록된 코드 없음)' : '';
    const sheet = (list, withCode) => { // 시트 1(제작비품)은 제품코드 열 없음 (사용자)
      const cut = row => withCode ? row : row.filter((_, i) => i !== 1);
      const head = cut(['구분', '제품코드', '이름', '합계 수량', '들어간 페이지 (수량)']);
      const body = list.map(r => cut([r.kind, r.code || noCodeTxt(r), r.name, r.qty, pageTxt(r)]));
      const ws = X.utils.aoa_to_sheet([head, ...(body.length ? body : [['(없음)']])]);
      ws['!cols'] = cut([{ wch: 11 }, { wch: 18 }, { wch: 30 }, { wch: 10 }, { wch: 40 }]);
      return ws;
    };
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, sheet(all.filter(r => r.make), false), '선반·파이프·제작비품');
    X.utils.book_append_sheet(wb, sheet(all.filter(r => !r.make), true), '관리부 비품·집기·고리');
    X.writeFile(wb, fileName(pog, '선반고리집기수량', 'xlsx'));
    const noCode = all.filter(r => !r.make && !r.code && CODE_CATS.includes(CAT[r.kind])).length;
    toast('엑셀을 저장했어요' + (noCode ? ` · 집기·고리·매대 등록에 제품코드가 없는 것 ${noCode}개` : ''));
  } catch (e) { toast(e.message); }
}
$('#ed-counts').onclick = () => exportCounts(state.currentPog, [...state.fixtures.values()]);
$('#vw-counts').onclick = () => exportCounts(state.viewer.pog, state.viewer.fixtures);
$('#vw-nobc').onclick = () => exportNoBarcode(state.viewer.pog, state.viewer.fixtures);

/* ---------- 제품리스트 엑셀: 이 POG의 모든 매대(= 가져올 때 체크한 매대) 제품을 시트 하나에 ---------- */
// 순서: 페이지 → 칸 → 단(위에서부터, 선반·파이프를 같이 셈) → 왼쪽부터. 줄줄이처럼 선반이 없는 매대는 위에서부터
// 매대 자르기(cut) 밖으로 잘려 안 보이는 제품은 뺀 페이지 (붙여넣은 묶음 제품은 자르지 않으니 그대로)
function cutVisible(f) {
  const bcut = (f.blocks || []).filter(b => b.cut);
  if (!okCut(f.cut) && !bcut.length) return f;
  // 보이는 제품은 넣기 (사용자: 대구신매점 생활잡화 — 그림에 보이는 제품이 제품리스트에서 빠짐). 예전: 제품 가운데 점이 네모 밖이면 뺌 → 이제 제품의 50% 이상이 네모 안에 보이면 넣음
  const T = withBlocks(f), c = okCut(f.cut) ? f.cut : null, inR = (o, r) => { const w = +o.w || 0, h = +o.h || 0;
    if (w <= 0 || h <= 0) { const cx = o.x + w / 2, cy = o.y + h / 2; return cx >= r.x0 && cx <= r.x1 && cy >= r.y0 && cy <= r.y1; }
    const ow = Math.min(o.x + w, r.x1) - Math.max(o.x, r.x0), oh = Math.min(o.y + h, r.y1) - Math.max(o.y, r.y0);
    return ow > 0 && oh > 0 && (ow * oh) / (w * h) >= 0.5; };
  const rOf = new Map(bcut.map(b => { const bb = blockBox(f, b.id); if (!bb) return [b.id, null]; const W = bb.x1 - bb.x0, H = bb.y1 - bb.y0; return [b.id, { x0: bb.x0 + W * b.cut.l, y0: bb.y0 + H * b.cut.t, x1: bb.x0 + W * b.cut.r, y1: bb.y0 + H * b.cut.b }]; }));
  const keep = new Set(T.items.filter(o => o._b && o._b !== BASE ? (!rOf.get(o._b) || inR(o, rOf.get(o._b))) : (!c || inR(o, c))).map(o => String(o.id)));
  return { ...f, items: (f.items || []).filter(o => keep.has(String(o.id))) };
}
function productRows(f) {
  const props = (f.props || []).filter(p => !p.kind || /선반|파이프/.test(p.kind))
    .map(p => ({ x: +p.x || 0, y: +p.y || 0, w: +p.w || 0, h: +p.h || 18, pipe: p.opt === 'Y' || /파이프/.test(p.kind || '') }));
  const levels = [];
  for (const y of props.map(p => p.y).sort((a, b) => a - b)) if (!levels.length || y - levels[levels.length - 1] > 10) levels.push(y);
  // 선반 위 제품: 제품 밑면 ≈ 선반 윗면 / 걸이 제품: 제품 윗면 ≈ 파이프 아랫면. 진열방식(01 걸이 · 02 진열)이 맞는 쪽을 먼저 봄
  const support = it => {
    const cx = (+it.x || 0) + (+it.w || 0) / 2, m = it.data?.displaymethod;
    let best = null;
    for (const p of props) {
      if (cx < p.x - 2 || cx > p.x + p.w + 2) continue;
      let gap = p.pipe ? (+it.y || 0) - (p.y + p.h) : p.y - ((+it.y || 0) + (+it.h || 0));
      if (gap < -8) continue;
      if ((m === '01' && !p.pipe) || (m === '02' && p.pipe)) gap += 30;
      if (!best || gap < best.gap) best = { p, gap };
    }
    return best && best.gap <= 260 ? best.p : null;
  };
  const rows = (f.items || []).map(it => {
    const s = props.length ? support(it) : null;
    const lv = s ? levels.findIndex(y => s.y - y >= 0 && s.y - y <= 10) + 1 : 0;
    return { it, lv, kind: s ? (s.pipe ? '걸이' : '선반') : '' };
  });
  rows.sort((a, b) => props.length
    ? (a.lv || 999) - (b.lv || 999) || (+a.it.x || 0) - (+b.it.x || 0)
    : (+a.it.y || 0) - (+b.it.y || 0) || (+a.it.x || 0) - (+b.it.x || 0));
  let key = null, n = 0;
  rows.forEach(r => { n = r.lv === key ? n + 1 : 1; key = r.lv; r.order = n; });
  return rows;
}
async function exportProducts(pog, fixtures) {
  if (!pog) return;
  try {
    const X = await loadXLSX();
    const grp = g => { // '펜(형태펜)_110_240_130' → 분류 '펜(형태펜)', 사이즈 '110×240×130'
      const p = String(g || '').split('_');
      return p.length >= 4 && p.slice(-3).every(s => /^\d+(\.\d+)?$/.test(s)) ? [p.slice(0, -3).join('_'), p.slice(-3).join('×')] : [g || '', ''];
    };
    const pages = composeFx([...fixtures].sort((a, b) => a.order - b.order));
    // 열 (사용자 양식 20261218): 매대(페이지) · 제품코드 · 제품명 · 팀구분 · 대분류 · 중분류 · 매대명 · 판매가 · 매대고유번호 · 제품규격 · 위치(단 번호)
    // 재고·월평균판매·월평균마진·주문여부는 IT실 양식에서 넣지 말라고 한 칸이라 열도 없음 (사용자). 같은 제품코드는 한 줄로, 매대·매대명·고유번호·위치는 '3, 7'처럼 모두
    const noNum = v => String(v || '').replace(/^\d+\s+/, '').trim(); // '03 개인소품' → 개인소품
    const rows = [], seenCode = new Map(), addU = (arr, v) => { if (v !== '' && v != null && !arr.includes(v)) arr.push(v); };
    pages.forEach((pg, i) => {
      const no = i + 2; // 1번은 표지 (PDF 페이지 번호와 같게)
      for (const f of pg._parts || [pg]) { // 붙인 페이지는 매대마다 따로 계산
        if (!(f.items || []).length) continue;
        const vis = cutVisible(f); // 매대 자르기: 제품 넓이 50% 이상 보이면 넣음 (cutVisible)
        for (const r of productRows(vis)) {
          const it = r.it, [cat, size] = grp(it.group || it.data?.groupname), cd = code8(String(it.code || it.data?.item || '').trim());
          let row = cd && seenCode.get(cd);
          if (!row) {
            row = { cd, name: it.name || '', team: it.pteam || '', big: noNum(it.big), mid: noNum(it.mid), price: Number(it.price || it.data?.amtk) || '', size: size.replace(/×/g, '*'), cat,
              pages: [], md: [], idx: [], lv: [] };
            rows.push(row); if (cd) seenCode.set(cd, row);
          }
          addU(row.pages, no); addU(row.md, displayName(f)); addU(row.idx, String(f.mdidx || '')); addU(row.lv, r.lv || '');
        }
      }
    });
    if (!rows.length) { toast('이 POG에 제품이 없어요'); return; }
    // 팀구분이 빈 제품 (사용자: POG 사이트 '제품추가' 창에서 안 나오는 제품) → 같은 분류 제품이 모두 한 팀일 때만 채움, 나머지는 빈칸 (짐작으로 채우지 않음 · 사용자)
    const byCat = new Map();
    for (const r of rows) if (r.cat && r.team) { const c = byCat.get(r.cat) || new Set(); c.add(r.team); byCat.set(r.cat, c); }
    let guessN = 0;
    for (const r of rows) if (!r.team) { const c = byCat.get(r.cat); if (c && c.size === 1) { r.team = [...c][0]; guessN++; } }
    const dupN = rows.filter(r => r.pages.length > 1).length, noMid = rows.filter(r => !r.team).length;
    const j = a => a.length > 1 ? a.join(', ') : (a[0] ?? '');
    const head = ['매대', '제품코드', '제품명', '팀구분', '대분류', '중분류', '매대명', '판매가', '매대고유번호', '제품규격', '위치'];
    const body = rows.map(r => [j(r.pages), r.cd, r.name, r.team, r.big, r.mid, j(r.md), r.price, j(r.idx), r.size, j(r.lv)]);
    const ws = X.utils.aoa_to_sheet([head, ...body]);
    ws['!cols'] = [6, 11, 40, 12, 12, 12, 24, 9, 13, 14, 6].map(wch => ({ wch }));
    body.forEach((_, i) => ['B', 'I'].forEach(c => { const k = c + (i + 2); if (ws[k]) ws[k].t = 's'; })); // 제품코드·고유번호는 글자로 (앞의 0이 안 빠지게)
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, ws, '제품리스트');
    X.writeFile(wb, fileName(pog, '제품리스트', 'xlsx'));
    toast(`엑셀을 저장했어요 · 제품 ${body.length}개` + (dupN ? ` · 여러 매대에 있는 제품 ${dupN}개는 한 줄로 합쳤어요` : '') + (guessN ? ` · 팀구분이 빈 제품 ${guessN}개는 같은 분류 제품이 모두 같은 팀이라 그 팀으로 채웠어요` : '') + (noMid ? ` · 팀을 알 수 없는 제품 ${noMid}개는 빈칸이에요` : ''));
  } catch (e) { toast(e.message); }
}
$('#ed-products').onclick = () => { if (state.currentPog?.status !== 'final') { alert('제품리스트 엑셀은 최종 POG 내보내기를 한 뒤에 받을 수 있어요.'); return; } exportProducts(state.currentPog, [...state.fixtures.values()]); };
$('#vw-products').onclick = () => exportProducts(state.viewer.pog, state.viewer.fixtures);
// 관리자용: 이 POG 제품 중 바코드 등록이 안 된 제품코드만 엑셀로 (바코드 업로드 양식과 같은 열: 제품코드 · 바코드 · 제품명)
async function exportNoBarcode(pog, fixtures) {
  if (!pog) return;
  const names = new Map();
  for (const f of fixtures) if (f.kind !== 'free') for (const it of f.items || []) { const c = code8(String(it.code || '').trim()); if (c && !names.has(c)) names.set(c, it.name || ''); }
  if (!names.size) { alert('이 POG에 제품이 없어요.'); return; }
  const b = $('#vw-nobc'), t0 = b.textContent; b.disabled = true; b.textContent = '확인하는 중…';
  try {
    const codes = [...names.keys()], has = new Set();
    for (let i = 0; i < codes.length; i += 30) { // 한 번에 30개씩 (Firestore 'in' 한도)
      const part = codes.slice(i, i + 30);
      const snap = await getDocs(query(collection(db, 'barcodes'), where('code', 'in', part)));
      snap.docs.forEach(d => { const c = String(d.data().code); if (part.includes(c)) has.add(c); });
      b.textContent = `확인하는 중… ${Math.min(codes.length, i + 30)} / ${codes.length}`;
    }
    const miss = codes.filter(c => !has.has(c)).sort();
    if (!miss.length) { alert(`이 POG의 제품 ${codes.length.toLocaleString()}종 모두 바코드가 등록돼 있어요.`); return; }
    const X = await loadXLSX(), ws = X.utils.aoa_to_sheet([['제품코드', '바코드', '제품명'], ...miss.map(c => [c, '', names.get(c)])]);
    miss.forEach((_, i) => { const k = 'A' + (i + 2); if (ws[k]) ws[k].t = 's'; }); // 앞의 0이 안 빠지게 글자로
    ws['!cols'] = [{ wch: 12 }, { wch: 16 }, { wch: 36 }];
    const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, '바코드');
    X.writeFile(wb, fileName(pog, '바코드없음', 'xlsx'));
    toast(`바코드 없는 제품 ${miss.length.toLocaleString()}종 (전체 ${codes.length.toLocaleString()}종 중). 바코드 칸을 채워서 바코드 등록에 올리면 돼요`);
  } catch (e) { alert('만들지 못했어요: ' + (e.code || e.message)); }
  finally { b.disabled = false; b.textContent = t0; }
}
/* ---------- POG 사이트에서 다시 가져오기 (POG팀이 일부 매대만 고쳤을 때) ----------
   고유번호(mdidx)로 이 POG의 페이지를 찾아 제품·집기 모양만 최신으로 바꾼다.
   매대명·매대 타입·고리·이외집기·메모·사진·메모 상자는 그대로. 선반/파이프 칸은 손대지 않았을 때만 새 값으로.
   칸 수가 늘면 페이지를 그 뒤에 추가, 줄면 남는 페이지를 지움(미리보기에서 알려줌). 처음 보는 매대는 맨 뒤에 추가. */
/* '다시 가져오기'를 누르면 두 가지 (사용자):
   대체하기 = 지금 보고 있는 페이지를 새로 읽은 매대(여러 개면 골라서)로 바꿈. 매대명·매대 타입·고리·이외집기·메모 상자·도면 연결은 그대로
   추가하기 = 새로 읽은 매대를 맨 뒤에 페이지로 추가
   (예전 방식: 고유번호로 이 POG의 매대를 찾아 한꺼번에 최신으로 = openRegrabAuto) */
function openRegrab(hintFx) {
  const pog = state.currentPog; if (!pog) return;
  if (!state.edEditable) { toast(pog.status === 'final' ? '최종 POG예요. 잠금 해제한 뒤 다시 가져올 수 있어요' : '편집 권한이 없어요'); return; }
  const cur = hintFx || state.fixtures.get(state.edActive);
  const canRep = cur && cur.kind !== 'free';
  const close = modal(h('div', { class: 'rg-pick' },
    h('h3', {}, 'POG 사이트에서 다시 가져오기'),
    h('p', { class: 'mut' }, '어떻게 가져올까요?'),
    h('div', { class: 'rg-opts' },
      h('button', { class: 'rg-opt', disabled: !canRep, onclick: () => { close(); grabPaste('replace', cur); } },
        h('b', {}, '↻ 대체하기'), h('span', {}, canRep ? `지금 보고 있는 페이지 '${displayName(cur)}'를 새로 읽은 매대로 바꿔요. 매대명·매대 타입·고리·이외집기·메모 상자는 그대로예요.` : '바꿀 매대 페이지를 먼저 보고 눌러주세요 (표지·추가 페이지는 바꿀 수 없어요).')),
      h('button', { class: 'rg-opt', onclick: () => { close(); grabPaste('multi', null); } },
        h('b', {}, '↻ 여러 페이지 대체하기'), h('span', {}, '새로 읽은 매대마다 바꿀 페이지를 골라 한꺼번에 대체해요. 대체하기와 똑같이 POG 사이트 모양 그대로 들어와요.')),
      h('button', { class: 'rg-opt', onclick: () => { close(); grabPaste('add', null); } },
        h('b', {}, '+ 추가하기'), h('span', {}, '새로 읽은 매대를 맨 뒤에 새 페이지로 넣어요.'))),
    h('p', { class: 'mut rg-auto' }, h('a', { href: '#', onclick: e => { e.preventDefault(); close(); openRegrabAuto(hintFx); } }, '고유번호로 여러 매대를 한꺼번에 최신으로 바꾸기 (예전 방식)'))));
}
// 북마클릿 결과 붙여넣기 → 읽은 매대(칸)마다 페이지 후보
function grabPaste(mode, target) {
  const pog = state.currentPog;
  const ta = h('textarea', { class: 'import-ta', placeholder: '여기에 붙여넣기 (Ctrl+V)' });
  const go = h('button', { class: 'btn primary' }, '다음');
  const close = modal(h('div', {},
    h('h3', {}, mode === 'replace' ? `대체하기 · '${displayName(target)}'` : mode === 'multi' ? '여러 페이지 대체하기' : '매대 추가하기'),
    h('ol', { class: 'steps' },
      h('li', {}, "POG 사이트 매대 목록에서 가져올 매대를 체크하고 '고유번호복사'를 누르세요."),
      h('li', {}, "아래 '🔢 고유번호로 불러오기' 칸에 붙여넣고 아이디·비밀번호·key를 넣은 뒤 '불러오기'를 누르세요."),
      h('li', {}, "불러온 내용이 그 아래 칸에 들어가면 '다음'를 누르세요.")),
    apiBox(ta), ta, h('p', { class: 'mut' }, '매대 밖에 빼둔 제품은 가져오지 않아요.'),
    h('div', { class: 'modal-act' }, go)));
  go.onclick = () => {
    let data;
    try { data = JSON.parse(ta.value.trim()); } catch { toast('붙여넣은 내용이 올바르지 않아요'); return; }
    if (!data || data.source !== 'pog.artbox.kr' || !Array.isArray(data.fixtures) || !data.fixtures.length) { toast('POG 데이터가 아니에요'); return; }
    const cands = [];
    data.fixtures.forEach((f, i) => {
      if (!(f.items || []).length && !(f.props || []).length && !(f.panels || []).length) return;
      cands.push(...pagesFromGrab(f, i).pages.filter(p => (p.items || []).length));
    });
    if (!cands.length) { toast('제품이 있는 매대가 없어요'); return; }
    const warn = data.storeCode && pog.storeCode && String(data.storeCode) !== String(pog.storeCode)
      ? `매장이 달라요. 붙여넣은 데이터: ${data.storeName} (${data.storeCode}) / 이 POG: ${pog.storeName} (${pog.storeCode})` : teamWarn(pog, data);
    close(); if (mode === 'multi') grabMulti(cands, warn); else grabChoose(mode, target, cands, warn);
  };
}
// 다른 팀 매대가 섞여 있으면 알려줌 (국내: POG 하나 = 팀 하나)
function teamWarn(pog, data) {
  const t = pogTeam(pog); if (!t) return '';
  const others = [...new Set(data.fixtures.map(f => catName(f.teamName)).filter(x => x && x !== t))];
  return others.length ? `이 POG는 '${t}' 팀이에요. 붙여넣은 데이터에 다른 팀 매대가 있어요: ${others.join(', ')}` : '';
}
const candName = p => p.mdName + (p.bayCount > 1 ? ` (${p.bayNo}/${p.bayCount})` : '');
// 후보 고르기: 대체하기는 하나, 추가하기는 여러 개 (체크)
function grabChoose(mode, target, cands, warn) {
  const pog = state.currentPog, rep = mode === 'replace';
  const exist = new Set(sortedFx().filter(x => x.kind !== 'free').map(x => x.mdidx + '|' + (x.bayNo || 1)));
  let pick = rep ? 0 : null;
  const sel = new Set(rep ? [] : cands.map((_, i) => i));
  const go = h('button', { class: 'btn primary' }, rep ? '이 매대로 바꾸기' : '');
  const paint = () => {
    rows.forEach((r, i) => r.classList.toggle('on', rep ? pick === i : sel.has(i)));
    if (!rep) { go.textContent = `${sel.size}장 맨 뒤에 추가하기`; go.disabled = !sel.size; }
  };
  const rows = cands.map((p, i) => {
    const r = h('label', { class: 'rg-cand' },
      h('input', { type: rep ? 'radio' : 'checkbox', name: 'rgc', checked: rep ? i === 0 : true, onchange: e => { if (rep) pick = i; else e.target.checked ? sel.add(i) : sel.delete(i); paint(); } }),
      h('div', { class: 'rg-th' }, buildCanvas(p, 96, 72, null, { lazy: true })),
      h('div', {}, h('b', {}, candName(p)), h('div', { class: 'mut' }, `제품 ${p.items.length}개 · ${catName(p.teamName)}` + (!rep && exist.has(p.mdidx + '|' + p.bayNo) ? ' · 이미 이 POG에 있는 매대예요' : ''))));
    return r;
  });
  const close = modal(h('div', {},
    h('h3', {}, rep ? `'${displayName(target)}'를 어느 매대로 바꿀까요?` : '추가할 매대를 고르세요'),
    warn ? h('p', { class: 'err' }, warn) : null,
    rep ? h('p', { class: 'mut' }, `지금 제품 ${(target.items || []).length}개 → 고른 매대의 제품으로 바뀌어요. 매대 나누기 묶음·옮긴 위치·크기는 처음 상태로 돌아가요. Ctrl+Z로 되돌릴 수 있어요.`) : null,
    h('div', { class: 'rg-list' }, ...rows),
    h('div', { class: 'modal-act' }, go)), { wide: true });
  paint();
  go.onclick = async () => {
    go.disabled = true;
    try {
      if (rep) await replaceWithGrab(pog, target, cands[pick]);
      else await addGrabPages(pog, cands.filter((_, i) => sel.has(i)));
      close();
    } catch (e) { toast('가져오기 실패: ' + (e.code || e.message)); go.disabled = false; }
  };
}
/* 다시 가져오기에서 붙여넣은 매대(다른 페이지·POG에서 잘라 붙인 묶음, 예: 포맥스 그림)는 그대로 (사용자).
   붙여넣은 묶음 = pasted 표시가 있거나, 묶음 안 제품·집기가 새로 읽은 매대에 하나도 없는 것(예전에 붙인 것). 그 페이지 안에서 나눈 묶음은 새 매대와 같은 제품이라 예전처럼 새로 */
function keepPasted(o, pg) {
  const fresh = new Set([...(pg.items || []), ...(pg.props || [])].map(x => String(x.id)));
  // 예전에 붙인 것(pasted 표시 없음)은 제품 id뿐 아니라 제품코드도 새 매대에 하나도 없을 때만 (사용자: 그 페이지에서 나눈 묶음이 POG 사이트 id가 바뀌면 붙인 것으로 잘못 남아 찢어져 보였음)
  const fCodes = new Set((pg.items || []).map(x => String(x.code || '')).filter(Boolean)), codeOf = new Map((o.items || []).map(x => [String(x.id), String(x.code || '')]));
  const bl = (o.blocks || []).filter(b => { const ids = [...(b.items || []), ...(b.props || [])].map(String); return ids.length && (b.pasted || (ids.every(id => !fresh.has(id)) && (b.items || []).every(id => !fCodes.has(codeOf.get(String(id)) || '')))); });
  if (!bl.length) return null;
  const iIds = new Set(bl.flatMap(b => (b.items || []).map(String))), pIds = new Set(bl.flatMap(b => (b.props || []).map(String)));
  const items = (o.items || []).filter(x => iIds.has(String(x.id))), props = (o.props || []).filter(x => pIds.has(String(x.id)));
  return { blocks: bl, items, props, itemZ: Object.fromEntries(Object.entries(o.itemZ || {}).filter(([k]) => iIds.has(k))), frame: cvBox({ items: pg.items, props: pg.props, panels: pg.panels }) };
}
async function replaceWithGrab(pog, o, pg, { ug = null, quiet = false } = {}) {
  await flushWrites();
  const patch = {
    mdidx: pg.mdidx, mdName: pg.mdName, teamName: pg.teamName, bayNo: pg.bayNo, bayCount: pg.bayCount,
    items: pg.items, props: pg.props, panels: pg.panels, board: pg.board || null, src: pg.src || null, outsideItems: [],
    itemCount: pg.itemCount, shelfCount: pg.shelfCount, pipeCount: pg.pipeCount,
    itemZ: {}, blocks: [], base: null, frame: null, cut: null,
  };
  const kp = keepPasted(o, pg); // 붙여넣은 매대(포맥스 그림 등)는 남김
  if (kp) Object.assign(patch, { items: [...pg.items, ...kp.items], props: [...pg.props, ...kp.props], blocks: kp.blocks, itemZ: kp.itemZ, frame: kp.frame });
  if (!o.spManual && (spIsAuto(spRowsRaw(o), o) || !spRowsRaw(o).length)) { patch.shelfPipe = pg.shelfPipe; patch.sp = pg.sp; } // 직접 고친(지운) 선반/파이프는 그대로
  track(pog.id, o.id, Object.keys(patch), ug || undoGroup());
  await updateDoc(doc(db, 'pogs', pog.id, 'fixtures', o.id), { ...patch, regrabbedAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: me() });
  const t = catName(pg.teamName); if (t && !(pog.teams || []).includes(t)) updateDoc(doc(db, 'pogs', pog.id), { teams: arrayUnion(t) }).catch(() => { });
  if (!quiet) toast(`'${displayName(o)}' 페이지를 '${candName(pg)}' 매대로 바꿨어요`);
}
/* 여러 페이지 대체하기 (사용자: 대체하기를 여러 매대 한꺼번에. 고유번호 방식은 이상하게 가져올 때가 있음)
   새로 읽은 매대(칸)마다 바꿀 페이지를 고름. 처음 고른 값 = 같은 고유번호·같은 칸 번호 → 같은 고유번호 → 제품코드가 가장 많이 겹치는 페이지(30% 이상), 없으면 '안 바꿈'.
   한 페이지를 두 번 고르면 막음. 적용 = 페이지마다 replaceWithGrab(대체하기와 같음), '맨 뒤에 추가'는 addGrabPages. Ctrl+Z 한 번에 대체한 페이지 모두 되돌림 */
function grabMulti(cands, warn) {
  const pog = state.currentPog, pages = sortedFx().filter(x => x.kind !== 'free');
  const NONE = '', ADD = '__add';
  const codes = fx => new Set((fx.items || []).map(it => String(it.code || '')).filter(Boolean));
  const overlap = (a, b) => { const A = codes(a), B = codes(b); if (!A.size || !B.size) return 0; let n = 0; A.forEach(c => { if (B.has(c)) n++; }); return n / Math.max(A.size, B.size); };
  const used = new Set();
  const guess = p => {
    const free = pages.filter(x => !used.has(x.id));
    let t = free.find(x => x.mdidx === p.mdidx && (x.bayNo || 1) === (p.bayNo || 1))
      || (free.filter(x => x.mdidx === p.mdidx).length === 1 ? free.find(x => x.mdidx === p.mdidx) : null);
    if (!t) { let best = 0; free.forEach(x => { const o = overlap(p, x); if (o > best) { best = o; t = x; } }); if (best < 0.3) t = null; }
    if (t) used.add(t.id);
    return t ? t.id : (pages.some(x => x.mdidx === p.mdidx) ? NONE : ADD);
  };
  const choice = cands.map(guess);
  const go = h('button', { class: 'btn primary' }, '');
  const err = h('p', { class: 'err' });
  const paint = () => {
    const ids = choice.filter(c => c && c !== ADD), dup = ids.filter((c, i) => ids.indexOf(c) !== i);
    rows.forEach((r, i) => r.el.classList.toggle('dup', !!choice[i] && dup.includes(choice[i])));
    const nRep = ids.length, nAdd = choice.filter(c => c === ADD).length;
    err.textContent = dup.length ? `같은 페이지를 두 번 골랐어요: ${[...new Set(dup)].map(id => displayName(state.fixtures.get(id))).join(', ')}` : '';
    go.textContent = `${nRep}장 대체` + (nAdd ? ` · ${nAdd}장 맨 뒤에 추가` : '') + '하기';
    go.disabled = !!dup.length || !(nRep + nAdd);
  };
  const oldTh = id => { const fx = id && id !== ADD ? state.fixtures.get(id) : null; return fx ? buildCanvas(fx, 96, 72, null, { lazy: true }) : h('div', { class: 'rg-none' }, id === ADD ? '새 페이지' : '—'); };
  const rows = cands.map((p, i) => {
    const sel = h('select', { class: 'rg-sel' },
      h('option', { value: NONE }, '— 안 바꿈 —'), h('option', { value: ADD }, '+ 맨 뒤에 새 페이지로 추가'),
      ...pages.map(x => h('option', { value: x.id }, `${displayName(x)}${x.bayCount > 1 ? ` (${x.bayNo}/${x.bayCount})` : ''} · 제품 ${(x.items || []).length}개`)));
    sel.value = choice[i];
    const th2 = h('div', { class: 'rg-th' }, oldTh(choice[i]));
    sel.onchange = () => { choice[i] = sel.value; th2.replaceChildren(oldTh(sel.value)); paint(); };
    const el = h('div', { class: 'rg-cand rg-multi' },
      h('div', { class: 'rg-th' }, buildCanvas(p, 96, 72, null, { lazy: true })),
      h('div', { class: 'rg-mid' }, h('b', {}, candName(p)), h('div', { class: 'mut' }, `새 제품 ${p.items.length}개 · ${catName(p.teamName)}`), h('div', { class: 'rg-to' }, '→ 바꿀 페이지 ', sel)),
      th2);
    return { el };
  });
  const close = modal(h('div', {},
    h('h3', {}, '여러 페이지 대체하기'),
    warn ? h('p', { class: 'err' }, warn) : null,
    h('p', { class: 'mut' }, "왼쪽 = 새로 읽은 매대, 오른쪽 = 지금 페이지. 바꿀 페이지가 맞는지 보고 고쳐 주세요. 대체하기와 같아요: 매대명·매대 타입·고리·이외집기·메모 상자는 그대로, 매대 나누기 묶음·옮긴 위치·크기·자르기는 처음 상태로. Ctrl+Z로 한꺼번에 되돌릴 수 있어요."),
    h('div', { class: 'rg-list' }, ...rows.map(r => r.el)), err,
    h('div', { class: 'modal-act' }, go)), { wide: true });
  paint();
  go.onclick = async () => {
    go.disabled = true; const t0 = go.textContent;
    try {
      const ug = undoGroup(), adds = [];
      let n = 0;
      for (let i = 0; i < cands.length; i++) {
        const c = choice[i]; if (!c) continue;
        if (c === ADD) { adds.push(cands[i]); continue; }
        const o = state.fixtures.get(c); if (!o) continue;
        go.textContent = `대체하는 중… ${++n}`;
        await replaceWithGrab(pog, o, cands[i], { ug, quiet: true });
      }
      if (adds.length) await addGrabPages(pog, adds);
      toast(`페이지 ${n}장을 대체했어요` + (adds.length ? ` · ${adds.length}장 추가` : ''));
      close();
    } catch (e) { toast('대체 실패: ' + (e.code || e.message)); go.disabled = false; go.textContent = t0; }
  };
}
async function addGrabPages(pog, pages) {
  await flushWrites();
  const all = sortedFx(), ids = new Set(all.map(x => x.id)), g = undoGroup();
  const freeId = id => { let v = id; while (ids.has(v)) v = `${id}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 4)}`; ids.add(v); return v; };
  let end = Math.max(0, ...all.map(x => x.order)), first = null;
  const b = writeBatch(db);
  for (const { id, ...rest } of pages) {
    const nid = freeId(id); first = first || nid;
    track(pog.id, nid, 'new', g);
    b.set(doc(db, 'pogs', pog.id, 'fixtures', nid), { order: ++end, ...rest, headerName: '', fixtureType: '', hookType: '', hookCount: '', hooks: [], otherFixtures: '', memo: '', photos: [], notes: [], createdAt: serverTimestamp(), createdBy: me() });
  }
  await b.commit();
  const teams = [...new Set(pages.map(p => catName(p.teamName)).filter(t => t && !(pog.teams || []).includes(t)))];
  await updateDoc(doc(db, 'pogs', pog.id), { fixtureCount: all.length + pages.length, updatedAt: serverTimestamp(), ...(teams.length ? { teams: arrayUnion(...teams) } : {}) });
  toast(`매대 페이지 ${pages.length}장을 맨 뒤에 추가했어요`);
  setTimeout(() => { state.pageEls.get(first)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); setEdActive(first); }, 400);
}
function openRegrabAuto(hintFx) {
  const pog = state.currentPog; if (!pog) return;
  if (!state.edEditable) { toast(pog.status === 'final' ? '최종 POG예요. 잠금 해제한 뒤 다시 가져올 수 있어요' : '편집 권한이 없어요'); return; }
  const ta = h('textarea', { class: 'import-ta', placeholder: '여기에 붙여넣기 (Ctrl+V)' });
  const go = h('button', { class: 'btn primary' }, '미리보기');
  const close = modal(h('div', {},
    h('h3', {}, 'POG 사이트에서 다시 가져오기'),
    h('p', { class: 'mut' }, '이미 입력한 매대명·매대 타입·고리·이외집기·메모·사진·메모 상자는 그대로 두고, 제품과 집기만 최신으로 바꿔요.'),
    h('ol', { class: 'steps' },
      h('li', {}, "POG 사이트 매대 목록에서 가져올 매대를 체크하고 '고유번호복사'를 누르세요."),
      h('li', {}, "아래 '🔢 고유번호로 불러오기' 칸에 붙여넣고 아이디·비밀번호·key를 넣은 뒤 '불러오기'를 누르세요."),
      h('li', {}, "불러온 내용이 그 아래 칸에 들어가면 '미리보기'를 누르세요.")),
    apiBox(ta), ta, h('p', { class: 'mut' }, '매대 밖에 빼둔 제품은 가져오지 않아요.'),
    h('div', { class: 'modal-act' }, go)));
  go.onclick = () => {
    let data;
    try { data = JSON.parse(ta.value.trim()); } catch { toast('붙여넣은 내용이 올바르지 않아요'); return; }
    if (!data || data.source !== 'pog.artbox.kr' || !Array.isArray(data.fixtures) || !data.fixtures.length) { toast('POG 데이터가 아니에요'); return; }
    close(); showRegrabPreview(pog, planRegrab(pog, data));
  };
}
const countDiff = (a, b) => { const m = new Map(); b.forEach(x => m.set(x, (m.get(x) || 0) + 1)); let n = 0; a.forEach(x => { const c = m.get(x) || 0; if (c) m.set(x, c - 1); else n++; }); return n; };
function planRegrab(pog, data) {
  const all = sortedFx();
  const plan = { rows: [], updates: [], creates: [], deletes: [], adds: [], warn: '' };
  if (data.storeCode && pog.storeCode && String(data.storeCode) !== String(pog.storeCode))
    plan.warn = `매장이 달라요. 붙여넣은 데이터: ${data.storeName} (${data.storeCode}) / 이 POG: ${pog.storeName} (${pog.storeCode})`;
  else plan.warn = teamWarn(pog, data);
  data.fixtures.forEach((f, i) => {
    if (!(f.items || []).length && !(f.props || []).length && !(f.panels || []).length) return; // 빈 줄
    const { pages } = pagesFromGrab(f, i);
    const old = all.filter(x => x.kind !== 'free' && x.mdidx === String(f.mdidx)).sort((a, b) => (a.bayNo || 1) - (b.bayNo || 1));
    if (!old.length) { plan.adds.push(...pages); plan.rows.push({ name: f.mdName, text: `새 매대 · 페이지 ${pages.length}장을 맨 뒤에 추가` }); return; }
    const oc = old.flatMap(x => (x.items || []).map(it => it.code)), nc = pages.flatMap(p => p.items.map(it => it.code));
    const add = countDiff(nc, oc), del = countDiff(oc, nc);
    let text = `제품 ${oc.length} → ${nc.length}` + (add || del ? ` (추가 ${add} · 빠짐 ${del})` : ' (같은 제품, 위치만 새로)');
    if (old.length !== pages.length) text += ` · 칸 ${old.length} → ${pages.length}`;
    plan.rows.push({ name: f.mdName, text });
    pages.forEach((pg, k) => old[k] ? plan.updates.push({ o: old[k], pg }) : plan.creates.push({ after: old[old.length - 1], pg }));
    old.slice(pages.length).forEach(o => plan.deletes.push(o));
  });
  return plan;
}
function showRegrabPreview(pog, plan) {
  const nothing = !plan.updates.length && !plan.creates.length && !plan.adds.length && !plan.deletes.length;
  const go = h('button', { class: 'btn primary', disabled: nothing }, '적용하기');
  const close = modal(h('div', {},
    h('h3', {}, '다시 가져오기 미리보기'),
    plan.warn ? h('p', { class: 'err' }, plan.warn) : null,
    h('ul', { class: 'imp-sum' }, ...plan.rows.map(r => h('li', {}, h('b', {}, r.name), ` · ${r.text}`))),
    plan.deletes.length ? h('p', { class: 'err' }, `칸이 줄어서 페이지 ${plan.deletes.length}장(${plan.deletes.map(displayName).join(', ')})을 지워요. 그 페이지의 입력 내용·메모도 함께 지워져요.`) : null,
    h('p', { class: 'mut' }, '매대명·매대 타입·고리·이외집기·메모·사진·메모 상자는 그대로예요. 메모 상자 위치가 새 제품과 안 맞으면 옮겨주세요.'),
    h('div', { class: 'modal-act' }, go)));
  go.onclick = async () => {
    go.disabled = true; go.textContent = '적용 중…';
    try { await applyRegrab(pog, plan); close(); }
    catch (e) { toast('다시 가져오기 실패: ' + e.message); go.disabled = false; go.textContent = '적용하기'; }
  };
}
async function applyRegrab(pog, plan) {
  await flushWrites(); clearUndo();
  const all = sortedFx(), ids = new Set(all.map(x => x.id));
  const freeId = id => { let v = id; while (ids.has(v)) v = `${id}_${Date.now().toString(36)}`; ids.add(v); return v; };
  const blank = { headerName: '', fixtureType: '', hookType: '', hookCount: '', hooks: [], otherFixtures: '', memo: '', photos: [], notes: [] };
  let b = writeBatch(db), n = 0;
  const flush = async () => { if (n) { await b.commit(); b = writeBatch(db); n = 0; } };
  const put = async (fn) => { fn(); if (++n >= 400) await flush(); };
  for (const { o, pg } of plan.updates) {
    const keep = new Set(pg.items.map(it => String(it.id)));
    const patch = {
      items: pg.items, props: pg.props, panels: pg.panels, board: pg.board || null, src: pg.src || null, outsideItems: [],
      mdName: pg.mdName, teamName: pg.teamName, bayNo: pg.bayNo, bayCount: pg.bayCount,
      itemCount: pg.itemCount, shelfCount: pg.shelfCount, pipeCount: pg.pipeCount,
      // '대체'와 같게 (사용자: 한꺼번에 최신으로 했더니 예전 묶음·원래 매대 크기가 남아 매대가 찢어져 보였음) → 그 페이지에서 나눈 묶음·원래 매대 옮김/크기·자르기·앞뒤 순서는 지우고 POG 사이트 모양 그대로
      itemZ: {}, blocks: [], base: null, frame: null, cut: null,
      regrabbedAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: me(),
    };
    { const kp = keepPasted(o, pg); // 붙여넣은 매대(포맥스 그림 등)는 남김
      if (kp) Object.assign(patch, { items: [...pg.items, ...kp.items], props: [...pg.props, ...kp.props], blocks: kp.blocks, itemZ: kp.itemZ, frame: kp.frame }); }
    // 선반/파이프: 손대지 않았을 때만 새 수로
    if (!o.spManual && (spIsAuto(spRowsRaw(o), o) || !spRowsRaw(o).length)) { patch.shelfPipe = pg.shelfPipe; patch.sp = pg.sp; } // 직접 고친(지운) 선반/파이프는 그대로
    await put(() => b.update(doc(db, 'pogs', pog.id, 'fixtures', o.id), patch));
  }
  // 칸이 늘어난 매대: 그 매대 마지막 페이지 바로 뒤에 끼워 넣기
  const lastOrder = new Map();
  for (const { after, pg } of plan.creates) {
    const prev = lastOrder.get(after.id) ?? after.order;
    const next = all.find(x => x.order > prev && x.id !== after.id);
    const order = next ? (prev + next.order) / 2 : prev + 1;
    lastOrder.set(after.id, order);
    const { id, ...rest } = pg;
    await put(() => b.set(doc(db, 'pogs', pog.id, 'fixtures', freeId(id)), { order, ...rest, ...blank }));
  }
  let end = Math.max(0, ...all.map(x => x.order));
  for (const pg of plan.adds) {
    const { id, ...rest } = pg;
    await put(() => b.set(doc(db, 'pogs', pog.id, 'fixtures', freeId(id)), { order: ++end, ...rest, ...blank }));
  }
  for (const o of plan.deletes) {
    for (const ph of [...(o.photos || []), ...(o.notes || []).filter(x => x.path && !x.shared)]) { try { await deleteObject(sRef(st, ph.path)); } catch { } } // 같이 쓰는 사진은 남김
    await put(() => b.delete(doc(db, 'pogs', pog.id, 'fixtures', o.id)));
  }
  await flush();
  const total = plan.updates.length + plan.creates.length + plan.adds.length;
  await updateDoc(doc(db, 'pogs', pog.id), { fixtureCount: all.length + plan.creates.length + plan.adds.length - plan.deletes.length, updatedAt: serverTimestamp() });
  toast(`페이지 ${total}장을 최신으로 바꿨어요` + (plan.deletes.length ? ` · ${plan.deletes.length}장 삭제` : ''));
}
$('#ed-regrab').onclick = () => openRegrab(null);

/* ---------- 매장 등록 ----------
   stores/{id}: code(지점코드 = POG 사이트 매장코드), branch(지점명), openDate(오픈 예정일). 도면은 drawings/{같은 id}
   (국내용: 파트너 이름 칸은 없앰 · 사용자. 예전에 넣은 partner는 지점명이 비었을 때만 씀) */
const storeName = st => st ? (st.branch || st.partner || '').trim() : '';
// 매장 구분 (사용자): '' 자동(오픈일대로 오픈 예정·오픈 완료, 오픈일 없으면 TEST) · test = TEST 매장(도면 없이 POG만) · plan = 기획매대(따로 칸, 도면 없이 POG만)
// 매장 등록 '구분' 칸(stores.kind). 칸을 아직 안 고른 매장은 아래 이름·코드로 (사용자가 정해 준 매장)
const TEST_STORES = ['수유점(구)', '천호현대점', '천호점(구)'], PLAN_STORES = ['172301'];
function storeKind(st, p) {
  if (st?.kind) return st.kind === 'auto' ? '' : st.kind;
  if (PLAN_STORES.includes(String(st?.code || p?.storeCode || '').trim())) return 'plan';
  const n = [storeName(st), p && pogStore(p)].filter(Boolean).map(x => String(x).replace(/\s+/g, ''));
  return n.some(x => TEST_STORES.some(t => x.includes(t))) ? 'test' : '';
}
const storeForPog = pog => pog && (state.stores.find(x => x.id === pog.storeId) || state.stores.find(x => String(x.code).trim() === String(pog.storeCode || '').trim()));
// 도면 문서에 매장 정보 (매장 계정은 매장 목록을 못 읽어서 이름도 같이 둠)
const dwStoreInfo = st => ({ storeCode: st?.code || '', storeName: storeName(st), branch: storeName(st) });
// 제품 찾기 매장 이름: '업체 (매장명)' (사용자)
const partnerBranch = (partner, branch) => branch || partner || ''; // 국내용: 지점명만
// 매장 삭제: 이 매장의 POG(매장코드가 같거나 이어진 것)·도면을 모두 지움. '매장 삭제하겠습니다'를 똑같이 써야 지워짐
const STORE_DEL_WORD = '매장 삭제하겠습니다';
function deleteStoreAll(st) {
  const pogs = state.pogs.filter(p => p.storeId === st.id || (st.code && String(p.storeCode || '').trim() === String(st.code).trim()));
  const d = state.dwMap.get(st.id);
  const inp = h('input', { class: 'del-confirm', placeholder: STORE_DEL_WORD, autocomplete: 'off' });
  const go_ = h('button', { class: 'btn danger', disabled: true }, '모두 삭제');
  inp.addEventListener('input', () => { go_.disabled = inp.value.trim() !== STORE_DEL_WORD; });
  const close = modal(h('div', { class: 'del-box' },
    h('h3', {}, `'${storeName(st)}' (${st.code}) 매장 삭제`),
    h('p', {}, '아래가 모두 함께 지워지고 되돌릴 수 없어요.'),
    h('ul', { class: 'steps' },
      h('li', {}, '매장 정보'),
      h('li', {}, pogs.length ? `POG ${pogs.length}개 (모든 페이지·메모 사진): ${pogs.map(p => `${pogTitle(p)}${p.status === 'final' ? ' (최종)' : ' (작성 중)'}`).join(', ')}` : 'POG 없음'),
      h('li', {}, d?.latestNo ? `도면 (ver.${d.latestNo}까지 모든 버전·파일)` : '도면 없음')),
    h('p', {}, '지우려면 아래 칸에 ', h('b', {}, STORE_DEL_WORD), '를 똑같이 써주세요.'),
    inp, h('div', { class: 'modal-act' }, go_)));
  inp.focus();
  go_.onclick = async () => {
    if (inp.value.trim() !== STORE_DEL_WORD) return;
    go_.disabled = true; inp.disabled = true;
    try {
      for (const [i, p] of pogs.entries()) { go_.textContent = `POG 지우는 중… (${i + 1}/${pogs.length})`; if (state.currentPog?.id === p.id) closePog(); await deletePogAll(p.id); }
      if (d) { go_.textContent = '도면 지우는 중…'; if (dw.id === st.id) closeDw(); await deleteDrawingAll(st.id); }
      await deleteDoc(doc(db, 'stores', st.id));
      close(); toast(`매장을 삭제했어요 · POG ${pogs.length}개${d ? ' · 도면' : ''}도 함께 지웠어요`);
    } catch (e) { alert('지우다가 멈췄어요: ' + (e.code || e.message) + '\n다시 누르면 남은 것을 이어서 지워요.'); go_.textContent = '모두 삭제'; go_.disabled = false; inp.disabled = false; }
  };
}
function renderStores() {
  const body = $('#st-body'); if (!body) return;
  const ed = canEdit('stores');
  body.innerHTML = '';
  if (!state.stores.length) { body.append(h('tr', {}, h('td', { colspan: 7, class: 'mut pad' }, '등록된 매장이 없어요.'))); return; }
  for (const st of state.stores) {
    const inp = (f, type = 'text') => {
      const el = h('input', { type, value: st[f] || '', disabled: !ed });
      el.addEventListener('change', async () => {
        const v = el.value.trim();
        if (f === 'code' && state.stores.some(x => x.id !== st.id && String(x.code) === v)) { toast('이미 있는 지점코드예요'); el.value = st.code; return; }
        await updateDoc(doc(db, 'stores', st.id), { [f]: v, updatedAt: serverTimestamp(), updatedBy: me() }); toast('수정했어요');
      });
      return el;
    };
    const d = state.dwMap.get(st.id);
    const fin = d && dwFinalNo(d);
    const pogs = state.pogs.filter(p => String(p.storeCode) === String(st.code));
    const kSel = h('select', { disabled: !ed, title: 'TEST·기획매대 매장은 POG 목록에서 따로 칸에 들어가요 (도면 없이 POG만 써도 돼요)' },
      h('option', { value: 'auto' }, '일반 (오픈일대로)'), h('option', { value: 'test' }, 'TEST 매장'), h('option', { value: 'plan' }, '기획매대'));
    kSel.value = storeKind(st) || 'auto';
    kSel.addEventListener('change', async () => { await updateDoc(doc(db, 'stores', st.id), { kind: kSel.value, updatedAt: serverTimestamp(), updatedBy: me() }); toast('수정했어요'); });
    body.append(h('tr', {}, h('td', {}, inp('code')), h('td', {}, inp('branch')), h('td', {}, inp('openDate', 'date')), h('td', {}, kSel),
      h('td', { class: 'st-dw' }, d?.latestNo ? `ver.${d.latestNo}${fin ? ` · ★ver.${fin}` : ''}${d.area ? ` · ${d.area}평` : ''}` : '없음'),
      h('td', { class: 'st-dw' }, pogs.length ? `${pogs.length}개${pogs.some(p => p.status === 'final') ? ' (최종 있음)' : ''}` : '없음'),
      // 매장 삭제는 관리자만 (규칙도 같음). 이 매장의 POG·도면도 함께 지움 (deleteStoreAll)
      h('td', { class: 'tc' }, state.level === 'admin' ? h('button', { class: 'btn ghost danger small', onclick: () => deleteStoreAll(st) }, '삭제') : null)));
  }
}
$('#st-add').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, code = f.code.value.trim(), branch = f.branch.value.trim(), openDate = f.open.value;
  if (!code || !branch) return;
  if (state.stores.some(x => String(x.code) === code)) { toast('이미 등록된 지점코드예요'); return; }
  try {
    await addDoc(collection(db, 'stores'), { code, branch, openDate, createdAt: serverTimestamp(), createdBy: me() });
    toast('매장을 등록했어요'); f.reset(); f.code.focus();
  } catch (err) { toast('등록 실패: ' + err.message); }
});

/* ---------- 1. 도면: 업로드(VMD) · 온라인 도면 ----------
   drawings/{storeId}: storeId, storeCode, area(평수), latestNo, finalVersion(★ 최종본 버전 id), status('final' = 내보낸 버전이 있음)
   drawings/{storeId}/versions/{vId}: no, fileName, url/path(정리한 SVG),
     w, h(viewBox), groups(매대명 글자 묶음 [{id, ko, lines, x,y,w,h, fs}]), memo, exported, uploadedAt/By, exportedAt/By
   SVG는 올릴 때 한 번만 브라우저에서 읽어서 글자 위치를 저장한다 (나중엔 그림으로만 보여줘서 다른 설정이 필요 없음) */
const dwFinal = d => d?.finalVersion || null;
const dwFinalNo = d => d?.finalNo || null;
const dw = { tab: 'up', id: null, doc: null, versions: [], vId: null, sel: null, unsubs: [] };
// 화면: up = 도면 업로드(VMD 편집 + POG 작업용 팀별 보기·팀 번호), on = 온라인 도면(최종본, 모든 팀을 한 장에 · 사용자: 다시 나눔)
const dwf = { pog: undefined, jump: false }; // 도면 찾기 (아래 dwFindHits)
const DW_TITLE = { up: '도면 업로드', on: '온라인 도면' };
function setDwMode(m) {
  if (dw.tab === m && dw.modeSet) return;
  dw.modeSet = true; dw.tab = m;
  if (m === 'on') dw.team = ''; // 온라인 도면은 모든 팀을 한 장에
  $('#dw-mode-title').textContent = DW_TITLE[m];
  const id = dw.id; closeDw(); renderDwList();
  if (id && dwListRows().some(x => x.id === id)) openDw(id);
}
$('#dw-search').addEventListener('input', renderDwList);
// 매장 계정은 매장 목록을 못 읽음 → 도면 문서의 매장 정보로 목록을 만듦
const dwStores = () => isStaff() ? state.stores : [...state.dwMap.values()].map(d => ({ id: d.id, code: d.storeCode || '', branch: d.storeName || '' }));
function dwListRows() {
  const q = $('#dw-search').value.trim().toLowerCase();
  return dwStores().filter(st => {
    const d = state.dwMap.get(st.id);
    if (dw.tab !== 'up' && !(d?.status === 'final')) return false; // 온라인 도면은 내보낸 도면만
    return !q || [st.code, st.partner, st.branch].join(' ').toLowerCase().includes(q);
  });
}
function renderDwList() {
  const list = $('#dw-list'); if (!list) return;
  const rows = dwListRows();
  list.innerHTML = '';
  const dq = $('#dw-search').value.trim();
  if (!rows.length && dq) list.append(h('div', { class: 'mut pad' }, `'${dq}'와 맞는 매장이 없어요. `, h('button', { class: 'btn small', onclick: () => { $('#dw-search').value = ''; renderDwList(); $('#dw-search').focus(); } }, '검색 지우기')));
  else if (!rows.length) list.append(h('div', { class: 'mut pad' }, dw.tab !== 'up' ? '내보낸 도면이 있는 매장이 없어요.' : '등록된 매장이 없어요. 처음 화면의 \'매장 등록\'에서 먼저 등록해주세요.'));
  for (const st of rows) {
    const d = state.dwMap.get(st.id);
    const sub = !d?.latestNo ? '도면 없음' : `ver.${d.latestNo}${d.latestExported ? '' : ' 작성 중'}${dwFinalNo(d) ? ` · ★ver.${dwFinalNo(d)}` : ''}`;
    list.append(h('div', { class: 'pitem' + (dw.id === st.id ? ' on' : ''), onclick: () => openDw(st.id) },
      h('div', { class: 'pi-top' }, h('b', {}, storeName(st)), d?.status === 'final' ? h('span', { class: 'badge final' }, '내보냄') : d?.latestNo ? h('span', { class: 'badge draft' }, '작성 중') : null),
      h('div', { class: 'pi-sub' }, `${st.code} · ${sub}`)));
  }
  $('#dw-empty').replaceChildren(...(dw.tab === 'up'
    ? [h('div', { class: 'upload-rule' }, h('b', {}, '업로드 파일은 SVG · PDF · AI · JPG'), ' · ', h('b', {}, 'PDF·AI·JPG는 빨간 글씨를 매대명으로 읽어요'),
        h('div', { class: 'mut' }, '매대명이 글자로 남아 있어야 POG에서 매대를 고를 수 있어요.')),
       h('div', {}, '왼쪽에서 매장을 고르세요.')]
    : [h('div', {}, '볼 매장을 고르세요.'), h('div', { class: 'mut' }, 'VMD실이 내보낸 도면만 나와요. 팀별로 보거나 팀 번호를 매기려면 도면 업로드 화면에서 해요.')]));
}
function closeDw() {
  dw.unsubs.forEach(u => u()); dw.unsubs = []; dw.id = null; dw.doc = null; dw.versions = []; dw.vId = null; dw.sel = null;
  $('#dw-body')?.classList.add('hidden'); $('#dw-empty')?.classList.remove('hidden');
  $('#v-dw .split')?.classList.remove('list-off');
}
function openDw(id) {
  closeDw();
  dw.id = id; dw.team = ''; dw.teamMap = null; $('#dw-find').value = ''; dwf.pog = undefined; dw.seqMode = false; dw.seqDraft = null; dw.seqSel = null; $('#dw-seqbtn')?.classList.remove('primary'); dw.seqUnsub?.(); dw.seqKey = null; dw.seq = []; dw.cropping = false; dw.cropDraft = null; dw.zoom = 1;
  $('#dw-empty').classList.add('hidden'); $('#dw-body').classList.remove('hidden');
  $('#dw-stage').replaceChildren(h('div', { class: 'mut pad' }, '불러오는 중…'));
  renderDwList();
  dw.unsubs.push(onSnapshot(doc(db, 'drawings', id), d => { dw.doc = d.exists() ? { id: d.id, ...d.data() } : null; renderDw(); }, () => { }));
  dw.unsubs.push(onSnapshot(query(collection(db, 'drawings', id, 'versions'), orderBy('no')), s => {
    dw.versions = s.docs.map(d => ({ id: d.id, ...d.data() }));
    if (!dw.versions.some(v => v.id === dw.vId)) dw.vId = null;
    renderDw();
  }, () => { dw.versions = []; renderDw(); }));
}
const curVersion = () => dw.versions.find(v => v.id === dw.vId);
function pickDefaultVersion() {
  if (dw.vId && dw.versions.some(v => v.id === dw.vId)) return;
  const exported = dw.versions.filter(v => v.exported);
  dw.vId = dw.tab !== 'up' ? (dwFinal(dw.doc) && exported.some(v => v.id === dwFinal(dw.doc)) ? dwFinal(dw.doc) : exported.at(-1)?.id)
    : dw.versions.at(-1)?.id || null;
}
function renderDw() {
  if (!dw.id) return;
  const st = dwStores().find(x => x.id === dw.id);
  pickDefaultVersion();
  const v = curVersion(), up = dw.tab === 'up';
  $('#dw-title').textContent = `${storeName(st)} (${st?.code || ''})`;
  const area = $('#dw-area'); area.disabled = !up || !canEdit('drawing');
  if (area !== document.activeElement) area.value = dw.doc?.area ?? '';
  area.classList.toggle('need', up && canEdit('drawing') && !(Number(area.value) > 0));
  $('#dw-area-f').classList.toggle('hidden', !up && !dw.doc?.area);
  $('#dw-side').classList.toggle('hidden', dw.tab === 'on'); // 온라인 도면은 보기만
  $('#dw-log').classList.toggle('hidden', dw.tab === 'on');
  $('#dw-seqbtn').classList.toggle('hidden', !isStaff() || !v); // 온라인 도면 = 전체 번호, 도면 업로드 = 팀을 고르면 팀 번호
  dwUndoBtns();
  $('#dw-find-box').classList.toggle('hidden', up);
  const fin = dwFinal(dw.doc);
  $('#dw-ver').textContent = v ? `ver.${v.no}${v.id === fin ? ' ★최종본' : ''}${v.exported ? '' : ' · 작성 중'}` : '도면 없음';
  $('#dw-ver').className = 'badge ' + (v?.exported ? 'final' : 'draft');
  $('#dw-upload').classList.toggle('hidden', !up || !canEdit('drawing'));
  $('#dw-upload').textContent = dw.versions.length ? '재업로드' : '도면 파일 올리기';
  $('#dw-export').classList.toggle('hidden', !up || !canEdit('drawing') || !v || v.exported);
  $('#dw-reedit').classList.toggle('hidden', !up || !canEdit('drawing') || !v?.exported || v.id !== dw.versions.at(-1)?.id);
  $('#dw-print').classList.toggle('hidden', !v);
  renderDwStage(); renderDwSide();
}
$('#dw-area').addEventListener('input', e => {
  e.target.classList.toggle('need', !(Number(e.target.value) > 0));
  const id = dw.id, st = state.stores.find(x => x.id === id), val = e.target.value === '' ? '' : Number(e.target.value);
  { const ref = doc(db, 'drawings', id), b0 = dw.doc?.area ?? ''; dwTrack('area|' + id, '평수', () => setDoc(ref, { area: b0 }, { merge: true }), () => setDoc(ref, { area: val }, { merge: true })); }
  queueWrite(`dw|${id}|area`, () => setDoc(doc(db, 'drawings', id), { ...dwStoreInfo(st), storeId: id, area: val, updatedAt: serverTimestamp(), updatedBy: me() }, { merge: true }));
});
// 평수는 꼭 적어야 올리기·내보내기가 됨 (사용자)
function needArea() {
  const a = $('#dw-area'), ok = a.value.trim() !== '' && Number(a.value) > 0;
  a.classList.toggle('need', !ok);
  if (!ok) { alert('평수를 먼저 적어주세요. 평수가 있어야 도면을 저장할 수 있어요.'); a.focus(); }
  return ok;
}
$('#dw-upload').onclick = () => { if (needArea()) $('#dw-file').click(); };
$('#dw-file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) await uploadDrawing(f); };
// 도면 파일을 화면에 끌어다 놓아도 올라감 (도면 업로드 화면, VMD·관리자)
const canDrop = () => dw.id && dw.tab === 'up' && canEdit('drawing') && state.view === 'dw-up';
const dropZone = $('#dw-body');
dropZone.addEventListener('dragover', e => { if (!canDrop() || ![...e.dataTransfer.types].includes('Files')) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; dropZone.classList.add('dropping'); });
dropZone.addEventListener('dragleave', e => { if (!dropZone.contains(e.relatedTarget)) dropZone.classList.remove('dropping'); });
dropZone.addEventListener('drop', async e => {
  dropZone.classList.remove('dropping');
  if (!canDrop()) return;
  e.preventDefault();
  const f = e.dataTransfer.files[0]; if (!f) return;
  if (!needArea()) return;
  await uploadDrawing(f);
});
// 다른 곳에 떨어뜨려도 브라우저가 파일을 열어 사이트를 떠나지 않게
window.addEventListener('dragover', e => { if (state.view === 'dw-up' && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
window.addEventListener('drop', e => { if (state.view === 'dw-up') e.preventDefault(); });
$('#dw-print').onclick = () => {
  const imgs = $$('#dw-stage img').filter(i => !i.complete);
  Promise.all(imgs.map(i => new Promise(r => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); setTimeout(r, 8000); }))).then(() => window.print());
};

// SVG 읽기: 위험한 부분(script 등) 빼고, 화면 밖에 그려서 글자마다 위치를 잰 뒤 매대 단위로 묶음
async function analyzeSvg(text) {
  const xml = new DOMParser().parseFromString(text, 'image/svg+xml');
  const svg = xml.documentElement;
  if (xml.querySelector('parsererror') || svg.nodeName.toLowerCase() !== 'svg') throw new Error('SVG 파일이 아니에요');
  svg.querySelectorAll('script, foreignObject, iframe').forEach(e => e.remove());
  svg.querySelectorAll('*').forEach(e => [...e.attributes].forEach(a => { if (/^on/i.test(a.name) || (/href$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) e.removeAttribute(a.name); }));
  const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  const [vx, vy, vw, vh] = vb.length === 4 && vb.every(n => isFinite(n)) && vb[2] > 0 ? vb
    : [0, 0, parseFloat(svg.getAttribute('width')) || 1000, parseFloat(svg.getAttribute('height')) || 700];
  if (!svg.getAttribute('viewBox')) svg.setAttribute('viewBox', `${vx} ${vy} ${vw} ${vh}`);
  const clean = new XMLSerializer().serializeToString(svg);
  const host = h('div', { style: 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none' });
  const live = document.importNode(svg, true);
  live.setAttribute('width', vw); live.setAttribute('height', vh);
  host.append(live); document.body.append(host);
  const root = live.getBoundingClientRect(), k = vw / (root.width || vw);
  const lines = [], dark = new Set(), dims = []; // dims = 검은 숫자 글씨 (매대 사이즈 '1,000'·'B1500' · 사용자) // dark = 검은 글씨 (치수·W800 같은 것): 번역 칸을 만들지 않고 영문 도면에도 그대로 남김 (사용자)
  const leaves = t => { const ps = [...t.querySelectorAll('tspan')].filter(x => !x.querySelector('tspan')); return ps.length ? ps : [t]; };
  live.querySelectorAll('text').forEach((t, ti) => {
    leaves(t).forEach((el, li) => {
      if (!el.textContent.trim()) return;
      if (isDarkFill(getComputedStyle(el).fill)) { dark.add(ti + ':' + li); for (const c of charRuns(el)) if (/\d/.test(c.text)) dims.push({ text: c.text, x: +((c.x - root.left) * k).toFixed(2), y: +((c.y - root.top) * k).toFixed(2), w: +(c.w * k).toFixed(2), h: +(c.h * k).toFixed(2) }); return; }
      const red = isRedFill(getComputedStyle(el).fill); // 매대명 = 빨간 글씨만 (사용자: 회색 숫자 1,245 등은 매대가 아님)
      for (const c of charRuns(el)) {
        const w = c.w * k, hh = c.h * k;
        lines.push({ text: c.text, x: (c.x - root.left) * k, y: (c.y - root.top) * k, w, h: hh, lh: c.text.length > 1 && hh > w * 1.5 ? w : hh, red }); // lh = 글자 굵기 (세로 글씨면 폭)
      }
    });
  });
  // 윤곽선 매대명 (사용자: 대구신매점 SVG — 매대명 절반쯤이 글자가 아니라 빨간 모양(윤곽선)이라 못 읽었음)
  // → 빨간 모양만 남긴 SVG(outline)를 돌려주면 uploadDrawing이 그림으로 바꿔 글자 인식(analyzePdf)으로 읽음
  const SHAPES = 'path,polygon,polyline,rect,circle,ellipse,line', redIdx = new Set(), redLine = new Set(), oboxes = []; let glyphN = 0;
  live.querySelectorAll(SHAPES).forEach((el, i) => {
    const cs = getComputedStyle(el), fl = cs.fill;
    if (!isRedFill(fl)) { if (isRedFill(cs.stroke)) redLine.add(i); return; } // 빨간 지시선(채움 없이 선만)은 매대명이 아님 → 윤곽선 그림에서 뺌 (사용자: 선이 '—'로 읽히고 옆 매대명과 붙었음)
    redIdx.add(i); const r = el.getBoundingClientRect();
    if (r.height * k > 1 && r.height * k < vh * 0.04 && r.width * k < vw * 0.2) glyphN++;
    // 윤곽선 매대명은 대개 매대명 하나 = 모양(path) 하나 → 그 네모를 매대명 칸으로 (사용자: 붙어 있는 사입랜덤8·사입랜덤9가 한 덩어리로 읽혔음)
    if (el.tagName.toLowerCase() === 'path' && r.height * k >= 3 && r.height * k < vh * 0.04 && r.width * k < vw * 0.2 && r.width >= r.height * 0.8)
      oboxes.push({ x: (r.left - root.left) * k, y: (r.top - root.top) * k, w: r.width * k, h: r.height * k });
  });
  let outline = null;
  if (glyphN >= 8) {
    const o = svg.cloneNode(true);
    o.querySelectorAll(SHAPES).forEach((e, i) => { if (redLine.has(i)) e.remove(); });
    o.querySelectorAll('text, image').forEach(e => e.remove()); // 글자 매대명은 SVG에서 바로 읽으니 빼고, 나머지(윤곽선 매대명·'A-1' 표시·매대 선)는 그대로
    outline = new XMLSerializer().serializeToString(o);
  }
  // 매대 칸 네모 (사용자: 도면 매대 타입·사이즈) — 화면 좌표를 도면 좌표로
  const rects = [];
  live.querySelectorAll('rect').forEach(el => { const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) rects.push({ x: (r.left - root.left) * k, y: (r.top - root.top) * k, w: r.width * k, h: r.height * k }); });
  host.remove();
  // 바탕(영문 도면용): 검은 글씨만 남기고 나머지 글자를 지움
  const base = svg.cloneNode(true);
  base.querySelectorAll('text').forEach((t, ti) => {
    const ls = leaves(t), keep = ls.filter((_, li) => dark.has(ti + ':' + li));
    if (!keep.length) t.remove(); else if (keep.length < ls.length) ls.forEach((el, li) => { if (!dark.has(ti + ':' + li)) el.remove(); });
  });
  const gl = lines.some(l => l.red) ? lines.filter(l => l.red) : lines;
  return { w: vw, h: vh, clean, base: new XMLSerializer().serializeToString(base), lines: lines.length, darkKept: dark.size, groups: groupLines(gl), glines: gl, outline, outlineN: glyphN, oboxes, dims, mods: dwModules(rects, dims) };
}
// 빨간 글씨인지 (매대명)
function isRedFill(f) {
  const m = String(f || '').match(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/); if (!m) return false;
  const [r, g, b] = [+m[1], +m[2], +m[3]];
  return r >= 150 && r - g >= 80 && r - b >= 80 && !(g > 0.5 * r && g > b + 20); // 연어색 매대 바탕도 빨강 아님 (사용자: 대학로점) // 주황(239,149,40 치수 숫자)은 빨강 아님 (사용자: 대구신매점 SVG)
}
// 검은색(또는 아주 진한 회색) 글씨인지: Illustrator 검정 #231F20 등
function isDarkFill(f) {
  const m = String(f || '').match(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/); if (!m) return false;
  const c = [+m[1], +m[2], +m[3]];
  return Math.max(...c) < 90 && Math.max(...c) - Math.min(...c) < 40;
}
// 글자 조각 하나를 글자 위치로 다시 나눔: 한 조각 안에 멀리 떨어진 매대명 여러 개가 들어 있을 때 (글자 크기만큼 떨어지면 다른 덩어리)
function charRuns(el) {
  const whole = () => { const r = el.getBoundingClientRect(); return r.width && r.height ? [{ text: el.textContent.replace(/\s+/g, ' ').trim(), x: r.left, y: r.top, w: r.width, h: r.height }] : []; };
  let n, m;
  try { n = el.getNumberOfChars(); m = el.getScreenCTM(); } catch { return whole(); }
  if (!n || !m || n > 2000) return whole();
  const str = el.textContent, boxes = [];
  for (let i = 0; i < n; i++) {
    let e; try { e = el.getExtentOfChar(i); } catch { return whole(); }
    const pts = [[e.x, e.y], [e.x + e.width, e.y], [e.x, e.y + e.height], [e.x + e.width, e.y + e.height]].map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    boxes.push({ ch: str[i] ?? '', x: Math.min(...xs), y: Math.min(...ys), r: Math.max(...xs), b: Math.max(...ys) });
  }
  const runs = []; let cur = null, prev = null;
  for (const bx of boxes) {
    if (/\s/.test(bx.ch)) { if (cur) cur.sp = true; continue; }
    const fs = Math.min(bx.r - bx.x, bx.b - bx.y) > 0 ? Math.max(bx.r - bx.x, bx.b - bx.y) : 0;
    const gap = prev ? Math.max(bx.x - prev.r, prev.x - bx.r, bx.y - prev.b, prev.y - bx.b, 0) : 0;
    if (!cur || gap > Math.max(fs, prev.b - prev.y, prev.r - prev.x) * 0.9) { cur = { text: '', x: bx.x, y: bx.y, r: bx.r, b: bx.b }; runs.push(cur); }
    else if (cur.sp) cur.text += ' ';
    cur.sp = false; cur.text += bx.ch;
    cur.x = Math.min(cur.x, bx.x); cur.y = Math.min(cur.y, bx.y); cur.r = Math.max(cur.r, bx.r); cur.b = Math.max(cur.b, bx.b);
    prev = bx;
  }
  const out = runs.filter(r => r.text && r.r > r.x && r.b > r.y).map(r => ({ text: r.text, x: r.x, y: r.y, w: r.r - r.x, h: r.b - r.y }));
  return out.length ? out : whole();
}
// 같은 매대 이름: 같은 줄에서 바로 붙은 조각 + 위아래로 이어지고 가로로 겹치는 줄 (예: '캐릭터인형' / 'ACC' / '/파우치 키링')
function groupLines(lines) {
  const par = lines.map((_, i) => i), find = i => par[i] === i ? i : (par[i] = find(par[i]));
  for (let a = 0; a < lines.length; a++) for (let b = a + 1; b < lines.length; b++) {
    const p = lines[a], q = lines[b], lh = Math.max(Math.min(p.lh, q.lh), 0.5);
    const hOver = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x);
    const vGap = Math.max(p.y, q.y) - Math.min(p.y + p.h, q.y + q.h);
    const sameRow = Math.abs((p.y + p.h / 2) - (q.y + q.h / 2)) < lh * 0.5;
    const near = sameRow ? -hOver < lh * 0.35
      : vGap < lh * 0.5 && Math.abs((p.x + p.w / 2) - (q.x + q.w / 2)) < Math.max(p.w, q.w) * 0.6 + lh;
    if (near) par[find(a)] = find(b);
  }
  const m = new Map(); lines.forEach((l, i) => { const r = find(i); if (!m.has(r)) m.set(r, []); m.get(r).push(l); });
  const groups = [...m.values()].map(makeGroup).sort((a, b) => a.y - b.y || a.x - b.x);
  return groups.map((g, i) => ({ id: 'g' + i, ...g }));
}
// 나누기 조각: 조각이 2개 이상이면 그것, 하나뿐이면 글자로 나눔 (사용자: 붙어 있는 매대명이 더 안 나뉨)
// → 줄마다, 줄 안에서는 띄어쓰기마다. 칸은 글자 수 비율로 나눔(대략). 한 번 더 누르면 더 잘게
/* 한 낱말 안에 같은 이름이 두 번 (사용자: 대구신매점 '캐릭터인형캐릭터인형2'처럼 글자 간격이 좁아 붙은 매대명). 글자 인식이 한두 글자 틀려도(캐틱터인형케릭터인형2)
   세 글자 넘게 똑같은 곳(터인형)이 두 번 나오면 그 차이만큼 앞에서 자름 */
function repSplit(w) {
  const hs = w.replace(/\d+$/, '');
  if (hs.length < 6 || hs.includes('/') || (hs.match(/[가-힣]/g) || []).length < 6) return [w]; // ']'·'l'로 읽힌 1이 끼어 있어도 (하비굿즈]마비굿즈2)
  for (let L = Math.floor(hs.length / 2); L >= 3; L--) for (let i = 0; i + L <= hs.length; i++) {
    const sub = hs.slice(i, i + L); if (!/^[가-힣]+$/.test(sub)) continue;
    const j = hs.indexOf(sub, i + L); if (j < 0) continue;
    const cut = j - i; if (cut < 3 || Math.abs(hs.length - cut - cut) > 1 && hs.length - cut < cut) continue; // 앞 낱말 길이 = 뒤 낱말 길이쯤
    return [w.slice(0, cut), ...repSplit(w.slice(cut))];
  }
  return [w];
}
function splitParts(g) {
  const parts = g.parts || [];
  if (parts.length > 1) { const cols = partCols(parts); return cols.length > 1 && cols.length < parts.length ? cols : parts; }
  const p = parts[0] || { x: g.x, y: g.y, w: g.w, h: g.h, lh: g.fs || g.h };
  const lines = (g.lines || []).length > 1 ? g.lines : [p.text || g.ko || ''];
  const ls = lines.map(l => String(l).trim()).filter(Boolean); if (!ls.length) return parts;
  const out = [], lh = p.h / ls.length;
  // 한 줄이고 글자 사이 빈틈 자리를 알면(PDF·AI·JPG 도면) 가장 넓은 빈틈에서 자름 → 칸이 글자에 딱 맞음
  const words = l => l.split(/\s+/).flatMap(w => w.split(/(?<=\d|[가-힣][\]|ㅣ])(?=\/?[가-힣A-Za-z])/)).flatMap(repSplit).map(w => w.replace(/(?<=[가-힣])[\]|ㅣ]$/, '1')).filter(Boolean); // 띄어쓰기 + '사입랜덤5사입랜덤6'처럼 숫자 뒤에 글자가 오면 거기서 + 같은 이름 되풀이
  const ws1 = ls.length === 1 ? words(ls[0]) : [];
  if (ws1.length > 1 && (p.gaps || []).length >= ws1.length - 1) {
    // 글자 수 비율로 자를 자리를 어림한 뒤, 가장 가까운 실제 빈틈으로 옮김 (낱말 안 글자 사이가 더 넓을 때도 있어서 '가장 넓은 빈틈'만으로는 틀림)
    // 글자 폭 어림: 한글 1, 영어·숫자 0.6, 기호 0.4, 낱말 사이 0.4 (사용자: 'ART'가 섞이면 자리가 밀렸음)
    const cw = t => [...t].reduce((a, c) => a + (/[가-힣]/.test(c) ? 1 : /[A-Za-z0-9]/.test(c) ? 0.6 : 0.4), 0);
    const tot = ws1.reduce((a, w) => a + cw(w), 0) + (ws1.length - 1) * 0.4, used = new Set(), cuts = []; let acc = 0; const LH = p.lh || p.h;
    for (let i = 0; i < ws1.length - 1; i++) { acc += cw(ws1[i]) + 0.2; const est = p.x + p.w * acc / tot; acc += 0.2;
      // 어림한 자리 근처(1.2줄 높이 안)에서 가장 넓은 빈틈 (낱말 사이가 보통 가장 넓음 · 사용자: 대구신매점 '보|석'에서 잘렸음). 멀수록 조금 덜 침
      let best = null, bs = -1; for (const g of p.gaps) { const d = Math.abs(g.x - est); if (used.has(g) || d > LH * 1.2) continue; const sc = g.w / (1 + d / LH); if (sc > bs) { bs = sc; best = g; } }
      if (best) { used.add(best); cuts.push(best); } else cuts.push({ x: est, w: 0 }); }
    cuts.sort((a, b) => a.x - b.x); const xs = [p.x, ...cuts.map(c => c.x), p.x + p.w];
    return noTiny(ws1.map((w, i) => { const x0 = xs[i] + (i ? cuts[i - 1].w / 2 : 0), x1 = xs[i + 1] - (i < cuts.length ? cuts[i].w / 2 : 0), inner = p.gaps.filter(g => g.x > x0 && g.x < x1);
      return { text: w, x: +x0.toFixed(2), y: p.y, w: +(x1 - x0).toFixed(2), h: p.h, lh: p.lh || p.h, ...(inner.length ? { gaps: inner } : {}) }; }), LH);
  }
  ls.forEach((l, i) => {
    const ws = words(l), tot = ws.reduce((a, w) => a + w.length, 0) + (ws.length - 1) * 0.5; let cx = 0;
    for (const w of ws) { const ww = p.w * w.length / tot; out.push({ text: w, x: +(p.x + p.w * cx / tot).toFixed(2), y: +(p.y + lh * i).toFixed(2), w: +ww.toFixed(2), h: +lh.toFixed(2), lh: +(p.lh || lh).toFixed(2) }); cx += w.length + 0.5; }
  });
  const o2 = noTiny(out, p.lh || lh);
  return o2.length > 1 ? o2 : parts;
}
// 조각을 세로 칸(매대)으로 묶음: 가로로 많이 겹치고 위아래로 붙은 줄끼리 한 칸. 칸마다 원래 조각(_sub)을 가지고 있어 한 번 더 나누면 줄마다
function partCols(parts) {
  const par = parts.map((_, i) => i), f = i => par[i] === i ? i : (par[i] = f(par[i]));
  for (let a = 0; a < parts.length; a++) for (let b = a + 1; b < parts.length; b++) {
    const p = parts[a], q = parts[b], lh = Math.max(p.lh || p.h, q.lh || q.h);
    const ov = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x), vg = Math.max(p.y, q.y) - Math.min(p.y + p.h, q.y + q.h);
    if (ov > Math.min(p.w, q.w) * 0.5 && vg < lh * 0.8) par[f(a)] = f(b);
  }
  const m = new Map(); parts.forEach((q, i) => { const r = f(i); if (!m.has(r)) m.set(r, []); m.get(r).push(q); });
  return [...m.values()].map(ps => { ps.sort((a, b) => a.y - b.y || a.x - b.x); const x = Math.min(...ps.map(q => q.x)), y = Math.min(...ps.map(q => q.y));
    return { text: joinLabel(ps.map(q => q.text)), x, y, w: Math.max(...ps.map(q => q.x + q.w)) - x, h: Math.max(...ps.map(q => q.y + q.h)) - y, lh: ps[0].lh || ps[0].h, _sub: ps }; })
    .sort((a, b) => a.x - b.x);
}
// 글자 하나 폭도 안 되는 아주 좁은 칸(사용자: '왜 이렇게까지 쪼개?' — 잘못 읽은 부스러기 글자)은 같은 줄 옆 칸에 붙임
function noTiny(ps, LH) {
  const out = [];
  for (const q of ps) {
    const prev = out.at(-1), same = prev && Math.abs(prev.y - q.y) < LH * 0.5;
    if (same && (q.w < LH * 0.7 || prev.w < LH * 0.7)) { const x1 = Math.max(prev.x + prev.w, q.x + q.w); prev.text = (prev.text + ' ' + q.text).trim(); prev.x = Math.min(prev.x, q.x); prev.w = +(x1 - prev.x).toFixed(2); if (q.gaps || prev.gaps) prev.gaps = [...(prev.gaps || []), ...(q.gaps || [])]; }
    else out.push({ ...q });
  }
  return out;
}
// 글자 조각들 → 매대명 묶음 하나 (parts = 나누기·합치기용 조각)
function makeGroup(ls) {
  ls.sort((a, b) => a.y - b.y || a.x - b.x);
  const rows = [];
  for (const l of ls) { const last = rows.at(-1); if (last && Math.abs(last.cy - (l.y + l.h / 2)) < l.lh * 0.5) last.parts.push(l); else rows.push({ cy: l.y + l.h / 2, parts: [l] }); }
  const texts = rows.map(r => r.parts.sort((a, b) => a.x - b.x).reduce((acc, p, i, arr) => !i ? p.text : acc + (p.x - (arr[i - 1].x + arr[i - 1].w) > p.lh * 0.25 ? ' ' : '') + p.text, ''));
  const x = Math.min(...ls.map(l => l.x)), y = Math.min(...ls.map(l => l.y));
  const fs = ls.map(l => l.lh).sort((a, b) => a - b)[Math.floor(ls.length / 2)];
  const parts = ls.map(l => ({ text: l.text, x: +l.x.toFixed(2), y: +l.y.toFixed(2), w: +l.w.toFixed(2), h: +l.h.toFixed(2), lh: +(l.lh ?? l.h).toFixed(2), ...(l.gaps ? { gaps: l.gaps } : {}) }));
  return { ko: joinLabel(texts), lines: texts, parts, x: +x.toFixed(2), y: +y.toFixed(2), w: +(Math.max(...ls.map(l => l.x + l.w)) - x).toFixed(2), h: +(Math.max(...ls.map(l => l.y + l.h)) - y).toFixed(2), fs: +fs.toFixed(2) };
}
// 줄 잇기: '/'로 끝나거나 시작하면 붙이고, 아니면 띄어쓰기
const joinLabel = ts => ts.reduce((acc, t) => !acc ? t : (acc.endsWith('/') || t.startsWith('/') ? acc + t : acc + ' ' + t), '');

// 매대명 글자 인식 오타 고치기 (사용자: 오타가 많음). 자주 쓰는 매대명 낱말(전남대점 도면 등) + 그 매장 POG 매대명 낱말과 자모가 거의 같으면 그 낱말로.
// 예: 아통완구 → 아동완구, 필봉3 → 필통3, 문구] → 문구1. 처음 읽은 글자는 groups[].ocrKo에 남김
const MD_WORDS = '미니게임 상단 마리모 데코덴 ACC ART ART페인팅 BT마이크 BT스피커 BT이어폰 PEN RC카 TALE USB 가계부 가습기 가정용 건전지 게이밍 게임 게임굿즈 겨울 계산기 고데기 고데기집기 공병 공유기 구강 구슬꿰기 금고 기획매대 나노블럭 노트 노트북 다마고치 단어장 단우산 담곰이 델가드 드라이기 드론 디바이스 디제 디지털 딘토 레고 렌케 롤리폴리 롬앤 리락쿠마 리필심 릴렉싱 립밤 마니또 마라 마사지 마스크팩 마우스 말랑이 말하는인형 맥세이프 머그컵 머니건 멀티탭 메모수첩 메신저백 모나미 모카돌 목쿠션 몬치치 몬콜레 무드등 문구 문답카드 미니가방 미니게임류 미니청소기 미니카 미니편지지 미쓰비시 미피 민트 밍싱 바스볼 반프레스토 방송용 배터리 백팩 밴드 뱃지 보드게임 보석 보석자수 보조 봉투 부시로드 뷰티 브러쉬 사입랜덤 산리오 삼각대 생잡 생잡미니카 생잡인형 샥즈 섬유향수 세주인형 세트펜 셀카봉 소니엔젤 손거울 쇼핑백 수능시계 수면안대 수비니어 술게임 술잔 스마트 스마트홀더 스미스키 스케쥴러 스퀴시 스타킹 스타핑 스탑워치 스탠드 스터디플래너 스테들러 스티커 스티커북 스프링노트 슬라임 슬리퍼 식품 실바니안 심쿵펫 십자수 쌀알피규어 씰스티커 아동 아동노트 아동문구 아동수저 아동완구 아이러브 아크릴 애견 애니굿즈 애플존 앨범 양말 에어팟 에코백 여행 여행용 연인문답 오락실 오타마톤 온수팩 와와일공구 와펜 용지 우비 웹툰 위너스 이어폰 인솔 인형 인형소품 자동차블럭 자동차완구 자물쇠 자바라거치대 장우산 저금통 전자노트 점착메모 정리함 제브라 제작게임 지갑 지함 짱구 차량용 참류 추억의 카드 카드게임 카드지갑 카드케이스 카메라 캐릭터 캐릭터문구 캐릭터인형 캔디머신 컬렉션카드 케이블 케이스 케이팝 쿠모모 키덜트 키덜트키링 키링 키보드 키캡 키캡키링 타공판 타포린 탁상거울 탁상시계 탱글엔젤 텀블러 토미카 파버 파우치 파우치키링 파이롯트 파티 팔찌 패치 퍼글러 퍼즐 페인팅 펜텔 편지지 포맥스 포장지 포카 포켓몬 포켓몬카드 폰케이스 품수입 품스티커 프라임 프래그런스 플레잉 피규어 필통 하비굿즈 하비랜덤 한정 핫팩 핸드워시 핸드크림 향수 향수공병 허브리더기 헤드셋 헤드폰 헤어 헤어롤 헤어밴드 레인보우 탱글엔젤 헬로굿스마일 형태펜 홀더 홈플레잉 화일 화장소품 화장품 화투'.split(' ');
const JAMO_C = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', JAMO_V = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ', JAMO_T = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
const jamo = s => { let o = ''; for (const ch of s) { const c = ch.charCodeAt(0) - 0xAC00; if (c >= 0 && c < 11172) o += JAMO_C[Math.floor(c / 588)] + JAMO_V[Math.floor(c % 588 / 28)] + (c % 28 ? JAMO_T[c % 28] : ''); else o += ch.toLowerCase(); } return o; };
const editDist = (a, b) => { const d = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } } return d[b.length]; };
const MD_PHRASES = '키링/참류 공병/렌케 금고/저금통 밴드/패치 와펜/뱃지 품/우비 뷰티/마사지 화투/플레잉 머그컵/술잔 제작게임/카드게임 추억의 게임/술게임 공병/렌케/구강 핸드크림/롬앤 브러쉬/에어롤 에어팟 케이스/애플존 파티/애견 메모수첩/스프링노트 디지털 케이블/멀티탭 캐릭터 인형/생잡인형 단우산/장우산'.split(' ').filter(x => x.includes('/'));
function mdLexicon(extra = []) {
  const m = new Map();
  for (const w of [...MD_WORDS, ...extra]) { const k = String(w).replace(/[^가-힣A-Za-z]/g, ''); if (k.length >= 2) m.set(k.toLowerCase(), { w: k, j: jamo(k) }); }
  const out = [...m.values()];
  out.phrases = [...new Set([...MD_PHRASES, ...extra.filter(w => /^[가-힣A-Za-z]+\/[가-힣A-Za-z]+$/.test(w))])].map(p => { const [a, b] = p.split('/'); return { a, b, ja: jamo(a), jb: jamo(b) }; });
  return out;
}
function fixMdWord(core, lex) {
  if (core.length < 2 || !/[가-힣]/.test(core) || lex.some(x => x.w === core)) return core;
  const jc = jamo(core); let best = null, bd = 99, tie = false;
  for (const x of lex) {
    if (Math.abs(x.w.length - core.length) > 1 || !/[가-힣]/.test(x.w)) continue;
    const d = editDist(jc, x.j); if (d < bd) { bd = d; best = x; tie = false; } else if (d === bd && best && x.w !== best.w) tie = true;
  }
  const lim = best && (best.w.length !== core.length || core.length === 2) ? 1 : Math.min(4, Math.max(1, Math.floor(Math.max(jc.length, best?.j.length || 0) * 0.3))); // 글자 수가 다르면 자모 하나 차이까지만
  return best && !tie && bd <= lim ? best.w : core;
}
// 읽은 줄들 가운데 자주 쓰는 매대명 낱말과 똑같은 낱말 비율 (어느 읽기가 나은지 고를 때)
function lexHit(lines, lex) {
  const ws = lines.join(' ').split(/[\s\/,()]+/).map(w => w.replace(/\d+$/, '').replace(/[^가-힣A-Za-z]/g, '')).filter(w => w.length >= 2);
  return ws.length ? ws.filter(w => lex.some(x => x.w === w)).length / ws.length : 0;
}
function fixMdLabel(text, lex) {
  let t = String(text || '').replace(/[、。·•]/g, ' ').replace(/^[.,·\-]+/, '').replace(/(^|\s)(81|87|8T|B1|61|BI)(?=스피커|이어폰|마이크|헤드폰)/g, '$1BT').replace(/([가-힣0-9])[.,;:]+(?=$|\s)/g, '$1').replace(/\s+/g, ' ').trim().replace(/([가-힣])\s*[\]\|ㅣlI!](?=$|[\s\/,)])/g, '$11'); // 끝의 ] | ㅣ → 1
  let toks = t.split(/(\s+|\/|,|:|\(|\))/);
  toks = toks.map(tok => { const m = tok.match(/^([가-힣A-Za-z]+)(\d*)$/); return m ? fixMdWord(m[1], lex) + m[2] : tok; });
  // 'A/B' 낱말 묶음: 한쪽이 똑같고 다른 쪽이 거의 같으면 자주 쓰는 묶음으로 (사용자: 키링/참류 → 키링/참으로 읽힘)
  for (let k = 0; k + 2 < toks.length; k++) {
    if (toks[k + 1] !== '/') continue;
    const A = toks[k].match(/^([가-힣A-Za-z]+)(\d*)$/), B = toks[k + 2].match(/^([가-힣A-Za-z]+)(\d*)$/); if (!A || !B) continue;
    const hit = (lex.phrases || []).find(p => (p.a === A[1] && p.b !== B[1] && editDist(jamo(B[1]), p.jb) <= 2 && p.b.startsWith(B[1].slice(0, 1))) || (p.b === B[1] && p.a !== A[1] && editDist(jamo(A[1]), p.ja) <= 2 && p.a.endsWith(A[1].slice(-1))));
    if (hit) { toks[k] = hit.a + A[2]; toks[k + 2] = hit.b + B[2]; }
  }
  // 앞에 붙은 짧은 영어·숫자 부스러기(4 인형, XE 포장지) 빼기 — 자주 쓰는 낱말(ART, PEN, USB…)은 그대로
  const known = w => lex.some(x => x.w.toLowerCase() === w.toLowerCase().replace(/[^a-z]/g, ''));
  for (;;) {
    const i = toks.findIndex(x => x.trim()), j = toks.findIndex((x, k) => k > i && x.trim());
    if (i < 0 || j < 0 || !/^[A-Za-z0-9.?%;:]{1,4}$/.test(toks[i]) || !/[가-힣]/.test(toks[j]) || known(toks[i])) break;
    toks = toks.slice(j);
  }
  return toks.join('').trim();
}

/* PDF·AI 도면 (사용자: 글자가 살아 있는 SVG가 없음 — 매대명이 윤곽선(그림)) → 페이지를 그림으로 그리고, 빨간 글씨 덩어리를 찾아 글자 인식(OCR)으로 매대명을 읽음.
   AI는 'PDF 호환 파일'이면 PDF로 열림. 도면 그림은 JPEG로 저장. 치수·A-1 같은 검은 글씨는 못 읽음(매대 타입은 POG 사이트 사이즈로 자동). 도구: lib/pdf(pdf.js)·lib/tess(tesseract.js, 한국어) */
const PDF_URL = 'lib/pdf/pdf.min.js', TESS_URL = 'lib/tess/tesseract.min.js';
const isImgFile = f => /\.(jpe?g|png)$/i.test(f.name) || /^image\/(jpeg|png)$/.test(f.type);
async function analyzePdf(file, say = () => { }, words = [], labels = null) { // labels = 매대명 칸 네모(이 그림 좌표). 서로 다른 칸의 글자 조각은 묶지 않음
  const lex = mdLexicon(words);
  let W, H, render;
  if (isImgFile(file)) { // JPG·PNG 도면 (사용자): 긴 쪽을 A4(1190)로 맞춰 PDF와 같은 크기 기준으로 읽음
    const bmp = await createImageBitmap(file), k = 1190 / Math.max(bmp.width, bmp.height);
    W = bmp.width * k; H = bmp.height * k;
    render = async sc => {
      const cv = document.createElement('canvas'); cv.width = Math.round(W * sc); cv.height = Math.round(H * sc);
      const cx = cv.getContext('2d', { willReadFrequently: true }); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
      cx.imageSmoothingQuality = 'high'; cx.drawImage(bmp, 0, 0, cv.width, cv.height); return cv;
    };
  } else {
    const pdfjs = await loadScript(PDF_URL, 'pdfjsLib');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('lib/pdf/pdf.worker.min.js', location.href).href;
    const buf = new Uint8Array(await file.arrayBuffer());
    if (String.fromCharCode(...buf.slice(0, 5)) !== '%PDF-') throw new Error("PDF로 열 수 없는 파일이에요. AI 파일은 저장할 때 'PDF 호환 파일 만들기'를 켜 주세요.");
    const doc = await pdfjs.getDocument({ data: buf }).promise, page = await doc.getPage(1), vp1 = page.getViewport({ scale: 1 });
    W = vp1.width; H = vp1.height;
    render = async sc => {
      const vp = page.getViewport({ scale: sc }), cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      const cx = cv.getContext('2d', { willReadFrequently: true }); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: cx, viewport: vp }).promise; return cv;
    };
  }
  say('도면 그림 만드는 중…');
  const shot = await render(2.5), image = await new Promise(ok => shot.toBlob(ok, 'image/jpeg', 0.88));
  say('빨간 매대명 찾는 중…');
  const SC = 4, cv = await render(SC), cw = cv.width, ch = cv.height, px = cv.getContext('2d').getImageData(0, 0, cw, ch).data;
  const mask = new Uint8Array(cw * ch);
  for (let i = 0, j = 0; i < mask.length; i++, j += 4) { const r = px[j], g = px[j + 1], b = px[j + 2]; if (((r > 150 && r - g > 80 && r - b > 80) || (r >= 90 && g <= r * 0.55 && b <= r * 0.6)) && !(g > r * 0.5 && g > b + 20)) mask[i] = 1; } // 연어색 매대 바탕(240,150,110)도 빨강 아님 (사용자: 대학로점 사입랜덤 칸이 바탕째 한 덩어리, 글자 E6131A는 그대로) } // 주황(초록이 많고 파랑이 적음) 바탕은 빨강 아님 (사용자: 대구신매점 주황 바탕 매대명이 잘림) // 빨간 글씨 = 밝은 빨강 + 어두운 빨강 (사용자: 파랑·초록·보라 바탕 위 매대명은 빨강이 어둡게 섞여서 못 읽었음)
  // 매대명 위를 지나가는 검은 선 메우기 (사용자: 오타가 많음 — 검은 선이 글자를 가로질러 획이 끊겨 '앨범'을 '르므'로 읽었음).
  // 어두운 점이 좌우(또는 위아래)로 5px 안에 빨간 점 사이에 끼어 있으면 빨강으로
  { const add = [], G = 5, dark = k => { const j = k * 4; return px[j] + px[j + 1] + px[j + 2] < 330; };
    for (let y = 1; y < ch - 1; y++) for (let x = 1; x < cw - 1; x++) {
      const k = y * cw + x; if (mask[k] || !dark(k)) continue;
      let l = 0, r = 0, u = 0, d = 0;
      for (let t = 1; t <= G && x - t >= 0; t++) { const q = k - t; if (mask[q]) { l = 1; break; } if (!dark(q)) break; }
      if (l) for (let t = 1; t <= G && x + t < cw; t++) { const q = k + t; if (mask[q]) { r = 1; break; } if (!dark(q)) break; }
      if (!(l && r)) { for (let t = 1; t <= G && y - t >= 0; t++) { const q = k - t * cw; if (mask[q]) { u = 1; break; } if (!dark(q)) break; }
        if (u) for (let t = 1; t <= G && y + t < ch; t++) { const q = k + t * cw; if (mask[q]) { d = 1; break; } if (!dark(q)) break; } }
      if ((l && r) || (u && d)) add.push(k);
    }
    for (const k of add) mask[k] = 1; }
  const killed = new Uint8Array(cw * ch), SOFT = true;
  // 가는 빨간 선(치수선·지시선)은 지움 (사용자: 선이 매대명을 이어서 여러 매대명이 한 덩어리가 됐음).
  // 글자보다 큰 덩어리(선, 또는 선에 붙은 글자)만 골라 그 안에서 굵기 3px 미만(선은 1~2px, 글자 획은 3px 이상)을 지움 → 보통 글자는 그대로
  { const seen0 = new Uint8Array(cw * ch), st0 = new Int32Array(cw * ch), big = [];
    for (let s0 = 0; s0 < mask.length; s0++) {
      if (!mask[s0] || seen0[s0]) continue;
      let sp = 0, x0 = cw, y0 = ch, x1 = 0, y1 = 0; const pts = []; st0[sp++] = s0; seen0[s0] = 1;
      while (sp) { const k = st0[--sp], x = k % cw, y = (k - x) / cw; pts.push(k); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue; const q = ny * cw + nx; if (mask[q] && !seen0[q]) { seen0[q] = 1; st0[sp++] = q; } } }
      if (x1 - x0 > 12 * SC || y1 - y0 > 12 * SC) big.push(pts);
    }
    const run = (k, dx, dy) => { const x = k % cw, y = (k - x) / cw; let n = 1; for (let t = 1; t < 4; t++) { const nx = x + dx * t, ny = y + dy * t; if (nx < 0 || ny < 0 || nx >= cw || ny >= ch || !mask[ny * cw + nx]) break; n++; } for (let t = 1; t < 4; t++) { const nx = x - dx * t, ny = y - dy * t; if (nx < 0 || ny < 0 || nx >= cw || ny >= ch || !mask[ny * cw + nx]) break; n++; } return n; };
    const kill = [];
    for (const pts of big) for (const k of pts) if (Math.min(run(k, 1, 0), run(k, 0, 1)) < 3) kill.push(k);
    // 굵은 빨간 긴 선(테두리·벽 선)도 지움 (사용자: 광주충장NC점 '키링/참류'·'슬리퍼'가 아래 빨간 굵은 선에 붙어 한 덩어리가 됐고, 글자보다 훨씬 큰 덩어리는 버려서 매대명이 안 잡혔음).
    // 가로·세로로 25pt 넘게 곧게 이어진 빨간 점 = 선 (글자 한 획은 그보다 훨씬 짧음)
    if (big.length) { const L = 25 * SC;
      for (let y = 0; y < ch; y++) { let s = -1; for (let x = 0; x <= cw; x++) { const on = x < cw && mask[y * cw + x]; if (on && s < 0) s = x; else if (!on && s >= 0) { if (x - s >= L) for (let t = s; t < x; t++) kill.push(y * cw + t); s = -1; } } }
      for (let x = 0; x < cw; x++) { let s = -1; for (let y = 0; y <= ch; y++) { const on = y < ch && mask[y * cw + x]; if (on && s < 0) s = y; else if (!on && s >= 0) { if (y - s >= L) for (let t = s; t < y; t++) kill.push(t * cw + x); s = -1; } } } }
    for (const k of kill) { mask[k] = 0; killed[k] = 1; } }
  // 붙어 있는 빨간 점 덩어리 (글자 조각)
  const seen = new Uint8Array(cw * ch), stack = new Int32Array(cw * ch), comps = [];
  for (let s0 = 0; s0 < mask.length; s0++) {
    if (!mask[s0] || seen[s0]) continue;
    let sp = 0, n = 0, x0 = cw, y0 = ch, x1 = 0, y1 = 0; stack[sp++] = s0; seen[s0] = 1;
    while (sp) {
      const k = stack[--sp], x = k % cw, y = (k - x) / cw; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue;
        const q = ny * cw + nx; if (mask[q] && !seen[q]) { seen[q] = 1; stack[sp++] = q; }
      }
    }
    if (n >= 4 && x1 - x0 < 40 * SC && y1 - y0 < 40 * SC) comps.push({ x0: x0 / SC, y0: y0 / SC, x1: (x1 + 1) / SC, y1: (y1 + 1) / SC });
  }
  if (!comps.length) return { w: W, h: H, image, groups: [], dims: [], mods: [], lines: 0, darkKept: 0 };
  // 글자 조각 → 매대명 덩어리 (같은 줄 가까이 · 위아래로 붙은 줄)
  const hs = comps.map(c => c.y1 - c.y0).sort((a, b) => a - b), med = hs[Math.floor(hs.length / 2)];
  const par = comps.map((_, i) => i), find = i => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
  const cell = 10, grid = new Map(), key = (gx, gy) => gx + ',' + gy;
  comps.forEach((c, i) => { for (let gx = Math.floor(c.x0 / cell) - 1; gx <= Math.floor(c.x1 / cell) + 1; gx++) for (let gy = Math.floor(c.y0 / cell) - 1; gy <= Math.floor(c.y1 / cell) + 1; gy++) { const k = key(gx, gy); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); } });
  const labOf = c => { if (!labels) return -1; const x = (c.x0 + c.x1) / 2, y = (c.y0 + c.y1) / 2; let best = -1, ba = Infinity;
    labels.forEach((L, li) => { if (x >= L.x - 0.5 && x <= L.x + L.w + 0.5 && y >= L.y - 0.5 && y <= L.y + L.h + 0.5 && L.w * L.h < ba) { ba = L.w * L.h; best = li; } }); return best; };
  comps.forEach((a, i) => {
    const cand = new Set();
    for (let gx = Math.floor(a.x0 / cell) - 1; gx <= Math.floor(a.x1 / cell) + 1; gx++) for (let gy = Math.floor(a.y0 / cell) - 1; gy <= Math.floor(a.y1 / cell) + 1; gy++) (grid.get(key(gx, gy)) || []).forEach(j => cand.add(j));
    for (const j of cand) {
      if (j <= i) continue; const b = comps[j], lh = Math.max(a.y1 - a.y0, b.y1 - b.y0, med);
      const hgap = Math.max(b.x0 - a.x1, a.x0 - b.x1, 0), vgap = Math.max(b.y0 - a.y1, a.y0 - b.y1, 0);
      const same = Math.abs((a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2) < lh * 0.6;
      if (labels) { const la = labOf(a), lb = labOf(b); if (la >= 0 && lb >= 0 && la !== lb) continue; }
      if ((same && hgap < lh * 0.6) || (vgap < lh * 0.45 && hgap < lh * 0.3)) par[find(i)] = find(j);
    }
  });
  const byRoot = new Map(); comps.forEach((c, i) => { const r = find(i); if (!byRoot.has(r)) byRoot.set(r, []); byRoot.get(r).push(c); });
  const boxes = [...byRoot.values()].map(v => ({ x0: Math.min(...v.map(c => c.x0)), y0: Math.min(...v.map(c => c.y0)), x1: Math.max(...v.map(c => c.x1)), y1: Math.max(...v.map(c => c.y1)), n: v.length, fs: med, cs: v }))
    .sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  // 글자 인식
  say(`매대명 ${boxes.length}개 글자 읽는 중… (처음엔 1~2분 걸려요)`);
  const T = await loadScript(TESS_URL, 'Tesseract'), base = new URL('lib/tess/', location.href).href;
  const wOpt = { workerPath: base + 'worker.min.js', corePath: base, langPath: base.replace(/\/$/, ''), gzip: true };
  const worker = await T.createWorker(['kor', 'eng'], 1, wOpt);
  // 한국어만 읽는 도구 (사용자: 텀블러1을 BED, 무드등을 PES로 읽음 — 한국어+영어로 읽으면 깨끗한 한글도 영어로 맞히는 때가 있음). 필요할 때만 만듦
  let korW = null, engW = null; const kor = async () => { if (!korW) { korW = await T.createWorker(['kor'], 1, wOpt); await korW.setParameters({ tessedit_pageseg_mode: '7' }); } return korW; };
  await worker.setParameters({ tessedit_pageseg_mode: '6' });
  const groups = [];
  // 네모 하나(도면 좌표)를 잘라서 글자 인식 → 줄들 · 점수
  const clean = t => String(t || '').split('\n').map(l => l.replace(/[|\\`~^_=“”"'‘’]/g, '').replace(/\s+/g, ' ').trim()).filter(l => /[가-힣A-Za-z0-9]/.test(l));
  const readBox = async (b, wk = worker) => {
    const X0 = Math.max(0, Math.floor(b.x0 * SC) - 2), Y0 = Math.max(0, Math.floor(b.y0 * SC) - 2), X1 = Math.min(cw, Math.ceil(b.x1 * SC) + 2), Y1 = Math.min(ch, Math.ceil(b.y1 * SC) + 2);
    const bw = X1 - X0, bh = Y1 - Y0, pad = 20;
    const t = document.createElement('canvas'), tg = t.getContext('2d'), im = tg.createImageData(bw, bh); t.width = bw; t.height = bh;
    // 글자 테두리를 부드럽게: 빨간 점 근처(1칸)는 '얼마나 빨간지'로 진하기를 정함 (딱 잘라 흑백이면 테두리가 울퉁불퉁 → 비슷한 글자로 헷갈림)
    const red = k => { const j = k * 4, r = px[j], g = px[j + 1], b = px[j + 2]; return r - Math.max(g, b); }, rs = [];
    for (let y = 0; y < bh; y += 2) for (let x = 0; x < bw; x += 2) { const k = (Y0 + y) * cw + X0 + x; if (mask[k]) rs.push(red(k)); }
    rs.sort((a, b) => a - b); const ref = Math.max(60, rs[Math.floor(rs.length * 0.5)] || 120);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      const k = (Y0 + y) * cw + X0 + x, o = (y * bw + x) * 4; let v = 255;
      if (mask[k]) v = 0;
      else if (SOFT && !killed[k]) { let nb = 0; for (let dy = -1; dy <= 1 && !nb; dy++) for (let dx = -1; dx <= 1; dx++) { const q = k + dy * cw + dx; if (q >= 0 && q < mask.length && mask[q]) { nb = 1; break; } } if (nb) v = Math.round(255 * (1 - Math.min(1, Math.max(0, red(k)) / ref))); }
      im.data[o] = im.data[o + 1] = im.data[o + 2] = v; im.data[o + 3] = 255;
    }
    t.getContext('2d').putImageData(im, 0, 0);
    const mk = (Z, bl) => { const c = document.createElement('canvas'); c.width = Math.round(bw * Z) + pad * 2; c.height = Math.round(bh * Z) + pad * 2; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); if (bl) g.filter = `blur(${bl}px)`; g.drawImage(t, pad, pad, Math.round(bw * Z), Math.round(bh * Z)); return c; };
    let c2 = mk(2, 0), data = (await wk.recognize(c2)).data;
    let best = { lines: clean(data.text), conf: data.confidence };
    // 잘 안 읽히면 (빨간 글씨를 뽑아 낸 글자가 거칠어서 — 색 바탕 위 매대명) 부드럽게·작게도 읽어 보고 가장 잘 읽힌 것
    if (best.conf < 70) for (const [Z, bl] of [[2, 1.2], [1, 0.5]]) {
      const c = mk(Z, bl), d = (await wk.recognize(c)).data, l = clean(d.text);
      if (l.length && (d.confidence > best.conf + 5 || !best.lines.length)) { best = { lines: l, conf: d.confidence }; c2 = c; }
    }
    if (bh > bw * 2.2) for (const a of [-90, 90]) { // 세로로 쓴 매대명 (사용자): 눕혀서도 읽어 보고 더 잘 읽힌 쪽
      const c3 = document.createElement('canvas'); c3.width = c2.height; c3.height = c2.width; const g3 = c3.getContext('2d');
      g3.fillStyle = '#fff'; g3.fillRect(0, 0, c3.width, c3.height); g3.translate(c3.width / 2, c3.height / 2); g3.rotate(a * Math.PI / 180); g3.drawImage(c2, -c2.width / 2, -c2.height / 2);
      const r3 = (await wk.recognize(c3)).data, l3 = clean(r3.text);
      if (l3.length && r3.confidence > best.conf + 5) best = { lines: l3, conf: r3.confidence };
    }
    return best;
  };
  const r2 = n => +n.toFixed(2), skipped = [];
  try {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      let { lines, conf } = await readBox(b);
      const x = r2(b.x0), y = r2(b.y0), w = r2(b.x1 - b.x0), hh = r2(b.y1 - b.y0);
      // 줄마다 따로 '한 줄' 모드로도 읽음 (사용자: 오타가 많음 — 여러 줄을 한꺼번에 읽으면 '앨범'을 '앨버 르므'로 읽었음). 받침만 따로 떨어진 낮은 줄은 위 줄에 붙임
      const lr = [];
      for (const c of b.cs.slice().sort((p, q) => p.y0 - q.y0)) {
        const r = lr.find(r => Math.min(r.y1, c.y1) - Math.max(r.y0, c.y0) > Math.min(r.y1 - r.y0, c.y1 - c.y0) * 0.3);
        if (r) { r.x0 = Math.min(r.x0, c.x0); r.x1 = Math.max(r.x1, c.x1); r.y0 = Math.min(r.y0, c.y0); r.y1 = Math.max(r.y1, c.y1); } else lr.push({ x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1 });
      }
      lr.sort((p, q) => p.y0 - q.y0);
      for (let k = 1; k < lr.length; k++) { const p = lr[k - 1], q = lr[k]; if (q.y1 - q.y0 < (p.y1 - p.y0) * 0.6 && q.y0 - p.y1 < b.fs * 0.35 && q.x0 >= p.x0 - b.fs * 0.3 && q.x1 <= p.x1 + b.fs * 0.3) { p.x0 = Math.min(p.x0, q.x0); p.x1 = Math.max(p.x1, q.x1); p.y1 = Math.max(p.y1, q.y1); lr.splice(k--, 1); } }
      // 작은 글씨는 받침 줄이 위 글자와 높이가 같아 따로 줄이 되기도 함 → 딱 붙은 줄을 합친 것도 읽어 보고 더 잘 읽힌 쪽
      const lr2 = []; for (const r of lr) { const p = lr2.at(-1); if (p && r.y0 - p.y1 < b.fs * 0.15 && Math.min(p.x1, r.x1) - Math.max(p.x0, r.x0) > Math.min(p.x1 - p.x0, r.x1 - r.x0) * 0.5) { p.x0 = Math.min(p.x0, r.x0); p.x1 = Math.max(p.x1, r.x1); p.y1 = Math.max(p.y1, r.y1); } else lr2.push({ ...r }); }
      if (lr.length && lr.length <= 5 && !(hh > w * 2.2)) {
        await worker.setParameters({ tessedit_pageseg_mode: '7' });
        for (const cand of lr2.length < lr.length ? [lr, lr2] : [lr]) {
          const rr = []; for (const r of cand) rr.push(await readBox(r));
          const rl = rr.map(z => z.lines.join(' ')).filter(Boolean), rc = rr.reduce((a, z) => a + z.conf, 0) / rr.length;
          const nk = l => jamo(l.join('').replace(/[^가-힣A-Za-z0-9]/g, '')).length; // 글자가 많이 빠진 읽기는 안 씀 (줄 하나를 통째로 놓친 것)
          if (rl.length && nk(rl) >= nk(lines) * 0.6 && rc + lexHit(rl, lex) * 15 >= conf + lexHit(lines, lex) * 15) { lines = rl; conf = rc; }
        }
        await worker.setParameters({ tessedit_pageseg_mode: '6' });
      }
      // 영어로만 읽혔거나 점수가 낮으면 한국어만으로 줄마다 다시 읽어 더 나은 쪽 (영어 매대명 PEN·USB는 점수가 높아 그대로)
      const kscore = (ls, c) => c + lexHit(ls.map(l => fixMdLabel(l, lex)), lex) * 20 + (/[가-힣]/.test(ls.join('')) ? 15 : 0);
      if (lr.length && lr.length <= 5 && !(hh > w * 2.2) && (conf < 80 || !/[가-힣]/.test(lines.join('')) || lexHit(lines.map(l => fixMdLabel(l, lex)), lex) < 0.5)) {
        const kw = await kor(), rr = []; for (const r of lr) rr.push(await readBox(r, kw));
        const rl = rr.map(z => z.lines.join(' ')).filter(Boolean), rc = rr.reduce((a, z) => a + z.conf, 0) / rr.length;
        if (rl.length && kscore(rl, rc) > kscore(lines, conf)) { lines = rl; conf = rc; }
      }
      // 나누기용 조각 (사용자: 붙은 매대명이 한 묶음이 되면 나눌 수 있게): 줄마다, 같은 줄에서도 글자 하나 넘게 떨어지면 따로 → 조각마다 따로 글자 인식
      const rows = [];
      // 줄 = 위아래로 겹치는 조각들 (받침·모음 조각 높이가 달라도 한 줄). 큰 조각부터 줄을 만들고, 줄 높이는 처음 조각 그대로 둠
      // (사용자: 대구신매점 '브러쉬·뷰티/마사지·화장소품1…'처럼 높이가 조금씩 다른 매대명이 사슬처럼 한 줄로 이어져 이상하게 쪼개졌음)
      for (const c of b.cs.slice().sort((p, q) => (q.y1 - q.y0) - (p.y1 - p.y0) || p.y0 - q.y0)) {
        let r = null, bo = 0;
        for (const z of rows) { const o = Math.min(z.b1, c.y1) - Math.max(z.b0, c.y0); if (o > Math.min(z.b1 - z.b0, c.y1 - c.y0) * 0.3 && o > bo) { bo = o; r = z; } }
        if (r) { r.cs.push(c); r.y0 = Math.min(r.y0, c.y0); r.y1 = Math.max(r.y1, c.y1); } else rows.push({ y0: c.y0, y1: c.y1, b0: c.y0, b1: c.y1, cs: [c] });
      }
      rows.sort((p, q) => p.y0 - q.y0);
      const segs = [];
      for (const r of rows) {
        let cur = null; const rh = r.b1 - r.b0, gapMax = Math.max(rh, b.fs * 1.5) * 0.8; // 글자 크기 = 줄 높이
        for (const c of r.cs.sort((p, q) => p.x0 - q.x0)) {
          if (cur && c.x0 - cur.x1 <= gapMax) { cur.x1 = Math.max(cur.x1, c.x1); cur.y0 = Math.min(cur.y0, c.y0); cur.y1 = Math.max(cur.y1, c.y1); cur.cs.push(c); }
          else segs.push(cur = { x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1, cs: [c], rh });
        }
      }
      // 조각 안의 글자 사이 빈틈 자리 (사용자: 붙은 매대명을 나눌 때 글자 사이 애매한 곳에서 잘렸음 → 실제 빈틈에서 자르게). 넓은 순서로 15개
      for (const sg of segs) { const gs2 = []; let mx = -Infinity; for (const c of sg.cs.slice().sort((p, q) => p.x0 - q.x0)) { if (mx > -Infinity && c.x0 - mx > sg.rh * 0.12) gs2.push({ x: r2((mx + c.x0) / 2), w: r2(c.x0 - mx) }); mx = Math.max(mx, c.x1); } sg.gaps = gs2.sort((p, q) => q.w - p.w).slice(0, 15); }
      let ps = [];
      if (segs.length > 1) await worker.setParameters({ tessedit_pageseg_mode: '7' }); // 조각 = 한 줄
      if (segs.length > 1) for (const sg of segs) { const rd = await readBox(sg), tx = joinLabel(rd.lines); const tc = tx.replace(/\s+/g, ''); if (tc && sg.x1 - sg.x0 > b.fs * 0.5 && (tc.length > 1 || sg.x1 - sg.x0 > b.fs)) ps.push({ text: tx, x: r2(sg.x0), y: r2(sg.y0), w: r2(sg.x1 - sg.x0), h: r2(sg.y1 - sg.y0), lh: r2(b.fs), ...(sg.gaps.length ? { gaps: sg.gaps } : {}) }); }
      if (segs.length > 1) await worker.setParameters({ tessedit_pageseg_mode: '6' });
      // 통째로는 못 읽었는데(사용자: 비스듬히 놓인 두 매대명이 표시선으로 붙어 통째 인식이 비었음) 조각으로 읽히면 조각 글자로
      if (!joinLabel(lines).replace(/\s+/g, '') && ps.length) { lines = ps.map(p => p.text); conf = 60; }
      if (!joinLabel(lines).replace(/\s+/g, '') && b.n > 3) { await worker.setParameters({ tessedit_pageseg_mode: '11' }); const rd = await readBox(b); await worker.setParameters({ tessedit_pageseg_mode: '6' }); if (rd.lines.length) { lines = rd.lines; conf = Math.max(conf, rd.conf); } }
      const raw = joinLabel(lines); lines = lines.map(l => fixMdLabel(l, lex)).filter(Boolean);
      if (lines.some(l => /[가-힣]/.test(l))) lines = lines.filter(l => /[가-힣]/.test(l) || lexHit([l], lex) > 0 || /^\/?[A-Za-z][A-Za-z0-9./&-]{2,}/.test(l) && l.length > 3); // 한글 줄이 있으면 'A'·'PES' 같은 짧은 부스러기 줄은 뺌
      ps.forEach(q => { q.text = fixMdLabel(q.text, lex); }); // 조각 글자도 오타 고치기
      const ko = joinLabel(lines), compact = ko.replace(/\s+/g, '');
      const numOnly = /^[\d,.]{2,6}$/.test(compact) || (/^[\d,.OoCcIl]{2,5}$/.test(compact) && (compact.match(/\d/g) || []).length >= 2); // 빨간 치수 숫자 (사용자: 대구신매점 800·1,000)
      // 선 부스러기 (사용자 도면: 굵은 빨간 선을 지운 뒤 남은 모서리·눈금 조각을 'a'·'ㅡㅡ【ㅡ'처럼 읽음): 한글 글자 1개 이하 + 영어 낱말(3글자 이상) 없음 + 기호·자모가 많거나 아주 짧음
      const hang = (compact.match(/[가-힣]/g) || []).length, junk = hang <= 1 && !/[A-Za-z]{3,}/.test(compact) && ((compact.match(/[^가-힣A-Za-z0-9\/()&.]/g) || []).length >= 3 || (!hang && compact.length <= 3));
      if (!compact || numOnly || junk || (conf < 35 && compact.length <= 2 && b.n < 4) || Math.max(w, hh) < b.fs * 1.5) { skipped.push({ ko, conf: Math.round(conf), x, y, w, h: hh }); continue; } // 화살표·점 같은 빨간 표시는 뺌
      const parts = ps.length > 1 ? ps : [{ text: ko, x, y, w, h: hh, lh: r2(b.fs), ...(segs.length === 1 && segs[0].gaps.length ? { gaps: segs[0].gaps } : {}) }];
      groups.push({ id: 'g' + groups.length, ko, lines, parts, ...(raw !== ko ? { ocrKo: raw } : {}), x, y, w, h: hh, fs: r2(b.fs), ocr: Math.round(conf) });
      if (i % 10 === 9) say(`매대명 글자 읽는 중… ${i + 1} / ${boxes.length}`);
    }
    say('A-1 같은 모듈 찾는 중…');
    var modOut = await pdfModules();
  } finally { await worker.terminate(); if (korW) await korW.terminate(); if (engW) await engW.terminate(); }
  return { w: W, h: H, image, groups, dims: modOut?.dims || [], mods: modOut?.mods || [], lines: groups.length, darkKept: 0, skipped };
  // 중앙 매대 모듈 (사용자: PDF·JPG 도면도 A-1 모듈부터 번호): 검은 선 덩어리(가운데 막대 + 칸 + 'A-5' 동그라미가 한 덩어리로 이어짐) 안에서
  // 'A-5' 같은 검은 글씨를 읽음 → mods(덩어리 범위, type '모듈') + dims('A-5' 자리). 번호 매기기(dwIslands)가 그대로 씀
  async function pdfModules() {
    const U = SC, dk = new Uint8Array(cw * ch);
    for (let i = 0, j = 0; i < dk.length; i++, j += 4) if (Math.max(px[j], px[j + 1], px[j + 2]) < 110) dk[i] = 1;
    // ① 검은 선 덩어리(가운데 막대 + 칸 + 동그라미) = 모듈 범위 후보
    const seen2 = new Uint8Array(cw * ch), st2 = new Int32Array(cw * ch), cand = [];
    for (let s0 = 0; s0 < dk.length; s0++) {
      if (!dk[s0] || seen2[s0]) continue;
      let sp = 0, x0 = cw, y0 = ch, x1 = 0, y1 = 0; st2[sp++] = s0; seen2[s0] = 1;
      while (sp) { const k = st2[--sp], x = k % cw, y = (k - x) / cw; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue; const q = ny * cw + nx; if (dk[q] && !seen2[q]) { seen2[q] = 1; st2[sp++] = q; } } }
      const w = (x1 - x0) / U, h = (y1 - y0) / U;
      if (Math.max(w, h) >= 40 && Math.min(w, h) >= 12 && w < W * 0.5 && h < H * 0.5) cand.push({ x0, y0, x1, y1 });
    }
    // ② 긴 곧은 선은 지움(선이 'A-5' 글씨·동그라미를 가로지름) → 남은 점 덩어리 중 굽은 조각(동그라미 조각)
    const L = 12 * U, keep = new Uint8Array(cw * ch);
    { const vr = new Uint16Array(cw * ch);
      for (let x = 0; x < cw; x++) { let y = 0; while (y < ch) { if (!dk[y * cw + x]) { y++; continue; } let e = y; while (e < ch && dk[e * cw + x]) e++; for (let t = y; t < e; t++) vr[t * cw + x] = Math.min(65535, e - y); y = e; } }
      for (let y = 0; y < ch; y++) { let x = 0; while (x < cw) { if (!dk[y * cw + x]) { x++; continue; } let e = x; while (e < cw && dk[y * cw + e]) e++; if (e - x < L) for (let t = x; t < e; t++) if (vr[y * cw + t] < L) keep[y * cw + t] = 1; x = e; } } }
    const lab = new Int32Array(cw * ch), stk = []; let nl = 0; let arcs = [];
    for (let i = 0; i < keep.length; i++) { if (!keep[i] || lab[i]) continue; nl++; let x0 = cw, y0 = ch, x1 = 0, y1 = 0, n = 0; stk.push(i); lab[i] = nl;
      while (stk.length) { const k = stk.pop(), x = k % cw, y = (k - x) / cw; n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue; const q = ny * cw + nx; if (keep[q] && !lab[q]) { lab[q] = nl; stk.push(q); } } }
      const w = (x1 - x0) / U, h = (y1 - y0) / U; if (w >= 6 && w <= 70 && h >= 4 && h <= 40 && n < (x1 - x0) * (y1 - y0) * 0.3) arcs.push({ x0, y0, x1, y1 }); }
    // 선에 끊긴 동그라미 조각(반쪽·4분의 1)을 이어 붙임
    for (let again = true; again;) { again = false;
      for (let i = 0; i < arcs.length && !again; i++) for (let j = i + 1; j < arcs.length; j++) { const a2 = arcs[i], b2 = arcs[j], gp = 16 * U;
        if (a2.x0 <= b2.x1 + gp && b2.x0 <= a2.x1 + gp && a2.y0 <= b2.y1 + gp && b2.y0 <= a2.y1 + gp) { const m2 = { x0: Math.min(a2.x0, b2.x0), y0: Math.min(a2.y0, b2.y0), x1: Math.max(a2.x1, b2.x1), y1: Math.max(a2.y1, b2.y1) };
          if ((m2.x1 - m2.x0) / U > 75 || (m2.y1 - m2.y0) / U > 45) continue; arcs[i] = m2; arcs.splice(j, 1); again = true; break; } } }
    const rings = arcs.filter(r => { const w = (r.x1 - r.x0) / U, h = (r.y1 - r.y0) / U; return w >= 18 && w <= 75 && h >= 9 && h <= 45 && w > h * 1.2; });
    if (!rings.length) return null;
    // ③ 동그라미 윗줄('A-5')만 잘라 영어만 읽는 도구로 (큰 글자만 남김: 곡선·끊긴 '-'는 뺌)
    if (!engW) { engW = await T.createWorker(['eng'], 1, wOpt); await engW.setParameters({ tessedit_pageseg_mode: '7' }); }
    const marks = [], unread = [];
    // 동그라미를 가로지르는 선만 지움 (동그라미 폭의 60% 넘게 곧게 이어진 선). 글자 획(4의 가로줄 등)은 남김 (사용자: 대구신매점 A-4가 A-1로 읽힘)
    const crossLine = (x, y, rw, rh) => { let a = x, b = x; while (a > 0 && dk[y * cw + a - 1]) a--; while (b < cw - 1 && dk[y * cw + b + 1]) b++; if (b - a > rw * 0.6) return true;
      a = y; b = y; while (a > 0 && dk[(a - 1) * cw + x]) a--; while (b < ch - 1 && dk[(b + 1) * cw + x]) b++; return b - a > rh * 0.9; };
    for (const rg of rings) {
      const rw = rg.x1 - rg.x0, rh = rg.y1 - rg.y0, X0 = Math.round(rg.x0 + rw * 0.03), X1 = Math.round(rg.x1 - rw * 0.03), Y0 = Math.round(rg.y0 + rh * 0.04), Y1 = Math.round(rg.y0 + rh * 0.58);
      const cw3 = X1 - X0, ch3 = Y1 - Y0, c3 = document.createElement('canvas'); c3.width = cw3 + 40; c3.height = ch3 + 40; const g3 = c3.getContext('2d'), im3 = g3.createImageData(c3.width, c3.height);
      for (let y = 0; y < c3.height; y++) for (let x = 0; x < c3.width; x++) { const lx = X0 + x - 20, ly = Y0 + y - 20, o = (y * c3.width + x) * 4, ex = (lx - (rg.x0 + rg.x1) / 2) / (rw / 2), ey = (ly - (rg.y0 + rg.y1) / 2) / (rh / 2);
        const v = lx >= X0 && ly >= Y0 && lx < X1 && ly < Y1 && dk[ly * cw + lx] && !crossLine(lx, ly, rw, rh) && ex * ex + ey * ey < 0.85 ? 0 : 255; im3.data[o] = im3.data[o + 1] = im3.data[o + 2] = v; im3.data[o + 3] = 255; }
      { const seen3 = new Uint8Array(c3.width * c3.height), comps3 = [];
        for (let i = 0; i < seen3.length; i++) { if (im3.data[i * 4] || seen3[i]) continue; const pts = [i]; seen3[i] = 1; let y0 = c3.height, y1 = 0, x0 = c3.width, x1 = 0;
          for (let q = 0; q < pts.length; q++) { const k = pts[q], x = k % c3.width, y = (k - x) / c3.width; if (y < y0) y0 = y; if (y > y1) y1 = y; if (x < x0) x0 = x; if (x > x1) x1 = x;
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= c3.width || ny >= c3.height) continue; const r = ny * c3.width + nx; if (!im3.data[r * 4] && !seen3[r]) { seen3[r] = 1; pts.push(r); } } }
          comps3.push({ pts, x0, x1, tall: y1 - y0 >= ch3 * 0.45 }); }
        // 작은 조각('-'·곡선)은 지움. 단 큰 글자와 위아래로 겹치는 조각은 남김 (사용자: 대구신매점 'A-4'는 글꼴이 끊어져 있어 4의 왼쪽이 떨어져 나가 'A-1'로 읽혔음)
        for (const c of comps3) if (!c.tall && !comps3.some(t => t.tall && Math.min(t.x1, c.x1) - Math.max(t.x0, c.x0) > 0)) for (const k of c.pts) im3.data[k * 4] = im3.data[k * 4 + 1] = im3.data[k * 4 + 2] = 255; }
      g3.putImageData(im3, 0, 0);
      const raw3 = String((await engW.recognize(c3)).data.text || '').replace(/[\s\-–—.]+/g, ''), mm = raw3.match(/^([A-Za-z]{1,2}?)([0-9lIiT|OoSsZzgqB]{1,3})$/);
      const dig = mm ? mm[2].replace(/[lIiT|]/g, '1').replace(/[Oo]/g, '0').replace(/[Ss]/g, '5').replace(/[Zz]/g, '2').replace(/[gq]/g, '9').replace(/B/g, '8') : '';
      if (mm && /^[1-9]\d*$/.test(dig) && mm[1].toUpperCase() !== 'O') marks.push({ t: mm[1].toUpperCase() + '-' + dig, rg }); else unread.push(rg);
    }
    // 못 읽은 동그라미가 하나이고 빠진 번호도 하나면 그 번호 (사용자: 대구신매점 A-7은 검은 기둥이 글자를 가려 못 읽어 A-7 매대가 흩어졌음)
    if (unread.length === 1 && marks.length >= 3) {
      const L = marks[0].t.split('-')[0], nums = new Set(marks.filter(m => m.t.startsWith(L + '-')).map(m => +m.t.split('-')[1])), mx = Math.max(...nums);
      const miss = []; for (let n = 1; n <= mx; n++) if (!nums.has(n)) miss.push(n);
      if (miss.length === 1) marks.push({ t: L + '-' + miss[0], rg: unread[0] });
    }
    if (!marks.length) return null;
    // ④ 모듈 범위: 동그라미가 들어 있는 검은 선 덩어리. 없으면(선이 회색) 동그라미에서 위아래·좌우로 막대를 따라가 길이를 잼
    const ink = (x, y) => { if (x < 0 || y < 0 || x >= cw || y >= ch) return false; const j = (y * cw + x) * 4; return Math.max(px[j], px[j + 1], px[j + 2]) < 235 && !mask[y * cw + x]; };
    const run = (cx, cy, dx, dy, half) => { let t = 0, gap = 0, last = 0; for (t = 1; t < 400 * U && gap < 6 * U; t++) { const x = cx + dx * t, y = cy + dy * t; let hit = false; for (let o = -half; o <= half && !hit; o += 2) hit = ink(x + dy * o, y + dx * o); if (hit) { gap = 0; last = t; } else gap++; } return last; };
    const mods = [], dims = [];
    for (const { t, rg } of marks) {
      const cx = Math.round((rg.x0 + rg.x1) / 2), cy = Math.round((rg.y0 + rg.y1) / 2), rw = rg.x1 - rg.x0, rh = rg.y1 - rg.y0;
      let box = cand.filter(c => cx >= c.x0 && cx <= c.x1 && cy >= c.y0 && cy <= c.y1).sort((a, b) => (a.x1 - a.x0) * (a.y1 - a.y0) - (b.x1 - b.x0) * (b.y1 - b.y0))[0];
      if (!box) {
        const half = Math.round(2 * U), up = run(cx, rg.y0, 0, -1, half), dn = run(cx, rg.y1, 0, 1, half), lf = run(rg.x0, cy, -1, 0, half), rt = run(rg.x1, cy, 1, 0, half);
        const side = Math.max(rw * 0.55, 18 * U);
        box = up + dn >= lf + rt ? { x0: cx - side, x1: cx + side, y0: rg.y0 - up, y1: rg.y1 + dn } : { x0: rg.x0 - lf, x1: rg.x1 + rt, y0: cy - side, y1: cy + side };
      }
      mods.push({ x: r2(box.x0 / U), y: r2(box.y0 / U), w: r2((box.x1 - box.x0) / U), h: r2((box.y1 - box.y0) / U), type: '모듈', lim: 2 });
      dims.push({ text: t, x: r2(rg.x0 / U), y: r2(rg.y0 / U), w: r2(rw / U), h: r2(rh / U) });
    }
    return { mods, dims };
  }
}
// 그 매장 POG 매대명 낱말 (도면 글자 인식 오타 고치기에 씀). POG가 없으면 빈 목록
async function storeMdWords(st) {
  if (!st) return [];
  const ps = state.pogs.filter(p => p.storeId === st.id || (st.code && String(p.storeCode || '').trim() === String(st.code).trim())), out = new Set();
  const lists = await Promise.all(ps.map(p => getDocs(collection(db, 'pogs', p.id, 'fixtures')).then(x => x.docs.map(d => d.data())).catch(() => [])));
  for (const f of lists.flat()) for (const n of [f.headerName, f.mdName]) for (const w of nameWords(String(n || '').replace(/^\s*\d+[.)]\s*/, ''))) if (w.length >= 2) out.add(w.replace(/\d+$/, ''));
  for (const f of lists.flat()) for (const n of [f.headerName, f.mdName]) for (const m of String(n || '').matchAll(/([가-힣A-Za-z]+)\d*\s*\/\s*([가-힣A-Za-z]+)/g)) out.add(m[1] + '/' + m[2]); // 'A/B' 묶음
  return [...out];
}
// SVG 안의 윤곽선 매대명(빨간 모양) → 그림으로 바꿔 글자 인식 → SVG 글자 매대명과 합쳐 다시 묶음 (사용자: 대구신매점 SVG)
async function svgOutlined(an, store) {
  toast(`글자가 아닌(윤곽선) 매대명도 읽는 중… 몇 분 걸릴 수 있어요`);
  const sc = 4000 / Math.max(an.w, an.h), cw = Math.round(an.w * sc), ch = Math.round(an.h * sc);
  const x = new DOMParser().parseFromString(an.outline, 'image/svg+xml').documentElement; x.setAttribute('width', cw); x.setAttribute('height', ch);
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(x)], { type: 'image/svg+xml' }));
  try {
    const img = new Image(); await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('윤곽선 매대명을 그림으로 못 바꿨어요')); img.src = url; });
    const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch; const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cw, ch); cx.drawImage(img, 0, 0, cw, ch);
    const blob = await new Promise(ok => cv.toBlob(ok, 'image/png'));
    const kk = 1190 / Math.max(an.w, an.h), labels = (an.oboxes || []).map(b => ({ x: b.x * kk, y: b.y * kk, w: b.w * kk, h: b.h * kk })); // analyzePdf는 그림 긴 쪽을 1190으로 봄
    const pa = await analyzePdf(new File([blob], 'outline.png', { type: 'image/png' }), toast, await storeMdWords(store), labels.length ? labels : null);
    const k = an.w / pa.w, r2 = n => +(n * k).toFixed(2);
    const ocr = pa.groups.flatMap(g => g.parts.map(q => ({ text: q.text, x: q.x * k, y: q.y * k, w: q.w * k, h: q.h * k, lh: (q.lh || q.h) * k, red: true, ...(q.gaps ? { gaps: q.gaps.map(z => ({ x: r2(z.x), w: r2(z.w) })) } : {}) }))).filter(q => String(q.text || '').trim());
    const out = { ...an };
    if (ocr.length) { out.groups = groupLines([...an.glines, ...ocr]); out.ocrN = ocr.length; }
    if (!(an.dims || []).some(d => MODULE_RE.test(String(d.text || '').replace(/\s+/g, ''))) && (pa.mods || []).length) { // 'A-1'이 윤곽선이라 SVG에서 못 찾았으면 그림에서 찾은 것
      const sc2 = o => ({ ...o, x: r2(o.x), y: r2(o.y), w: r2(o.w), h: r2(o.h), ...(o.lim != null ? { lim: r2(o.lim) } : {}) });
      out.mods = [...(an.mods || []), ...pa.mods.map(sc2)]; out.dims = [...(an.dims || []), ...(pa.dims || []).map(sc2)];
    }
    return out;
  } catch (e) { toast('윤곽선 매대명은 못 읽었어요: ' + e.message); return an; }
  finally { URL.revokeObjectURL(url); }
}
async function uploadDrawing(file) {
  const isPdf = /\.(pdf|ai)$/i.test(file.name) || file.type === 'application/pdf' || isImgFile(file); // JPG·PNG도 같은 방법(그림에서 빨간 글씨 읽기)
  if (!isPdf && !/\.svg$/i.test(file.name) && file.type !== 'image/svg+xml') { alert('SVG·PDF·AI·JPG 파일만 올릴 수 있어요.\n(Illustrator: 파일 → 내보내기 → 다른 이름으로 내보내기 → SVG. 글씨는 윤곽선 만들기 하지 말아주세요)'); return; }
  const id = dw.id, store = state.stores.find(x => x.id === id);
  let an;
  try { toast('도면을 읽는 중…'); an = isPdf ? await analyzePdf(file, toast, await storeMdWords(store)) : await analyzeSvg(await file.text()); if (!isPdf && an.outline) an = await svgOutlined(an, store); }
  catch (e) { alert('도면을 읽지 못했어요: ' + e.message); return; }
  if (!an.groups.length && !confirm('도면에서 글자를 하나도 못 읽었어요.\n매대명을 윤곽선 만들기 했다면 POG에서 매대를 고를 수 없어요.\n그래도 올릴까요?')) return;
  const latest = dw.versions.at(-1), redo = latest && !latest.exported; // 아직 안 내보낸 버전이면 그 버전을 바꿈
  const no = redo ? latest.no : (latest?.no || 0) + 1, vId = redo ? latest.id : 'v' + no, ts = Date.now();
  const path = `drawings/${id}/v${no}_${ts}.${an.image ? 'jpg' : 'svg'}`;
  try {
    toast('도면 올리는 중…');
    const typ = { contentType: 'image/svg+xml' };
    if (an.image) await uploadBytes(sRef(st, path), an.image, { contentType: 'image/jpeg' }); // PDF·AI 도면 = 그림
    else await uploadBytes(sRef(st, path), new Blob([an.clean], { type: 'image/svg+xml' }), typ);
    const url = await getDownloadURL(sRef(st, path));
    if (redo) for (const p of [latest.path, latest.basePath]) if (p) deleteObject(sRef(st, p)).catch(() => { });
    await setDoc(doc(db, 'drawings', id, 'versions', vId), {
      no, fileName: file.name, url, path, w: an.w, h: an.h, groups: an.groups, dims: an.dims, mods: an.mods, lineCount: an.lines, kind: an.image ? 'pdf' : 'svg',
      memo: redo ? (latest.memo || '') : '', exported: false, uploadedAt: serverTimestamp(), uploadedBy: me(), uploadedByName: myName(),
    });
    await setDoc(doc(db, 'drawings', id), { ...dwStoreInfo(store), storeId: id, latestNo: no, latestExported: false, updatedAt: serverTimestamp(), updatedBy: me() }, { merge: true });
    dw.vId = vId;
    toast(`ver.${no} 올렸어요 · 매대명 ${an.groups.length}개 읽음${an.darkKept ? ` (검은 글씨 ${an.darkKept}개는 매대명으로 안 봄)` : ''}. 다 되면 '내보내기'를 눌러주세요`);
  } catch (e) { toast('올리기 실패: ' + e.message); }
}
$('#dw-export').onclick = async () => {
  const v = curVersion(); if (!v || v.exported) return;
  if (!needArea()) return;
  if (!confirm(`ver.${v.no}을(를) 내보낼까요?\n내보내면 온라인 도면과 POG에서 쓸 수 있어요. 고칠 게 생기면 '재업로드'로 다음 버전을 올리면 돼요.`)) return;
  const b = writeBatch(db);
  b.update(doc(db, 'drawings', dw.id, 'versions', v.id), { exported: true, exportedAt: serverTimestamp(), exportedBy: me() });
  addLog(['drawings', dw.id], { vId: v.id, area: 'up', act: '내보내기', what: `ver.${v.no}` });
  b.set(doc(db, 'drawings', dw.id), { status: 'final', latestExported: v.no === dw.doc?.latestNo, updatedAt: serverTimestamp() }, { merge: true });
  await b.commit();
  toast(`ver.${v.no}을(를) 내보냈어요. 최종본이면 버전 기록에서 ★를 눌러주세요`);
};
// 다시 편집 (사용자): 내보낸 마지막 버전을 '작성 중'으로 되돌림 → 재업로드하면 같은 버전을 바꿔치기, 다 고치면 다시 '내보내기'
$('#dw-reedit').onclick = async () => {
  const v = curVersion(); if (!v || !v.exported || v.id !== dw.versions.at(-1)?.id) return;
  const others = dw.versions.filter(x => x.exported && x.id !== v.id);
  if (!confirm(`ver.${v.no}을(를) 다시 편집할까요?\n'작성 중'으로 바뀌어서 파일 바꾸기(재업로드)·매대명 묶음을 고칠 수 있어요. 다 고치면 '내보내기'를 다시 눌러 주세요.\n` +
    (others.length ? `다시 내보낼 때까지 온라인 도면·POG에는 ver.${others.at(-1).no}이(가) 보여요.` : '다시 내보낼 때까지 온라인 도면·POG에서 이 도면이 안 보여요.'))) return;
  const ref = doc(db, 'drawings', dw.id, 'versions', v.id), dref = doc(db, 'drawings', dw.id), st0 = dw.doc?.status || 'final';
  const open = async () => { const b = writeBatch(db); b.update(ref, { exported: false }); b.set(dref, { status: others.length ? 'final' : 'draft', latestExported: false, updatedAt: serverTimestamp() }, { merge: true }); await b.commit(); };
  try {
    await open();
    addLog(['drawings', dw.id], { vId: v.id, area: 'up', act: '다시 편집 (내보내기 취소)', what: `ver.${v.no}` });
    dwTrack(null, '다시 편집', async () => { const b = writeBatch(db); b.update(ref, { exported: true }); b.set(dref, { status: st0, latestExported: true, updatedAt: serverTimestamp() }, { merge: true }); await b.commit(); }, open);
    toast(`ver.${v.no}을(를) 다시 편집할 수 있어요. 다 고치면 '내보내기'를 눌러 주세요`);
  } catch (e) { alert('바꾸지 못했어요: ' + (e.code || e.message)); }
};
async function starVersion(v) {
  await setDoc(doc(db, 'drawings', dw.id), { finalVersion: v.id, finalNo: v.no, updatedAt: serverTimestamp(), updatedBy: me() }, { merge: true });
  addLog(['drawings', dw.id], { vId: v.id, area: 'up', act: '★ 최종본으로 정함', what: `ver.${v.no}` });
  toast(`ver.${v.no}을(를) 최종본(★)으로 정했어요. POG에서 이 도면이 보여요`);
}

// 그림: 업로드 화면 = 원본 + 읽은 매대명 표시 / 온라인 = 원본
// 저장 구역(v.crop, SVG 단위 {x,y,w,h}): 바깥 칸(.dw-canvas)은 그 구역 비율, 안쪽 전체 도면(.dw-full)을 밀어서 그 구역만 보이게
const dwCrop = v => { const c = v.crop; return c && c.w > 0 && c.h > 0 ? c : { x: 0, y: 0, w: v.w, h: v.h }; };
function drawingView(v, { onPick, onPickMany, used, others, selId, picks, plain, only, hits, full, seq, teamSel } = {}) {
  const c = full ? { x: 0, y: 0, w: v.w, h: v.h } : dwCrop(v);
  // 글자 칸이 도면과 꼭 같이 움직이도록 위치·크기를 직접 씀 (style.css가 예전 것이어도 어긋나지 않게)
  const wrap = h('div', { class: 'dw-full', style: `position:absolute;container-type:inline-size;left:${-c.x / c.w * 100}%;top:${-c.y / c.h * 100}%;width:${v.w / c.w * 100}%;height:${v.h / c.h * 100}%` },
    h('img', { src: v.url, alt: '', draggable: 'false', style: 'display:block;width:100%;height:100%;max-width:none' }));
  const cropped = c.w < v.w || c.h < v.h;
  const outer = h('div', { class: 'dw-canvas' + (cropped ? ' cropped' : ''), style: `--ar:${(c.w / c.h).toFixed(4)};position:relative;flex-shrink:0;aspect-ratio:${c.w} / ${c.h}${cropped ? ';overflow:hidden' : ''}` }, wrap);
  outer._full = wrap;
  const pct = (n, of) => `${(n / of * 100).toFixed(3)}%`;
  // 제품 찾기 화살표: 매대가 도면 맨 위쪽이면 화살표가 잘리지 않게 아래에서 가리킴
  const fdBelow = g => (g.y - c.y) / c.h < 0.15 ? ' fd-below' : '';
  if (only) outer.classList.add('fd-only');
  for (const g of v.groups || []) {
    if (only) { if (g.id === only) wrap.append(h('div', { class: 'dw-box fd-on' + fdBelow(g), style: `left:${pct(g.x, v.w)};top:${pct(g.y, v.h)};width:${pct(g.w, v.w)};height:${pct(g.h, v.h)}`, title: g.ko }));
    } else if (!plain) {
      const el = h('div', { 'data-gid': g.id, class: 'dw-box' + (onPick ? ' pick' : '') + (used?.has(g.id) ? ' used' : '') + (others?.has(g.id) && !used?.has(g.id) ? ' other-team' : '') + (g.id === selId || picks?.has(g.id) ? ' on' : ''),
        style: `left:${pct(g.x, v.w)};top:${pct(g.y, v.h)};width:${pct(g.w, v.w)};height:${pct(g.h, v.h)}`, title: g.ko + (others?.has(g.id) ? ` · ${others.get(g.id)} POG에 연결됨` : '') });
      if (onPick) el.onclick = () => onPick(g);
      wrap.append(el);
    }
  }
  // 빈 곳을 끌면 네모 안에 걸친 칸을 한꺼번에 고름 (도면 업로드: 묶음 고치기)
  if (onPickMany) wrap.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('.dw-box')) return;
    if (e.pointerType === 'touch' && !dw.multiPick) return; // 터치: 한 손가락으로 끌면 화면 이동
    e.preventDefault(); e.dwHandled = true;
    const r0 = wrap.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
    const band = h('div', { class: 'dw-band' }); wrap.append(band);
    const box = ev => ({ l: Math.min(sx, ev.clientX), t: Math.min(sy, ev.clientY), r: Math.max(sx, ev.clientX), b: Math.max(sy, ev.clientY) });
    const mv = ev => { if (dwTouch.pinch) { band.style.display = 'none'; return; } const b = box(ev), z = ZM(); Object.assign(band.style, { left: (b.l - r0.left) / z + 'px', top: (b.t - r0.top) / z + 'px', width: (b.r - b.l) / z + 'px', height: (b.b - b.t) / z + 'px' }); };
    const up = ev => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); band.remove();
      const b = box(ev); if (dwTouch.pinch || (b.r - b.l < 4 && b.b - b.t < 4)) return;
      const ids = $$('.dw-box', wrap).filter(el => { const q = el.getBoundingClientRect(); return q.right >= b.l && q.left <= b.r && q.bottom >= b.t && q.top <= b.b; }).map(el => el.dataset.gid);
      if (ids.length) onPickMany(ids);
    };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  });
  // 팀별 보기: 고른 팀이 아닌 매대는 흰 막으로 흐리게, 고른 팀 매대는 테두리 (누르기는 아래로 통과)
  if (teamSel) for (const g of v.groups || []) {
    const mine = teamSel.mine.has(g.id);
    wrap.append(h('div', { class: 'dw-box dw-team ' + (mine ? 'mine' : 'dim'), style: `left:${pct(g.x, v.w)};top:${pct(g.y, v.h)};width:${pct(g.w, v.w)};height:${pct(g.h, v.h)}`, title: g.ko + (teamOfG(g) ? ` · ${teamOfG(g)}` : '') }));
  }
  // 도면 번호 (온라인 도면 🔢): seq = { order: [gid…], only?: 팀 매대, onToggle? }. 누르면 다음 번호, 다시 누르면 빠짐
  if (seq) for (const g of v.groups || []) {
    if (seq.only && !seq.only.has(g.id)) continue;
    const n = (seq.order || []).indexOf(g.id) + 1;
    if (!n && !seq.onToggle) continue;
    const el = h('div', { 'data-gid': g.id, class: 'dw-box dw-seq' + (n ? ' on' : '') + (seq.onToggle ? ' pick' : ''), style: `left:${pct(g.x, v.w)};top:${pct(g.y, v.h)};width:${pct(g.w, v.w)};height:${pct(g.h, v.h)}`, title: g.ko },
      n ? h('b', { class: 'dw-seq-n' }, n) : null);
    if (seq.onToggle) el.onclick = e => { e.stopPropagation(); seq.onToggle(g); };
    wrap.append(el);
  }
  // 찾기 결과: 빨간 칸 (누르기는 그 아래 글자로 통과)
  if (hits?.size) for (const g of v.groups || []) if (hits.has(g.id))
    wrap.append(h('div', { class: 'dw-box fd-on dw-find', style: `left:${pct(g.x, v.w)};top:${pct(g.y, v.h)};width:${pct(g.w, v.w)};height:${pct(g.h, v.h)}`, title: g.ko }));
  return outer;
}
function renderDwStage() {
  const box = $('#dw-stage'), v = curVersion(); if (!box) return;
  if (!v) {
    box.replaceChildren(h('div', { class: 'upload-rule' }, h('b', {}, '업로드 파일은 SVG · PDF · AI · JPG'), ' · ', h('b', {}, 'PDF·AI·JPG는 빨간 글씨를 매대명으로 읽어요'),
      h('div', { class: 'mut' }, !canEdit('drawing') ? 'VMD실이 아직 도면을 올리지 않았어요.' : dw.tab === 'up' ? "평수를 적고, 한글 도면 파일(SVG·PDF·AI·JPG)을 여기에 끌어다 놓거나 위의 '도면 파일 올리기'를 눌러주세요."
        : '아직 내보낸 도면이 없어요.')));
    return;
  }
  const legend = dw.tab === 'up'
    ? h('div', { class: 'dw-legend' }, `파란 칸 = 사이트가 읽은 매대명 ${v.groups?.length || 0}개. 파란 칸이 없는 글자는 윤곽선이 된 글자라 POG에서 고를 수 없어요.${canEdit('drawing') ? ' 칸을 누르거나 빈 곳을 끌어서 여러 칸을 고르고, 오른쪽에서 합치기(한 매대로)·나누기를 해요.' : ''}`,
      !v.groups?.length ? h('span', { class: 'warn' }, ' 글자를 하나도 못 읽었어요!') : null,
      canEdit('drawing') && HAS_TOUCH ? h('button', { class: 'btn small dw-multi' + (dw.multiPick ? ' primary' : ''), type: 'button', onclick: () => { dw.multiPick = !dw.multiPick; renderDwStage(); } },
        dw.multiPick ? '☑ 여러 칸 고르는 중 (끄기)' : '☐ 여러 칸 고르기') : null)
    : h('div', { class: 'dw-legend' }, $('#dw-ver').textContent);
  const pickable = dw.tab === 'up' && canEdit('drawing') && !dw.seqMode; // 번호 매기는 중에는 매대 고르기 대신 번호
  box.classList.toggle('nopan', pickable && !dw.cropping && !!dw.multiPick); // 터치: 네모 그리기 중에는 한 손가락 = 그리기
  if (pickable && dw.cropping) { renderCropStage(box, v); return; }
  loadDwTeams(v); fillDwTeamSel(v);
  const teamSel = dw.tab === 'up' && dw.team ? { team: dw.team, mine: teamGids(v, dw.team) } : null; // 팀별 보기는 도면 업로드(POG 작업)에서만
  const hits = pickable ? null : dwFindHits(v);
  // 도면 번호 (온라인 도면, 직원): 🔢 번호 매기기를 켜면 누르는 순서대로 1, 2, 3… 다시 누르면 빠짐
  const seqOn = isStaff();
  if (seqOn) subDwSeq(v);
  // 번호 매기는 동안은 화면에서만 바꾸고(다시 그리지 않음), '💾 저장'을 눌러야 저장 (사용자: 누를 때마다 저장하니 느림)
  if (dw.seqMode && !dw.seqDraft) dw.seqDraft = [...(dw.seq || [])];
  const order = dw.seqMode ? dw.seqDraft : dw.seq;
  const seq = seqOn && dw.seqMode ? { order: order || [], only: teamSel?.mine, onToggle: dw.seqMode ? g => toggleSeq(g) : null } : null;
  if (teamSel) legend.append(h('span', { class: 'dw-team-bar' }, ` · 팀 '${teamSel.team}' 매대 ${teamSel.mine.size}개만 진하게 (다른 팀은 흐리게)`));
  if (seq && dw.seqMode) legend.append(h('span', { class: 'dw-seq-bar' }, ` · 🔢 ${dw.team ? dw.team + ' 팀 ' : ''}번호 매기는 중: 매대를 누르는 순서대로 1, 2, 3… 번호가 있는 매대를 누르면 고르고 방향키(↑ ↓ ← →)로 도면 위 옆 매대로 옮겨 가요. Enter 또는 한 번 더 누르기 = 번호 고치기, Delete = 빼기. `,
    (() => { const sd = h('select', { id: 'dw-seqdir', class: 'nb-sel', title: '번호를 매길 방향 (사용자: 아래에서 위로도)' }, h('option', { value: 'down' }, '위 → 아래'), h('option', { value: 'up' }, '아래 → 위'), h('option', { value: 'wall' }, '벽(ENT부터 ↺) → A-1 모듈'), h('option', { value: 'wallcw' }, '벽(ENT부터 ↻) → A-1 모듈'));
      try { sd.value = localStorage.getItem('seqDir') || 'down'; } catch { } sd.onchange = () => { try { localStorage.setItem('seqDir', sd.value); } catch { } }; return sd; })(), ' ',
    h('button', { class: 'btn small', title: 'A-1 모듈부터 모듈 번호 순서로(모듈 안은 위에서 아래, 왼쪽에서 오른쪽), 그다음 벽매대 등 나머지를 위에서 아래로 번호를 한 번에 매겨요', onclick: () => autoSeqByPos(v) }, '📐 도면 순서로 자동'), ' ',
    h('span', { id: 'dw-seq-n' }), ' ',
    h('button', { class: 'btn small primary', id: 'dw-seq-save', onclick: () => saveSeq(v) }, '💾 저장'), ' ',
    h('button', { class: 'btn small ghost', onclick: () => { dw.seqDraft = [...(dw.seq || [])]; paintSeq(); } }, '처음대로'), ' ',
    h('button', { class: 'btn small ghost', onclick: () => { if (confirm('번호를 모두 지울까요? (저장을 눌러야 반영돼요)')) { dw.seqDraft = []; paintSeq(); } } }, '모두 지우기')));
  box.replaceChildren(legend, drawingView(v, pickable ? { picks: dwPicks(), onPick: g => togglePick(g.id), onPickMany: ids => { const p = dwPicks(); ids.forEach(i => p.add(i)); paintPicks(); renderDwSide(); }, teamSel } : { selId: dw.sel, plain: true, hits, seq, teamSel }));
  dwZoomApply();
  if (seq && dw.seqMode) paintSeq();
  if (hits && dwf.jump) { dwf.jump = false; setTimeout(() => $('.dw-find', box)?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' }), 30); }
}
// 확대·축소: Ctrl 또는 Alt + 마우스 휠 (마우스가 있는 곳을 중심으로). 툴바 '🔍 n%'를 누르면 원래 크기
function dwZoomApply() {
  const z = dw.zoom || 1, cv = $('#dw-stage > .dw-canvas');
  if (cv) Object.assign(cv.style, z === 1 ? { width: '', maxWidth: '' } : { width: `calc(min(100%, 1200px) * ${z})`, maxWidth: 'none' });
  const b = $('#dw-zoom'); if (b) { b.textContent = `🔍 ${Math.round(z * 100)}%`; b.classList.toggle('hidden', !cv); }
  $$('.dw-zbtn').forEach(x => x.classList.toggle('hidden', !cv));
}
$('#dw-stage').addEventListener('wheel', e => {
  if (!e.altKey && !e.ctrlKey) return; // Ctrl + 휠도 (사용자: PC에서 편하게). 브라우저 화면 확대 대신 도면만 확대
  const cv = $('#dw-stage > .dw-canvas'); if (!cv) return;
  e.preventDefault();
  const st = $('#dw-stage'), r = cv.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
  dw.zoom = Math.min(8, Math.max(0.5, (dw.zoom || 1) * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
  if (Math.abs(dw.zoom - 1) < 0.04) dw.zoom = 1;
  dwZoomApply();
  const r2 = cv.getBoundingClientRect();
  const z = ZM(); st.scrollLeft += (r2.left + fx * r2.width - e.clientX) / z; st.scrollTop += (r2.top + fy * r2.height - e.clientY) / z;
}, { passive: false });
$('#dw-zoom').onclick = () => { if ((dw.zoom || 1) === 1) dwZoomStep(2); else { dw.zoom = 1; dwZoomApply(); } }; // 누르면 2배, 다시 누르면 원래 크기 (사용자)
// ＋ / － 버튼 (터치 화면에서 한 손으로 · 사용자)
const dwZoomStep = f => { const st = $('#dw-stage'), cv = $('#dw-stage > .dw-canvas'); if (!cv) return;
  const r = st.getBoundingClientRect(), mx = r.left + r.width / 2, my = r.top + r.height / 2, c0 = cv.getBoundingClientRect(), fx = (mx - c0.left) / c0.width, fy = (my - c0.top) / c0.height;
  dw.zoom = Math.min(8, Math.max(0.5, (dw.zoom || 1) * f)); if (Math.abs(dw.zoom - 1) < 0.04) dw.zoom = 1; dwZoomApply();
  const c1 = cv.getBoundingClientRect(), z = ZM(); st.scrollLeft += (c1.left + fx * c1.width - mx) / z; st.scrollTop += (c1.top + fy * c1.height - my) / z; };
$('#dw-zin').onclick = () => dwZoomStep(1.3);
$('#dw-zout').onclick = () => dwZoomStep(1 / 1.3);
/* 터치 화면 손가락 규칙 (도면 업로드·번역·온라인 · 사용자)
   한 손가락으로 쓸기: 아이패드 기본 스크롤 (미끄러지는 느낌 그대로, 사용자: 버벅임)
   두 손가락: 벌리면 확대·오므리면 축소·끌면 이동. 움직이는 동안은 그림처럼 키우기만(transform) 하고 손을 떼면 한 번만 실제 크기 맞춤
   여러 칸 고르기·저장 구역 정하기를 켰을 때는 한 손가락이 네모 그리기 (#dw-stage.nopan) */
const dwTouch = { pinch: null, lab: null, moved: false };
{
  const st = $('#dw-stage');
  const cvOf = () => $('#dw-stage > .dw-canvas');
  const two = t => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2, d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1 });
  const putLab = (L, a, b) => { L.el.style.left = `${((L.g.x + L.g.w / 2 + a) / L.v.w * 100).toFixed(3)}%`; L.el.style.top = `${((L.g.y + b) / L.v.h * 100).toFixed(3)}%`; };
  const dropLab = (save) => {
    const L = dwTouch.lab; if (!L) return; dwTouch.lab = null; clearTimeout(L.timer); L.el.classList.remove('lift');
    if (L.pan) dwTouch.moved = true, setTimeout(() => { dwTouch.moved = false; }, 350);
    else if (!L.active && save) L.pick(); // 톡 = 고르기 (쓸어서 화면을 옮긴 것은 고르지 않음)
    if (L.active && L.moved) putLab(L, L.dx0, L.dy0);
  };
  st.addEventListener('touchstart', e => {
    if (e.touches.length === 1) { const L = dwTouch.lab; if ((L && L.el.contains(e.target)) || e.target.closest?.('.dw-crop-rect')) e.preventDefault(); return; } // 글자 위: 화면 이동은 앱이 대신 (아래 touchmove)
    if (e.touches.length < 2) return;
    dropLab(false); // 두 손가락이 되면 글자 옮기기 취소
    const cv = cvOf(); if (!cv) return;
    const m = two(e.touches), r = cv.getBoundingClientRect();
    dwTouch.pinch = { z0: dw.zoom || 1, d0: m.d, x0: m.x, y0: m.y, r0: r, s: 1, m, zm: ZM() };
    cv.style.transformOrigin = `${(m.x - r.left) / dwTouch.pinch.zm}px ${(m.y - r.top) / dwTouch.pinch.zm}px`;
    cv.style.willChange = 'transform';
    dwTouch.moved = true;
  }, { passive: false });
  st.addEventListener('touchmove', e => {
    const p = dwTouch.pinch;
    if (p && e.touches.length >= 2) {
      e.preventDefault(); // 기본 스크롤 대신 직접 확대·이동
      const cv = cvOf(); if (!cv) return;
      const m = two(e.touches);
      p.s = Math.min(8, Math.max(0.5, p.z0 * m.d / p.d0)) / p.z0; p.m = m;
      cv.style.transform = `translate(${(m.x - p.x0) / p.zm}px, ${(m.y - p.y0) / p.zm}px) scale(${p.s})`;
      return;
    }
    const L = dwTouch.lab; if (!L || e.touches.length !== 1) return;
    const t = e.touches[0];
    e.preventDefault();
    if (!L.active) { // 꾹 누르기 전에 움직이면 그냥 화면 이동 (글자 위는 touch-action: none이라 직접 스크롤)
      if (!L.pan && Math.hypot(t.clientX - L.sx, t.clientY - L.sy) > 8) { clearTimeout(L.timer); L.pan = { x: t.clientX, y: t.clientY }; }
      if (L.pan) { const z = L.zm || (L.zm = ZM()); st.scrollLeft -= (t.clientX - L.pan.x) / z; st.scrollTop -= (t.clientY - L.pan.y) / z; L.pan = { x: t.clientX, y: t.clientY }; }
      return;
    }
    const k = L.v.w / L.wrap.getBoundingClientRect().width;
    L.dx = L.dx0 + (t.clientX - L.sx) * k; L.dy = L.dy0 + (t.clientY - L.sy) * k; L.moved = true; putLab(L, L.dx, L.dy);
  }, { passive: false });
  const end = e => {
    const p = dwTouch.pinch;
    if (p && e.touches.length < 2) { // 손을 떼면 한 번만 실제 크기로 맞추고, 손가락 가운데 자리가 그대로 오게 스크롤
      dwTouch.pinch = null;
      const cv = cvOf();
      if (cv) {
        const fx = (p.x0 - p.r0.left) / p.r0.width, fy = (p.y0 - p.r0.top) / p.r0.height;
        cv.style.transform = ''; cv.style.transformOrigin = ''; cv.style.willChange = '';
        dw.zoom = p.z0 * p.s; if (Math.abs(dw.zoom - 1) < 0.04) dw.zoom = 1; dwZoomApply();
        const r = cv.getBoundingClientRect(), z = ZM();
        st.scrollLeft += (r.left + fx * r.width - p.m.x) / z; st.scrollTop += (r.top + fy * r.height - p.m.y) / z;
      }
      setTimeout(() => { dwTouch.moved = false; }, 350);
    }
    if (!e.touches.length) dropLab(e.type === 'touchend');
  };
  st.addEventListener('touchend', end); st.addEventListener('touchcancel', end);
  // 두 손가락을 쓴 뒤 손을 떼면 칸이 눌린 것으로 치지 않음
  st.addEventListener('click', e => { if (dwTouch.moved) { e.stopPropagation(); e.preventDefault(); dwTouch.moved = false; } }, true);
}

// 저장 구역 정하기 (도면 업로드, VMD): 전체 도면 위를 끌어서 남길 곳을 네모로. 온라인 도면·번역·POG·제품 찾기·PDF 모두 그 구역만 보임
function renderCropStage(box, v) {
  dw.cropDraft ||= { ...dwCrop(v) };
  const view = drawingView(v, { plain: true, full: true }), full = view._full;
  const pct = (n, of) => `${(n / of * 100).toFixed(3)}%`;
  /* 저장 구역 네모 (사용자: 끌 때마다 새 네모가 생겨서 이상한 구역이 잡혔음)
     - 네모 안을 끌면 옮기기, 모서리·변의 손잡이를 끌면 그쪽만 늘이고 줄이기 (반대쪽은 그대로)
     - 새로 그리기: 마우스로 네모 밖을 끌 때만. 손가락으로 네모 밖을 쓸면 화면 이동, 두 손가락은 확대
     - 손을 떼기 전에 다른 손가락이 닿으면 그 동작은 취소 */
  const rect = h('div', { class: 'dw-crop-rect' });
  const HS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  HS.forEach(k2 => rect.append(h('i', { class: 'dw-crop-h h-' + k2, 'data-h': k2 })));
  const paint = () => { const d = dw.cropDraft; Object.assign(rect.style, { left: pct(d.x, v.w), top: pct(d.y, v.h), width: pct(d.w, v.w), height: pct(d.h, v.h) }); };
  full.append(rect); paint();
  const minW = v.w * 0.03, minH = v.h * 0.03;
  full.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const hd = e.target.closest('.dw-crop-h')?.dataset.h, inRect = !hd && e.target.closest('.dw-crop-rect');
    if (!hd && !inRect && e.pointerType === 'touch') return; // 손가락: 네모 밖은 화면 이동
    e.preventDefault(); e.dwHandled = true;
    const r0 = full.getBoundingClientRect(), k = v.w / r0.width, pid = e.pointerId, d0 = { ...dw.cropDraft };
    const at = ev => ({ x: Math.min(v.w, Math.max(0, (ev.clientX - r0.left) * k)), y: Math.min(v.h, Math.max(0, (ev.clientY - r0.top) * k)) });
    const s = at(e); let stop = false;
    const mv = ev => {
      if (ev.pointerId !== pid || stop) return;
      const p = at(ev), ddx = p.x - s.x, ddy = p.y - s.y;
      if (hd) {
        let x0 = d0.x, y0 = d0.y, x1 = d0.x + d0.w, y1 = d0.y + d0.h;
        if (hd.includes('w')) x0 = Math.min(x1 - minW, Math.max(0, x0 + ddx));
        if (hd.includes('e')) x1 = Math.max(x0 + minW, Math.min(v.w, x1 + ddx));
        if (hd.includes('n')) y0 = Math.min(y1 - minH, Math.max(0, y0 + ddy));
        if (hd.includes('s')) y1 = Math.max(y0 + minH, Math.min(v.h, y1 + ddy));
        dw.cropDraft = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      } else if (inRect) {
        dw.cropDraft = { ...d0, x: Math.min(v.w - d0.w, Math.max(0, d0.x + ddx)), y: Math.min(v.h - d0.h, Math.max(0, d0.y + ddy)) };
      } else dw.cropDraft = { x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(ddx), h: Math.abs(ddy) };
      paint();
    };
    const other = ev => { if (ev.pointerId !== pid) { stop = true; dw.cropDraft = d0; paint(); } }; // 두 번째 손가락 = 취소
    const up = ev => {
      if (ev.pointerId !== pid) return;
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); window.removeEventListener('pointerdown', other, true);
      if (dw.cropDraft.w < minW || dw.cropDraft.h < minH) { dw.cropDraft = d0; paint(); } // 너무 작게 그리면 그대로
    };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up); window.addEventListener('pointerdown', other, true);
  });
  const done = () => { dw.cropping = false; dw.cropDraft = null; renderDwStage(); renderDwSide(); };
  const save = async crop => {
    try { await updateDoc(doc(db, 'drawings', dw.id, 'versions', v.id), { crop: crop ? Object.fromEntries(Object.entries(crop).map(([k2, n]) => [k2, +n.toFixed(2)])) : deleteField() }); toast(crop ? '저장 구역을 정했어요' : '전체 도면으로 되돌렸어요');
    { const ref = doc(db, 'drawings', dw.id, 'versions', v.id), b0 = v.crop ? { ...v.crop } : null, a0 = crop ? { ...crop } : null;
      dwTrack(null, '저장 구역', () => updateDoc(ref, { crop: b0 || deleteField() }), () => updateDoc(ref, { crop: a0 || deleteField() })); } addLog(['drawings', dw.id], { vId: v.id, area: 'up', act: crop ? '저장 구역 정함' : '저장 구역 없앰 (전체)' }); done(); }
    catch (e) { toast('저장하지 못했어요: ' + (e.code || e.message)); }
  };
  dw.cropSave = save;
  box.replaceChildren(h('div', { class: 'dw-legend dw-crop-bar' },
    h('b', {}, '✂ 저장 구역 정하기'), HAS_TOUCH
      ? ' · 주황 네모의 모서리·변 동그라미를 끌어서 크기를, 네모 안을 끌어서 위치를 맞춰요. 네모 밖은 온라인 도면·POG·PDF에서 안 보여요 (지워지지는 않아요).'
      : ' · 주황 네모의 모서리·변 동그라미를 끌어서 크기를, 네모 안을 끌어서 위치를 맞춰요. 네모 밖을 끌면 새로 그려요. 네모 밖은 온라인 도면·POG·PDF에서 안 보여요 (지워지지는 않아요).',
    h('span', { class: 'se-btns' }, h('button', { class: 'btn small primary', onclick: () => save(dw.cropDraft) }, '이 구역으로 저장'),
      v.crop ? h('button', { class: 'btn small ghost', onclick: () => save(null) }, '전체로 되돌리기') : null,
      h('button', { class: 'btn small ghost', onclick: done }, '취소'))), view);
  dwZoomApply();
}
/* ---------- 도면 팀별 보기 (사용자: POG처럼 도면도 팀별로) ----------
   도면은 매장마다 하나. 매대(파란 칸)의 팀 = 업로드 화면에서 직접 정한 팀(g.team) → 없으면 그 팀 POG와 연결된 매대.
   팀을 고르면 다른 팀 매대는 흐리게. 번호는 팀마다 따로 (seq 문서 id = 버전id__팀) */
const seqId = (vId, team) => team ? `${vId}__${team}` : vId;
const teamOfG = g => g.team || dw.teamMap?.byGid.get(g.id) || '';
const teamGids = (v, team) => new Set((v.groups || []).filter(g => teamOfG(g) === team).map(g => g.id));
// 이 매장의 팀별 POG(최종본이 있으면 가장 최근 최종본, 없으면 가장 최근에 고친 것)에서 도면 연결 → 매대마다 팀
async function loadDwTeams(v) {
  const key = dw.id + '|' + v.id; if (dw.teamMap?.key === key || dw.teamLoading === key) return;
  dw.teamLoading = key;
  const id = dw.id, st = dwStores().find(x => x.id === id);
  const best = new Map(), t = p => (p.status === 'final' ? 2e13 : 0) + (p.finalizedAt?.toMillis?.() || p.updatedAt?.toMillis?.() || 0);
  for (const p of state.pogs) {
    if (!(p.storeId === id || (st?.code && String(p.storeCode) === String(st.code)))) continue;
    const o = best.get(pogTeam(p)); if (!o || t(p) > t(o)) best.set(pogTeam(p), p);
  }
  const ps = [...best.values()].sort((a, b) => teamNo(a) - teamNo(b));
  const byGid = new Map(), byKo = new Map((v.groups || []).map(g => [norm(g.ko), g.id])), has = new Set((v.groups || []).map(g => g.id));
  try {
    const all = await Promise.all(ps.map(p => getDocs(collection(db, 'pogs', p.id, 'fixtures')).then(s2 => s2.docs.map(d => [pogTeam(p), d.data()])).catch(() => [])));
    for (const [team, f] of all.flat()) {
      const r = f.drawingRef; if (!r || !team) continue;
      const gid = r.vId === v.id && has.has(r.gid) ? r.gid : byKo.get(norm(r.ko));
      if (gid && !byGid.has(gid)) byGid.set(gid, team);
    }
  } catch { }
  if (dw.id !== id) return;
  dw.teamLoading = null;
  dw.teamMap = { key, byGid, teams: ps.map(pogTeam).filter(Boolean) };
  fillDwTeamSel(v); renderDwStage(); renderDwSide();
}
// 툴바 '팀' 고르기: 이 매장 POG의 팀 + 업로드 화면에서 직접 정한 팀
function dwTeamList(v) {
  const out = [...(dw.teamMap?.teams || [])];
  for (const g of v?.groups || []) if (g.team && !out.includes(g.team)) out.push(g.team);
  return out;
}
function fillDwTeamSel(v) {
  const sel = $('#dw-team'); if (!sel) return;
  const teams = dwTeamList(v);
  if (dw.team && !teams.includes(dw.team)) dw.team = '';
  sel.replaceChildren(h('option', { value: '' }, '팀: 전체'), ...teams.map(t => h('option', { value: t }, `팀: ${t}`)));
  sel.value = dw.team || '';
  sel.classList.toggle('hidden', !v || !teams.length || dw.tab !== 'up');
}
$('#dw-team').addEventListener('change', async e => {
  const t = e.target.value;
  if (dw.seqMode) await leaveSeq();
  dw.team = t; dw.seqKey = null; $('#dw-seqbtn')?.classList.remove('primary');
  renderDwStage(); renderDwSide();
});
function subDwSeq(v) {
  const key = dw.id + '|' + v.id + '|' + (dw.team || ''); if (dw.seqKey === key) return;
  dw.seqUnsub?.(); dw.seqKey = key; dw.seq = [];
  dw.seqUnsub = onSnapshot(doc(db, 'drawings', dw.id, 'seq', seqId(v.id, dw.team)), d => {
    if (dw.seqKey !== key) return;
    dw.seq = d.exists() ? (d.data().order || []) : [];
    if (dw.seqMode) paintSeq(); else renderDwStage(); // 번호 매기는 중이면 다시 그리지 않음
  }, () => { });
}
const seqDirty = () => dw.seqMode && JSON.stringify(dw.seqDraft || []) !== JSON.stringify(dw.seq || []);
// 화면의 번호만 다시 씀 (도면은 그대로)
function paintSeq() {
  const o = dw.seqDraft || [];
  $$('#dw-stage .dw-seq').forEach(el => {
    const n = o.indexOf(el.dataset.gid) + 1;
    el.classList.toggle('on', !!n);
    el.classList.toggle('sel', el.dataset.gid === dw.seqSel);
    let b = el.querySelector('.dw-seq-n');
    if (n) { if (!b) el.append(b = h('b', { class: 'dw-seq-n' })); b.textContent = n; }
    else if (b) el.removeChild(b);
  });
  const si = dw.seqSel ? o.indexOf(dw.seqSel) : -1, sg = dw.seqSel ? (curVersion()?.groups || []).find(g => g.id === dw.seqSel) : null;
  const c = $('#dw-seq-n'); if (c) c.textContent = `지금 ${o.length}개${seqDirty() ? ' · 저장 안 됨' : ' · 저장됨'}${sg ? ` · 고른 매대 '${sg.ko}' ${si >= 0 ? si + 1 + '번' : '번호 없음'} (방향키 = 옆 매대로 · Enter = 번호 고치기)` : ''}`;
  const sv = $('#dw-seq-save'); if (sv) sv.disabled = !seqDirty();
}
// 번호 없는 매대 = 맨 뒤 번호로. 번호 있는 매대 = 새 번호로 옮기기 (0이나 빈칸 = 빼기) · 사용자: 자동으로 매긴 뒤 안 맞는 것만 고치기
// 방향키 (사용자): 번호 있는 매대를 한 번 누르면 고름 → 방향키 = 도면 위 옆 매대 고르기 (번호는 안 바뀜, seqNeighbor)
// 고른 매대를 한 번 더 누르거나 Enter = 번호 직접 넣기, Delete = 번호 빼기, Esc = 고르기 끝
function toggleSeq(g) {
  const o = dw.seqDraft ||= [], i = o.indexOf(g.id);
  if (i < 0) { o.push(g.id); dw.seqSel = g.id; paintSeq(); return; }
  if (dw.seqSel !== g.id) { dw.seqSel = g.id; paintSeq(); return; }
  seqAsk(g);
}
function seqAsk(g) {
  const o = dw.seqDraft ||= [], i = o.indexOf(g.id); // 번호 없는 매대도 (방향키로 고른 것)
  const a = prompt(i >= 0 ? `'${g.ko}' · 지금 ${i + 1}번\n바꿀 번호를 넣으세요 (1 ~ ${o.length}). 번호를 빼려면 0 또는 비우고 확인` : `'${g.ko}' · 번호 없음\n넣을 번호를 넣으세요 (1 ~ ${o.length + 1})`, String(i >= 0 ? i + 1 : o.length + 1));
  if (a === null) return;
  const n = parseInt(a, 10);
  if (i >= 0) o.splice(i, 1);
  if (n > 0) o.splice(Math.min(n, o.length + 1) - 1, 0, g.id);
  paintSeq();
}
// 방향키 = 도면 위 옆 매대로 고르기만 옮김 (사용자: 번호 순서가 아니라 도면에서 위·아래·왼쪽·오른쪽 매대, 번호는 안 바뀜, 번호 없는 매대도 고름)
function seqNeighbor(gid, dx, dy) {
  const els = $$('#dw-stage .dw-seq'), cur = els.find(x => x.dataset.gid === gid); if (!cur) return null;
  const c = r => [r.left + r.width / 2, r.top + r.height / 2], r0 = cur.getBoundingClientRect(), [x0, y0] = c(r0);
  let best = null, bs = Infinity;
  for (const el of els) { if (el === cur) continue;
    const r = el.getBoundingClientRect(), [x, y] = c(r), along = (x - x0) * dx + (y - y0) * dy, perp = Math.abs(dx ? y - y0 : x - x0);
    // 그 방향으로 넘어간 매대만 (겹치는 것은 가운데가 앞으로 나간 것), 옆으로 벗어날수록 멀게
    const gap = dx ? (dx > 0 ? r.left - r0.right : r0.left - r.right) : (dy > 0 ? r.top - r0.bottom : r0.top - r.bottom);
    if (along <= 1 || gap < -Math.min(dx ? r0.width : r0.height, dx ? r.width : r.height) / 2) continue;
    const sc = Math.max(gap, 0) + along * 0.3 + perp * 2; if (sc < bs) { bs = sc; best = el; }
  }
  return best;
}
document.addEventListener('keydown', e => {
  if (!dw.seqMode || !dw.seqSel || typingEl() || document.activeElement?.tagName === 'SELECT' || $('#modal-root')?.children.length || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || !$('#dw-stage')?.offsetParent) return;
  const o = dw.seqDraft ||= [], i = o.indexOf(dw.seqSel);
  const k = e.key, d = { ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowRight: [1, 0], ArrowDown: [0, 1] }[k];
  if (d) {
    e.preventDefault();
    const el = seqNeighbor(dw.seqSel, d[0], d[1]);
    if (el) { dw.seqSel = el.dataset.gid; paintSeq(); el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  } else if (k === 'Enter') { e.preventDefault(); const g = (curVersion()?.groups || []).find(x => x.id === dw.seqSel); if (g) seqAsk(g); }
  else if (k === 'Delete') { e.preventDefault(); if (i >= 0) { o.splice(i, 1); paintSeq(); } }
  else if (k === 'Escape') { dw.seqSel = null; paintSeq(); }
});
// 도면 순서로 자동 번호 (사용자): 도면의 매대(파란 칸)를 위에서 아래로 줄을 나눠, 같은 줄은 왼쪽에서 오른쪽으로 1, 2, 3…
// 줄 = 칸 가운데 높이가 비슷한 것끼리 (칸 높이의 절반 안). 안 맞는 매대는 눌러서 번호를 바꾸고 저장
const NOT_MD_RE = /^([\d,.]+|H\d{3,4})+$|^[\d?]{2,4}[*+xX×][\d?]{2,4}$|^[A-Za-z]$/; // 숫자만·H1700·'907*500' 같은 크기 메모·글자 하나('A')는 매대 아님
const ENT_RE = /(^|[^A-Za-z])(ENT)+\.?($|[^A-Za-z])|출입구/i; // 출입구 표시 (MAIN ENT.·SUB ENT·ENT)
// 번호를 안 매기는 표시 (숫자·크기 메모·ENT·출입구·수신기·소화전 등). 띄어 쓴 '수 신 기'도 (사용자: 대구신매점 아래 바깥 수신기·소화전 때문에 사입랜덤6·7이 벽으로 안 잡혔음)
const notMd = g => { const t = String(g.ko || ''), n = t.replace(/\s+/g, ''); return NOT_MD_RE.test(n) || NOT_MD_WORD_RE.test(t.trim()) || ENT_RE.test(t) || /수신기|소화전|분전함|화장실|휴게실|출입구/.test(n); };
const NOT_MD_WORD_RE = /(^|[^A-Za-z])(ENT)+\.?($|[^A-Za-z])|^(AUTO ?DOOR|WINDOW|GRAPHIC)$|수신기|소화전|분전함|화장실|휴게실|출입구/i; // 매대가 아닌 표시 (사용자: ENT·수신기·소화전에 번호가 붙었음)
async function autoSeqByPos(v) {
  const mine = dw.team ? teamGids(v, dw.team) : null;
  const gs = (v.groups || []).filter(g => g.w > 0 && g.h > 0 && (!mine || mine.has(g.id)) && !notMd(g)); // 숫자만(1,245)·H1700·ENT·수신기는 매대 아님 (사용자)
  // 출입구(ENT) 자리 = 벽 번호 시작점 (사용자: ENT 기준으로 사입랜덤 벽 쪽으로). MAIN ENT > ENT > SUB ENT
  const ents = (v.groups || []).filter(g => ENT_RE.test(String(g.ko || ''))), ent = ents.find(g => /MAIN/i.test(g.ko)) || ents.find(g => /ENT/i.test(g.ko) && !/SUB/i.test(g.ko)) || ents.find(g => !/SUB|장애인/i.test(g.ko)) || ents[0]; // ENT 글씨를 '장애인출입구'보다 먼저 (사용자: 번호가 장애인출입구부터 시작했음)
  if (!gs.length) { alert(dw.team ? `'${dw.team}' 팀 매대가 없어요.` : '도면에 매대가 없어요.'); return; }
  if ((dw.seqDraft || []).length && !confirm(`지금 매긴 번호 ${dw.seqDraft.length}개를 지우고, 도면 순서로 새로 매길까요?\n(저장을 눌러야 반영돼요)`)) return;
  const cy = g => g.y + g.h / 2, hs = gs.map(g => g.h).sort((a, b) => a - b), mh = hs[Math.floor(hs.length / 2)];
  const up = ($('#dw-seqdir')?.value || 'down') === 'up', rows = []; // 아래 → 위 (사용자)
  for (const g of [...gs].sort((a, b) => up ? cy(b) - cy(a) : cy(a) - cy(b))) {
    const r = rows.at(-1);
    if (r && Math.abs(cy(g) - r.cy) <= mh * 0.6) r.gs.push(g); else rows.push({ cy: cy(g), gs: [g] });
  }
  const pos = rows.flatMap(r => r.gs.sort((a, b) => a.x - b.x)); // 위에서 아래(또는 아래에서 위), 같은 줄은 왼쪽부터
  // A-1 모듈부터 (사용자): 도면의 'A-1'·'A-2'… 표시가 있는 중앙 매대 덩어리마다 그 매대들을 모듈 번호 순서로 먼저, 벽매대 등 나머지는 그 뒤에 위 순서대로
  const an = await dwAnalysis(v), isl = an ? dwIslands(an, pos) : null;
  const sdir = $('#dw-seqdir')?.value || 'down';
  if (sdir === 'wall' || sdir === 'wallcw') { // 벽 먼저 (사용자): 벽 → A-1, A-2… 모듈 → 가운데 나머지(기획매대 등)
    // 모듈 칸 밖에서 붙인 매대명은 벽 매대명이 모듈보다 더 가까우면 벽으로 (사용자: 대구신매점 추억의게임1·2는 벽, 컬렉트카드·산리오1은 모듈)
    let modsL = (isl?.mods || []).map((a, i) => Object.assign(a.slice(), { box: isl.mbox?.[i] })), toWall = new Set();
    if (isl?.ext?.size) {
      const allG = (v.groups || []).filter(g => g.w > 0 && g.h > 0 && !notMd(g));
      const w0 = wallOrder(pos.filter(g => !isl.has.has(g.id)), allG, ent, false).wall;
      const dist = (a, b) => Math.hypot(Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w)), Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h)));
      toWall = new Set([...isl.ext].filter(([id, bd]) => { const g = gs.find(x => x.id === id); return g && w0.some(w => dist(g, w) < bd); }).map(([id]) => id));
      if (toWall.size) { modsL = modsL.map(a => Object.assign(a.filter(g => !toWall.has(g.id)), { box: a.box })); isl.has = new Set([...isl.has].filter(id => !toWall.has(id))); }
    }
    const rest = pos.filter(g => !isl?.has.has(g.id)), { wall, mid } = wallOrder(rest, (v.groups || []).filter(g => g.w > 0 && g.h > 0 && !notMd(g)), ent, sdir === 'wallcw', toWall); // 벽 판단은 팀과 상관없이 도면의 모든 매대명으로 (팀을 고르면 다른 팀 매대가 빠져서 모듈 끝 매대가 벽으로 잡혔음)
    const spin = g => /회전/.test(String(g.ko || '').replace(/\s+/g, '')); // 회전매대는 맨 마지막 (사용자)
    // 모듈 안 = 시계 방향 (사용자가 직접 매긴 대구신매점 번호): 위 줄 왼 → 오른, 오른쪽 끝 위 → 아래, 아래 줄 오른 → 왼, 왼쪽 끝 아래 → 위 (모듈 가운데를 도는 각도, 왼쪽 가운데보다 조금 위에서 시작)
    // 가운데·크기 = 모듈 칸(막대) 범위 (사용자: 매대명 범위로 잡으면 멀리 떨어진 매대명 하나 때문에 A-1 위·아래 줄이 섞였음)
    const cwMod = arr => { const b = arr.box, x0 = b ? b.x0 : Math.min(...arr.map(g => g.x)), x1 = b ? b.x1 : Math.max(...arr.map(g => g.x + g.w)), y0 = b ? b.y0 : Math.min(...arr.map(g => g.y)), y1 = b ? b.y1 : Math.max(...arr.map(g => g.y + g.h)), Cx = (x0 + x1) / 2, Cy = (y0 + y1) / 2;
      const st = Math.PI - 0.45; // 왼쪽 가운데보다 25°쯤 아래에서 시작 → 왼쪽 끝 매대명이 맨 처음 (사용자: 왼쪽 끝 매대를 기준으로 시작)
      const key = g => (Math.atan2((g.y + g.h / 2 - Cy) / ((y1 - y0) / 2 || 1), (g.x + g.w / 2 - Cx) / ((x1 - x0) / 2 || 1)) - st + 4 * Math.PI) % (2 * Math.PI);
      return arr.slice().sort((a, b) => key(a) - key(b)); };
    const seq0 = [...wall, ...modsL.filter(a => a.length).flatMap(cwMod), ...mid];
    dw.seqDraft = [...seq0.filter(g => !spin(g)), ...seq0.filter(spin)].map(g => g.id);
  } else if (isl?.order.length) dw.seqDraft = [...isl.order, ...pos.filter(g => !isl.has.has(g.id))].map(g => g.id);
  else dw.seqDraft = pos.map(g => g.id);
  paintSeq();
  toast(`${dw.team ? dw.team + ' 팀 · ' : ''}도면 순서로 ${dw.seqDraft.length}개를 매겼어요${isl?.order.length ? ` (${isl.names[0]} 모듈부터)` : ''}. 안 맞는 매대는 눌러서 번호를 바꾸고 💾 저장하세요`);
}
async function saveSeq(v) {
  const order = [...(dw.seqDraft || [])];
  try {
    await setDoc(doc(db, 'drawings', dw.id, 'seq', seqId(v.id, dw.team)), { order, vId: v.id, ...(dw.team ? { team: dw.team } : {}), updatedAt: serverTimestamp(), updatedBy: me() });
    dw.seq = order; paintSeq(); toast(`${dw.team ? dw.team + ' 팀 ' : ''}번호 ${order.length}개를 저장했어요`);
  } catch (e) { alert('번호를 저장하지 못했어요: ' + (e.code || e.message)); }
}
// 저장 안 한 번호가 있으면 물어봄 (번호 매기기를 끌 때)
async function leaveSeq() {
  if (seqDirty() && confirm('저장 안 한 번호가 있어요. 저장할까요?\n(취소를 누르면 저장하지 않고 버려요)')) { const v = curVersion(); if (v) await saveSeq(v); }
  dw.seqMode = false; dw.seqDraft = null; dw.seqSel = null; $('#dw-seqbtn')?.classList.remove('primary');
}
$('#dw-seqbtn').onclick = async () => { if (dw.seqMode) await leaveSeq(); else { dw.seqMode = true; dw.seqDraft = null; $('#dw-seqbtn').classList.add('primary'); } renderDwStage(); };
window.addEventListener('beforeunload', e => { if (seqDirty()) { e.preventDefault(); e.returnValue = ''; } });
// 도면 찾기: 매대명 + 제품(그 매장 최종 POG에서 그 제품이 있는 페이지의 '도면에서 고르기' 매대)
function dwFindHits(v) {
  const q = findNorm($('#dw-find').value), n = $('#dw-find-n');
  if (!q) { n.textContent = ''; return null; }
  const hits = new Set();
  for (const g of v.groups || []) if (findNorm(g.ko).includes(q)) hits.add(g.id);
  let items = 0;
  if (dwf.pog === undefined) loadDwFindPog();
  for (const f of dwf.pog?.fixtures || []) {
    const its = (f.items || []).filter(it => findNorm(it.name).includes(q) || findNorm(it.code).includes(q));
    const fxHit = findNorm([f.teamName, f.fixtureType].join('|')).includes(q);
    if (!its.length && !fxHit) continue;
    const r = f.drawingRef; if (!r || r.storeId !== dw.id) continue;
    const g = (v.groups || []).find(x => r.vId === v.id ? x.id === r.gid : x.ko === r.ko);
    if (g) { hits.add(g.id); items += its.length; }
  }
  if (dw.team) { const mine = teamGids(v, dw.team); [...hits].forEach(g => { if (!mine.has(g)) hits.delete(g); }); }
  n.textContent = hits.size ? `매대 ${hits.size}곳${items ? ` · 제품 ${items}개` : ''}` : (dwf.pog === null ? '없어요' : dwf.pog ? '없어요' : '찾는 중…');
  n.classList.toggle('none', !hits.size);
  return hits;
}
// 이 매장의 최종 POG(팀별) 페이지를 한 번만 읽어 둠 (제품·카테고리 찾기용)
async function loadDwFindPog() {
  const id = dw.id, st = dwStores().find(x => x.id === id);
  // 국내: 팀마다 POG가 따로 → 팀마다 가장 최근 최종본을 모두 읽음
  const latest = new Map();
  for (const p of state.pogs) {
    if (p.status !== 'final' || !(p.storeId === id || (st?.code && String(p.storeCode) === String(st.code)))) continue;
    const o = latest.get(pogTeam(p)); if (!o || (p.finalizedAt?.toMillis?.() || 0) > (o.finalizedAt?.toMillis?.() || 0)) latest.set(pogTeam(p), p);
  }
  const ps = [...latest.values()];
  dwf.pog = ps.length ? false : null;
  if (!ps.length) return;
  try {
    const all = await Promise.all(ps.map(p => getDocs(query(collection(db, 'pogs', p.id, 'fixtures'), orderBy('order'))).then(s => s.docs.map(d => ({ id: d.id, ...d.data() })))));
    if (dw.id !== id) return;
    dwf.pog = { ids: ps.map(p => p.id), fixtures: all.flat() };
  } catch { dwf.pog = null; }
  if ($('#dw-find').value.trim()) renderDwStage();
}
let dwFindT = 0;
$('#dw-find').addEventListener('input', () => { clearTimeout(dwFindT); dwFindT = setTimeout(() => { dwf.jump = true; renderDwStage(); }, 250); });
$('#dw-find').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); dwf.jump = true; renderDwStage(); } });
/* ---------- 도면 되돌리기 (사용자): Ctrl+Z / Ctrl+Y, 툴바 ↶ ↷ ----------
   도면 업로드: 매대명 묶음(합치기·나누기·지우기)·저장 구역·메모·평수 / 도면 번역: 번역 글자·위치·크기.
   한 단계 = { key, t, undo(), redo(), label }. 같은 칸을 1.5초 안에 계속 고치면 한 단계 (처음 값으로 되돌림). 다른 도면을 열면 비움 */
const dwu = { steps: [], redo: [], id: null };
function dwTrack(key, label, undoFn, redoFn) {
  if (dwu.busy) return;
  if (dwu.id !== dw.id) { dwu.steps = []; dwu.redo = []; dwu.id = dw.id; }
  const last = dwu.steps.at(-1), now = Date.now();
  if (last && key && last.key === key && now - last.t < 1500) { last.t = now; last.redo = redoFn; }
  else { dwu.steps.push({ key, t: now, label, undo: undoFn, redo: redoFn }); if (dwu.steps.length > 100) dwu.steps.shift(); }
  dwu.redo = []; dwUndoBtns();
}
async function dwDoUndo(redo = false) {
  if (dwu.busy || dwu.id !== dw.id) return;
  const from = redo ? dwu.redo : dwu.steps, to = redo ? dwu.steps : dwu.redo;
  const st = from.pop(); if (!st) { toast(redo ? '다시 할 것이 없어요' : '되돌릴 것이 없어요'); return; }
  dwu.busy = true;
  try { await flushWrites(); await (redo ? st.redo() : st.undo()); to.push(st); toast(`${redo ? '다시 했어요' : '되돌렸어요'}: ${st.label} (${redo ? 'Ctrl+Y' : 'Ctrl+Z'})`); }
  catch (e) { from.push(st); alert('되돌리지 못했어요: ' + (e.code || e.message)); }
  finally { dwu.busy = false; dwUndoBtns(); }
}
function dwUndoBtns() {
  const ok = dw.tab === 'up' && canEdit('drawing');
  $('#dw-undo').classList.toggle('hidden', !ok); $('#dw-redo').classList.toggle('hidden', !ok);
  $('#dw-undo').disabled = !dwu.steps.length || dwu.id !== dw.id; $('#dw-redo').disabled = !dwu.redo.length || dwu.id !== dw.id;
}
$('#dw-undo').onclick = () => dwDoUndo(false);
$('#dw-redo').onclick = () => dwDoUndo(true);
document.addEventListener('keydown', e => {
  if (!['dw-up', 'dw-tr'].includes(state.view) || !(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase(); if (k !== 'z' && k !== 'y') return;
  const a = document.activeElement;
  if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return; // 글 쓰는 중이면 그 칸의 되돌리기
  if ($('#modal-root')?.children.length) return;
  e.preventDefault(); dwDoUndo(k === 'y' || e.shiftKey);
});
// 도면 손으로 끌기: 마우스 휠(가운데 버튼)을 누른 채 움직이면 화면이 따라 움직임 (도면 위치는 그대로)
$('#dw-stage').addEventListener('mousedown', e => {
  if (e.button !== 1) return;
  e.preventDefault();
  const st = e.currentTarget, sx = e.clientX, sy = e.clientY, l0 = st.scrollLeft, t0 = st.scrollTop;
  st.classList.add('panning');
  const z = ZM(), mv = ev => { st.scrollLeft = l0 - (ev.clientX - sx) / z; st.scrollTop = t0 - (ev.clientY - sy) / z; };
  const up = () => { st.classList.remove('panning'); window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); };
  window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
});
$('#dw-stage').addEventListener('auxclick', e => { if (e.button === 1) e.preventDefault(); });

// 수정 기록 보기: POG = 지금 보고 있는 페이지, 도면 = 전체 (확대했으면 화면에 보이는 구역 안에서 생긴 것만)
async function readLogs(path, filter) {
  flushLogs();
  try { const s = await getDocs(filter ? query(collection(db, ...path, 'logs'), where(...filter)) : collection(db, ...path, 'logs')); return s.docs.map(d => d.data()); }
  catch (e) { alert('기록을 읽지 못했어요: ' + (e.code || e.message) + '\n(보안 규칙이 아직 게시되지 않았을 수 있어요)'); return null; }
}
// 기록 줄 → 그 페이지로 가서 바뀐 칸·제품을 깜빡여 보여줌 (사용자: 구글 문서 수정 기록처럼)
function pogLogOpt() {
  const fxOf = id => state.fixtures.get(id);
  const blockOf = id => id === '__cover' ? state.coverEl : state.pageEls.get(id);
  return {
    where: r => r.fx === '__cover' ? '표지·고정 문구' : fxOf(r.fx) ? displayName(fxOf(r.fx)) : '(지금은 없는 페이지)',
    go: (r, check) => {
      const id = r.fx || '__cover';
      if (check) return id === '__cover' || !!fxOf(id);
      $$('#modal-root .modal-bg').forEach(x => x.remove());
      setEdActive(id);
      const blk = blockOf(id); if (!blk) return;
      blk.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const codes = r.d?.codes || [];
      let marks = codes.length ? [...blk.querySelectorAll('.cv-item')].filter(el => codes.includes(el.dataset.code)) : [];
      if (!marks.length) marks = [...blk.querySelectorAll(`[data-f="${CSS.escape(r.field || '')}"]`)];
      if (!marks.length && r.field === 'notes') marks = [...blk.querySelectorAll('.anno .nt')];
      if (!marks.length) marks = [blk.querySelector('.page') || blk];
      marks.forEach(el => { el.classList.remove('log-flash'); void el.offsetWidth; el.classList.add('log-flash'); setTimeout(() => el.classList.remove('log-flash'), 4200); });
      // 지워진 것의 잔상을 원래 자리에 (사용자). 다시 그리거나 10초 뒤 사라짐
      const gone = r.d?.gone || [], inner = blk.querySelector('.pcanvas .cv-in'), anno = blk.querySelector('.anno');
      const ghosts = [];
      if (gone.length && inner && (r.field === 'items' || r.field === 'props')) gone.forEach(o => {
        const el = h('div', { class: 'cv-ghost' + (r.field === 'props' ? ' prop' : ''), title: `지워짐: ${o.name || o.kind || ''}`,
          style: `left:${o.x - inner._x0 + inner._pad}px;top:${o.y - inner._y0 + inner._pad}px;width:${o.w}px;height:${Math.max(o.h || 0, 4)}px` },
          r.field === 'items' && o.img ? prodImg(o.img, o.name, { fallback: false }) : null);
        inner.append(el); ghosts.push(el);
      });
      if (gone.length && anno && r.field === 'notes') gone.forEach(n => {
        const x = n.t === 'arrow' ? Math.min(n.x1, n.x2) : n.x, y = n.t === 'arrow' ? Math.min(n.y1, n.y2) : n.y, w = n.t === 'arrow' ? Math.abs(n.x2 - n.x1) : n.w, hh = n.t === 'arrow' ? Math.abs(n.y2 - n.y1) : n.h;
        const el = h('div', { class: 'nt-ghost', style: `left:${x}px;top:${y}px;width:${Math.max(w, 20)}px;height:${Math.max(hh, 16)}px` }, n.t === 'text' ? n.text || '' : n.t === 'img' ? '사진' : '');
        anno.append(el); ghosts.push(el);
      });
      if (ghosts.length) { toast(`빨간 점선 = 지워진 것 (${ghosts.length}개) · 10초 뒤 사라져요`); setTimeout(() => ghosts.forEach(g => g.remove()), 10000); }
    },
  };
}
async function showPogLogs(pogId, fxId, name) {
  const pageId = !fxId || fxId === '__cover' ? '__cover' : fxId, opt = pogLogOpt();
  const rows = await readLogs(['pogs', pogId], ['fx', '==', pageId]); if (!rows) return;
  const all = h('button', { class: 'btn small ghost', onclick: async () => { const r = await readLogs(['pogs', pogId]); if (r) logModal('이 POG 전체 수정 기록', `${r.length}개 · 줄을 누르면 자세히 보여요`, r, null, { ...opt, page: true }); } }, '이 POG 전체 기록 보기');
  logModal(`수정 기록 · ${pageId === '__cover' ? '표지·고정 문구' : name}`, '이 페이지에서 고친 것 · 줄을 누르면 자세히 보여요', rows, all, opt);
}
$('#ed-top').onclick = () => { const c = state.coverEl; if (!c) return; state.edPin = { id: '__cover', t: Date.now() + 1200 }; c.scrollIntoView({ block: 'start' }); state.edActive = null; setEdActive('__cover'); }; // 표지로 (사용자)
$('#ed-log').onclick = () => { const p = state.currentPog; if (!p) return; const fx = state.fixtures.get(state.edActive); showPogLogs(p.id, state.edActive, fx ? displayName(fx) : ''); };
$('#dw-log').onclick = async () => {
  const v = curVersion(); if (!dw.id || !v) return;
  const rows0 = await readLogs(['drawings', dw.id]); if (!rows0) return;
  const rows = rows0.filter(r => !r.vId || r.vId === v.id);
  // 화면에 보이는 도면 구역 (SVG 단위)
  const cv = $('#dw-stage > .dw-canvas'), st = $('#dw-stage');
  let area = null;
  if (cv) {
    const r = cv.getBoundingClientRect(), s = st.getBoundingClientRect(), c = dwCrop(v);
    const L = Math.max(r.left, s.left), R = Math.min(r.right, s.right), T = Math.max(r.top, s.top), B = Math.min(r.bottom, s.bottom);
    if (R > L && B > T && ((R - L) < r.width * 0.97 || (B - T) < r.height * 0.97))
      area = { x0: c.x + (L - r.left) / r.width * c.w, x1: c.x + (R - r.left) / r.width * c.w, y0: c.y + (T - r.top) / r.height * c.h, y1: c.y + (B - r.top) / r.height * c.h };
  }
  const shown = area ? rows.filter(r => r.x != null && r.x >= area.x0 && r.x <= area.x1 && r.y >= area.y0 && r.y <= area.y1) : rows;
  logModal(`도면 수정 기록 · ver.${v.no}`, area ? `확대해서 보이는 구역 안에서 생긴 기록만 (${shown.length}개 / 전체 ${rows.length}개). 메모·내보내기처럼 위치가 없는 기록은 100%로 보면 나와요.` : `이 버전 전체 (${rows.length}개). Alt+휠로 확대하면 보이는 구역의 기록만 볼 수 있어요.` + ' · 줄을 누르면 자세히 보여요', shown, null, {
    // 매대 기록이면 그 매대로 가서 깜빡임 (사용자)
    where: r => { const g = r.gid && (v.groups || []).find(x => x.id === r.gid); return g ? `매대 '${g.ko}'` : ''; },
    go: (r, check) => {
      const g = r.gid && (v.groups || []).find(x => x.id === r.gid); if (check) return !!g; if (!g) return;
      $$('#modal-root .modal-bg').forEach(x => x.remove());
      dw.sel = g.id; renderDwStage(); renderDwSide();
      const el = document.querySelector(`#dw-stage .dw-box[data-gid="${CSS.escape(g.id)}"]`) || document.querySelector(`#dw-stage [data-gid="${CSS.escape(g.id)}"]`);
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' }); el.classList.add('log-flash'); setTimeout(() => el.classList.remove('log-flash'), 4200); }
    },
  });
};
function verCard(v, { canStar, onOpen }) {
  const fin = dwFinal(dw.doc) === v.id;
  return h('div', { class: 'dw-ver' + (v.id === dw.vId ? ' cur' : ''), onclick: onOpen },
    h('div', { class: 't' }, h('b', {}, `ver.${v.no}`),
      h('span', { class: 'badge ' + (v.exported ? 'final' : 'draft') }, v.exported ? '내보냄' : '작성 중'),
      canStar && v.exported ? h('button', { class: 'dw-star' + (fin ? ' on' : ''), title: fin ? '최종본' : '최종본으로 정하기', onclick: e => { e.stopPropagation(); if (!fin) starVersion(v); } }, '★')
        : fin ? h('span', { class: 'dw-star on', title: '최종본' }, '★') : null),
    h('div', { class: 'd' }, `올림 ${fmtTime(v.uploadedAt)} · ${v.uploadedBy ? nameOf(v.uploadedBy, v.uploadedByName) : ''}${v.exportedAt ? ` · 내보냄 ${fmtTime(v.exportedAt)}` : ''}`),
    v.memo ? h('div', { class: 'm' }, v.memo) : null);
}
function renderDwSide() {
  const box = $('#dw-side'); if (!box || !dw.id) return;
  if (dw.tab === 'on') { box.replaceChildren(); return; }
  const a = document.activeElement;
  if (box.contains(a) && /INPUT|TEXTAREA/.test(a.tagName)) return; // 입력 중이면 그대로
  const v = curVersion(), nodes = [];
  const sec = (t, ...k) => h('section', { class: 'se-sec' }, h('h4', {}, t), ...k);
  const vers = [...dw.versions].reverse();
  if (dw.tab === 'up') {
    const ed = canEdit('drawing');
    if (v) {
      nodes.push(h('div', { class: 'se-head' }, h('b', {}, `ver.${v.no}${dwFinal(dw.doc) === v.id ? ' ★최종본' : ''}`), h('span', { class: 'mut' }, `${v.fileName || ''} · 매대명 ${v.groups?.length || 0}개 읽음`)));
      const ta = h('textarea', { class: 'se-memo', rows: 5, placeholder: ed ? (v.no > 1 ? '이번 버전에서 바뀐 것, 특이사항' : '특이사항 메모') : '', disabled: !ed });
      ta.value = v.memo || '';
      ta.addEventListener('input', () => { { const ref = doc(db, 'drawings', dw.id, 'versions', v.id), b0 = v.memo || '', a0 = ta.value;
        dwTrack('memo|' + v.id, '메모', () => updateDoc(ref, { memo: b0 }), () => updateDoc(ref, { memo: a0 })); }
        logEdit(['drawings', dw.id], `dw|${dw.id}|${v.id}|memo`, { vId: v.id, area: 'up', field: 'memo' }, v.memo || '', () => ta.value);
        queueWrite(`dw|${dw.id}|${v.id}|memo`, () => updateDoc(doc(db, 'drawings', dw.id, 'versions', v.id), { memo: ta.value })); });
      nodes.push(sec(v.no > 1 ? '메모 (바뀐 것·특이사항)' : '특이사항 메모', ta));
      if (ed) nodes.push(sec('저장 구역', h('p', { class: 'se-help' }, v.crop ? `도면의 일부만 보여요 (가로 ${Math.round(v.crop.w / v.w * 100)}% · 세로 ${Math.round(v.crop.h / v.h * 100)}%).` : '지금은 도면 전체가 보여요. 필요 없는 가장자리가 있으면 남길 구역만 정할 수 있어요.'),
        dw.cropping
          ? h('div', { class: 'se-btns' }, h('p', { class: 'se-help' }, '도면 위를 끌어서 네모를 그린 다음 아래 버튼을 눌러야 저장돼요.'),
              h('button', { class: 'btn primary', onclick: () => dw.cropSave?.(dw.cropDraft) }, '✓ 이 구역으로 저장'),
              h('button', { class: 'btn small ghost', onclick: () => { dw.cropping = false; dw.cropDraft = null; renderDwStage(); renderDwSide(); } }, '취소'))
          : h('div', { class: 'se-btns' }, h('button', { class: 'btn small', onclick: () => { dw.cropping = true; dw.cropDraft = null; renderDwStage(); renderDwSide(); } }, '✂ 저장 구역 정하기'))));
      if (ed) nodes.push(groupEditor(v));
    } else nodes.push(h('p', { class: 'se-help' }, '아직 올린 도면이 없어요.'));
    if (vers.length) nodes.push(sec('버전 기록', h('p', { class: 'se-help' }, ed ? '내보낸 버전 중 최종본에 ★를 누르세요. ★ 버전이 POG에서 보여요.' : '★ = 최종본 (POG에서 보이는 도면)'),
      ...vers.map(x => verCard(x, { canStar: ed, onOpen: () => { dw.vId = x.id; renderDw(); } }))));
  }
  box.replaceChildren(...nodes);
}
// 매대명 묶음 고치기 (업로드 탭): 자동으로 묶은 게 틀렸을 때 나누기·합치기
function dwPicks() { if (dw.picksV !== dw.vId) { dw.picks = new Set(); dw.picksV = dw.vId; } return dw.picks; }
// 고른 칸 표시만 바꿈 (도면을 다시 그리지 않아서 깜빡이지 않음 · 사용자)
function paintPicks() { const p = dwPicks(); document.querySelectorAll('#dw-stage .dw-box.pick').forEach(el => el.classList.toggle('on', p.has(el.dataset.gid))); }
function togglePick(id) { const p = dwPicks(); p.has(id) ? p.delete(id) : p.add(id); paintPicks(); renderDwSide(); }
function groupEditor(v) {
  const groups = v.groups || [], picks = dwPicks(), sel = groups.filter(g => picks.has(g.id));
  const nextId = () => 'g' + (Math.max(-1, ...groups.map(g => parseInt(g.id.slice(1)) || 0)) + 1 + nextId.n++); nextId.n = 0;
  const save = async (list, msg) => {
    const linked = [...state.fixtures.values()].some(f => f.drawingRef?.vId === v.id);
    if (v.exported && !confirm(`이미 내보낸 버전이에요. ${msg}${linked ? '\nPOG에서 이 버전의 매대를 고른 페이지가 있으면, 나뉜 매대는 다시 골라야 할 수 있어요.' : ''}\n계속할까요?`)) return;
    list.sort((a, b) => a.y - b.y || a.x - b.x);
    try {
      const before = structuredClone(v.groups || []), after = structuredClone(list), ref = doc(db, 'drawings', dw.id, 'versions', v.id);
      await updateDoc(ref, { groups: list }); dw.picks = new Set(); toast(msg);
      dwTrack(null, '매대명 묶음', () => updateDoc(ref, { groups: before }), () => updateDoc(ref, { groups: after }));
      const g0 = sel[0]; addLog(['drawings', dw.id], { vId: v.id, area: 'up', act: '매대명 묶음', what: msg, ...(g0 ? { gid: g0.id, x: g0.x + g0.w / 2, y: g0.y + g0.h / 2 } : {}) });
    }
    catch (e) { alert('저장하지 못했어요: ' + (e.code || e.message)); }
  };
  const split = () => {
    const g = sel[0], parts = splitParts(g);
    const pieces = parts.map((p, i) => ({ id: i ? nextId() : g.id, ...makeGroup((p._sub || [p]).map(q => ({ ...q }))) }));
    save(groups.flatMap(x => x.id === g.id ? pieces : [x]), `'${g.ko}'를 ${pieces.length}개로 나눴어요`);
  };
  const merge = () => {
    if (sel.some(g => !g.parts)) { alert('예전에 올린 도면이라 합칠 수 없어요. 도면을 다시 올려주세요.'); return; }
    const ord = sel.slice().sort((a, b) => a.y - b.y || a.x - b.x), first = ord[0];
    // 합친 묶음 = 매대 하나. 이름은 고른 칸 글자를 '/'로 이어 씀 (POG 헤더에도 'A/B'로 들어감 · 사용자)
    const names = ord.map(g => String(g.ko || '').trim().replace(/^\/+|\/+$/g, '')).filter(Boolean);
    const one = { id: first.id, ...makeGroup(sel.flatMap(g => g.parts.map(p => ({ ...p })))), ko: names.join('/'), lines: names };
    save([...groups.filter(x => !picks.has(x.id)), one], `${sel.length}개를 '${one.ko}'로 합쳤어요`);
  };
  const g1 = sel.length === 1 ? sel[0] : null;
  // 이름 고치기 (사용자: PDF·AI 도면은 글자 인식이라 틀린 글자가 있음)
  const nameInp = g1 ? h('input', { class: 'se-input', value: g1.ko || '' }) : null;
  const rename = () => {
    const t = nameInp.value.trim(); if (!t || t === g1.ko) return;
    save(groups.map(x => x.id === g1.id ? { ...x, ko: t, lines: [t], parts: (x.parts || []).length === 1 ? [{ ...x.parts[0], text: t }] : x.parts } : x), `'${g1.ko}' → '${t}'로 고쳤어요`);
  };
  nameInp?.addEventListener('keydown', e => { if (e.key === 'Enter') rename(); });
  // 이름으로 나누기 (사용자: 광주충장NC점 'CADA/reobrix 자동차블럭 · RC카(키)/미니카 생잡미니카 · 생잡 미니카'처럼 글자 인식이 줄을 붙여 읽어 [나누기]로 더 안 나뉨)
  // 한 줄에 매대 하나씩 적으면 칸을 그 수만큼 나란히(또는 위아래로) 나눔. 칸 폭은 이름 길이에 맞춰 대략
  const gU = sel.length ? (() => { const x = Math.min(...sel.map(g => g.x)), y = Math.min(...sel.map(g => g.y)); return { ...sel[0], x, y, w: Math.max(...sel.map(g => g.x + g.w)) - x, h: Math.max(...sel.map(g => g.y + g.h)) - y, fs: Math.max(...sel.map(g => g.fs || 0)) || sel[0].fs }; })() : null; // 여러 칸을 고르면 합친 범위를 나눔 (사용자: 글자 중간에서 잘린 '애니굿 | 즈2 애니굿즈1')
  const multiInp = gU ? h('textarea', { class: 'se-input dw-multi', rows: 3, placeholder: '한 줄에 매대 이름 하나씩\n예)\nCADA/reobrix 자동차블럭\nRC카(키)/미니카 생잡미니카' }) : null;
  const multiDir = gU ? h('select', { class: 'nb-sel' }, h('option', { value: 'x' }, '왼쪽 → 오른쪽 (나란히)'), h('option', { value: 'y' }, '위 → 아래 (쌓임)')) : null;
  if (multiDir) multiDir.value = gU.w >= gU.h ? 'x' : 'y';
  if (multiInp) { const dk = dw.vId + '|' + sel.map(g => g.id).join(','); if (dw.multiDraft?.k === dk) { multiInp.value = dw.multiDraft.t; multiDir.value = dw.multiDraft.d || multiDir.value; } // 패널을 다시 그려도 적던 글 그대로
    const keep = () => { dw.multiDraft = { k: dk, t: multiInp.value, d: multiDir.value }; }; multiInp.addEventListener('input', keep); multiDir.addEventListener('change', keep); }
  const splitNames = () => {
    const names = multiInp.value.split('\n').map(t => t.trim()).filter(Boolean);
    if (names.length < 2) { alert('나눌 이름을 두 줄 이상 적어 주세요 (한 줄에 매대 하나).'); return; }
    const g = gU, X = multiDir.value === 'x', lh = g.fs || Math.min(g.h, g.w), ids = new Set(sel.map(x => x.id));
    const cw = t => Math.max(1, ...t.split(/[\s\/]+/).map(w => [...w].reduce((a, c) => a + (/[가-힣]/.test(c) ? 1 : /[A-Za-z0-9]/.test(c) ? 0.6 : 0.4), 0)));
    const ws = names.map(t => X ? cw(t) : 1), tot = ws.reduce((a, b) => a + b, 0); let acc = 0;
    const pieces = names.map((t, i) => {
      const a = acc / tot, b = (acc += ws[i]) / tot;
      const box = X ? { x: g.x + g.w * a, y: g.y, w: g.w * (b - a), h: g.h } : { x: g.x, y: g.y + g.h * a, w: g.w, h: g.h * (b - a) };
      return { id: i ? nextId() : g.id, ...makeGroup([{ text: t, ...box, lh: Math.min(lh, box.h) }]), ...(g.team ? { team: g.team } : {}) };
    });
    save([...groups.filter(x => !ids.has(x.id)), ...pieces], `${sel.length > 1 ? `고른 ${sel.length}칸을` : `'${g.ko}'를`} 이름 ${pieces.length}개로 나눴어요`);
  };
  // 고른 매대의 팀 정하기 (사용자: 도면 팀별 보기). 비우면 POG 연결로 자동
  const teams = dwTeamList(v);
  const tsel = h('select', { class: 'nb-sel' }, h('option', { value: '' }, '자동 (그 팀 POG와 연결된 매대)'), ...teams.map(t => h('option', { value: t }, t)), h('option', { value: '__new' }, '+ 다른 팀 이름 쓰기'));
  const setTeam = async () => {
    let t = tsel.value;
    if (t === '__new') { t = (prompt('팀 이름 (예: 디자인지제)') || '').trim(); if (!t) return; }
    const ids = new Set(sel.map(g => g.id)), before = structuredClone(v.groups || []);
    const after = (v.groups || []).map(g => ids.has(g.id) ? (t ? { ...g, team: t } : (({ team, ...r }) => r)(g)) : g);
    const ref = doc(db, 'drawings', dw.id, 'versions', v.id);
    try { await updateDoc(ref, { groups: after }); dwTrack(null, '매대 팀', () => updateDoc(ref, { groups: before }), () => updateDoc(ref, { groups: after })); toast(t ? `${sel.length}개를 '${t}' 팀으로 정했어요` : `${sel.length}개를 자동(POG 연결)으로 되돌렸어요`); }
    catch (e) { alert('저장하지 못했어요: ' + (e.code || e.message)); }
  };
  const teamSec = h('section', { class: 'se-sec' }, h('h4', {}, '매대 팀 정하기'),
    h('p', { class: 'se-help' }, "도면 '팀' 보기에서 쓰여요. 보통은 그 팀 POG와 연결된 매대가 자동으로 그 팀이 돼요. 연결 안 됐거나 틀린 매대만 골라서 정하세요."),
    sel.length ? h('div', { class: 'mut' }, `고른 매대 ${sel.length}개 · 지금: ${[...new Set(sel.map(g => teamOfG(g) || '팀 없음'))].join(', ')}`) : h('div', { class: 'mut' }, '도면에서 매대를 먼저 고르세요.'),
    h('div', { class: 'se-btns' }, tsel, h('button', { class: 'btn small', disabled: !sel.length, onclick: setTeam }, '팀 정하기')));
  return h('div', {}, h('section', { class: 'se-sec' }, h('h4', {}, '매대명 묶음 고치기'),
    h('p', { class: 'se-help' }, '도면에서 파란 칸을 누르거나, 빈 곳을 끌어 네모로 여러 칸을 한 번에 고르세요. 한 매대인 글자들을 골라 [합치기]하면 한 묶음(매대 하나)이 되고, POG에는 \'글자1/글자2\'처럼 /로 이어져 들어가요. 한 칸에 여러 매대가 들어갔으면 [나누기].'),
    sel.length ? h('div', { class: 'dw-glist' }, ...sel.map(g => h('div', { class: 'dw-gi on', onclick: () => togglePick(g.id) }, h('span', { class: 'ko' }, g.ko), h('span', { class: 'en' }, '×')))) : null,
    h('div', { class: 'se-btns' },
      h('button', { class: 'btn small', disabled: !(g1 && splitParts(g1).length > 1), onclick: split }, '나누기'),
      h('button', { class: 'btn small', disabled: sel.length < 2, onclick: merge }, sel.length >= 2 ? `${sel.length}개 합치기` : '합치기'),
      sel.length ? h('button', { class: 'btn small ghost', onclick: () => { dw.picks = new Set(); paintPicks(); renderDwSide(); } }, '고른 것 지우기') : null),
    g1 && !g1.parts ? h('div', { class: 'tr-why' }, '예전에 올린 도면이라 나눌 수 없어요. 다시 올리면 돼요.') : null,
    g1 ? h('div', {}, h('label', { class: 'se-lab' }, '고른 매대 이름 고치기'), h('div', { class: 'se-btns' }, nameInp, h('button', { class: 'btn small', onclick: rename }, '고치기'))) : null,
    gU ? h('div', {}, h('label', { class: 'se-lab' }, '이름으로 나누기 (한 줄에 매대 하나)'), h('p', { class: 'se-help' }, '[나누기]로 더 안 나뉘거나 글자 중간에서 잘렸으면, 그 칸들을 모두 고르고 매대 이름을 줄마다 적어 나누세요. 고른 칸을 합친 범위를 이름 길이에 맞춰 대략 나눠요.'),
      multiInp, h('div', { class: 'se-btns' }, multiDir, h('button', { class: 'btn small', onclick: splitNames }, '이름으로 나누기'))) : null,
    v.kind === 'pdf' ? h('p', { class: 'se-help' }, 'PDF·AI 도면은 빨간 매대명을 글자 인식으로 읽어서 틀린 글자가 있을 수 있어요(예: 1 → ], 덤 → 팀). 칸을 하나 골라 이름을 고치세요.') : null), teamSec);
}
$('#dw-side').addEventListener('focusout', e => { if ($('#dw-side').contains(e.relatedTarget)) return; setTimeout(() => renderDwSide(), 80); }); // 패널 안 다른 칸·버튼으로 옮겨 가면 다시 그리지 않음 (누른 버튼이 사라지지 않게)

// POG 헤더: 이 매장의 ★최종본 도면에서 매대를 눌러 고름
async function openHeaderPicker(pog, fx, after) {
  const st0 = storeForPog(pog);
  if (!st0) { modal(h('div', {}, h('h3', {}, '도면이 이어진 매장이 없어요'), h('p', {}, `처음 화면 → 매장 등록에서 매장코드 '${pog.storeCode}'인 매장을 등록하고, VMD실이 도면을 올리면 여기서 고를 수 있어요.`))); return; }
  const d = state.dwMap.get(st0.id);
  let vers = [];
  try { vers = (await getDocs(query(collection(db, 'drawings', st0.id, 'versions'), orderBy('no')))).docs.map(x => ({ id: x.id, ...x.data() })).filter(x => x.exported); } catch { }
  const v = vers.find(x => x.id === dwFinal(d)) || vers.at(-1);
  if (!v) { modal(h('div', {}, h('h3', {}, '아직 내보낸 도면이 없어요'), h('p', {}, `'${storeName(st0)}' 매장 도면을 VMD실이 올리고 내보내면 고를 수 있어요.`))); return; }
  const used = new Set([...state.fixtures.values()].filter(x => x.id !== fx.id && x.drawingRef?.vId === v.id).map(x => x.drawingRef.gid));
  // 같은 매장의 다른 팀 POG에 연결된 매대 (국내: 팀마다 POG가 따로라 같은 도면을 나눠 씀)
  const others = new Map(); // gid → 팀 이름
  try {
    const ops = state.pogs.filter(p => p.id !== pog.id && String(p.storeCode) === String(pog.storeCode));
    const lists = await Promise.all(ops.map(p => getDocs(collection(db, 'pogs', p.id, 'fixtures')).then(s => s.docs.map(d => [p, d.data()])).catch(() => [])));
    for (const [p, f] of lists.flat()) { const r = f.drawingRef; if (!r) continue; const g = r.vId === v.id ? (v.groups || []).find(x => x.id === r.gid) : (v.groups || []).find(x => norm(x.ko) === norm(r.ko)); if (g && !others.has(g.id)) others.set(g.id, pogTeam(p) || '다른 팀'); }
  } catch { }
  // 지금 어느 페이지의 매대를 고르는지 (사용자): 페이지 이름·POG 원래 이름·카테고리·작은 그림
  const cfx = state.edComposed?.get(fx.id) || fx;
  const pageNo = [...(state.edComposed?.keys() || [])].indexOf(fx.id) + 2; // 표지가 1쪽
  if (state.edActive !== fx.id) setEdActive(fx.id); // 오른쪽 패널도 이 페이지로
  const cur = h('div', { class: 'hp-cur' },
    (cfx.items || []).length ? h('div', { class: 'hp-cv' }, buildCanvas(cfx, 200, 150, null, { lazy: true })) : null,
    h('div', { class: 'hp-info' },
      h('div', { class: 'hp-tag' }, `📄 ${pageNo > 1 ? pageNo + '쪽 · ' : ''}이 페이지의 매대를 고르는 중`),
      h('div', { class: 'hp-name' }, displayName(fx)),
      h('div', {}, fx.kind === 'free' ? '추가 페이지 (빈 페이지)' : `POG 원본: ${origName(fx) || '-'}`),
      h('div', { class: 'mut' }, `${fx.teamName ? '카테고리 ' + catName(fx.teamName) + ' · ' : ''}제품 ${(cfx.items || []).length}개`),
      fx.drawingRef ? h('div', { class: 'hp-now' }, '지금 연결된 도면 매대: ', h('b', {}, fx.drawingRef.ko), ' (도면에서 주황 칸)') : h('div', { class: 'hp-now none' }, '아직 도면과 연결 안 됨')));
  // 지금 연결된 칸: 같은 버전이면 그 칸, 다른 버전에서 골랐으면 같은 한글 이름 칸 (사용자: 표시가 안 됐음)
  const r0 = fx.drawingRef, curG = r0 ? (r0.vId === v.id ? (v.groups || []).find(x => x.id === r0.gid) : null) || (v.groups || []).find(x => norm(x.ko) === norm(r0.ko)) : null;
  if (curG) used.delete(curG.id); // 이 페이지 칸은 초록(다른 페이지)보다 주황(지금 연결)으로
  // 번호는 이 팀 것만 (사용자): 팀 번호가 있으면 그것, 없으면 전체 번호 중 이 팀 매대(이 POG에 연결 · 업로드 화면에서 이 팀으로 정한 매대)만 1, 2, 3…으로
  const team = pogTeam(pog), sq = await readSeq(st0.id, v.id, team);
  let order = sq?.order || [];
  if (sq && sq.team !== team) {
    const mine = new Set([...used, ...(curG ? [curG.id] : []), ...(v.groups || []).filter(g => g.team === team).map(g => g.id)]);
    order = order.filter(id => mine.has(id) && !others.has(id));
  }
  // 확대·축소 (사용자): － / ＋ 버튼, Ctrl(또는 Alt) + 마우스 휠
  let zoom = 1;
  const view = drawingView(v, { used, others, selId: curG?.id || null, onPick: g => {
      const ref = { storeId: st0.id, vId: v.id, vNo: v.no, gid: g.id, ko: g.ko };
      const ug = undoGroup(); saveFx(pog.id, fx.id, 'headerName', g.ko, ug); saveFx(pog.id, fx.id, 'drawingRef', ref, ug);
      const blk = state.pageEls.get(fx.id), inp = blk?.querySelector('[data-f="headerName"]'); if (inp) inp.value = g.ko;
      fx.drawingRef = ref; fx.headerName = g.ko;
      // 매대 타입은 POG 사이트 사이즈로 (사용자: 도면 연결하면 '벽매대 2700'이 들어갔음). 도면 매대 타입은 '📏 도면 매대 타입 넣기' 버튼으로만
      close(); toast(`헤더에 '${g.ko}'를 넣었어요`); after?.();
    }, seq: order.length ? { order } : null });
  const box = h('div', { class: 'hp-zoombox' }, view);
  const zlab = h('span', { class: 'hp-zlab' }, '100%');
  const setZoom = (z, cx = .5, cy = .5) => {
    const old = zoom; zoom = Math.max(1, Math.min(5, Math.round(z * 4) / 4)); if (zoom === old) return;
    const fx0 = (box.scrollLeft + box.clientWidth * cx) / box.scrollWidth, fy0 = (box.scrollTop + box.clientHeight * cy) / box.scrollHeight;
    Object.assign(view.style, { width: zoom * 100 + '%', maxWidth: 'none' }); zlab.textContent = Math.round(zoom * 100) + '%';
    box.scrollLeft = fx0 * box.scrollWidth - box.clientWidth * cx; box.scrollTop = fy0 * box.scrollHeight - box.clientHeight * cy;
  };
  box.addEventListener('wheel', e => { if (!(e.ctrlKey || e.altKey)) return; e.preventDefault(); const r = box.getBoundingClientRect(); setZoom(zoom * (e.deltaY < 0 ? 1.25 : 0.8), (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); }, { passive: false });
  const zbar = h('div', { class: 'hp-zbar' }, h('button', { class: 'btn small ghost', type: 'button', onclick: () => setZoom(zoom / 1.25) }, '－'), zlab,
    h('button', { class: 'btn small ghost', type: 'button', onclick: () => setZoom(zoom * 1.25) }, '＋'),
    h('button', { class: 'btn small ghost', type: 'button', onclick: () => setZoom(1) }, '원래 크기'),
    h('span', { class: 'mut' }, ` Ctrl + 마우스 휠로도 키우고 줄여요${order.length ? ` · 번호 = ${team || '이 팀'} 매대만` : ''}`));
  const close = modal(h('div', { class: 'hp-pick' },
    h('h3', {}, `도면에서 매대 고르기 · ${storeName(st0)} ver.${v.no}${dwFinal(d) === v.id ? ' ★최종본' : ''}`),
    cur,
    h('p', { class: 'mut' }, '매대를 누르면 헤더에 들어가요. 주황 = 이 페이지 · 초록 = 이 POG의 다른 페이지 · 보라 점선 = 다른 팀 POG에 연결된 매대. 넣은 뒤에 뒤에 숫자(1, 2…)를 붙여도 돼요.'),
    zbar, box), { wide: true });
  setTimeout(() => $('#modal-root .hp-pick .dw-box.on')?.scrollIntoView({ block: 'center', inline: 'center' }), 120); // 지금 연결된 칸이 보이게
}
/* 도면 매대 사이즈 (사용자): 도면에서 매대 안·가운데에 검은 글씨로 적힌 '1,000'·'B1500' 같은 치수를
   매대명(빨간 글씨) 가장 가까운 것으로 골라 POG 페이지 '사이즈' 칸(fixtureSize)에 넣음.
   예전에 올린 도면은 치수 위치가 저장돼 있지 않아서 도면 파일을 다시 읽어 봄 (안 되면 도면을 다시 올리면 됨) */
const SIZE_RE = /^(\d{1,2},\d{3}|\d{3,4})$/; // 숫자만 (A-11·B1500 같은 표시는 사이즈가 아님 · 사용자)
/* 도면 매대 칸 → 매대 타입 (사용자 · 전남대점 도면으로 맞춤):
   - 칸 안에 검은 숫자(1,000·800)가 적혀 있으면 벽매대 + 그 숫자 (예: 벽매대 1000)
   - 칸 가운데에 얇은 띠(약 40mm)가 있으면 연장 → 슬림 연장 + 길이 (예: 슬림 연장 800)
   - 나머지 칸은 중앙 + 길이 (예: 중앙 800)
   길이(mm)는 숫자가 적힌 벽매대 칸의 '숫자 ÷ 칸 길이'로 도면 축척을 구해서 계산 */
function dwModules(rects, dims) {
  const num = d => { const t = String(d.text || '').replace(/\s+/g, ''); return SIZE_RE.test(t) ? +t.replace(/,/g, '') : 0; };
  const nums = (dims || []).map(d => ({ v: num(d), cx: d.x + d.w / 2, cy: d.y + d.h / 2 })).filter(d => d.v >= 300 && d.v <= 3000);
  const inside = (r, x, y) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h;
  const L = r => Math.max(r.w, r.h), S = r => Math.min(r.w, r.h);
  // 축척 (mm / 도면 단위)
  const ratios = [];
  for (const d of nums) {
    const c = rects.filter(r => inside(r, d.cx, d.cy) && L(r) > S(r) * 1.3).sort((a, b) => a.w * a.h - b.w * b.h)[0];
    if (c) ratios.push(d.v / L(c));
  }
  if (!ratios.length) return [];
  ratios.sort((a, b) => a - b);
  const mm = ratios[Math.floor(ratios.length / 2)];
  const seen = new Set(), mods = [];
  const strips = rects.filter(r => S(r) * mm < 120 && S(r) * mm > 5);
  for (const r of rects) {
    const lm = L(r) * mm, sm = S(r) * mm;
    if (lm < 300 || lm > 3000 || sm < 200 || sm > 900 || lm < sm * 1.3) continue; // 정사각형에 가까운 네모(기둥·표시)는 매대 칸이 아님
    const key = [r.x, r.y, r.w, r.h].map(n => Math.round(n)).join(','); if (seen.has(key)) continue; seen.add(key);
    const d = nums.find(n => inside(r, n.cx, n.cy));
    const vert = r.h > r.w;
    const ext = !d && strips.some(t => (t.h > t.w) === vert && Math.abs(L(t) - L(r)) < L(r) * 0.1 && inside(r, t.x + t.w / 2, t.y + t.h / 2));
    const len = d ? d.v : Math.round(lm / 10) * 10;
    mods.push({ x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.w.toFixed(1), h: +r.h.toFixed(1), type: d ? '벽매대' : ext ? '슬림 연장' : '중앙', len });
  }
  return mods;
}
const anCache = new Map();
async function dwAnalysis(v) { // { dims, mods } · 예전에 올린 도면은 저장돼 있지 않아서 도면 파일을 다시 읽어 봄
  if (Array.isArray(v.mods) && Array.isArray(v.dims)) return { dims: v.dims, mods: v.mods };
  if (anCache.has(v.id + v.url)) return anCache.get(v.id + v.url);
  let out = null;
  try { const r = await fetch(v.url); if (r.ok) { const a = await analyzeSvg(await r.text()); out = { dims: a.dims, mods: a.mods }; } } catch { }
  anCache.set(v.id + v.url, out); return out;
}
const dwMods = async v => (await dwAnalysis(v))?.mods || null;
/* 중앙 매대 덩어리(모듈): 벽매대가 아닌 칸끼리 붙어 있는 덩어리 + 그 안의 'A-11' 같은 검은 글씨.
   매대명 → 가장 가까운 칸 → 그 덩어리의 모듈 번호. 결과 order = 모듈 번호 순서(A-1, A-2…)대로, 모듈 안은 받은 순서(위→아래) */
const MODULE_RE = /^[A-Za-z]{1,2}-\d{1,3}$/;
/* 벽 매대 순서 (사용자: 벽부터 번호): 위·아래·왼쪽·오른쪽 중 한쪽이라도 바깥까지 다른 매대명이 없으면 벽(바깥) 매대.
   벽은 왼쪽 위 모서리에서 시작해 왼쪽 벽 ↓ → 아래 벽 → → 오른쪽 벽 ↑ → 위 벽 ← (도면 가운데를 도는 각도 순). 나머지(가운데)는 위 → 아래 */
function wallOrder(rest, all, ent, cw, force = new Set()) {
  const cx = g => g.x + g.w / 2, cy = g => g.y + g.h / 2;
  // 바깥쪽에 다른 매대명이 있으면 막힘. 옆 길은 글자 높이 1.5배만큼 넓게 봄 (사용자: 벽 매대 사이 높이에 있는 모듈 끝 매대명(컬렉트카드·추억의게임1)이 벽으로 잡혔음)
  const blocked = (g, dir) => all.some(o => { if (o === g) return false; const t = Math.max(g.h, o.h) * 1.5;
    return dir === 'u' || dir === 'd'
      ? Math.min(o.x + o.w, g.x + g.w + t) - Math.max(o.x, g.x - t) > 0 && (dir === 'u' ? cy(o) < g.y : cy(o) > g.y + g.h)
      : Math.min(o.y + o.h, g.y + g.h + t) - Math.max(o.y, g.y - t) > 0 && (dir === 'l' ? cx(o) < g.x : cx(o) > g.x + g.w); });
  const wall = [], mid = [];
  for (const g of rest) (force.has(g.id) || ['u', 'd', 'l', 'r'].some(d => !blocked(g, d)) ? wall : mid).push(g); // force = 벽 매대명 옆이라 벽으로 정한 것
  const x0 = Math.min(...all.map(g => g.x)), y0 = Math.min(...all.map(g => g.y)), x1 = Math.max(...all.map(g => g.x + g.w)), y1 = Math.max(...all.map(g => g.y + g.h));
  const Cx = (x0 + x1) / 2, Cy = (y0 + y1) / 2, T = 2 * Math.PI; // 가로·세로 비율을 맞춘 각도
  const ang = (x, y) => Math.atan2((y - Cy) / (y1 - y0 || 1), (x - Cx) / (x1 - x0 || 1));
  // 시작점 = 출입구(ENT) 자리, 없으면 왼쪽 위 모서리. ↺ = 왼쪽 벽 ↓ → 아래 벽 → …, ↻ = 반대
  const k0 = ent ? ang(cx(ent), cy(ent)) : ang(x0, y0), key2 = g => (((cw ? -1 : 1) * (k0 - ang(cx(g), cy(g)))) % T + T) % T;
  wall.sort((a, b) => key2(a) - key2(b));
  return { wall, mid };
}
function dwIslands(an, gs) {
  const ms = (an.mods || []).filter(m => m.type !== '벽매대'), marks = (an.dims || []).filter(d => MODULE_RE.test(String(d.text || '').replace(/\s+/g, '')));
  if (!ms.length || !marks.length) return null;
  const par = ms.map((_, i) => i), find = i => par[i] === i ? i : (par[i] = find(par[i]));
  const touch = (a, b) => a.x <= b.x + b.w + 2 && b.x <= a.x + a.w + 2 && a.y <= b.y + b.h + 2 && b.y <= a.y + a.h + 2;
  for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) if (touch(ms[i], ms[j])) par[find(i)] = find(j);
  const box = new Map();
  ms.forEach((m, i) => { const r = find(i), b = box.get(r) || { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    box.set(r, { x0: Math.min(b.x0, m.x), y0: Math.min(b.y0, m.y), x1: Math.max(b.x1, m.x + m.w), y1: Math.max(b.y1, m.y + m.h) }); });
  // 덩어리마다 'A-11' 표시들. 한 덩어리에 표시가 둘 이상이면(사용자: 대구신매점 A-1·A-4가 붙어서 한 모듈로 묶였음) 칸마다 가장 가까운 표시의 모듈로 나눔
  const rootMarks = new Map();
  for (const d of marks) { const cx = d.x + d.w / 2, cy = d.y + d.h / 2;
    for (const [r, b] of box) if (cx >= b.x0 - 2 && cx <= b.x1 + 2 && cy >= b.y0 - 2 && cy <= b.y1 + 2) { if (!rootMarks.has(r)) rootMarks.set(r, []); rootMarks.get(r).push({ n: String(d.text).replace(/\s+/g, ''), cx, cy }); break; } }
  if (!rootMarks.size) return null;
  const cellName = ms.map((m, i) => { const ks = rootMarks.get(find(i)); if (!ks) return null; if (ks.length === 1) return ks[0].n;
    const x = m.x + m.w / 2, y = m.y + m.h / 2; return ks.reduce((a, k) => Math.hypot(k.cx - x, k.cy - y) < Math.hypot(a.cx - x, a.cy - y) ? k : a).n; });
  const by = new Map();
  for (const g of gs) {
    const m = nearMod(an.mods, g); if (!m || m.type === '벽매대') continue; // 벽매대 쪽이 더 가까우면 모듈 아님
    const i = ms.indexOf(m); if (i < 0) continue;
    const nm = cellName[i]; if (!nm) continue;
    if (!by.has(nm)) by.set(nm, []); by.get(nm).push(g);
  }
  // 모듈 끝에 붙은 매대명(사용자: 컬렉트카드·추억의게임1·미니게임·산리오1이 벽 매대로 잡혔음): 모듈 칸 범위 밖이라도 바깥 벽보다 모듈에 더 가깝고, 글자 높이 4배 안이면 그 모듈
  const boxes = [...new Set(cellName.filter(Boolean))].map(n => { const cs = ms.filter((_, i) => cellName[i] === n); return { n, x0: Math.min(...cs.map(m => m.x)), y0: Math.min(...cs.map(m => m.y)), x1: Math.max(...cs.map(m => m.x + m.w)), y1: Math.max(...cs.map(m => m.y + m.h)) }; }), took = new Set([...by.values()].flat().map(g => g.id)), ext = new Map(); // ext = 모듈 칸 밖에서 붙인 매대명 → 모듈까지 거리
  const X0 = Math.min(...gs.map(g => g.x)), Y0 = Math.min(...gs.map(g => g.y)), X1 = Math.max(...gs.map(g => g.x + g.w)), Y1 = Math.max(...gs.map(g => g.y + g.h));
  for (const g of gs) {
    if (took.has(g.id)) continue;
    let best = null, bd = Infinity;
    for (const b of boxes) { const d = Math.hypot(Math.max(0, b.x0 - (g.x + g.w), g.x - b.x1), Math.max(0, b.y0 - (g.y + g.h), g.y - b.y1)); if (d < bd) { bd = d; best = b; } }
    const edge = Math.min(g.x - X0, X1 - (g.x + g.w), g.y - Y0, Y1 - (g.y + g.h));
    if (best && bd < edge && bd <= Math.max(g.h, g.fs || 0) * 4) { if (!by.has(best.n)) by.set(best.n, []); by.get(best.n).push(g); took.add(g.id); ext.set(g.id, bd); }
  }
  const idx = new Map(gs.map((g, i) => [g.id, i])); // 모듈 안은 원래 순서(위 → 아래·왼 → 오른)대로
  const names2 = [...by.keys()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const order = names2.flatMap(n => by.get(n).sort((a, b) => idx.get(a.id) - idx.get(b.id)));
  // 모듈마다 칸(막대) 범위 = 시계 방향 순서의 가운데 (같은 이름이 둘이면 합침)
  const mbox = names2.map(n => { const bs = boxes.filter(b => b.n === n); return bs.length ? { x0: Math.min(...bs.map(b => b.x0)), y0: Math.min(...bs.map(b => b.y0)), x1: Math.max(...bs.map(b => b.x1)), y1: Math.max(...bs.map(b => b.y1)) } : null; });
  return { order, names: names2, mods: names2.map(n => by.get(n)), mbox, ext, has: new Set(order.map(g => g.id)) };
}
// 매대명 글씨에서 가장 가까운 칸
function nearMod(mods, g) {
  let best = null;
  for (const m of mods) {
    const dx = Math.max(0, Math.abs(m.x + m.w / 2 - (g.x + g.w / 2)) - (m.w + g.w) / 2), dy = Math.max(0, Math.abs(m.y + m.h / 2 - (g.y + g.h / 2)) - (m.h + g.h) / 2);
    const dist = Math.hypot(dx, dy), lim = m.lim ?? Math.max(Math.min(m.w, m.h) * 1.5, (g.fs || 5) * 3);
    if (dist <= lim && (!best || dist < best.dist || (dist === best.dist && m.w * m.h < best.m.w * best.m.h))) best = { m, dist };
  }
  return best?.m || null;
}
// 매대명 글씨에서 가장 가까운 칸 → '벽매대 1000' (매대타입 사전에 띄어쓰기만 다른 이름이 있으면 그 이름)
function dwTypeOf(mods, g) {
  if (!mods?.length || !g) return '';
  const m = nearMod(mods, g); if (!m || m.type === '모듈') return ''; // PDF 도면의 모듈 칸은 사이즈 모름
  const name = `${m.type} ${m.len}`, key = name.replace(/\s+/g, '');
  return glossaryOf('매대타입').map(x => x.ko).find(x => String(x || '').replace(/\s+/g, '') === key) || name;
}
function setFxType(pog, fx, ty, ug, over) {
  if (!ty || (fx.fixtureType && !fx._autoType && !over) || (fx.fixtureType === ty && !fx._autoType)) return;
  delete fx._autoType;
  ty = ftNorm(ty); saveFx(pog.id, fx.id, 'fixtureType', ty, ug); fx.fixtureType = ty;
  const si = state.pageEls.get(fx.id)?.querySelector('[data-f="fixtureType"]'); if (si) { si.value = ty; ftShow(state.pageEls.get(fx.id)); }
}
// 이 POG 매장의 ★최종본(없으면 마지막으로 내보낸) 도면 버전
async function pogDrawing(pog) {
  const st0 = storeForPog(pog); if (!st0) return null;
  let vers = [];
  try { vers = (await getDocs(query(collection(db, 'drawings', st0.id, 'versions'), orderBy('no')))).docs.map(x => ({ id: x.id, ...x.data() })).filter(x => x.exported); } catch { }
  const v = vers.find(x => x.id === dwFinal(state.dwMap.get(st0.id))) || vers.at(-1);
  return v ? { st0, v } : null;
}
// 온라인 도면에서 매긴 매대 번호 (drawings/{매장}/seq/{버전} = { order: [gid…] }, 1번부터)
async function readSeq(storeId, vId, team = '') { // 팀 번호가 있으면 그것, 없으면 전체 번호
  for (const id of team ? [seqId(vId, team), vId] : [vId]) {
    try { const d = await getDoc(doc(db, 'drawings', storeId, 'seq', id)); if (d.exists()) return { order: d.data().order || [], team: d.data().team || '' }; } catch { }
  }
  return null;
}
// 이름 비슷한 정도 0~1: 낱말('/'·쉼표·괄호·띄어쓰기로 나눔)이 겹치는 정도 + 글자 두 개씩 겹치는 정도. POG 원래 이름 끝의 '_2_2600_1000'·'(1/4)'는 뺌
const nameWords = s => String(s || '').replace(/\(\d+\/\d+\)/g, '').replace(/_[\d_A-Za-z]*$/, '').split(/[\/,·()\[\]\s&+]+/).map(w => w.replace(/[^가-힣A-Za-z0-9]/g, '')).filter(w => w.length > 0);
const bigrams = s => { const t = s.replace(/[^가-힣A-Za-z0-9]/g, ''), out = new Set(); for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2)); return out; };
function wordSim(pw, gw) {
  if (!pw.length || !gw.length) return 0;
  const inter = gw.filter(w => pw.some(p => p === w || (p.length > 1 && w.length > 1 && (p.includes(w) || w.includes(p))))).length;
  const word = inter / Math.max(gw.length, pw.length);
  const A = bigrams(pw.join('')), B = bigrams(gw.join('')), both = [...A].filter(x => B.has(x)).length;
  const dice = A.size + B.size ? 2 * both / (A.size + B.size) : 0;
  return word * 0.65 + dice * 0.35 + (pw.join('') === gw.join('') ? 0.3 : 0);
}
// 페이지 제품들의 품목군 (POG 사이트 분류 '아동문구(아동스티커)_95_140_10' → '아동문구', '아동스티커'), 많이 들어간 순서로 [{ w: 낱말들, share: 비율 }]
function itemGroups(fx) {
  const cnt = new Map(), items = fx.items || [];
  for (const it of items) {
    const g = String(it.group || it.data?.groupname || '').replace(/(_[\d.]+){3}$/, '').trim();
    if (g) cnt.set(g, (cnt.get(g) || 0) + 1);
  }
  return [...cnt].sort((a, b) => b[1] - a[1]).map(([g, n]) => ({ w: nameWords(g), share: n / items.length }));
}
// 이름 비슷한 정도: 매대명(헤더·POG 원래 이름)과 품목군 이름(사용자) 중 높은 쪽. 품목군은 그 품목군 제품이 많을수록 점수가 큼
function nameScore(fx, ko) {
  const gw = nameWords(ko); if (!gw.length) return 0;
  let best = 0;
  for (const src of [fx.headerName, fx.mdName]) best = Math.max(best, wordSim(nameWords(src), gw));
  const grps = itemGroups(fx);
  for (const g of grps.slice(0, 5)) best = Math.max(best, wordSim(g.w, gw) * (0.75 + 0.25 * Math.min(1, g.share * 2)));
  return best;
}
// 페이지 → 도면 번호 (같은 버전이면 gid, 아니면 같은 한글 이름의 칸)
function seqNoOf(fx, v, order) {
  const r = fx.drawingRef; if (!r || !order?.length) return 0;
  const gid = r.vId === v.id ? r.gid : (v.groups || []).find(g => g.ko === r.ko)?.id;
  const i = gid ? order.indexOf(gid) : -1; return i + 1;
}
// 표지 패널 'POG랑 도면 연결하기' (사용자): 페이지 목록에서 한꺼번에 도면 매대 연결 + 도면 번호 순서로 페이지 바꾸기
async function openPogDwLink(pog) {
  const pd = await pogDrawing(pog);
  if (!pd) { modal(h('div', {}, h('h3', {}, '연결할 도면이 없어요'), h('p', {}, '매장 등록에서 이 POG 매장코드의 매장을 등록하고, VMD실이 도면을 올려 내보내면 연결할 수 있어요.'))); return; }
  const { st0, v } = pd;
  const body = h('div', { class: 'pdl-list' });
  const info = h('p', { class: 'mut' });
  const paint = async () => {
    const seq = await readSeq(st0.id, v.id, pogTeam(pog)), order = seq?.order || [];
    const pages = [...state.edComposed.values()];
    info.textContent = `${storeName(st0)} · 도면 ver.${v.no} · 도면 번호 ${order.length ? order.length + '개 매김' : '아직 없음 (온라인 도면에서 🔢 번호 매기기)'}`;
    body.replaceChildren(...pages.map((fx, i) => {
      const n = seqNoOf(fx, v, order);
      return h('div', { class: 'pdl-row' + (fx.drawingRef ? ' on' : '') },
        h('span', { class: 'pdl-no' }, i + 2), h('span', { class: 'pdl-name' }, displayName(fx)),
        h('span', { class: 'pdl-orig', title: 'POG 사이트의 원래 매대 이름' }, fx.kind === 'free' ? '' : origName(fx)),
        h('span', { class: 'pdl-ref' }, fx.drawingRef ? `📐 ${fx.drawingRef.ko}${n ? ` · 도면 ${n}번` : ''}` : fx.kind === 'free' ? '추가 페이지 · 연결 안 됨' : '연결 안 됨'),
        h('button', { class: 'btn small' + (fx.drawingRef ? ' ghost' : ''), onclick: () => openHeaderPicker(pog, fx, () => setTimeout(paint, 700)) }, fx.drawingRef ? '다시 연결' : '도면 연결하기'));
    }));
    sortBtn.disabled = !order.length;
  };
  const sortBtn = h('button', { class: 'btn primary', onclick: async () => {
    const seq = await readSeq(st0.id, v.id, pogTeam(pog)), order = seq?.order || [];
    const ids = shownIds(), num = id => seqNoOf(state.edComposed.get(id), v, order);
    const has = ids.filter(id => num(id)), rest = ids.filter(id => !num(id));
    if (!has.length) { alert('도면 번호가 매겨진 매대와 연결된 페이지가 없어요.'); return; }
    if (!confirm(`도면 번호 순서로 페이지를 바꿀까요?\n번호가 있는 페이지 ${has.length}장을 1번부터 앞에 놓고, 번호가 없는 ${rest.length}장은 지금 순서대로 뒤에 둬요. (Ctrl+Z로 되돌릴 수 있어요)`)) return;
    await reorderPages(pog.id, [...has.sort((x, y) => num(x) - num(y)), ...rest], { act: '도면 순서대로 페이지 순서 바꿈' });
    toast('도면 번호 순서로 페이지를 바꿨어요'); setTimeout(paint, 700);
  } }, '도면순서로 POG 바꾸기');
  // 자동 추측 연결 (사용자): 연결 안 된 페이지마다 이름(헤더·POG 원래 이름)이 가장 비슷한 도면 매대를 골라 미리 보여주고, 체크한 것만 연결
  const guessBtn = h('button', { class: 'btn', onclick: () => {
    const pages = [...state.edComposed.values()].filter(f => f.kind !== 'free' && !f.drawingRef);
    if (!pages.length) { toast('연결 안 된 페이지가 없어요'); return; }
    const used = new Map(); [...state.edComposed.values()].forEach(f => { const r = f.drawingRef; if (r?.vId === v.id) used.set(r.gid, 1); });
    // 점수가 높은 짝부터 정함 (매대명 + 품목군). 이미 쓴 도면 매대는 조금 깎음 (같은 매대를 칸마다 나눈 페이지는 같은 매대로 갈 수 있게 막지는 않음)
    const all = pages.map(f => ({ f, sc: (v.groups || []).map(g => ({ g, s: nameScore(f, g.ko) })).sort((a, b) => b.s - a.s) }));
    const pick = new Map();
    for (const r of [...all].sort((a, b) => (b.sc[0]?.s || 0) - (a.sc[0]?.s || 0))) {
      let best = null;
      for (const c of r.sc.slice(0, 8)) { const s = c.s - (used.get(c.g.id) ? 0.15 : 0); if (!best || s > best.s) best = { g: c.g, s }; }
      if (best && best.s >= 0.34) { used.set(best.g.id, 1); pick.set(r.f.id, best); }
    }
    const rows = pages.map(f => ({ f, best: pick.get(f.id) || null }));
    const hit = rows.filter(r => r.best);
    const checks = new Map();
    const list = h('div', { class: 'pdl-list' }, ...rows.map(r => {
      const cb = h('input', { type: 'checkbox', checked: !!r.best, disabled: !r.best }); checks.set(r.f.id, cb);
      return h('label', { class: 'pdl-row pdl-guess' + (r.best ? '' : ' none') }, cb,
        h('span', { class: 'pdl-name' }, displayName(r.f)), h('span', { class: 'pdl-orig' }, origName(r.f)),
        h('span', { class: 'pdl-ref' }, r.best ? `→ 📐 ${r.best.g.ko}` : '비슷한 매대 없음'),
        h('span', { class: 'pdl-score' }, r.best ? `${Math.round(Math.min(1, r.best.s) * 100)}%` : ''));
    }));
    const over = h('input', { type: 'checkbox' });
    const close2 = modal(h('div', { class: 'pdl' }, h('h3', {}, '자동 추측 연결'),
      h('p', { class: 'se-help' }, '매대명과 페이지 제품의 품목군 이름을 도면 매대 이름과 비교해서, 가장 비슷한 매대를 골랐어요. 연결하면 페이지 매대명에 도면 매대 이름이 들어가요.'),
      h('label', { class: 'pdl-over' }, over, ' 이미 적어 둔 매대명도 도면 매대 이름으로 바꾸기'),
      h('p', { class: 'mut' }, `연결 안 된 페이지 ${pages.length}장 중 ${hit.length}장에 비슷한 이름의 도면 매대를 찾았어요. 맞는 것만 체크된 채로 두고 '연결하기'를 누르세요. 틀린 건 나중에 '다시 연결'로 바꿀 수 있어요.`),
      list, h('div', { class: 'modal-act' }, h('button', { class: 'btn primary', onclick: async () => {
        const ug = undoGroup(); let n = 0;
        for (const r of hit) {
          if (!checks.get(r.f.id)?.checked) continue;
          const g = r.best.g, ref = { storeId: st0.id, vId: v.id, vNo: v.no, gid: g.id, ko: g.ko };
          if (!r.f.headerName || over.checked) { saveFx(pog.id, r.f.id, 'headerName', g.ko, ug); r.f.headerName = g.ko; const inp = state.pageEls.get(r.f.id)?.querySelector('[data-f="headerName"]'); if (inp) inp.value = g.ko; }
          saveFx(pog.id, r.f.id, 'drawingRef', ref, ug); r.f.drawingRef = ref; n++; // 매대 타입은 안 바꿈 (POG 사이트 사이즈로)
        }
        close2(); toast(`${n}장을 연결했어요 (Ctrl+Z로 되돌릴 수 있어요)`); setTimeout(paint, 700);
      } }, '연결하기'))), { wide: true });
  } }, '🔎 자동 추측 연결');
  // 처음부터: 모든 페이지의 도면 연결을 풀고, 도면에서 넣은 매대명(연결한 이름 그대로인 헤더)도 비움. Ctrl+Z로 되돌릴 수 있음
  const resetBtn = h('button', { class: 'btn ghost danger', onclick: () => {
    const linked = [...state.edComposed.values()].filter(f => f.drawingRef);
    if (!linked.length) { toast('연결된 페이지가 없어요'); return; }
    if (!confirm(`도면 연결 ${linked.length}개를 모두 풀까요?\n도면에서 넣은 매대명(헤더)도 비워져서, POG 사이트 원래 이름이 보여요. (Ctrl+Z로 되돌릴 수 있어요)`)) return;
    const ug = undoGroup();
    for (const f of linked) {
      if ((f.headerName || '') === f.drawingRef.ko) { saveFx(pog.id, f.id, 'headerName', '', ug); f.headerName = ''; const inp = state.pageEls.get(f.id)?.querySelector('[data-f="headerName"]'); if (inp) inp.value = ''; }
      saveFx(pog.id, f.id, 'drawingRef', null, ug); f.drawingRef = null;
    }
    toast('도면 연결을 모두 풀었어요'); setTimeout(paint, 700);
  } }, '처음부터');
  // 이미 연결된 페이지에 도면 사이즈 한꺼번에 넣기 (사용자)
  const sizeBtn = h('button', { class: 'btn', onclick: async () => {
    const linked = [...state.edComposed.values()].filter(f => f.drawingRef);
    if (!linked.length) { toast('도면과 연결된 페이지가 없어요'); return; }
    sizeBtn.disabled = true; const mods = await dwMods(v); sizeBtn.disabled = false;
    if (!mods?.length) { alert('이 도면에서 매대 칸·사이즈를 못 읽었어요.\nVMD실에서 도면을 다시 올리면(재업로드) 같이 읽어요.'); return; }
    const rows = linked.map(f => { const r = f.drawingRef, g = r.vId === v.id ? (v.groups || []).find(x => x.id === r.gid) : (v.groups || []).find(x => x.ko === r.ko); return { f, ty: dwTypeOf(mods, g) }; }).filter(r => r.ty);
    if (!rows.length) { alert('연결된 매대 근처에서 매대 칸을 못 찾았어요.'); return; }
    const has = rows.filter(r => r.f.fixtureType && r.f.fixtureType !== r.ty).length;
    if (!confirm(`연결된 페이지 ${rows.length}장의 매대 타입을 도면대로 넣을까요?${has ? `\n(이미 다른 매대 타입이 적힌 ${has}장도 바뀌어요)` : ''}\nCtrl+Z로 되돌릴 수 있어요.`)) return;
    const ug = undoGroup(); rows.forEach(r => setFxType(pog, r.f, r.ty, ug, true));
    toast(`${rows.length}장에 매대 타입을 넣었어요`);
  } }, '📏 도면 매대 타입 넣기');
  modal(h('div', { class: 'pdl' }, h('h3', {}, 'POG랑 도면 연결하기'), info,
    h('p', { class: 'se-help' }, "각 페이지 옆 '도면 연결하기'를 누르면 도면이 떠요. 매대를 누르면 그 페이지 헤더(매대명)와 연결되고, 도면의 매대 칸을 읽어 '매대 타입'(벽매대 1000 · 슬림 연장 800 · 중앙 800)도 들어가요."),
    body, h('div', { class: 'modal-act' }, resetBtn, h('span', { class: 'grow' }), sizeBtn, guessBtn, sortBtn)), { wide: true });
  paint();
}

/* ---------- 2.3 온라인 POG ---------- */
$('#on-search').addEventListener('input', renderOnlineList);
function renderOnlineList() {
  const q = $('#on-search').value.trim().toLowerCase();
  const list = $('#on-list');
  const rows = state.pogs.filter(p => p.status === 'final' && pogMatch(p, q));
  groupedPogList(list, rows, state.viewer.pog?.id, openViewer, openStoreBook, q);
  if (!rows.length) list.append(h('div', { class: 'mut pad' }, '최종 POG가 없어요.'));
}
function closeViewer() {
  const v = state.viewer; v.unsubPog?.(); v.unsubFx?.();
  v.unsubPog = v.unsubFx = null; v.pog = null; v.fixtures = []; v.bookInfo = null;
  vwThumbs.clear();
  $('#viewer-body')?.classList.add('hidden'); $('#viewer-empty')?.classList.remove('hidden');
  $('#v-pog-online .split')?.classList.remove('list-off');
}
function openViewer(id) {
  closeViewer(); $('#vw-find').value = ''; $('#vw-ppt').classList.toggle('hidden', !canPpt()); // PPT 저장 = POG팀·관리자
  const v = state.viewer;
  v.pog = { id };
  $('#viewer-empty').classList.add('hidden'); $('#viewer-body').classList.remove('hidden');
  $('#v-pog-online .split').classList.add('list-off');
  $('#vw-pages').innerHTML = '<div class="mut pad">불러오는 중…</div>';
  renderOnlineList();
  v.unsubPog = onSnapshot(doc(db, 'pogs', id), d => { if (!d.exists()) { closeViewer(); return; } v.pog = { id: d.id, ...d.data() }; renderViewer(); });
  v.unsubFx = onSnapshot(query(collection(db, 'pogs', id, 'fixtures'), orderBy('order')), s => { v.fixtures = s.docs.map(d => autoType(dropOutside({ id: d.id, ...d.data() }))); renderViewer(); });
}
/* 매장 전체 취합본 (사용자): 그 매장 팀마다 가장 최근 최종 POG를 모두 읽어, 온라인 도면 번호(전체 번호) 순서로 한 권에. 보기 전용(저장하지 않음 — 열 때마다 최종본으로 새로 만듦)
   도면과 연결 안 된 페이지는 같은 POG의 바로 앞 페이지 뒤에, 그 앞도 없으면 맨 뒤(팀 순서). PPT·PDF·제품리스트·수량 엑셀도 이 순서로 */
async function openStoreBook(storeCode) {
  closeViewer(); $('#vw-find').value = ''; $('#vw-ppt').classList.toggle('hidden', !canPpt());
  const v = state.viewer, ms = t => t?.toMillis?.() || 0, latest = new Map();
  for (const p of state.pogs) { if (p.status !== 'final' || String(p.storeCode) !== String(storeCode)) continue; const o = latest.get(pogTeam(p)); if (!o || ms(p.finalizedAt) > ms(o.finalizedAt)) latest.set(pogTeam(p), p); }
  const ps = [...latest.values()].sort((a, b) => teamNo(a) - teamNo(b) || pogTeam(a).localeCompare(pogTeam(b), 'ko'));
  if (!ps.length) { toast('이 매장에 최종 POG가 없어요'); return; }
  const book = { ...ps[0], id: '__book_' + storeCode, team: 'POG 취합본', teams: [], teamName: '', manager: '', _merged: true, status: 'final', finalizedAt: ps.reduce((a, p) => ms(p.finalizedAt) > ms(a) ? p.finalizedAt : a, ps[0].finalizedAt) };
  v.pog = book;
  $('#viewer-empty').classList.add('hidden'); $('#viewer-body').classList.remove('hidden');
  $('#v-pog-online .split').classList.add('list-off');
  $('#vw-pages').innerHTML = '<div class="mut pad">팀별 최종 POG를 모으는 중…</div>';
  renderOnlineList();
  try {
    const lists = await Promise.all(ps.map(p => getDocs(query(collection(db, 'pogs', p.id, 'fixtures'), orderBy('order'))).then(sn => composeFx(sn.docs.map(d => autoType(dropOutside({ id: d.id, ...d.data() })))))));
    if (v.pog !== book) return; // 그 사이에 다른 POG를 열었음
    // 도면 매대 순서 = 온라인 도면 전체 번호 (없으면 팀 순서 그대로)
    const dwi = await pogDrawing(ps[0]), sq = dwi ? await readSeq(dwi.st0.id, dwi.v.id) : null;
    const ord = sq?.order || [], rank = new Map(ord.map((gid, i) => [gid, i]));
    const koOf = new Map((dwi?.v.groups || []).map(g => [g.id, norm(g.ko)])), koRank = new Map(); ord.forEach((gid, i) => { const k = koOf.get(gid); if (k && !koRank.has(k)) koRank.set(k, i); });
    // 매대명 → 도면 번호: 똑같은 이름 → 없으면 '/'·쉼표로 나눈 이름 중 도면에 똑같이 있는 것(가장 앞 번호) (사용자: '보석십자수/ART페인팅' 페이지 = 도면 '보석십자수' 151번)
    const koFind = name => { const t = String(name || '').trim(); if (!t) return null; const k = koRank.get(norm(t)); if (k != null) return k;
      const hits = t.split(/[\/,·]+/).map(x => koRank.get(norm(x))).filter(x => x != null); return hits.length ? Math.min(...hits) : null; };
    const rk = f => { const r = f.drawingRef;
      if (!r) return koFind(f.headerName) ?? koFind(f.mdName); // 도면 연결이 없는 페이지 = 매대명으로 도면 번호 (사용자: 전남대점 필통이 POG 순서대로 나옴)
      if (r.vId === dwi?.v.id && rank.has(r.gid)) return rank.get(r.gid); return koFind(r.ko) ?? koFind(f.headerName); };
    const all = [];
    lists.forEach((list, ti) => { let last = Infinity; list.forEach((f, pi) => { const r = rk(f); if (r != null) last = r; all.push({ ...f, _pog: ps[ti], _rank: r ?? last, _ti: ti, _pi: pi }); }); });
    all.sort((a, b) => a._rank - b._rank || a._ti - b._ti || a._pi - b._pi);
    all.forEach((f, i) => { f.order = i + 1; delete f.merged; delete f.mergedInto; });
    v.fixtures = all; v.bookInfo = { teams: ps.length, linked: all.filter(f => rk(f) != null).length, pages: all.length, hasSeq: !!ord.length, missing: all.filter(f => rk(f) == null).map(f => `${f.headerName || f.mdName || '(이름 없음)'} (${pogTeam(f._pog)})`) };
    renderViewer();
    bookLoaded(book); // 불러오기 끝나면 알림 (사용자)
  } catch (e) { if (v.pog === book) $('#vw-pages').innerHTML = `<div class="mut pad">취합본을 만들지 못했어요: ${e.code || e.message}</div>`; }
}
// 취합본 불러오기 완료 알림 (사용자: 'POG 불러오기 완료'): 페이지를 다 만든 뒤 제품 사진까지(불러오거나 못 불러온 것 모두) 끝나면 팝업 + 제목 옆 표시. 사진을 기다리는 동안은 제목 옆에 'n / m'
async function bookLoaded(book) {
  const v = state.viewer, same = () => v.pog === book, badge = h('span', { class: 'book-load' }), title = $('#vw-title');
  const show = t => { if (!same()) return; badge.textContent = t; if (!badge.isConnected) title.append(' ', badge); };
  const imgs = $$('#vw-pages img'), wait = imgs.filter(i => !(i.complete && i.naturalWidth) && !i.dataset.failed);
  if (wait.length) {
    let left = wait.length; show(`⏳ 사진 불러오는 중 ${imgs.length - left} / ${imgs.length}`);
    await Promise.race([Promise.all(wait.map(i => new Promise(r => { const fin = () => { left--; show(`⏳ 사진 불러오는 중 ${imgs.length - left} / ${imgs.length}`); r(); }; i.addEventListener('load', fin, { once: true }); i.addEventListener('gaveup', fin, { once: true }); }))), new Promise(r => setTimeout(r, 180000))]);
  }
  if (!same()) return;
  const bad = $$('#vw-pages .cv-noimg').length, pages = $$('#vw-pages .page').length - 1;
  badge.classList.add('ok'); show('✅ POG 불러오기 완료');
  modal(h('div', { class: 'book-done' }, h('h3', {}, '✅ POG 불러오기 완료'),
    h('p', {}, `${pogStore(book)} POG 취합본 · 페이지 ${pages}장`),
    bad ? h('p', { class: 'mut' }, `사진 ${bad}장은 불러오지 못해서 제품명·코드로 나와요.`) : null,
    h('p', { class: 'mut' }, '이제 PDF·PPT 저장을 눌러도 돼요.')));
}
function renderViewer() {
  const v = state.viewer; if (!v.pog?.status) return;
  const bk = v.pog._merged ? v.bookInfo : null;
  $('#vw-title').textContent = bk ? `${pogStore(v.pog)} · POG 취합본 (팀 ${bk.teams}개 최종본 · 보기 전용)${bk.hasSeq ? ` · 도면 번호 찾은 페이지 ${bk.linked} / ${bk.pages}` : ' · 온라인 도면 번호가 없어 팀 순서'}`
    : `${pogTitle(v.pog)} · 최종 ${fmtDate(v.pog.finalizedAt)}${v.pog.manager ? ' · ' + v.pog.manager : ''}`;
  $('#vw-title').title = bk?.missing?.length ? '도면 번호를 못 찾은 페이지 (같은 팀 POG의 바로 앞 페이지 뒤에 놓임):\n' + bk.missing.join('\n') : '';
  const wrap = $('#vw-pages'); wrap.innerHTML = '';
  const pogV = v.pog;
  const cover = buildCover(pogV, { editable: false }); syncCover(cover, pogV); wrap.append(cover);
  const blocks = new Map();
  const shownFx = composeFx(v.fixtures);
  shownFx.forEach(f => {
    const fx = f, pg = f._pog || pogV; const el = buildPage(fx, pg, { editable: false, onItem: showItem }); syncPage(el, fx, pg); wrap.append(el); blocks.set(fx.id, el); // 취합본: 페이지마다 원래 팀 POG
    // 헤더(매대명)를 누르면 도면에서 이 매대 위치 (사용자)
    const ph = el.querySelector('.ph'); if (ph && (f.kind !== 'free' || f.drawingRef)) { ph.classList.add('ph-dwlink'); ph.title = '누르면 도면에서 위치를 보여줘요'; ph.onclick = () => showFxDrawing(f, fx); }
  });
  vwThumbs.sync(slideEntries(cover, v.pog, shownFx, fx => blocks.get(fx.id)));
  v.blocks = blocks; vwFind();
}

/* ---------- 2.3 피드백 POG (MD) ----------
   POG를 보기 전용으로 띄우고, 페이지마다 메모(피드백)를 남김. 지금은 글 메모만 (그림 그리기는 나중에)
   저장: pogs/{pogId}/feedback/{id} = { fx(페이지 id, 표지 '__cover'), text, by, byName, at, done, doneBy, doneByName, doneAt }
   쓰기: MD·관리자 / '반영함' 표시: POG팀·관리자 / 지우기: 쓴 사람·관리자 */
const fb = { pog: null, fixtures: [], notes: [], active: '__cover', unsubs: [], blocks: new Map(), cover: null };
const fbThumbs = makeThumbs($('#fb-thumbs'), $('#fb-pages'), id => { fb.active = id; renderFbSide(); });
$('#fb-search').addEventListener('input', renderFbList);
function renderFbList() {
  const list = $('#fb-list'); if (!list) return;
  const q = $('#fb-search').value.trim().toLowerCase();
  const rows = state.pogs.filter(p => pogMatch(p, q));
  groupedPogList(list, rows, fb.pog?.id, openFb, null, q);
  if (!rows.length) list.append(h('div', { class: 'mut pad' }, 'POG가 없어요.'));
}
function closeFb() {
  fb.unsubs.forEach(u => u()); fb.unsubs = []; fb.pog = null; fb.fixtures = []; fb.notes = []; fb.active = '__cover'; fb.blocks = new Map(); fb.cover = null;
  fbThumbs.clear();
  $('#fb-body')?.classList.add('hidden'); $('#fb-empty')?.classList.remove('hidden');
  $('#v-pog-fb .split')?.classList.remove('list-off');
}
function openFb(id) {
  closeFb();
  fb.pog = { id }; $('#fb-ppt').classList.add('hidden'); $('#fb-pdf').classList.add('hidden');
  $('#fb-empty').classList.add('hidden'); $('#fb-body').classList.remove('hidden');
  $('#v-pog-fb .split').classList.add('list-off');
  $('#fb-pages').innerHTML = '<div class="mut pad">불러오는 중…</div>';
  renderFbList();
  fb.unsubs.push(onSnapshot(doc(db, 'pogs', id), d => { if (!d.exists()) { closeFb(); renderFbList(); return; } fb.pog = { id: d.id, ...d.data() }; $('#fb-pdf').classList.toggle('hidden', fb.pog.status !== 'final'); $('#fb-ppt').classList.toggle('hidden', !canPpt()); renderFbPages(); })); // PDF = 최종만, PPT = 작성 중만
  fb.unsubs.push(onSnapshot(query(collection(db, 'pogs', id, 'fixtures'), orderBy('order')), s => { fb.fixtures = s.docs.map(d => autoType(dropOutside({ id: d.id, ...d.data() }))); renderFbPages(); }));
  fb.unsubs.push(onSnapshot(collection(db, 'pogs', id, 'feedback'), s => {
    fb.notes = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.at?.toMillis?.() ?? Date.now()) - (b.at?.toMillis?.() ?? Date.now()));
    paintFbCounts(); renderFbSide();
  }, e => toast('피드백을 읽지 못했어요: ' + e.code)));
}
function renderFbPages() {
  const p = fb.pog; if (!p?.status) return;
  $('#fb-title').textContent = `${pogTitle(p)} · ${p.status === 'final' ? '최종' : '작성 중'}`;
  const wrap = $('#fb-pages'), y = wrap.scrollTop; wrap.innerHTML = '';
  const cover = buildCover(p, { editable: false }); syncCover(cover, p); wrap.append(cover);
  cover.addEventListener('click', () => setFbActive('__cover'));
  const blocks = new Map(), shown = composeFx(fb.fixtures);
  shown.forEach(f => {
    const el = buildPage(f, p, { editable: false, onItem: showItem }); syncPage(el, f, p); wrap.append(el); blocks.set(f.id, el);
    el.addEventListener('click', () => setFbActive(f.id));
  });
  fb.blocks = blocks; fb.cover = cover;
  if (fb.active !== '__cover' && !blocks.has(fb.active)) fb.active = '__cover';
  fbThumbs.sync(slideEntries(cover, p, shown, fx => blocks.get(fx.id)));
  wrap.scrollTop = y;
  paintFbCounts(); renderFbSide();
}
const fbBlock = id => id === '__cover' ? fb.cover : fb.blocks.get(id);
const fbPageName = id => { if (id === '__cover') return '표지'; const f = fb.fixtures.find(x => x.id === id); return f ? displayName(f) : '(지금은 없는 페이지)'; };
function setFbActive(id, scroll = false) {
  fb.active = id;
  $$('#fb-pages .page-block.fb-on').forEach(x => x.classList.remove('fb-on'));
  fbBlock(id)?.classList.add('fb-on');
  if (scroll) fbBlock(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  renderFbSide();
}
// 페이지·썸네일 오른쪽 위에 '💬 n' (반영 안 된 것 / 전체)
function paintFbCounts() {
  const cnt = new Map(), open = new Map();
  for (const n of fb.notes) { const k = n.fx || '__cover'; cnt.set(k, (cnt.get(k) || 0) + 1); if (!n.done) open.set(k, (open.get(k) || 0) + 1); }
  const put = (el, k) => {
    if (!el) return;
    el.querySelector(':scope > .fb-badge')?.remove();
    const c = cnt.get(k); if (!c) return;
    const o = open.get(k) || 0;
    el.append(h('span', { class: 'fb-badge' + (o ? '' : ' done'), title: o ? `반영 안 된 피드백 ${o}개 (전체 ${c}개)` : `피드백 ${c}개 모두 반영함` }, `💬 ${o || '✓'}`));
  };
  put(fb.cover, '__cover'); fb.blocks.forEach((el, k) => put(el, k));
  $$('#fb-thumbs .thumb').forEach(t => put(t, t._fxId || '__cover'));
  const all = fb.notes.length, op = fb.notes.filter(n => !n.done).length;
  $('#fb-count').textContent = all ? `피드백 ${all}개 · 반영 안 됨 ${op}개` : '피드백 없음';
}
const fbTime = ts => { const d = ts?.toDate?.(); return d ? `${fmtDate(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '방금'; };
function fbNoteCard(n, { showPage = false } = {}) {
  const mine = n.by === me(), canDone = canEdit('pog-make'), canDel = mine || state.level === 'admin';
  return h('div', { class: 'fb-note' + (n.done ? ' done' : '') },
    showPage ? h('button', { class: 'link fb-page', type: 'button', onclick: () => setFbActive(n.fx || '__cover', true) }, '📄 ' + fbPageName(n.fx || '__cover')) : null,
    h('div', { class: 'fb-text' }, n.text || ''),
    h('div', { class: 'fb-meta' }, `${nameOf(n.by, n.byName)} · ${fbTime(n.at)}`,
      n.done ? h('span', { class: 'fb-done' }, ` · ✓ 반영함 (${nameOf(n.doneBy, n.doneByName)})`) : null),
    canDone || canDel ? h('div', { class: 'fb-acts' },
      canDone ? h('button', { class: 'btn small ghost', type: 'button', onclick: () => fbDone(n, !n.done) }, n.done ? '반영 취소' : '✓ 반영함') : null,
      canDel ? h('button', { class: 'btn small ghost danger', type: 'button', onclick: () => fbDelete(n) }, '삭제') : null) : null);
}
function renderFbSide() {
  const box = $('#fb-side'); if (!box || !fb.pog) return;
  const a = document.activeElement;
  if (box.contains(a) && a.tagName === 'TEXTAREA' && a.value) return; // 쓰는 중이면 그대로
  const id = fb.active || '__cover', here = fb.notes.filter(n => (n.fx || '__cover') === id), rest = fb.notes.filter(n => (n.fx || '__cover') !== id && !n.done);
  const nodes = [h('div', { class: 'se-head' }, h('b', {}, '📄 ' + fbPageName(id)), h('span', { class: 'mut' }, here.length ? `피드백 ${here.length}개` : '피드백 없음'))];
  if (canEdit('pog-fb')) {
    const ta = h('textarea', { class: 'se-memo fb-ta', rows: 4, placeholder: '이 페이지에 남길 피드백 (Ctrl+Enter로 남기기)' });
    const send = h('button', { class: 'btn primary', type: 'button' }, '메모 남기기');
    const go = async () => {
      const text = ta.value.trim(); if (!text) { ta.focus(); return; }
      send.disabled = true;
      try { await addDoc(collection(db, 'pogs', fb.pog.id, 'feedback'), { fx: id, page: fbPageName(id), text, by: me(), byName: myName(), at: serverTimestamp(), done: false }); ta.value = ''; toast('피드백을 남겼어요'); renderFbSide(); }
      catch (e) { alert('남기지 못했어요: ' + (e.code || e.message)); }
      finally { send.disabled = false; }
    };
    send.onclick = go;
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); } });
    nodes.push(h('section', { class: 'se-sec' }, h('h4', {}, '피드백 남기기'), ta, h('div', { class: 'se-btns' }, send),
      h('p', { class: 'se-help' }, '왼쪽 썸네일이나 페이지를 누르면 그 페이지에 남겨요.')));
  }
  nodes.push(h('section', { class: 'se-sec' }, h('h4', {}, '이 페이지 피드백'),
    ...(here.length ? here.map(n => fbNoteCard(n)) : [h('p', { class: 'se-help' }, '아직 없어요.')])));
  if (rest.length) nodes.push(h('section', { class: 'se-sec' }, h('h4', {}, `다른 페이지 · 반영 안 된 피드백 ${rest.length}개`), ...rest.map(n => fbNoteCard(n, { showPage: true }))));
  box.replaceChildren(...nodes);
}
async function fbDone(n, done) {
  try { await updateDoc(doc(db, 'pogs', fb.pog.id, 'feedback', n.id), done ? { done: true, doneBy: me(), doneByName: myName(), doneAt: serverTimestamp() } : { done: false, doneBy: deleteField(), doneByName: deleteField(), doneAt: deleteField() }); }
  catch (e) { alert('바꾸지 못했어요: ' + (e.code || e.message)); }
}
async function fbDelete(n) {
  if (!confirm('이 피드백을 지울까요?')) return;
  try { await deleteDoc(doc(db, 'pogs', fb.pog.id, 'feedback', n.id)); toast('지웠어요'); } catch (e) { alert('지우지 못했어요: ' + (e.code || e.message)); }
}
$('#fb-pdf').onclick = () => printPages($('#fb-pages'), fb.pog);
// POG 만들기에서 이 POG의 피드백 보기
/* 다른 POG에서 메모 가져오기 (사용자: 신규 매장 POG에 예전 매장 POG의 메모·첨부 사진을 매대명으로 짝지어 복사).
   짝 = 같은 제품코드가 겹치는 정도(70%) + 매대명 비슷한 정도(30%). 메모는 같은 자리에, 지금 메모에 더해서. 사진 파일은 두 POG가 같이 씀(shared). Ctrl+Z로 되돌림 */
$('#ed-copynotes').onclick = () => { if (state.currentPog) openCopyNotes(state.currentPog); };
// 메모 가져오기에서 같이 가져올 고리타입·이외집기 이름 (갯수 빼고)
const cpHooks = f => hookRows(f).map(x => (x.name || '').trim()).filter(Boolean);
const cpExtras = f => (f.extras || []).filter(x => (x.name || '').trim()).map(({ qty, id, ...x }) => ({ ...x, name: x.name.trim() }));
const cpSum = f => [(f.notes || []).length ? `메모 ${f.notes.length}개` : '', cpHooks(f).length ? `고리 ${cpHooks(f).length}` : '', cpExtras(f).length ? `집기 ${cpExtras(f).length}` : ''].filter(Boolean).join(' · ');
function openCopyNotes(pog) {
  if (!state.edEditable) { toast(pog.status === 'final' ? '최종 POG예요. 잠금 해제한 뒤 가져올 수 있어요' : '편집 권한이 없어요'); return; }
  const others = state.pogs.filter(p => p.id !== pog.id).sort((a, b) => (pogTeam(b) === pogTeam(pog)) - (pogTeam(a) === pogTeam(pog)) || pogTitle(a).localeCompare(pogTitle(b), 'ko'));
  if (!others.length) { alert('가져올 다른 POG가 없어요.'); return; }
  const sel = h('select', { class: 'se-input' }, h('option', { value: '' }, '원본 POG 고르기'), ...others.map(p => h('option', { value: p.id }, `${pogTitle(p)}${p.status === 'final' ? ' (최종)' : ''}`)));
  const body = h('div', { class: 'pdl-list' }), info = h('p', { class: 'mut' }), go = h('button', { class: 'btn primary', disabled: true }, '가져오기');
  let rows = [], src = [], pick = new Map();
  const codes = f => new Set((f.items || []).map(it => code8(String(it.code || '').trim())).filter(Boolean));
  const names = f => nameWords([f.headerName, f.mdName].filter(Boolean).join(' '));
  sel.onchange = async () => {
    body.replaceChildren(); go.disabled = true; if (!sel.value) return;
    info.textContent = '원본 POG 읽는 중…';
    try { src = (await getDocs(collection(db, 'pogs', sel.value, 'fixtures'))).docs.map(d => ({ id: d.id, ...d.data() })).filter(f => (f.notes || []).length || cpHooks(f).length || cpExtras(f).length); } // 메모·고리타입·이외집기 중 하나라도 있는 페이지 (사용자)
    catch (e) { info.textContent = '읽지 못했어요: ' + (e.code || e.message); return; }
    if (!src.length) { info.textContent = '이 POG에는 메모·고리타입·이외집기가 있는 페이지가 없어요.'; return; }
    const tgt = [...state.edComposed.values()].filter(f => f.kind !== 'free');
    // 점수: 제품코드 겹침 + 매대명
    const score = (a, b) => { const A = codes(a), B = codes(b); let n = 0; A.forEach(c => { if (B.has(c)) n++; }); const ov = A.size && B.size ? n / Math.min(A.size, B.size) : 0; return ov * 0.7 + wordSim(names(a), names(b)) * 0.3; };
    const all = tgt.flatMap(t => src.map(sf => ({ t, sf, s: score(t, sf) }))).sort((a, b) => b.s - a.s), usedT = new Set(), usedS = new Set(); pick = new Map();
    for (const c of all) { if (c.s < 0.3 || usedT.has(c.t.id) || usedS.has(c.sf.id)) continue; usedT.add(c.t.id); usedS.add(c.sf.id); pick.set(c.t.id, c); }
    // 짝 없는 페이지 (사용자: 01.슬라임 (1/2)만 비었음): ① 이미 다른 페이지와 짝인 원본이라도 30% 넘으면 ② 같은 매대가 나뉜 페이지(1/2·2/2, 같은 mdidx)의 짝을 같이. 이렇게 같이 쓰는 원본은 고리·집기만 (메모는 처음 페이지에만)
    for (const c of all) { if (c.s < 0.3 || usedT.has(c.t.id)) continue; usedT.add(c.t.id); pick.set(c.t.id, { ...c, again: true }); }
    for (const t of tgt) { if (pick.has(t.id) || !t.mdidx) continue; const sib = tgt.find(o => o.id !== t.id && o.mdidx === t.mdidx && pick.has(o.id)); if (sib) pick.set(t.id, { t, sf: pick.get(sib.id).sf, s: 0, again: true, sib: true }); }
    rows = tgt.map(t => {
      const best = pick.get(t.id), cb = h('input', { type: 'checkbox', checked: !!best });
      const ss = h('select', { class: 'nb-sel' }, h('option', { value: '' }, '— 가져오지 않음 —'), ...src.map(sf => h('option', { value: sf.id }, `${displayName(sf)} · ${cpSum(sf)}`)));
      ss.value = best ? best.sf.id : ''; ss.onchange = () => { cb.checked = !!ss.value; };
      return { t, cb, ss, el: h('label', { class: 'pdl-row pdl-guess' + (best ? '' : ' none') }, cb, h('span', { class: 'pdl-name' }, displayName(t)), h('span', { class: 'pdl-ref' }, '← '), ss, h('span', { class: 'pdl-score', title: best?.again ? '다른 페이지와 같은 원본이라 메모는 안 가져오고 고리·집기만' : '' }, best ? (best.sib ? '같은 매대' : `${Math.round(Math.min(1, best.s) * 100)}%`) : '')) };
    });
    // 전체 선택 (사용자): 원본 페이지가 골라진 줄을 모두 체크 / 모두 빼기
    const allCb = h('input', { type: 'checkbox' }), allN = h('span', { class: 'mut' });
    const paintAll = () => { const ok = rows.filter(r => r.ss.value), on = ok.filter(r => r.cb.checked); allCb.checked = !!ok.length && on.length === ok.length; allCb.indeterminate = !!on.length && on.length < ok.length; allN.textContent = ` (체크 ${on.length} / 짝 있는 페이지 ${ok.length})`; };
    allCb.onchange = () => { rows.forEach(r => { r.cb.checked = allCb.checked && !!r.ss.value; }); paintAll(); };
    rows.forEach(r => { r.cb.addEventListener('change', paintAll); r.ss.addEventListener('change', paintAll); });
    body.replaceChildren(h('label', { class: 'pdl-row pdl-all' }, allCb, h('b', {}, '전체 선택'), allN), ...rows.map(r => r.el));
    paintAll();
    info.textContent = `이 POG 페이지 ${tgt.length}장 중 ${pick.size}장에 원본 페이지를 짝지었어요 (같은 제품이 겹치는 정도 + 매대명, 짝 없는 나뉜 매대(1/2·2/2)는 옆 페이지 짝을 같이 · '같은 매대' 페이지는 메모 없이 고리·집기만). 틀린 짝은 오른쪽에서 바꾸거나 체크를 빼세요.`;
    go.disabled = false;
  };
  go.onclick = async () => {
    const todo = rows.filter(r => r.cb.checked && r.ss.value).map(r => ({ t: r.t, sf: src.find(x => x.id === r.ss.value) })).filter(x => x.sf);
    if (!todo.length) { toast('가져올 페이지를 골라 주세요'); return; }
    go.disabled = true;
    try {
      const ug = undoGroup(), shareSrc = new Map(); let n = 0, nh = 0, ne = 0;
      // 원본 한 장을 여러 페이지에 고르면 메모는 점수가 가장 높은 페이지에만, 나머지는 고리·집기만 (사용자: 같은 메모가 두 번 생기지 않게)
      const sibOnly = x => { const pk = pick.get(x.t.id); return !!(pk && pk.sib && pk.sf?.id === x.sf.id); };
      for (const { t, sf } of todo) {
        const fx = state.fixtures.get(t.id); if (!fx) continue;
        const sn = !sibOnly({ t, sf }) ? (sf.notes || []) : [], add = sn.map(nn => ({ ...structuredClone(nn), id: uid(), ...(nn.t === 'img' ? { shared: true } : {}) }));
        const blk = state.pageEls.get(fx.id);
        if (add.length) {
          const notes = [...(fx.notes || []), ...add];
          saveFx(pog.id, fx.id, 'notes', notes, ug); fx.notes = notes; n += add.length;
          if (sn.some(nn => nn.t === 'img' && !nn.shared)) shareSrc.set(sf.id, sn.map(nn => nn.t === 'img' ? { ...nn, shared: true } : nn));
          if (blk) { blk._notes = structuredClone(notes); renderNotes(blk); }
        }
        // 고리타입·이외집기 이름도 (사용자). 갯수는 비워 둠, 이 페이지에 이미 있는 이름은 건너뜀. 매대 타입·선반/파이프는 안 가져옴
        const hk = hookRows(fx).filter(x => (x.name || '').trim() || x.qty), hHave = new Set(hk.map(x => norm(x.name)));
        const hAdd = cpHooks(sf).filter(nm => !hHave.has(norm(nm)) && hHave.add(norm(nm))).map(nm => ({ id: uid(), name: nm, qty: '' }));
        if (hAdd.length) {
          const list = [...hk, ...hAdd], f0 = list[0];
          saveFx(pog.id, fx.id, 'hooks', list, ug); saveFx(pog.id, fx.id, 'hookType', f0.name || '', ug); saveFx(pog.id, fx.id, 'hookCount', f0.qty ?? '', ug);
          fx.hooks = list; fx.hookType = f0.name || ''; fx.hookCount = f0.qty ?? ''; nh += hAdd.length;
          if (blk) { blk._hooks = hookRows(fx); renderHooks(blk); }
        }
        const ex = (fx.extras || []).filter(x => (x.name || '').trim() || x.qty), eHave = new Set(ex.map(x => norm(x.name)));
        const eAdd = cpExtras(sf).filter(x => !eHave.has(norm(x.name)) && eHave.add(norm(x.name))).map(x => ({ ...x, id: uid(), qty: '' }));
        if (eAdd.length) {
          const list = [...ex, ...eAdd];
          saveFx(pog.id, fx.id, 'extras', list, ug); fx.extras = list; ne += eAdd.length;
          if (blk) { blk._extras = structuredClone(list); renderExtras(blk); }
        }
      }
      // 원본 POG의 사진 메모도 '같이 씀' 표시 (원본에서 지워도 이쪽 사진 파일이 남게)
      for (const [id, notes] of shareSrc) updateDoc(doc(db, 'pogs', sel.value, 'fixtures', id), { notes }).catch(() => { });
      close(); toast(`${todo.length}장에 메모 ${n}개 · 고리타입 ${nh}개 · 이외집기 ${ne}개를 가져왔어요 (갯수는 비워 둠) · Ctrl+Z로 되돌릴 수 있어요`);
    } catch (e) { alert('가져오지 못했어요: ' + (e.code || e.message)); go.disabled = false; }
  };
  const close = modal(h('div', { class: 'pdl' }, h('h3', {}, '📋 다른 POG에서 메모 가져오기'),
    h('p', { class: 'se-help' }, '다른 매장 POG의 메모 상자·글상자·화살표·첨부 사진을, 같은 매대로 보이는 이 POG 페이지의 같은 자리에 복사해요. 고리타입·이외집기 이름도 같이 가져와요(갯수는 비워 둠, 매대 타입·선반/파이프는 안 가져옴). 지금 있는 것은 그대로 두고 더해요.'),
    sel, info, body, h('div', { class: 'modal-act' }, h('span', { class: 'grow' }), go)), { wide: true });
}
$('#ed-dwlink').onclick = () => { if (state.currentPog) openPogDwLink(state.currentPog); }; // 툴바 '📐 도면 일괄 연결' (사용자) = 표지의 'POG랑 도면 연결하기'

/* ---------- 찾기 (온라인 POG·온라인 도면) ----------
   제품명·제품코드, 매대명·카테고리(팀명)·매대 타입. 띄어쓰기·대소문자 무시 */
const findNorm = s => String(s ?? '').toLowerCase().replace(/\s+/g, '');
const vf = { hits: [], i: -1 };
function vwFind(jump = 0) {
  const v = state.viewer, q = findNorm($('#vw-find').value), pages = $('#vw-pages');
  $$('.fd-dim', pages).forEach(x => x.classList.remove('fd-dim'));
  $$('.fd-hit', pages).forEach(x => x.classList.remove('fd-hit'));
  $$('.find-page', pages).forEach(x => x.classList.remove('find-page'));
  $$('#vw-thumbs .thumb.find-hit').forEach(x => x.classList.remove('find-hit'));
  const n = $('#vw-find-n'), prev = vf.hits[vf.i];
  vf.hits = []; vf.i = -1;
  $('#vw-find-prev').classList.toggle('hidden', !q); $('#vw-find-next').classList.toggle('hidden', !q);
  if (!q) { n.textContent = ''; return; }
  let items = 0;
  for (const f of composeFx(v.fixtures || [])) {
    const blk = v.blocks?.get(f.id); if (!blk) continue;
    const fxHit = findNorm([f.headerName ? f.headerName : [displayName(f), f.mdName].join('|'), f.teamName, f.fixtureType].join('|')).includes(q); // 바꾼 매대명으로 (사용자)
    const its = (f.items || []).filter(it => findNorm(it.name).includes(q) || findNorm(it.code).includes(q));
    if (!fxHit && !its.length) continue;
    vf.hits.push(f.id); items += its.length;
    if (fxHit) blk.classList.add('find-page');
    const cv = $('.pcanvas .cv', blk);
    if (its.length && cv) { cv.classList.add('fd-dim'); its.forEach(it => cv.querySelector(`.cv-item[data-id="${CSS.escape(String(it.id))}"]`)?.classList.add('fd-hit')); }
  }
  $$('#vw-thumbs .thumb').forEach(t => { if (vf.hits.includes(t._fxId)) t.classList.add('find-hit'); });
  n.textContent = vf.hits.length ? `${vf.hits.length}쪽${items ? ` · 제품 ${items}개` : ''}` : '없어요';
  n.classList.toggle('none', !vf.hits.length);
  vf.i = Math.max(0, vf.hits.indexOf(prev));
  if (jump && vf.hits.length) {
    vf.i = prev && vf.hits.includes(prev) ? (vf.hits.indexOf(prev) + jump + vf.hits.length) % vf.hits.length : 0;
    v.blocks.get(vf.hits[vf.i])?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
let vwFindT = 0;
$('#vw-find').addEventListener('input', () => { clearTimeout(vwFindT); vwFindT = setTimeout(() => { vf.hits = []; vwFind(1); }, 250); });
$('#vw-find').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); vwFind(e.shiftKey ? -1 : 1); } });
$('#vw-find-next').onclick = () => vwFind(1);
$('#vw-find-prev').onclick = () => vwFind(-1);
$('#vw-pdf').onclick = () => printPages($('#vw-pages'), state.viewer.pog);
// 온라인 POG: 헤더 누르면 도면 위치 창 (제품 찾기와 같은 빨간 칸·화살표)
function showFxDrawing(f, fx) {
  const box = h('div', { class: 'fd-dw vw-dwpop' }, h('div', { class: 'mut' }, '도면 불러오는 중…'));
  modal(h('div', {}, h('h3', {}, '도면 위치 · ' + displayName(fx)), box), { wide: true });
  fdDrawing(box, f.drawingRef);
}
function showItem(it, fx) {
  modal(h('div', { class: 'item-pop' },
    h('div', { class: 'ip-img' }, it.img ? prodImg(it.img, '', { fallback: false }) : null),
    h('div', { class: 'ip-info' },
      h('h3', {}, it.name),
      h('table', {},
        h('tr', {}, h('th', {}, '제품코드'), h('td', {}, it.code)),
        h('tr', {}, h('th', {}, '가격'), h('td', {}, it.price ? '₩' + Number(it.price).toLocaleString() : '-')),
        h('tr', {}, h('th', {}, '바코드'), bcCell(it.code)),
        h('tr', {}, h('th', {}, '매대'), h('td', {}, displayName(fx)))))));
}

/* ---------- 바코드 등록 ----------
   barcodes/{바코드} = { code: 제품코드, name?: 제품명 }. 바코드 하나에 제품 하나, 제품 하나에 바코드 여럿도 됨.
   제품명은 이 화면에서만 보여줌 (제품 찾기에서는 POG의 제품명을 씀). 엑셀 머리글: 제품코드 · 바코드 · (제품명) */
const bcClean = v => String(v ?? '').replace(/\s+/g, '').replace(/^'/, '');
// 엑셀 칸 값 → 글자. 숫자 칸이면 지수 표기 없이. 제품코드는 POG 사이트처럼 8자리 (숫자 칸이라 앞의 0이 빠졌으면 채움)
// 제품코드는 늘 8자리: 숫자로만 된 코드가 짧으면(엑셀에서 앞의 0이 빠진 경우) 앞에 0을 채움 (사용자)
const code8 = c => /^\d{1,7}$/.test(c) ? c.padStart(8, '0') : c;
const cellText = (v, pad = 0) => typeof v === 'number' ? (Number.isInteger(v) ? BigInt(Math.round(v)).toString() : String(v)).padStart(pad, '0') : bcClean(v);
function bcCell(code) {
  const td = h('td', { class: 'mut' }, '…');
  if (!code) { td.textContent = '-'; return td; }
  getDocs(query(collection(db, 'barcodes'), where('code', '==', String(code)), limit(5)))
    .then(s => { td.textContent = s.docs.map(d => d.id).join(', ') || '등록 안 됨'; td.classList.toggle('mut', !s.size); })
    .catch(() => { td.textContent = '-'; });
  return td;
}
async function bcCount() {
  const el = $('#bc-count'); if (!el) return;
  try { const c = await getCountFromServer(collection(db, 'barcodes')); el.textContent = `등록된 바코드 ${c.data().count.toLocaleString()}개`; }
  catch { el.textContent = ''; }
}
// 찾는 글자가 없으면 등록된 바코드 목록 (제품코드 순, 100개씩 '더 보기')
const bcl = { rows: [], last: null, done: false, busy: false };
async function bcList(reset) {
  if (bcl.busy) return;
  if (reset) { bcl.rows = []; bcl.last = null; bcl.done = false; }
  if (bcl.done) return;
  bcl.busy = true;
  try {
    const qs = [collection(db, 'barcodes'), orderBy('code'), ...(bcl.last ? [startAfter(bcl.last)] : []), limit(100)];
    const s = await getDocs(query(...qs));
    bcl.rows.push(...s.docs.map(d => ({ id: d.id, ...d.data() })));
    bcl.last = s.docs.at(-1) || bcl.last; bcl.done = s.docs.length < 100;
  } catch (e) { toast('바코드 목록을 읽지 못했어요: ' + (e.code || e.message)); }
  bcl.busy = false;
  if (!bcClean($('#bc-search').value)) bcRows(bcl.rows, true);
}
function bcRows(rows, listing = false) {
  const body = $('#bc-body'), ed = canEdit('barcodes');
  body.replaceChildren(...(rows.length ? rows.map(r => h('tr', {},
    h('td', {}, r.id), h('td', {}, r.code || ''), h('td', {}, r.name || ''),
    h('td', { class: 'tc' }, ed ? h('button', { class: 'btn ghost danger small', onclick: async () => {
      if (!confirm(`바코드 ${r.id}를 지울까요?`)) return;
      try { await deleteDoc(doc(db, 'barcodes', r.id)); toast('지웠어요'); bcl.rows = bcl.rows.filter(x => x.id !== r.id); bcSearch(); bcCount(); } catch (e) { toast('지우지 못했어요: ' + e.code); }
    } }, '삭제') : null))) : [h('tr', {}, h('td', { colspan: 4, class: 'mut pad' }, $('#bc-search').value.trim() ? '찾는 바코드·제품코드가 없어요.' : bcl.busy ? '불러오는 중…' : '등록된 바코드가 없어요.'))]),
    ...(listing && !bcl.done && rows.length ? [h('tr', {}, h('td', { colspan: 4, class: 'tc' }, h('button', { class: 'btn small ghost', onclick: () => bcList() }, `더 보기 (지금 ${rows.length.toLocaleString()}개)`)))] : []));
}
async function bcSearch() {
  const q = bcClean($('#bc-search').value);
  if (!q) { bcRows(bcl.rows, true); return; }
  try {
    const [one, byCode] = await Promise.all([getDoc(doc(db, 'barcodes', q)), getDocs(query(collection(db, 'barcodes'), where('code', '==', code8(q)), limit(50)))]);
    const m = new Map();
    if (one.exists()) m.set(one.id, { id: one.id, ...one.data() });
    byCode.docs.forEach(d => m.set(d.id, { id: d.id, ...d.data() }));
    bcRows([...m.values()]);
  } catch (e) { toast('찾지 못했어요: ' + (e.code || e.message)); }
}
$('#bc-search').addEventListener('keydown', e => { if (e.key === 'Enter') bcSearch(); });
$('#bc-search').addEventListener('input', e => { if (!e.target.value.trim()) bcRows(bcl.rows, true); });
$('#bc-add').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, bc = bcClean(f.barcode.value), code = code8(bcClean(f.code.value)), name = f.name.value.trim();
  if (!bc || !code) return;
  if (bc.includes('/')) { toast('바코드에 / 는 쓸 수 없어요'); return; }
  try {
    const [one, same] = await Promise.all([getDoc(doc(db, 'barcodes', bc)), getDocs(query(collection(db, 'barcodes'), where('code', '==', code), limit(1)))]);
    if (one.exists()) { alert(`이미 있는 바코드예요 (등록된 제품코드 ${one.data().code}).\n바꾸려면 찾기에서 지우고 다시 추가해주세요.`); return; }
    if (same.docs.length) { alert(`이미 있는 제품코드예요 (등록된 바코드 ${same.docs[0].id}).\n바꾸려면 찾기에서 지우고 다시 추가해주세요.`); return; }
    await setDoc(doc(db, 'barcodes', bc), { code, ...(name ? { name } : {}), updatedAt: serverTimestamp(), updatedBy: me() });
    toast('저장했어요'); f.reset(); $('#bc-search').value = bc; bcSearch(); bcCount(); bcList(true);
  } catch (err) { toast('저장하지 못했어요: ' + (err.code || err.message)); }
});
$('#bc-form').onclick = async () => {
  try {
    const X = await loadXLSX(), wb = X.utils.book_new();
    const ws = X.utils.aoa_to_sheet([['제품코드', '바코드', '제품명'], ['07005574', '8809000000000', '(선택) 제품명']]);
    ws['!cols'] = [{ wch: 12 }, { wch: 16 }, { wch: 30 }];
    X.utils.book_append_sheet(wb, ws, '바코드'); X.writeFile(wb, '바코드_양식.xlsx');
  } catch (e) { alert(e.message); }
};
$('#bc-export').onclick = async () => {
  const b = $('#bc-export'); b.disabled = true; b.textContent = '모으는 중…';
  try {
    const [X, s] = await Promise.all([loadXLSX(), getDocs(collection(db, 'barcodes'))]);
    const rows = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.code).localeCompare(String(b.code)) || a.id.localeCompare(b.id));
    const ws = X.utils.aoa_to_sheet([['제품코드', '바코드', '제품명'], ...rows.map(r => [r.code || '', r.id, r.name || ''])]);
    rows.forEach((_, i) => { for (const c of ['A', 'B']) { const k = c + (i + 2); if (ws[k]) ws[k].t = 's'; } }); // 앞의 0이 안 빠지게 글자로
    ws['!cols'] = [{ wch: 12 }, { wch: 16 }, { wch: 30 }];
    const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, '바코드');
    X.writeFile(wb, `바코드_${fmtDate(new Date()).replace(/\./g, '')}.xlsx`);
  } catch (e) { alert('엑셀로 저장하지 못했어요: ' + (e.code || e.message)); }
  b.disabled = false; b.textContent = '엑셀로 저장';
};
$('#bc-import').onclick = () => $('#bc-file').click();
$('#bc-file').addEventListener('change', async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  let rows;
  try {
    const X = await loadXLSX(), wb = X.read(await file.arrayBuffer());
    rows = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
  } catch (err) { alert('엑셀을 읽지 못했어요: ' + err.message); return; }
  const head = (rows[0] || []).map(x => String(x).replace(/\s+/g, '').toLowerCase());
  const col = names => head.findIndex(x => names.includes(x));
  const iCode = col(['제품코드', '상품코드', 'code', 'productcode', 'itemcode']), iBc = col(['바코드', 'barcode']), iName = col(['제품명', '상품명', 'name', 'productname']) >= 0 ? col(['제품명', '상품명', 'name', 'productname']) : head.findIndex((x, i) => i !== iCode && i !== iBc && /제품명|상품명|품명|이름|name/.test(x)); // '제품명(한글)'처럼 써도 찾음
  if (iCode < 0 || iBc < 0) { alert("첫 줄(머리글)에 '제품코드'와 '바코드'가 있어야 해요.\n'빈 양식 받기'로 받은 파일에 붙여넣어 올려주세요."); return; }
  // 이미 있는 바코드·제품코드는 바꾸지 않고 건너뜀 (사용자). 건너뛴 줄은 이 화면에만 한 번 보여줌
  toast('지금 등록된 바코드를 확인하는 중…');
  let exBc, exCode, exName;
  try {
    const all = await getDocs(collection(db, 'barcodes'));
    exBc = new Map(all.docs.map(d => [d.id, d.data().code])); exName = new Map(all.docs.map(d => [d.id, d.data().name || ''])); exCode = new Map(all.docs.map(d => [String(d.data().code), d.id]));
  } catch (err) { alert('등록된 바코드를 읽지 못했어요: ' + (err.code || err.message)); return; }
  const map = new Map(), skip = [], seenBc = new Map(), seenCode = new Map(), nameUpd = new Map(); let sameN = 0;
  rows.slice(1).forEach((r, i) => {
    const line = i + 2, bc = cellText(r[iBc]), code = code8(cellText(r[iCode])), name = iName >= 0 ? String(r[iName] ?? '').trim() : '';
    if (!bc && !code) return;
    if (bc && code && exBc.get(bc) === code) { // 이미 똑같이 등록된 줄: 제품명만 새로 있으면 제품명만 채움 (바코드·제품코드는 그대로)
      if (name && name !== exName.get(bc) && !nameUpd.has(bc)) nameUpd.set(bc, name); else sameN++;
      return;
    }
    const why = !bc ? '바코드 없음' : !code ? '제품코드 없음' : bc.includes('/') ? '바코드에 / 있음'
      : exBc.has(bc) ? `이미 있는 바코드 (등록된 제품코드 ${exBc.get(bc)})`
      : exCode.has(code) ? `이미 있는 제품코드 (등록된 바코드 ${exCode.get(code)})`
      : seenBc.has(bc) ? `파일 안에 같은 바코드가 또 있음 (${seenBc.get(bc)}번째 줄)`
      : seenCode.has(code) ? `파일 안에 같은 제품코드가 또 있음 (${seenCode.get(code)}번째 줄)` : '';
    if (why) { skip.push({ line, bc, code, name, why }); return; }
    seenBc.set(bc, line); seenCode.set(code, line);
    map.set(bc, { code, name });
  });
  const kinds = {};
  skip.forEach(x => { const k = x.why.replace(/ \(.*\)$/, ''); kinds[k] = (kinds[k] || 0) + 1; });
  if (!map.size && !nameUpd.size) {
    bcReport(skip, file.name, 0, sameN);
    alert(skip.length ? `새로 올릴 줄이 없어요.${sameN ? `\n(${sameN.toLocaleString()}줄은 이미 똑같이 등록돼 있어요)` : ''}\n건너뛴 줄은 화면 아래 목록에서 볼 수 있어요.` : `파일의 ${sameN.toLocaleString()}줄이 모두 이미 똑같이 등록돼 있어요. 새로 올릴 것이 없어요.`);
    return;
  }
  const go = h('button', { class: 'btn primary' }, map.size ? `${map.size.toLocaleString()}개 올리기${nameUpd.size ? ` · 제품명 ${nameUpd.size.toLocaleString()}개 채우기` : ''}` : `제품명 ${nameUpd.size.toLocaleString()}개 채우기`);
  const close = modal(h('div', {}, h('h3', {}, '바코드 엑셀 올리기'),
    h('ul', { class: 'steps' },
      h('li', {}, `새로 올릴 바코드 ${map.size.toLocaleString()}개`),
      nameUpd.size ? h('li', {}, `이미 등록된 바코드에 제품명만 채우기 ${nameUpd.size.toLocaleString()}개 (바코드·제품코드는 그대로)`) : null,
      sameN ? h('li', { class: 'mut' }, `이미 똑같이 등록된 줄 ${sameN.toLocaleString()}개 (그대로 둬요)`) : null,
      skip.length ? h('li', { class: 'warn' }, `건너뛰는 줄 ${skip.length.toLocaleString()}개 (이미 있는 것은 바꾸지 않아요)`,
        h('div', { class: 'mut' }, Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(' · '))) : null,
      iName < 0 ? h('li', { class: 'mut' }, '제품명 열이 없어요 (괜찮아요)') : null),
    h('p', { class: 'mut' }, '건너뛴 줄은 올린 뒤 이 화면 아래에 목록으로 보여드려요 (다른 화면으로 가면 사라져요).'),
    h('div', { class: 'modal-act' }, go)));
  go.onclick = async () => {
    go.disabled = true;
    const list = [...[...map].map(([bc, r]) => ['set', bc, r]), ...[...nameUpd].map(([bc, n]) => ['name', bc, n])]; let done = 0;
    try {
      for (let i = 0; i < list.length; i += 400) {
        const b = writeBatch(db);
        for (const [op, bc, r] of list.slice(i, i + 400)) {
          if (op === 'set') b.set(doc(db, 'barcodes', bc), { code: r.code, ...(r.name ? { name: r.name } : {}), updatedAt: serverTimestamp(), updatedBy: me() });
          else b.update(doc(db, 'barcodes', bc), { name: r, updatedAt: serverTimestamp(), updatedBy: me() });
        }
        await b.commit(); done = Math.min(list.length, i + 400); go.textContent = `올리는 중… ${done.toLocaleString()} / ${list.length.toLocaleString()}`;
      }
      close(); toast([map.size ? `바코드 ${map.size.toLocaleString()}개를 올렸어요` : '', nameUpd.size ? `제품명 ${nameUpd.size.toLocaleString()}개를 채웠어요` : '', skip.length ? `${skip.length}개는 건너뜀` : ''].filter(Boolean).join(' · ')); bcCount(); bcList(true);
      bcReport(skip, file.name, map.size, sameN);
    } catch (err) { alert(`올리다가 멈췄어요 (${done.toLocaleString()}개까지 저장됨): ${err.code || err.message}`); go.disabled = false; go.textContent = '다시 올리기'; }
  };
});
// 건너뛴 줄 알림: 이 화면에만, 한 번만 (다른 화면으로 가거나 닫으면 사라지고 저장하지 않음)
function bcReport(skip, fileName, okN, sameN = 0) {
  const box = $('#bc-report'); if (!box) return;
  if (!skip.length) { box.replaceChildren(); box.classList.add('hidden'); return; }
  const dl = h('button', { class: 'btn small ghost', onclick: async () => {
    try {
      const X = await loadXLSX(), ws = X.utils.aoa_to_sheet([['줄', '바코드', '제품코드', '제품명', '건너뛴 이유'], ...skip.map(x => [x.line, x.bc, x.code, x.name, x.why])]);
      skip.forEach((_, i) => { for (const c of ['B', 'C']) { const k = c + (i + 2); if (ws[k]) ws[k].t = 's'; } });
      ws['!cols'] = [{ wch: 6 }, { wch: 16 }, { wch: 12 }, { wch: 24 }, { wch: 44 }];
      const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, '건너뛴 줄'); X.writeFile(wb, `바코드_건너뛴줄_${fmtDate(new Date()).replace(/\./g, '')}.xlsx`);
    } catch (e) { alert(e.message); }
  } }, '엑셀로 받기');
  box.replaceChildren(
    h('div', { class: 'bc-rep-head' }, h('b', {}, `'${fileName}' 에서 건너뛴 줄 ${skip.length.toLocaleString()}개`), h('span', { class: 'mut' }, ` · 올린 줄 ${okN.toLocaleString()}개${sameN ? ` · 이미 똑같이 등록된 줄 ${sameN.toLocaleString()}개` : ''}`),
      h('span', { class: 'sp' }), dl, h('button', { class: 'modal-x bc-rep-x', title: '닫기', onclick: () => bcReport([], '', 0) }, '×')),
    h('p', { class: 'mut' }, '이미 있는 바코드·제품코드는 바꾸지 않았어요. 바꾸려면 아래 찾기에서 지우고 다시 올려주세요. 이 목록은 다른 화면으로 가면 사라져요.'),
    h('div', { class: 'bc-rep-wrap' }, h('table', { class: 'gl-table' },
      h('thead', {}, h('tr', {}, h('th', { style: 'width:56px' }, '줄'), h('th', { style: 'width:150px' }, '바코드'), h('th', { style: 'width:100px' }, '제품코드'), h('th', {}, '이유'))),
      h('tbody', {}, ...skip.slice(0, 500).map(x => h('tr', {}, h('td', {}, x.line), h('td', {}, x.bc), h('td', {}, x.code), h('td', {}, x.why)))))),
    ...(skip.length > 500 ? [h('p', { class: 'mut' }, `앞의 500개만 보여요. 전부는 '엑셀로 받기'로 보세요.`)] : []));
  box.classList.remove('hidden');
}

/* ---------- 3. 제품 찾기 (휴대폰용) ----------
   매장 고르기 → 바코드 사진 찍기(또는 입력) → barcodes/{바코드}로 제품코드 → 그 매장 최종 POG(팀마다 하나씩, 모두)의 items[].code에서 찾기
   → POG 위치(위에서 몇 번째 선반·파이프, 왼쪽에서 몇 번째) + 그림에 강조 + 도면에서 그 매대(drawingRef) 강조.
   바코드 읽기: 휴대폰 기본 기능(BarcodeDetector, 안드로이드 크롬) → 없으면 ZXing(아이폰 등, 누를 때만 불러옴) */
const fd = { key: null, pogs: [], fixtures: null, shown: [], last: null, dwCache: new Map() };
// 최종 POG가 있는 매장 (매장코드마다 묶음. 국내는 팀마다 POG가 따로 있으므로 팀마다 가장 최근 최종본)
function fdStores() {
  const m = new Map();
  for (const p of state.pogs) {
    if (p.status !== 'final') continue;
    const k = String(p.storeCode || p.id);
    const g = m.get(k) || { code: p.storeCode, teams: new Map() };
    const t = pogTeam(p) || '(팀 없음)', o = g.teams.get(t);
    if (!o || (p.finalizedAt?.toMillis?.() || 0) > (o.finalizedAt?.toMillis?.() || 0)) g.teams.set(t, p);
    m.set(k, g);
  }
  return [...m.entries()].map(([key, g]) => {
    const pogs = [...g.teams.values()].sort((a, b) => pogTeam(a).localeCompare(pogTeam(b), 'ko')), p = pogs[0];
    const st = state.stores.find(x => String(x.code) === String(g.code));
    const dwd = [...state.dwMap.values()].find(d => String(d.storeCode) === String(g.code) && d.status === 'final');
    return { key, pogs, name: (st && partnerBranch(st.partner, st.branch)) || (dwd && partnerBranch(dwd.partner, dwd.branch)) || dwd?.storeName || p.branchName || p.storeName || g.code, code: g.code, dw: dwd };
  }).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko'));
}
// 1단계: 매장 카드 목록 (마지막으로 고른 매장은 '최근'). 2단계: 그 매장에서 바코드 찍기
function renderFdStores() {
  const box = $('#fd-stores'); if (!box) return;
  const list = fdStores(); let last = null;
  try { last = localStorage.getItem('fd-store'); } catch { }
  box.replaceChildren(...(list.length ? list.map(x => h('button', { type: 'button', class: 'fd-store-card' + (x.key === last ? ' recent' : ''), onclick: () => fdChoose(x.key) },
    h('div', { class: 'fd-sc-name' }, x.name),
    h('div', { class: 'fd-sc-sub' }, [x.code, `팀 ${x.pogs.length}개`, x.dw ? '도면 있음' : '도면 없음'].filter(Boolean).join(' · ')),
    x.key === last ? h('span', { class: 'fd-sc-recent' }, '최근') : null,
    h('span', { class: 'fd-sc-go' }, '›'))) : [h('div', { class: 'fd-card mut' }, '볼 수 있는 매장이 없어요. 최종 POG가 있는 매장만 나와요.')]));
  if (fd.key && !list.some(x => x.key === fd.key)) fdStep(1);
  fdTitle();
}
function fdChoose(key) {
  try { localStorage.setItem('fd-store', key); } catch { }
  if (key !== fd.key || !fd.fixtures) fdOpen(key);
  fdStep(2);
}
function fdStep(n) {
  fd.step = n;
  $('#fd-step1').classList.toggle('hidden', n !== 1); $('#fd-step2').classList.toggle('hidden', n !== 2);
  $('#fd-back').classList.toggle('hidden', n !== 2);
  if (n === 1) { fd.key = null; fd.fixtures = null; fd.last = null; $('#fd-result').replaceChildren(); $('#fd-q').value = ''; $('#fd-step2').classList.remove('has-result'); renderFdStores(); }
  else fdTitle();
  window.scrollTo(0, 0);
}
$('#fd-back').onclick = () => fdStep(1);
// 그 매장의 팀별 최종 POG 페이지를 모두 읽음 (페이지마다 _pog = 어느 팀 POG인지)
async function fdOpen(key) {
  fd.key = key || null; fd.fixtures = null; fd.last = null; fd.pogs = [];
  $('#fd-result').replaceChildren();
  const cur = fdStores().find(x => x.key === key); if (!cur) return;
  fd.pogs = cur.pogs;
  try {
    const all = await Promise.all(cur.pogs.map(p => getDocs(query(collection(db, 'pogs', p.id, 'fixtures'), orderBy('order')))
      .then(s => s.docs.map(d => ({ id: d.id, ...d.data(), _pog: p })))));
    if (fd.key !== key) return;
    fd.fixtures = all.flat();
    fd.shown = all.flatMap(list => composeFx(list).map(f => ({ ...f, _pog: list[0]?._pog })));
  } catch (e) { toast('POG를 읽지 못했어요: ' + (e.code || e.message)); }
  fdTitle();
}
function fdTitle() {
  const cur = fd.key && fdStores().find(x => x.key === fd.key);
  $('#fd-title').textContent = fd.step === 2 && cur ? cur.name : '매장 선택';
}
// 사진에서 바코드 읽기
const ZXING_URL = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';
let zxP = null;
const loadZXing = () => zxP ||= new Promise((ok, no) => {
  if (window.ZXing) return ok(window.ZXing);
  const sc = h('script', { src: ZXING_URL }); sc.onload = () => ok(window.ZXing);
  sc.onerror = () => { zxP = null; no(new Error('바코드 읽기 도구를 불러오지 못했어요. 인터넷 연결을 확인해주세요.')); };
  document.head.append(sc);
});
async function readBarcode(file) {
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error('사진을 열지 못했어요');
  if ('BarcodeDetector' in window) {
    try { const r = await new window.BarcodeDetector().detect(bmp); if (r[0]?.rawValue) return r[0].rawValue; } catch { }
  }
  const Z = await loadZXing();
  // 크기를 몇 가지로 바꿔 가며 시도 (흰 여백을 붙여야 잘 읽힘)
  for (const max of [1200, 1800, 800, 2600]) {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * k), hh = Math.round(bmp.height * k), pad = 40;
    const c = h('canvas'); c.width = w + pad * 2; c.height = hh + pad * 2;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, pad, pad, w, hh);
    try {
      const rd = new Z.MultiFormatReader(); rd.setHints(new Map([[Z.DecodeHintType.TRY_HARDER, true]]));
      return rd.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(c)))).getText();
    } catch { }
  }
  throw new Error('바코드를 읽지 못했어요. 더 가까이, 밝은 곳에서 다시 찍거나 숫자를 직접 넣어주세요.');
}
$('#fd-photo').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (!fd.key) { alert('먼저 매장을 골라주세요'); return; }
  $('#fd-result').replaceChildren(h('div', { class: 'fd-card mut' }, '바코드를 읽는 중…'));
  try { const code = await readBarcode(f); $('#fd-q').value = code; await fdFind(code); }
  catch (err) { $('#fd-result').replaceChildren(h('div', { class: 'fd-card fd-err' }, err.message)); }
});
$('#fd-form').addEventListener('submit', e => { e.preventDefault(); $('#fd-q').blur(); fdFind($('#fd-q').value); });
async function fdFind(q) {
  q = bcClean(q);
  if (!q) return;
  if (!fd.key) { alert('먼저 매장을 골라주세요'); return; }
  if (!fd.fixtures) { toast('POG를 불러오는 중이에요'); return; }
  let code = code8(q), barcode = null;
  try { const d = await getDoc(doc(db, 'barcodes', q)); if (d.exists()) { code = String(d.data().code); barcode = q; } } catch { }
  const hits = [];
  for (const fx of fd.shown) for (const it of fx.items || []) if (String(it.code) === code) hits.push({ fx, it });
  fd.last = { q, code, barcode, hits };
  fdShow(fd.last);
}
// POG 그림에서 몇 번째 단, 왼쪽에서 몇 번째인지
function fdPos(fx, it) {
  const g = it._g || 0, props = (fx.props || []).filter(p => (p._g || 0) === g && p.w >= 20);
  const cx = it.x + it.w / 2, bottom = it.y + it.h;
  const rows = [];
  for (const p of [...props].sort((a, b) => a.y - b.y)) { const last = rows.at(-1); if (last && Math.abs(last.y - p.y) <= 6) last.ps.push(p); else rows.push({ y: p.y, ps: [p] }); }
  const under = (r) => r.ps.some(p => cx >= p.x - 4 && cx <= p.x + p.w + 4);
  let best = null;
  rows.forEach((r, i) => {
    if (!under(r)) return;
    const pipe = r.ps.some(p => /파이프/.test(p.kind || '')), d = pipe ? it.y - r.y : r.y - bottom; // 선반: 제품 아래 / 파이프: 제품 위
    if (d >= -12 && (!best || d < best.d)) best = { i, d, pipe };
  });
  if (!best) return null;
  const row = rows[best.i];
  // 같은 단에 놓인 제품들의 가로 위치 → 왼쪽에서 몇 번째 (위아래로 쌓인 것은 한 칸)
  const onRow = (fx.items || []).filter(o => {
    if ((o._g || 0) !== g) return false;
    const ocx = o.x + o.w / 2, d = best.pipe ? o.y - row.y : row.y - (o.y + o.h);
    return d >= -12 && d < 60 && row.ps.some(p => ocx >= p.x - 4 && ocx <= p.x + p.w + 4);
  });
  const cols = [...new Set(onRow.map(o => Math.round((o.x + o.w / 2) / 8)))].sort((a, b) => a - b);
  const col = cols.indexOf(Math.round(cx / 8)) + 1;
  return { row: best.i + 1, rows: rows.length, pipe: best.pipe, col: col || null, cols: cols.length };
}
function fdShow({ q, code, barcode, hits }) {
  const box = $('#fd-result');
  $('#fd-step2').classList.add('has-result'); // 휴대폰: 찾은 뒤에는 위쪽 찍기 칸을 한 줄로 줄여서 결과가 한 화면에 (사용자)
  if (!hits.length) {
    box.replaceChildren(h('div', { class: 'fd-card fd-err' }, h('b', {}, q), h('div', {}, barcode
      ? `제품코드 ${code} · 이 매장 POG에 없는 제품이에요.`
      : '등록된 바코드가 아니고, 이 매장 POG의 제품코드도 아니에요.')));
    return;
  }
  const it0 = hits[0].it;
  const bcTd = h('span', {}, barcode || '…');
  if (!barcode) getDocs(query(collection(db, 'barcodes'), where('code', '==', code), limit(3))).then(s => { bcTd.textContent = s.docs.map(d => d.id).join(', ') || '-'; }).catch(() => { bcTd.textContent = '-'; });
  const nodes = [h('div', { class: 'fd-card fd-prod' },
    it0.img ? prodImg(it0.img, '', { fallback: false }) : h('div', { class: 'fd-noimg' }),
    h('div', { class: 'fd-pi' }, h('b', {}, it0.name || code),
      h('div', {}, '제품코드 ' + code), h('div', {}, '바코드 ', bcTd),
      it0.price ? h('div', {}, '₩' + Number(it0.price).toLocaleString()) : null,
      hits.length > 1 ? h('div', { class: 'fd-many' }, `이 매장에 ${hits.length}곳 있어요`) : null))];
  // 여러 곳이면 휴대폰에서는 탭으로 한 곳씩 (PC는 모두 펼침)
  if (hits.length > 1) {
    const tabs = h('div', { class: 'fd-tabs' }, ...hits.map((x, n) => h('button', { type: 'button', class: 'fd-tab' + (n ? '' : ' on'),
      onclick: () => { $$('#fd-result .fd-tab').forEach((t, i) => t.classList.toggle('on', i === n)); $$('#fd-result .fd-loc').forEach((c, i) => c.classList.toggle('on', i === n)); } },
      `📍${n + 1} `, displayName((x.fx._parts || [x.fx])[x.it._g || 0] || x.fx))));
    nodes.push(tabs);
  }
  hits.forEach(({ fx, it }, n) => {
    const part = (fx._parts || [fx])[it._g || 0] || fx;
    const name = displayName(part), pos = fdPos(fx, it), team = pogTeam(fx._pog);
    const posTxt = !pos ? '위치를 계산하지 못했어요 (집기 정보 없음)'
      : `위에서 ${pos.row}번째 ${pos.pipe ? '파이프' : '선반'}${pos.col ? ` · 왼쪽에서 ${pos.col}번째` : ''}`;
    const W = window.innerWidth >= 900 ? Math.min(520, Math.floor((Math.min(window.innerWidth, 1160) - 32 - 28 - 18) / 2)) : Math.min(window.innerWidth - 56, 520), cv = buildCanvas(fx, W, fdCanvasH(fx, W));
    cv.classList.add('fd-dim');
    cv.querySelector(`.cv-item[data-id="${CSS.escape(String(it.id))}"]`)?.classList.add('fd-hit');
    const dwBox = h('div', { class: 'fd-dw' }, h('div', { class: 'mut' }, '도면 불러오는 중…'));
    nodes.push(h('div', { class: 'fd-card fd-loc' + (n ? '' : ' on') },
      h('div', { class: 'fd-h' }, h('span', { class: 'fd-no' }, hits.length > 1 ? n + 1 : '📍'), h('div', {}, h('b', {}, name), h('div', { class: 'fd-pos' }, (team ? team + ' · ' : '') + posTxt))),
      h('div', { class: 'fd-two' }, // 휴대폰: 도면 먼저, 그다음 POG · PC: 양옆 나란히 (사용자)
        h('div', { class: 'fd-col' }, h('div', { class: 'fd-sub' }, '도면'), dwBox),
        h('div', { class: 'fd-col' }, h('div', { class: 'fd-sub' }, 'POG'), h('div', { class: 'fd-cv' }, cv)))));
    fdDrawing(dwBox, part.drawingRef);
  });
  box.replaceChildren(...nodes);
  if (window.innerWidth <= 700) window.scrollTo({ top: 0, behavior: 'smooth' }); // 휴대폰: 한 화면에 다 보이게 맨 위부터
  else box.querySelector('.fd-loc')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
// 제품 찾기 POG 그림 높이: 매대 모양(가로:세로)에 맞춰서 아래 빈 곳이 크게 남지 않게
function fdCanvasH(fx, W) {
  const all = [...(fx.items || []), ...(fx.props || []), ...(fx.panels || [])].filter(o => o.w > 0);
  if (!all.length) return Math.round(W * 0.6);
  let x0 = Math.min(...all.map(o => o.x)), x1 = Math.max(...all.map(o => o.x + o.w));
  let y0 = Math.min(...all.map(o => o.y)), y1 = Math.max(...all.map(o => o.y + Math.max(o.h || 0, 4)));
  if (okCut(fx.cut)) ({ x0, y0, x1, y1 } = fx.cut); // 자른 매대는 자른 크기로
  const r = (y1 - y0) / Math.max(1, x1 - x0);
  const maxH = window.innerWidth <= 700 ? Math.max(170, window.innerHeight * 0.3) : W * 1.6; // 휴대폰: 화면 높이의 30%까지만
  return Math.round(Math.max(Math.min(W * 0.35, maxH), Math.min(maxH, W * r + 24)));
}
async function fdDrawing(box, ref) {
  if (!ref?.storeId || !ref.vId) { box.replaceChildren(h('div', { class: 'mut' }, '이 매대는 도면과 연결되지 않았어요.')); return; }
  try {
    const key = `${ref.storeId}|${ref.vId}`;
    let c = fd.dwCache.get(key);
    if (!c) {
      const v = await getDoc(doc(db, 'drawings', ref.storeId, 'versions', ref.vId));
      if (!v.exists()) throw new Error('no version');
      c = { v: { id: v.id, ...v.data() } }; fd.dwCache.set(key, c);
    }
    box.replaceChildren(drawingView(c.v, { only: ref.gid, plain: true }));
    setTimeout(() => box.querySelector('.fd-on')?.scrollIntoView({ block: 'nearest', inline: 'center' }), 50);
  } catch { box.replaceChildren(h('div', { class: 'mut' }, '도면을 불러오지 못했어요.')); }
}

/* ---------- 3. 용어 사전 ---------- */
const norm = t => (t || '').toLowerCase().replace(/\s+/g, ''); // 띄어쓰기·대소문자 무시
const MAKE_CATS = ['선반/파이프', '집기']; // '제작필요' 체크칸이 있는 분류 (선반·고리·집기 수량 엑셀 시트 나누기, 사용자)
const CODE_CATS = ['고리타입', '집기']; // 선반/파이프는 제품코드 필요 없음 (사용자) // 제품코드를 넣는 분류 (고리·집기 수량 엑셀에 쓰임)
const catOrder = c => { const i = CATS.indexOf(c); return i < 0 ? CATS.length : i; };
const oldCats = () => [...new Set(state.glossary.map(g => g.cat).filter(c => c && !CATS.includes(c)))];
const catLabel = c => CATS.includes(c) ? c : `${c} (예전)`;
function glSearch(q) {
  const n = norm(q);
  return state.glossary.filter(g => [g.ko, g.code].some(t => norm(t).includes(n)))
    .sort((a, b) => catOrder(a.cat) - catOrder(b.cat) || (a.ko || '').localeCompare(b.ko || '', 'ko'));
}
// 편집 기록: glossaryLog에 누가 언제 무엇을 바꿨는지 남김 (화면에는 '변경 기록'·ⓘ로만 작게)
const me = () => state.user.email.toLowerCase();
const logEntry = (g, action, changes = []) => ({ gid: g.id, cat: g.cat || '', ko: g.ko || '', action, changes, by: me(), byName: myName(), at: serverTimestamp() });
const glLog = (g, action, changes) => addDoc(collection(db, 'glossaryLog'), logEntry(g, action, changes)).catch(() => { });
const fieldLabel = f => ({ ko: '이름', cat: '분류', code: '제품코드', make: '제작필요' }[f] || f);

let glDirty = false;
function refreshGlossaryLists() {
  if (typingEl()?.closest?.('#ed-pages, #ed-side')) { glLater = true; return; } // 입력 중이면 끝난 뒤에
  const dl = $('#dl-fixtureType'); dl.innerHTML = '';
  glossaryOf('매대타입').forEach(g => dl.append(h('option', { value: g.ko })));
  { const ks = new Set(FT_KINDS), zs = new Set(['450', '600', '700', '800', '900', '1000', '1200', '1500']);
    glossaryOf('매대타입').forEach(g => { const { k, z } = ftParse(g.ko); if (k) ks.add(k); if (z) zs.add(z); });
    $('#dl-ftKind').replaceChildren(...[...ks].map(v => h('option', { value: v })));
    $('#dl-ftSize').replaceChildren(...[...zs].sort((a, b) => a - b).map(v => h('option', { value: v }))); }
  const dx = $('#dl-extras'); dx.innerHTML = '';
  glossaryOf('집기').forEach(g => dx.append(h('option', { value: g.ko })));
  $$('select.hook-sel').forEach(sel => fillHookSelect(sel, sel.value));
  state.pageEls?.forEach(b => { if (b._hooks && !b.querySelector('.hook-list')?.contains(document.activeElement)) renderHooks(b); });
  state.pageEls?.forEach(b => { if (b._sp && !b.querySelector('.sp-list')?.contains(document.activeElement)) renderSp(b); });
}
function setGlCat(c) {
  state.glCat = c;
  if (CATS.includes(c)) $('#gl-add-cat').value = c;
  syncAddCode();
}
// 추가 칸: 고리타입·집기는 제품코드, 선반/파이프·집기는 '제작필요' 체크 (등록할 때부터 · 사용자)
const syncAddCode = () => { const c = $('#gl-add-cat').value; $('#gl-add').code.classList.toggle('hidden', !CODE_CATS.includes(c)); $('#gl-add .gl-make-in').classList.toggle('hidden', !MAKE_CATS.includes(c)); };

function renderGlossary() {
  const body = $('#gl-body');
  if (body.contains(document.activeElement)) { glDirty = true; return; }
  glDirty = false;
  const q = $('#gl-q').value.trim();
  $('#gl-q-clear').classList.toggle('hidden', !q);

  const tabs = $('#gl-tabs'); tabs.innerHTML = '';
  tabs.classList.toggle('dim', !!q);
  if (!CATS.includes(state.glCat) && !oldCats().includes(state.glCat)) state.glCat = CATS[0];
  [...CATS, ...oldCats()].forEach(c => tabs.append(h('button', { class: !q && c === state.glCat ? 'on' : '', onclick: () => { $('#gl-q').value = ''; setGlCat(c); renderGlossary(); } },
    `${catLabel(c)} `, h('span', { class: 'cnt' }, glossaryOf(c).length))));

  const rows = q ? glSearch(q) : glossaryOf(state.glCat);
  $('#gl-info').textContent = q ? `'${q}' 검색 결과 ${rows.length}개 · 전체 분류에서 찾았어요`
    : !CATS.includes(state.glCat) ? `예전 분류예요. 필요한 이름은 검색해서 분류를 바꾸고, 나머지는 지워주세요.` : '';
  const showCode = q ? rows.some(g => CODE_CATS.includes(g.cat)) : CODE_CATS.includes(state.glCat);
  const showMake = q ? rows.some(g => MAKE_CATS.includes(g.cat)) : MAKE_CATS.includes(state.glCat);
  const ed = canEdit('glossary'); // 관리자만 편집, 나머지는 보기
  // 골라서 지우기 (사용자: 고리·집기 선택 삭제) — 지금 보이는 줄 중 체크한 것만
  const sel = state.glSel || (state.glSel = new Set()), vis = new Set(rows.map(g => g.id));
  [...sel].forEach(id => { if (!vis.has(id)) sel.delete(id); });
  const selBtn = h('button', { class: 'btn danger small gl-delsel', type: 'button', onclick: () => glDeleteSel() });
  const allCb = h('input', { type: 'checkbox', title: '보이는 이름 모두 고르기' });
  const paintSel = () => { selBtn.textContent = `🗑 고른 ${sel.size}개 삭제`; selBtn.classList.toggle('hidden', !sel.size);
    allCb.checked = !!rows.length && sel.size === rows.length; allCb.indeterminate = !!sel.size && sel.size < rows.length; };
  allCb.addEventListener('change', () => { rows.forEach(g => allCb.checked ? sel.add(g.id) : sel.delete(g.id)); body.querySelectorAll('.gl-sel').forEach(c => { c.checked = allCb.checked; }); paintSel(); });
  $('#gl-head').innerHTML = '';
  $('#gl-head').append(h('tr', {}, ed ? h('th', { class: 'gl-sel-col' }, allCb) : null, showCode ? h('th', { class: 'gl-code-col' }, '제품코드') : null, q ? h('th', { class: 'gl-cat-col' }, '분류') : null, h('th', {}, '이름'), showMake ? h('th', { class: 'gl-make-col', title: '체크하면 선반·고리·집기 수량 엑셀의 1번 시트(선반·파이프·제작비품)에 들어가요' }, '제작필요') : null, h('th', {})));

  body.innerHTML = '';
  if (!rows.length) body.append(h('tr', {}, h('td', { colspan: 2 + (ed ? 1 : 0) + (q ? 1 : 0) + (showCode ? 1 : 0) + (showMake ? 1 : 0), class: 'mut pad' },
    q ? '저장된 이름이 없어요. 위 칸에서 바로 추가할 수 있어요.' : '등록된 이름이 없어요.')));
  // 관리자: 지금 분류의 이름을 한꺼번에 지우기 (사용자: 집기 28개 다 삭제)
  if (ed && rows.length) { $('#gl-info').append(selBtn); paintSel(); }
  if (ed && !q && rows.length) $('#gl-info').append(h('button', { class: 'btn ghost danger small gl-delall', type: 'button', onclick: () => glDeleteAll(state.glCat) }, `🗑 '${catLabel(state.glCat)}' 모두 삭제 (${rows.length}개)`));
  rows.forEach(g => {
    const inp = (f) => {
      const el = h('input', { value: g[f] || '', disabled: !ed });
      el.addEventListener('change', async () => {
        const v = el.value.trim();
        await updateDoc(doc(db, 'glossary', g.id), { [f]: v, updatedAt: serverTimestamp(), updatedBy: me() });
        glLog(g, 'edit', [{ f, from: g[f] || '', to: v }]);
        toast('수정했어요');
      });
      return el;
    };
    let catCell = null;
    if (q) {
      const sel = h('select', { class: 'gl-cat-sel', disabled: !ed }, ...[...CATS, ...(CATS.includes(g.cat) ? [] : [g.cat])].map(c => h('option', { value: c }, catLabel(c))));
      sel.value = g.cat;
      sel.addEventListener('change', async () => {
        await updateDoc(doc(db, 'glossary', g.id), { cat: sel.value, updatedAt: serverTimestamp(), updatedBy: me() });
        glLog(g, 'edit', [{ f: 'cat', from: g.cat, to: sel.value }]);
        toast(`'${sel.value}'(으)로 옮겼어요`);
      });
      catCell = h('td', {}, sel);
    }
    const codeCell = showCode ? h('td', {}, CODE_CATS.includes(g.cat) ? inp('code') : null) : null;
    let makeCell = null;
    if (showMake) {
      const cb = MAKE_CATS.includes(g.cat) ? h('input', { type: 'checkbox', checked: !!g.make, disabled: !canEdit('glossary-make'), title: '제작필요' }) : null;
      cb?.addEventListener('change', async () => {
        await updateDoc(doc(db, 'glossary', g.id), { make: cb.checked, updatedAt: serverTimestamp(), updatedBy: me() });
        glLog(g, 'edit', [{ f: 'make', from: g.make ? '○' : '', to: cb.checked ? '○' : '' }]);
        toast(cb.checked ? '제작필요로 표시했어요' : '제작필요 표시를 뺐어요');
      });
      makeCell = h('td', { class: 'tc' }, cb);
    }
    let selCell = null;
    if (ed) { const cb = h('input', { type: 'checkbox', class: 'gl-sel', checked: sel.has(g.id), title: '골라서 지우기' });
      cb.addEventListener('change', () => { cb.checked ? sel.add(g.id) : sel.delete(g.id); paintSel(); }); selCell = h('td', { class: 'tc gl-sel-col' }, cb); }
    body.append(h('tr', {}, selCell, codeCell, catCell, h('td', {}, inp('ko')), makeCell,
      h('td', { class: 'tc' }, h('span', {}, // ⓘ 이 단어 기록은 직원 모두, 삭제는 관리자만
        h('button', { class: 'gl-i', type: 'button', title: g.updatedBy ? `마지막 수정: ${nameOf(g.updatedBy)} · ${fmtDate(g.updatedAt)}` : '이 이름 변경 기록 보기', onclick: () => showGlLog(g) }, 'ⓘ'),
        ed ? h('button', { class: 'btn ghost danger small', onclick: async () => {
          if (!confirm(`'${g.ko}'를 삭제할까요?`)) return;
          await deleteDoc(doc(db, 'glossary', g.id));
          glLog(g, 'delete', [{ f: 'ko', from: g.ko || '', to: '' }]);
        } }, '삭제') : null))));
  });
  renderGlHint();
}
// 체크한 이름만 지우기 (사용자)
async function glDeleteSel() {
  const ids = state.glSel || new Set(), list = [...glossaryOf(state.glCat), ...($('#gl-q').value.trim() ? glSearch($('#gl-q').value.trim()) : [])].filter((g, i, a) => ids.has(g.id) && a.findIndex(x => x.id === g.id) === i);
  if (!list.length) return;
  const names = list.slice(0, 8).map(g => '· ' + (g.ko || '')).join('\n') + (list.length > 8 ? `\n… 외 ${list.length - 8}개` : '');
  if (!confirm(`고른 이름 ${list.length}개를 삭제할까요?\n${names}\n\n이미 만든 POG 페이지에 적어 둔 이름은 그대로 남아요.`)) return;
  try {
    for (let i = 0; i < list.length; i += 400) {
      const b = writeBatch(db);
      list.slice(i, i + 400).forEach(g => b.delete(doc(db, 'glossary', g.id)));
      await b.commit();
    }
    list.forEach(g => { glLog(g, 'delete', [{ f: 'ko', from: g.ko || '', to: '' }]); ids.delete(g.id); });
    toast(`${list.length}개를 삭제했어요`);
  } catch (e) { alert('삭제하다가 멈췄어요: ' + (e.code || e.message) + '\n다시 누르면 남은 것을 지워요.'); }
}
async function glDeleteAll(cat) {
  const list = glossaryOf(cat), name = catLabel(cat);
  if (!list.length) return;
  if (!confirm(`'${name}'에 등록된 이름 ${list.length}개를 모두 삭제할까요?\n이미 만든 POG 페이지에 적어 둔 이름은 그대로 남아요.`)) return;
  if (!confirm(`정말 지울까요? 지운 이름은 되돌릴 수 없어요.\n(필요하면 먼저 '엑셀로 내보내기'로 저장해 두세요)`)) return;
  try {
    for (let i = 0; i < list.length; i += 400) {
      const b = writeBatch(db);
      list.slice(i, i + 400).forEach(g => b.delete(doc(db, 'glossary', g.id)));
      await b.commit();
    }
    list.forEach(g => glLog(g, 'delete', [{ f: 'ko', from: g.ko || '', to: '' }]));
    toast(`'${name}' ${list.length}개를 삭제했어요`);
  } catch (e) { alert('삭제하다가 멈췄어요: ' + (e.code || e.message) + '\n다시 누르면 남은 것을 지워요.'); }
}
// 추가하려는 한국어가 이미 있으면 알려주기
function renderGlHint() {
  const ko = $('#gl-add').ko.value.trim(), box = $('#gl-hint');
  box.innerHTML = '';
  if (!ko) return;
  const same = state.glossary.filter(g => norm(g.ko) === norm(ko));
  if (!same.length) return;
  box.append('이미 저장돼 있어요: ',
    ...same.map(g => h('span', { class: 'gl-hit' }, `[${g.cat}] ${g.ko}`)),
    h('button', { class: 'link', type: 'button', onclick: () => { $('#gl-q').value = ko; renderGlossary(); } }, '찾아서 수정하기'));
}
$('#gl-add-cat').append(...CATS.map(c => h('option', { value: c }, c)));
$('#gl-add-cat').addEventListener('change', e => { syncAddCode(); if (!$('#gl-q').value.trim()) { state.glCat = e.target.value; renderGlossary(); } });
$('#gl-add').ko.addEventListener('input', renderGlHint);
$('#gl-q').addEventListener('input', renderGlossary);
$('#gl-q-clear').onclick = () => { $('#gl-q').value = ''; renderGlossary(); $('#gl-q').focus(); };
$('#gl-body').addEventListener('focusout', () => setTimeout(() => { if (glDirty) renderGlossary(); }, 50));
$('#gl-add').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, cat = f.cat.value, ko = f.ko.value.trim(), code = CODE_CATS.includes(cat) ? f.code.value.trim() : '', make = MAKE_CATS.includes(cat) && f.make.checked;
  if (!ko) return;
  const same = state.glossary.filter(g => norm(g.ko) === norm(ko));
  if (same.some(g => g.cat === cat)) {
    toast(`'${cat}'에 이미 있는 이름이에요. 아래에서 수정하세요`);
    $('#gl-q').value = ko; renderGlossary(); return;
  }
  if (same.length && !confirm(`'${same.map(g => g.cat).join(', ')}' 분류에 같은 이름이 있어요. '${cat}'에도 추가할까요?`)) return;
  const r = await addDoc(collection(db, 'glossary'), { cat, ko, ...(code ? { code } : {}), ...(make ? { make: true } : {}), createdAt: serverTimestamp(), createdBy: me() });
  glLog({ id: r.id, cat, ko }, 'add', [{ f: 'ko', from: '', to: ko }, ...(make ? [{ f: 'make', from: '', to: '○' }] : [])]);
  toast(make ? '추가했어요 (제작필요)' : '추가했어요');
  f.ko.value = ''; f.code.value = ''; f.make.checked = false; f.ko.focus(); renderGlHint();
});
setGlCat(state.glCat);
renderGlossary();

/* ---------- 용어 사전 변경 기록 ---------- */
const ACTION = { add: '추가', edit: '수정', delete: '삭제', import: '엑셀', auto: 'POG에서 자동' };
const fmtTime = ts => { const d = ts?.toDate?.(); return d ? `${fmtDate(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : ''; };
async function showGlLog(g) {
  const box = h('div', { class: 'log-box' }, h('div', { class: 'mut pad' }, '불러오는 중…'));
  const q = h('input', { class: 'search w100', placeholder: '이름·편집자 이메일로 찾기' });
  modal(h('div', {}, h('h3', {}, g ? `'${g.ko}' 변경 기록` : '집기·고리·매대 등록 변경 기록'), g ? null : q, box), { wide: true });
  try {
    const snap = await getDocs(g ? query(collection(db, 'glossaryLog'), where('gid', '==', g.id))
      : query(collection(db, 'glossaryLog'), orderBy('at', 'desc'), limit(500)));
    const logs = snap.docs.map(d => d.data()).sort((a, b) => (b.at?.toMillis?.() || 0) - (a.at?.toMillis?.() || 0));
    const draw = () => {
      const n = norm(q.value);
      const rows = logs.filter(l => !n || [l.ko, l.by, ...(l.changes || []).map(c => c.to)].some(t => norm(t).includes(n)));
      box.innerHTML = '';
      if (!rows.length) { box.append(h('div', { class: 'mut pad' }, '기록이 없어요. (기록은 이 기능이 생긴 뒤부터 남아요)')); return; }
      box.append(h('table', { class: 'log-tbl' },
        h('tr', {}, h('th', {}, '날짜'), h('th', {}, '편집자'), h('th', {}, ''), g ? null : h('th', {}, '이름'), h('th', {}, '내용')),
        ...rows.map(l => h('tr', {},
          h('td', {}, fmtTime(l.at)), h('td', {}, nameOf(l.by, l.byName)), h('td', {}, ACTION[l.action] || l.action),
          g ? null : h('td', {}, `[${l.cat}] ${l.ko}`),
          h('td', { class: 'log-ch' }, ...(l.changes || []).map(c => h('div', {}, `${fieldLabel(c.f)}: ${c.from || '(빈칸)'} → `, h('b', {}, c.to || '(빈칸)'))))))));
    };
    q.addEventListener('input', draw); draw();
  } catch (e) { box.innerHTML = ''; box.append(h('div', { class: 'err pad' }, '기록을 읽지 못했어요: ' + e.code)); }
}
$('#gl-log').onclick = () => showGlLog(null);

/* ---------- 용어 사전 엑셀 (내보내기 / 올리기) ---------- */
// 열: ID | 분류 | 제품코드 | 제작필요 | 이름
const XLSX_URL = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
let xlsxP = null;
const loadXLSX = () => xlsxP ||= new Promise((ok, no) => {
  if (window.XLSX) return ok(window.XLSX);
  const sc = h('script', { src: XLSX_URL });
  sc.onload = () => ok(window.XLSX);
  sc.onerror = () => { xlsxP = null; no(new Error('엑셀 도구를 불러오지 못했어요. 인터넷 연결을 확인해주세요.')); };
  document.head.append(sc);
});
const GL_FIXED = { id: 'ID (지우지 마세요)', cat: '분류', code: '제품코드', ko: '이름', make: '제작필요' };
const yesNo = t => /^(o|○|y|yes|예|1|true|v|✓|✔)$/i.test(t) ? true : /^(x|n|no|아니오|0|false|-)$/i.test(t) ? false : null; // 제작필요 칸 (빈 칸 = 그대로)

$('#gl-export').onclick = async () => {
  try {
    const X = await loadXLSX();
    const rows = [...state.glossary].sort((a, b) => catOrder(a.cat) - catOrder(b.cat) || (a.ko || '').localeCompare(b.ko || '', 'ko'));
    const aoa = [[GL_FIXED.id, GL_FIXED.cat, GL_FIXED.code, GL_FIXED.make, GL_FIXED.ko],
      ...rows.map(g => [g.id, g.cat, g.code || '', MAKE_CATS.includes(g.cat) ? (g.make ? 'O' : 'X') : '', g.ko || ''])];
    const ws = X.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 22 }, { wch: 10 }, { wch: 12 }, { wch: 9 }, { wch: 30 }];
    const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, '집기고리매대');
    X.writeFile(wb, `집기고리매대_${fmtDate(new Date()).replace(/\./g, '')}.xlsx`);
  } catch (e) { toast(e.message); }
};
$('#gl-import').onclick = () => $('#gl-file').click();
$('#gl-file').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    const X = await loadXLSX();
    const wb = X.read(await file.arrayBuffer());
    const aoa = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
    showImportPreview(planGlossaryImport(aoa));
  } catch (err) { toast('엑셀을 읽지 못했어요: ' + err.message); }
};

// 엑셀 내용을 보고 무엇을 바꿀지 계산 (빈 칸은 바꾸지 않음)
function planGlossaryImport(aoa) {
  const head = (aoa[0] || []).map(t => String(t).trim());
  const col = test => head.findIndex(test);
  const ci = {
    id: col(t => /^id\b/i.test(t)), cat: col(t => t === '분류'), ko: col(t => t === '이름' || t === '한국어'),
    code: col(t => t === '제품코드'), make: col(t => t === '제작필요'),
  };
  if (ci.ko < 0) throw new Error("첫 줄에 '이름' 열이 없어요. 내보낸 엑셀 양식을 그대로 써주세요.");
  const plan = { updates: [], adds: [], warns: [] };
  const byId = new Map(state.glossary.map(g => [g.id, g])), seen = new Set();
  aoa.slice(1).forEach((row, ri) => {
    const v = i => (i >= 0 ? String(row[i] ?? '').trim() : '');
    const line = ri + 2, id = v(ci.id), ko = v(ci.ko), cat = v(ci.cat), code = v(ci.code), make = yesNo(v(ci.make));
    if (!id && !ko) return; // 빈 줄
    let g = id ? byId.get(id) : null;
    if (id && !g) { plan.warns.push(`${line}번째 줄: ID '${id}'인 이름이 없어요 (삭제된 이름일 수 있어요)`); return; }
    if (!g && cat && !CATS.includes(cat)) { plan.warns.push(`${line}번째 줄: 분류 '${cat}'을(를) 알 수 없어요 (${CATS.join(', ')} 중 하나)`); return; }
    if (!g) g = state.glossary.find(x => x.cat === cat && norm(x.ko) === norm(ko)); // ID가 없으면 분류+한국어로 찾기
    if (g) {
      if (seen.has(g.id)) return;
      seen.add(g.id);
      const ch = {};
      if (ko && ko !== g.ko) ch.ko = ko;
      if (code && code !== (g.code || '')) ch.code = code;
      if (cat && cat !== g.cat && CATS.includes(cat)) ch.cat = cat;
      if (make !== null && MAKE_CATS.includes(ch.cat || g.cat) && make !== !!g.make) ch.make = make;
      if (Object.keys(ch).length) plan.updates.push({ g, ch });
    } else {
      if (!cat) { plan.warns.push(`${line}번째 줄: 새 이름 '${ko}'에 분류가 없어요`); return; }
      if (plan.adds.some(a => a.cat === cat && norm(a.ko) === norm(ko))) return;
      plan.adds.push({ cat, ko, ...(code ? { code } : {}), ...(make && MAKE_CATS.includes(cat) ? { make: true } : {}) });
    }
  });
  return plan;
}
function showImportPreview(plan) {
  const nothing = !plan.updates.length && !plan.adds.length;
  const go = h('button', { class: 'btn primary', disabled: nothing }, '적용하기');
  const close = modal(h('div', {},
    h('h3', {}, '엑셀 올리기 미리보기'),
    h('ul', { class: 'imp-sum' },
      h('li', {}, `바뀌는 이름: ${plan.updates.length}개`),
      h('li', {}, `새로 추가하는 이름: ${plan.adds.length}개`),
      plan.warns.length ? h('li', {}, `건너뛰는 줄: ${plan.warns.length}개`) : null),
    plan.warns.length ? h('ul', { class: 'imp-warn' }, ...plan.warns.slice(0, 50).map(w => h('li', {}, w))) : null,
    h('p', { class: 'mut' }, nothing ? '바뀌는 내용이 없어요.' : '엑셀의 빈 칸은 지금 값을 그대로 둬요 (지우지 않아요).'),
    h('div', { class: 'modal-act' }, go)));
  go.onclick = async () => {
    go.disabled = true; go.textContent = '저장 중…';
    try {
      let b = writeBatch(db), n = 0;
      const flush = async () => { if (n) { await b.commit(); b = writeBatch(db); n = 0; } };
      for (const { g, ch } of plan.updates) {
        const args = [...Object.entries(ch).flat(), 'updatedAt', serverTimestamp(), 'updatedBy', me()];
        b.update(doc(db, 'glossary', g.id), ...args);
        b.set(doc(collection(db, 'glossaryLog')), logEntry(g, 'import', [
          ...Object.entries(ch).map(([f, to]) => f === 'make' ? { f, from: g.make ? '○' : '', to: to ? '○' : '' } : { f, from: g[f] || '', to })]));
        if ((n += 2) >= 400) await flush();
      }
      for (const a of plan.adds) {
        const r = doc(collection(db, 'glossary'));
        b.set(r, { ...a, createdAt: serverTimestamp(), createdBy: me() });
        b.set(doc(collection(db, 'glossaryLog')), logEntry({ id: r.id, ...a }, 'add', [{ f: 'ko', from: '', to: a.ko }]));
        if ((n += 2) >= 400) await flush();
      }
      await flush();
      close(); toast(`저장했어요 (바뀜 ${plan.updates.length} · 추가 ${plan.adds.length})`);
      renderGlossary();
    } catch (e) { toast('저장 실패: ' + e.message); go.disabled = false; go.textContent = '적용하기'; }
  };
}

/* ---------- 계정 관리 (관리자만) ---------- */
// 새 계정 만들기: 관리자 로그인을 바꾸지 않도록 따로 띄운 Firebase(메모리에만)로 로그인 계정을 만들고 바로 로그아웃
const NEW_PW = '123456'; // 처음 비밀번호 (Firebase는 6자 이상만 됨). 각자 '비밀번호 바꾸기'로 바꿈
let makerAuth = null;
async function createLogin(email) {
  makerAuth ||= initializeAuth(initializeApp(firebaseConfig, 'account-maker'), { persistence: inMemoryPersistence });
  try { await createUserWithEmailAndPassword(makerAuth, email, NEW_PW); await signOut(makerAuth); return 'new'; }
  catch (e) { if (e.code === 'auth/email-already-in-use') return 'exists'; throw e; }
}
const levelSelect = v => {
  const keys = ASSIGNABLE.includes(v) ? ASSIGNABLE : [v, ...ASSIGNABLE];
  const sel = h('select', { class: 'acc-sel' }, ...keys.map(k => h('option', { value: k }, LEVELS[k])));
  sel.value = v; return sel;
};
// 이름 칸: 바로 고치면 저장 (화면 오른쪽 위·기록에 이메일 대신 보임)
function accName(r) {
  const inp = h('input', { class: 'acc-name', maxlength: 20, placeholder: '이름 넣기', title: '이름을 쓰고 Enter (또는 다른 곳 누르기)하면 저장돼요', value: r.name || '' });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
  inp.addEventListener('change', async () => {
    try { await updateDoc(doc(db, 'roles', r.id), { name: inp.value.trim().slice(0, 20), updatedAt: serverTimestamp(), updatedBy: me() }); toast('이름을 바꿨어요'); }
    catch (e) { toast('저장 실패: ' + e.message); inp.value = r.name || ''; }
  });
  return inp;
}
// POG 담당자 추가: 관리자만, 계정 관리 화면에서 (사용자). POG 만들기에서는 고르기만
$('#mgr-add').addEventListener('submit', async e => {
  e.preventDefault();
  const inp = e.target.name, name = inp.value.trim().slice(0, 20);
  if (!name) return;
  if (state.managers.some(m => m.name === name)) { alert('같은 이름의 담당자가 이미 있어요.'); return; }
  try { await addDoc(collection(db, 'managers'), { name, createdAt: serverTimestamp() }); inp.value = ''; toast(`담당자 '${name}'을(를) 추가했어요`); }
  catch (er) { toast('추가하지 못했어요: ' + (er.code || er.message)); }
});
// POG 담당자 목록 (계정 관리 화면, 관리자): 이름 고치기·지우기 (사용자). 고치면 그 이름을 쓰는 POG·페이지도 같이 바꿀 수 있음
function renderMgrAdmin() {
  const body = $('#mgr-body'); if (!body) return;
  const a = document.activeElement; if (body.contains(a) && a.tagName === 'INPUT') return; // 입력 중이면 그대로
  body.replaceChildren(...(state.managers.length ? state.managers.map(m => {
    const inp = h('input', { class: 'acc-name', maxlength: 20, value: m.name || '' });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
    inp.addEventListener('change', () => renameManager(m, inp));
    return h('tr', {}, h('td', {}, inp), h('td', { class: 'tc' }, h('button', { class: 'btn ghost danger small', onclick: async () => {
      if (!confirm(`담당자 '${m.name}'을(를) 목록에서 지울까요?\n이미 이 이름이 들어간 POG는 그대로 남아요.`)) return;
      try { await deleteDoc(doc(db, 'managers', m.id)); toast('지웠어요'); } catch (e) { toast('지우지 못했어요: ' + (e.code || e.message)); }
    } }, '삭제')));
  }) : [h('tr', {}, h('td', { colspan: 2, class: 'mut pad' }, '등록된 담당자가 없어요. 위 칸에 이름을 넣고 추가하세요.'))]));
}
async function renameManager(m, inp) {
  const old = m.name || '', name = inp.value.trim().slice(0, 20);
  if (!name || name === old) { inp.value = old; return; }
  if (state.managers.some(x => x.id !== m.id && x.name === name)) { alert('같은 이름의 담당자가 이미 있어요.'); inp.value = old; return; }
  try {
    await updateDoc(doc(db, 'managers', m.id), { name });
    // 이 이름이 들어간 POG(전체 담당자)·페이지(페이지 담당자)
    const pogs = state.pogs.filter(p => p.manager === old);
    const fxRefs = [];
    for (const p of state.pogs) {
      const s = await getDocs(query(collection(db, 'pogs', p.id, 'fixtures'), where('manager', '==', old))).catch(() => ({ docs: [] }));
      s.docs.forEach(d => fxRefs.push(d.ref));
    }
    if ((pogs.length || fxRefs.length) && confirm(`이름을 '${name}'(으)로 바꿨어요.\n'${old}'이(가) 들어간 POG ${pogs.length}개·페이지 ${fxRefs.length}장도 '${name}'(으)로 바꿀까요?`)) {
      const refs = [...pogs.map(p => doc(db, 'pogs', p.id)), ...fxRefs];
      for (let i = 0; i < refs.length; i += 400) { const b = writeBatch(db); refs.slice(i, i + 400).forEach(r => b.update(r, { manager: name })); await b.commit(); }
      toast(`POG ${pogs.length}개·페이지 ${fxRefs.length}장도 바꿨어요`);
    } else toast('이름을 바꿨어요');
  } catch (e) { alert('바꾸지 못했어요: ' + (e.code || e.message)); inp.value = old; }
}
function renderAccounts() {
  renderMgrAdmin();
  const body = $('#acc-body'); body.innerHTML = '';
  const me = state.user?.email.toLowerCase();
  // 부서(레벨)별로 나열 + 검색·부서 거르기 (사용자)
  const lvOf = r => LEVELS[r.level] ? r.level : 'none';
  const ord = k => { const i = ACC_ORDER.indexOf(k); return i < 0 ? 99 : i; };
  const all = [...state.roles].sort((a, b) => ord(lvOf(a)) - ord(lvOf(b)) || (a.name || '').localeCompare(b.name || '', 'ko') || a.id.localeCompare(b.id));
  renderAccFilter(all.map(lvOf));
  const q = norm($('#acc-search')?.value || ''), f = accFilter;
  const rows = all.filter(r => (f === 'all' || lvOf(r) === f) && (!q || norm(`${r.id} ${r.name || ''} ${LEVELS[lvOf(r)]}`).includes(q)));
  const cnt = $('#acc-count'); if (cnt) cnt.textContent = q || f !== 'all' ? `${rows.length} / ${all.length}명` : `${all.length}명`;
  if (!all.length) body.append(h('tr', {}, h('td', { colspan: 4, class: 'mut pad' }, '등록된 계정이 없어요.')));
  else if (!rows.length) body.append(h('tr', {}, h('td', { colspan: 4, class: 'mut pad' }, '맞는 계정이 없어요.')));
  let lastLv = null;
  rows.forEach(r => {
    if (lvOf(r) !== lastLv) { lastLv = lvOf(r); body.append(h('tr', { class: 'acc-grp' }, h('td', { colspan: 4 }, `${LEVELS[lastLv]} · ${rows.filter(x => lvOf(x) === lastLv).length}명`))); }
    const sel = levelSelect(LEVELS[r.level] ? r.level : 'none');
    sel.addEventListener('change', async () => {
      if (r.id === me && sel.value !== 'admin' && !confirm('내 계정의 관리자 권한을 내리면 계정 관리 화면에 다시 들어올 수 없어요. 계속할까요?')) { sel.value = r.level; return; }
      try { await updateDoc(doc(db, 'roles', r.id), { level: sel.value, updatedAt: serverTimestamp(), updatedBy: me }); toast('레벨을 바꿨어요'); }
      catch (e) { toast('저장 실패: ' + e.message); sel.value = r.level; }
    });
    body.append(h('tr', {},
      h('td', {}, r.id, r.id === me ? h('span', { class: 'acc-me' }, '나') : null,
        r.level === 'blocked' ? h('span', { class: 'acc-old' }, '접속 막힘 · 레벨을 고르면 다시 열려요') : ASSIGNABLE.includes(r.level) ? null : h('span', { class: 'acc-old' }, '레벨을 다시 골라주세요')),
      h('td', {}, accName(r)),
      h('td', {}, sel),
      h('td', { class: 'tc acc-btns' },
        h('button', { class: 'btn ghost small', title: '이 사람에게 비밀번호를 새로 정하는 메일을 보내요', onclick: async () => {
          if (!confirm(`${r.id}(으)로 비밀번호 재설정 메일을 보낼까요?`)) return;
          try { await sendPasswordResetEmail(auth, r.id); toast('비밀번호 재설정 메일을 보냈어요'); } catch (e) { alert('보내지 못했어요: ' + (e.code || e.message)); }
        } }, '비밀번호 재설정 메일'),
        r.id === me ? null : r.level === 'blocked' ? null : h('button', { class: 'btn ghost danger small', onclick: async () => {
          if (!confirm(`'${r.id}' 계정의 접속을 막을까요?\n이 계정으로 로그인해도 아무것도 볼 수 없어요. 다시 쓰게 하려면 레벨을 다시 고르면 돼요.\n(로그인 계정 자체를 완전히 지우는 건 Firebase 콘솔에서만 돼요)`)) return;
          try { await updateDoc(doc(db, 'roles', r.id), { level: 'blocked', updatedAt: serverTimestamp(), updatedBy: me }); toast('접속을 막았어요'); } catch (e) { toast('저장 실패: ' + e.message); }
        } }, '삭제 (접속 막기)'))));
  });
}
// 계정 목록 부서 순서 · 거르기 (사용자)
const ACC_ORDER = ['admin', 'pog', 'vmd', 'md', 'finder', 'none', 'blocked'];
let accFilter = 'all';
function renderAccFilter(levels) {
  const box = $('#acc-filter'); if (!box) return;
  const n = k => levels.filter(l => l === k).length;
  const chip = (k, label, c) => h('button', { type: 'button', class: 'acc-chip' + (accFilter === k ? ' on' : ''), onclick: () => { accFilter = k; renderAccounts(); } }, label, h('span', { class: 'acc-chip-n' }, c));
  box.replaceChildren(chip('all', '전체', levels.length), ...ACC_ORDER.filter(k => n(k)).map(k => chip(k, LEVELS[k], n(k))));
}
$('#acc-search')?.addEventListener('input', () => renderAccounts());
$('#acc-add-level').append(...ASSIGNABLE.map(k => h('option', { value: k }, LEVELS[k])));
$('#acc-add-level').value = 'pog';
$('#acc-add').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, email = f.email.value.trim().toLowerCase(), name = f.name.value.trim().slice(0, 20);
  if (!email) return;
  if (state.roles.some(r => r.id === email && r.level !== 'blocked')) { toast('이미 있는 계정이에요. 목록에서 레벨을 바꾸세요'); return; }
  try {
    const btn = f.querySelector('button'); btn.disabled = true;
    let made;
    try { made = await createLogin(email); } finally { btn.disabled = false; }
    await setDoc(doc(db, 'roles', email), { level: f.level.value, ...(name ? { name } : {}), createdAt: serverTimestamp(), updatedBy: state.user.email.toLowerCase() }, { merge: true });
    f.email.value = ''; f.name.value = '';
    alert(made === 'new' ? `계정을 만들었어요.\n\n이메일: ${email}\n처음 비밀번호: ${NEW_PW}\n\n로그인한 뒤 오른쪽 위 '비밀번호 바꾸기'로 바꾸라고 알려주세요.`
      : `${email}은(는) 이미 로그인 계정이 있어서 레벨만 붙였어요.\n비밀번호를 모르면 목록에서 '비밀번호 재설정 메일'을 보내주세요.`);
  } catch (e) { alert(e.code === 'auth/invalid-email' ? '이메일 형식이 맞지 않아요.' : e.code === 'auth/admin-restricted-operation' || e.code === 'auth/operation-not-allowed' ? 'Firebase에서 계정 만들기가 꺼져 있어요. Firebase 콘솔 → Authentication → 설정 → 사용자 작업에서 \'만들기(가입) 사용 설정\'을 켜주세요.' : '만들지 못했어요: ' + (e.code || e.message)); }
});

