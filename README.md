# SEOTUDIO

> SEOTUDIO의 한 컷 취향 자기개발

기계공학 설계, AI, 로봇, 그리고 직접 만든 프로젝트를 기록하는 정적 블로그입니다.
빌드 도구 없이 **HTML · CSS · JavaScript**만으로 동작하며, GitHub Pages나 Vercel에
그대로 올리면 됩니다.

- GitHub: <https://github.com/seo-tudio>
- 네이버 블로그: <https://blog.naver.com/seo_tudio_log>
- Instagram: <https://www.instagram.com/__seotudio__>
- 메일: <seo_tudio_0@naver.com>

## 구조

```
.
├── index.html                          # Home — 브랜드 소개 + 채널 허브 + 모션 벤토 쇼케이스 + 최근 글
├── posts.html                          # Posts — 글 목록 + 카테고리·태그 필터 (?cat= · ?tag=)
├── post.html                           # 글 읽기 화면 (?slug=글주소)
├── robots.txt                          # 크롤러 안내 + sitemap 위치
├── sitemap.xml                         # 검색엔진용 주소 목록
├── rss.xml                             # RSS 2.0 피드
├── assets/
│   ├── style.css                       # 디자인, 라이트/다크 테마, 반응형
│   ├── theme-init.js                   # 첫 페인트 전에 저장된 테마 적용 (CSP 때문에 인라인 스크립트 대신)
│   ├── app.js                          # 최근 글·글 목록 로딩, 마크다운 렌더러, 테마 토글
│   ├── bento.css                       # Home 쇼케이스 칸 배치·반응형
│   ├── bento.js                        # Home 쇼케이스 평면 칸 2종(아카이브·파이프라인)
│   ├── bento3d.js                      # Home 쇼케이스 3D 칸 2종(함체·가위승강기+2핑거 그리퍼), Three.js
│   ├── vendor/
│   │   └── three.module.min.js         # Three.js r169 (MIT), 고정 버전 로컬 번들
│   └── favicon.svg
├── scripts/
│   └── gen-seo.py                      # posts.json → sitemap.xml · rss.xml
├── posts/
│   ├── posts.json                      # 글 목록(메타데이터)
│   └── 2026-12-03-hello-seotudio.md    # 첫 글
├── .nojekyll                           # GitHub Pages에서 Jekyll 처리 건너뛰기
└── README.md
```

### 페이지 구성

| 페이지 | 역할 |
| --- | --- |
| `index.html` (Home) | SEOTUDIO 소개, `글 보러 가기` 버튼, 채널 4개 카드, 벤토 쇼케이스(3D 함체·3D 양옆 그리퍼·아카이브·파이프라인), 최신 글 2편 미리보기 |
| `posts.html` (Posts) | 전체 글 그리드, `전체 · Engineering · AI · Projects · Log` 필터, 태그 필터 줄, 글 개수 |
| `post.html` | 글 본문, 이미지 라이트박스, 이어서 읽기(관련 글), 댓글 자리. 상단 `← 글 목록으로`는 `posts.html`로 돌아갑니다 |

필터는 주소에 남습니다. `posts.html?cat=AI`로 들어오면 AI 탭이 선택된 채로 열리고,
탭을 누를 때마다 주소도 함께 바뀝니다. 아직 글이 없는 카테고리는 비어 있다는 안내가
나옵니다.

태그 필터는 `posts.json`의 `tags`에서 자동으로 만들어집니다. 카테고리·검색어와 겹쳐서
걸리며(AND), 선택한 태그도 `?tag=방수`처럼 주소에 남습니다.

## 새 글 추가하기 (3단계)

### 1. 마크다운 파일 만들기

`posts/` 폴더에 `YYYY-MM-DD-슬러그.md` 형식으로 파일을 만듭니다.
파일 이름에서 `.md`를 뺀 부분이 글 주소(slug)가 됩니다.

```
posts/2026-12-10-robot-arm-gripper.md
→ post.html?slug=2026-12-10-robot-arm-gripper
```

파일 안에는 순수 마크다운만 씁니다. 제목이나 날짜 같은 정보는 다음 단계의
`posts.json`에서 관리하므로, 본문에 제목을 또 쓰지 않아도 됩니다.

지원하는 문법: 제목(`#`~`######`), 문단, **굵게**, *기울임*, `인라인 코드`,
코드 블록(` ``` `), 목록, 인용(`>`), 구분선(`---`), 링크, 이미지, 취소선.
표(table)와 각주는 지원하지 않습니다.

### 2. `posts/posts.json`에 항목 추가하기

`posts` 배열 **맨 위**에 새 항목을 넣습니다. (최신 글이 위로 오도록 정렬되어 표시됩니다.)

```json
{
  "slug": "2026-12-10-robot-arm-gripper",
  "title": "로봇 암 그리퍼를 다시 설계한 이유",
  "date": "2026-12-10",
  "category": "Projects",
  "summary": "첫 설계가 미끄러졌던 이유와, 재료와 형상을 바꿔 해결한 과정.",
  "tags": ["로봇", "설계"]
}
```

| 필드 | 필수 | 설명 |
| --- | --- | --- |
| `slug` | ✅ | `posts/` 안의 파일 이름에서 `.md`를 뺀 값 |
| `title` | ✅ | 글 제목 |
| `date` | ✅ | `YYYY-MM-DD` 형식 |
| `category` | ✅ | `Engineering` · `AI` · `Projects` · `Log` 중 하나 |
| `summary` | – | 목록 카드와 글 상단에 표시되는 1~2문장 요약 |
| `tags` | – | 태그 배열 (현재 화면에는 표시되지 않음, 추후 확장용) |
| `filesTitle` | – | 글 아래 파일 스테이지의 제목 |
| `files` | – | 글에 붙이는 파일 카드 목록 (아래 참고) |

> JSON은 마지막 항목 뒤에 쉼표를 남기면 안 됩니다. 저장 후
> <https://jsonlint.com> 같은 도구로 한 번 검사하면 안전합니다.

#### 파일 첨부 (선택)

파일은 `posts/files/` 아래에만 둘 수 있습니다. `..`나 외부 URL은 화면에서 걸러집니다.

```json
"filesTitle": "시험 전에 돌린 스크립트와 함체 스펙",
"files": [
  {
    "label": "ipx7-compression-check.py",
    "path": "posts/files/ipx7-compression-check.py",
    "lang": "python",
    "note": "시험 조건과 가스켓 압축량을 계산하는 스크립트"
  }
]
```

| 필드 | 필수 | 설명 |
| --- | --- | --- |
| `label` | – | 카드에 보이는 파일 이름 (없으면 경로의 마지막 이름) |
| `path` | ✅ | `posts/files/`로 시작하는 경로 |
| `lang` | – | 코드 강조에 쓰는 언어 (`python`, `json` 등) |
| `note` | – | 카드에 한 줄로 붙는 설명 |

### 3. 커밋하고 푸시하기

```bash
git add posts/ sitemap.xml rss.xml
git commit -m "post: 로봇 암 그리퍼를 다시 설계한 이유"
git push origin main
```

`posts.json`에 글을 더했으면 `sitemap.xml`·`rss.xml`도 함께 맞춰 줍니다.

```bash
python3 scripts/gen-seo.py
```

빠뜨려도 사이트는 그대로 돌아가고, 검색엔진·피드에만 그 글이 늦게 잡힙니다.

## 로컬에서 미리보기

`fetch()`로 글을 불러오기 때문에 파일을 더블클릭(`file://`)해서 열면 목록이 보이지
않습니다. 간단한 정적 서버를 띄워서 확인하세요.

```bash
# Python 3
python3 -m http.server 8000

# 또는 Node.js
npx serve .
```

브라우저에서 <http://localhost:8000> 은 Home, <http://localhost:8000/posts.html> 은
Posts 화면입니다.

## 배포

### GitHub Pages

1. 저장소 **Settings → General** 맨 아래 **Danger Zone → Change visibility**에서
   저장소를 **Public**으로 바꿉니다.
   (GitHub Pages는 무료 계정에서 공개 저장소만 지원합니다. Pro 이상이면 비공개로도
   Pages를 쓸 수 있습니다.)
2. **Settings → Pages**에서 *Build and deployment* 의 Source를
   **Deploy from a branch** 로 두고, Branch를 `main` / `/ (root)` 로 저장합니다.
3. 1~2분 뒤 아래 주소에서 확인할 수 있습니다.
   `https://seo-tudio.github.io/SEOTUDIO_blog/`

> 저장소 이름이 `seo-tudio.github.io` 라면 주소가 `https://seo-tudio.github.io/` 가
> 됩니다. 커스텀 도메인을 쓰려면 Settings → Pages 의 Custom domain 에 입력하세요.

### Vercel

1. <https://vercel.com/new> 에서 이 저장소를 Import 합니다.
2. Framework Preset은 **Other**, Build Command는 비워 두고, Output Directory는 `.`
   (저장소 루트)로 설정합니다.
3. Deploy를 누르면 끝입니다. 이후 `main`에 푸시할 때마다 자동 배포됩니다.

## 디자인 커스터마이즈

색과 글꼴은 `assets/style.css` 맨 위 `:root` 변수만 바꾸면 전체에 반영됩니다.
제목과 본문 모두 **Pretendard Variable**을 쓰며, `index.html`·`posts.html`·`post.html`의
`<head>`에서 jsDelivr CDN 스타일시트를 불러옵니다. CDN이 막힌 환경에서는
`-apple-system` · `Apple SD Gothic Neo` 등 시스템 글꼴로 자연스럽게 대체됩니다.

| 변수 | 역할 |
| --- | --- |
| `--bg`, `--bg-elev`, `--bg-sunken` | 배경(종이) / 카드 / 눌린 면 |
| `--text`, `--text-2`, `--text-3` | 본문 / 보조 / 흐린 텍스트 |
| `--accent`, `--accent-text` | 포인트 색 (라이트: 새싹 그린 `#27ae60` / `#1b7f45`, 다크: 민트 그린 `#4ade80`) |
| `--accent-bright`, `--accent-soft`, `--accent-veil` | 밝은 그린(진행 바 그라디언트) / 10% 민트 틴트(호버·활성 탭) / 진한 틴트(버튼·스포트라이트) |
| `--brand-grad`, `--ink-on-brand` | 로고 마크와 파비콘의 잎 그라디언트 / 그 위에 얹는 잉크색 |
| `--cat-*` | 카테고리별 색 (Engineering · AI · Projects · Log) |
| `--font-sans` | 사이트 전체 글꼴 (기본: Pretendard Variable, jsDelivr CDN에서 불러옴) |
| `--font-mono` | 날짜·태그·라벨에 쓰는 고정폭 글꼴 |

다크 모드는 `:root[data-theme="dark"]` 블록에서 조정합니다. 방문자가 테마 토글을
누르면 `localStorage`의 `seotudio-theme` 키에 저장되어 다음 방문에도 유지됩니다.
저장된 값이 없으면 운영체제(OS)의 다크 모드 설정을 따릅니다.

## 검색엔진·공유 (SEO)

| 파일 | 내용 |
| --- | --- |
| `robots.txt` | 전체 허용 + `sitemap.xml` 위치 |
| `sitemap.xml` | 홈, 글 목록, 각 글의 주소·`lastmod`·우선순위 |
| `rss.xml` | RSS 2.0 피드 (제목·링크·날짜·요약) |

세 파일 모두 `posts/posts.json`을 기준으로 만들어집니다. 손으로 고쳐도 되지만,
글을 자주 올린다면 `python3 scripts/gen-seo.py`를 쓰는 편이 안전합니다.

공유 카드(OG·Twitter Card) 메타태그는 세 HTML 파일의 `<head>`에 들어 있고,
`post.html`은 글을 불러온 뒤 `document.title`·`og:title`·`og:url`·`link[rel=canonical]`을
그 글 값으로 바꿉니다. 주소 기준은 `assets/app.js`의 `SITE_URL` 상수입니다.
도메인을 바꾸면 이 값과 `robots.txt`·`scripts/gen-seo.py`의 `SITE_BASE`도 함께 바꿉니다.

## 댓글 (Giscus)

댓글은 GitHub Discussions를 저장소로 쓰는 Giscus입니다. `assets/app.js` 맨 위
`GISCUS` 객체가 유일한 설정 지점입니다.

```js
var GISCUS = {
  repo: "seo-tudio/SEOTUDIO_blog",
  repoId: "R_kgDOWE-2Tw",   // GraphQL repository.id
  category: "General",      // Discussions 카테고리 이름
  categoryId: "DIC_kwDOWE-2T84DNT2F", // GraphQL discussionCategories.id
  termPrefix: "seotudio/posts/"
};
```

- 글 하나가 토론 하나와 이어지도록 `mapping`은 `specific`, `term`은 `seotudio/posts/<slug>`를
  씁니다. `post.html`과 목록의 시트 뷰어 어느 쪽에서 열어도 같은 토론으로 모입니다.
- 라이트/다크를 바꾸면 떠 있는 iframe에 `postMessage`로 테마(`light` / `dark_dimmed`)를
  다시 보냅니다.
- `categoryId`가 비어 있으면 위젯을 아예 그리지 않습니다. 값은 추측해서 넣지 말고
  실제 조회값만 넣으세요.

이 저장소는 위 값으로 이미 연결돼 있습니다. 새 저장소로 옮길 때는:

1. 저장소 **Settings → General → Features → Discussions** 체크
2. <https://github.com/apps/giscus> 에서 이 저장소에 앱 설치
3. 카테고리 이름·ID 조회

```bash
gh api graphql -f query='query{repository(owner:"seo-tudio",name:"SEOTUDIO_blog"){id discussionCategories(first:20){nodes{id name}}}}'
```

## 모션과 인터랙션

빌드 도구 없이 CSS와 바닐라 JS, 그리고 쇼케이스 두 칸만 Three.js(WebGL)로 만든 모션입니다.

| 요소 | 동작 | 구현 위치 |
| --- | --- | --- |
| 상단 진행 바 | 스크롤한 비율만큼 2px 선이 채워짐 | `.progress` · `initProgress()` |
| 카테고리 탭 | iOS 세그먼트 컨트롤처럼 흰 썸이 미끄러짐 | `.segmented` · `moveThumb()` |
| 글 카드 | 커서를 따라 최대 ~5° 기울고, 스포트라이트와 얇은 셔머가 지나감 | `.card` · `bindTilt()` |
| 스크롤 등장 | 화면에 들어올 때 아래에서 살짝 페이드업 (카드끼리 순차 지연) | `.reveal` · `initReveal()` |
| 채널 카드 | 호버 리프트, 아이콘 색 반전, Instagram 라이브 도트, 이메일 클릭 시 복사 + 토스트 | `.channel-card` · `initEmailCopy()` |
| 쇼케이스 · 함체 (3D) | 96 × 64 × 34 함체를 WebGL로 세우고, 반투명 몸통 너머 핀헤더·RJ45·USB 포트가 붙은 메인보드, 배터리 팩, 비틀어 올린 서브 보드, 네 모서리 보스, 분할면의 O-링 실링 라인, 상단 공압 테스트 피팅(육각 너트 + 원터치 칼라), 정면 배터리 게이지 4칸·원형 방수 버튼·방수캡 포트 2구, 96.0·34.0·64.0 치수선을 함께 돌림. 게이지와 버튼 LED는 천천히 숨 쉬고, 끌면 회전, 누르면 IPX7 글이 시트로 열림 | `#bento-enclosure` · `EnclosurePanel` |
| 쇼케이스 · 그리퍼 (3D) | 한 캔버스 안에서 양옆으로 갈라 세움. 왼쪽 가위승강기(X자 링크 네 개 + 도르래·와이어·복귀 스프링)가 상판을 내려 0.1 mm 용지를 3 mm 틈으로 누르고, 오른쪽 2핑거(웜·헬리컬 기어, 13° 경사 패드)가 5 kg 아령 봉을 양쪽에서 물어 올림. 두 메커니즘은 한 호흡으로 움직이고, 칸 아래 수치는 실시간 간격(mm)과 파지력(N) | `#bento-gripper` · `GripperPanel` |
| 쇼케이스 · 아카이브 | 모눈 위 파일 카드가 떠 있고 커서를 따라 조금씩 밀림. 글 수·태그는 `posts.json`에서 계산 | `.file-mini` · `initArchive()` |
| 쇼케이스 · 파이프라인 | 센서→필터→모델→판정으로 패킷이 흐르고 판정 카운터가 올라감. 탭하면 6개 묶음 | `#bento-pipeline` · `PipelineScene` |
| 한 컷 응원 | 잎사귀 버튼을 누르면 그린 파티클이 터지고 횟수가 쌓임 (`localStorage`에 저장) | `.clap-btn` · `initClap()` · `burst()` |
| 이미지 라이트박스 | 본문 이미지를 누르면 어두운 배경 위로 확대. `Esc`·X·배경 클릭으로 닫히고 `alt`가 캡션으로 붙음 | `.lightbox` · `initLightbox()` |
| 이어서 읽기 | 태그가 겹치는 글을 앞세워 최대 3개. 시트 안에서 누르면 시트가 그대로 다음 글로 넘어감 | `.related` · `relatedPosts()` |
| 목차 | 글 화면은 1100px부터 사이드바, 그 아래 화면과 글 시트는 접이식 목차. 스크롤 위치에 따라 현재 섹션을 표시하고, 항목을 누르면 그 자리로 이동 | `.toc-sheet` · `.post-toc` · `fillTocSheet()` · `updateReaderSection()` |

- 운영체제에서 **동작 줄이기(prefers-reduced-motion)** 를 켠 방문자에게는 틸트·페이드·
  펄스가 모두 꺼지고 내용이 바로 보입니다. 쇼케이스 3D 칸도 용지를 누르고 아령을 문 정지 프레임 한 장으로 그립니다.
- 쇼케이스 캔버스는 화면 밖으로 나가거나 탭이 가려지면 애니메이션을 멈춥니다.
- 3D 칸은 캔버스 두 장(WebGL 컨텍스트 두 개)만 씁니다. Three.js는 `assets/vendor/`의
  r169 고정 번들이라 CDN이 막히거나 바뀌어도 화면이 흔들리지 않습니다. WebGL을 못 쓰는
  브라우저에서는 `data-bento3d="fallback"`으로 바뀌며, 마크업에 함께 둔 도면 SVG가 대신 보입니다.
- 모션을 통째로 끄려면 HTML에서 `progress` 요소와 `reveal` 클래스만 지우면 됩니다.
- 속도와 세기는 `style.css`의 `--ease`, `bindTilt()` 안의 각도(4.5 / 5.5)와
  `finishReveal()`의 시간으로 조정합니다.

## 채널 링크 바꾸기

`index.html`, `posts.html`, `post.html`, `README.md`에 채널 주소가 들어 있습니다. 주소가 바뀌면 네
파일에서 함께 바꿔 주세요. (`assets/app.js`에는 링크가 없고, 이메일 복사용 주소만
`EMAIL` 상수로 들어 있습니다.)

## 보안

공개 주소에 코드가 그대로 실리는 구조라 아래 세 가지를 기본으로 둡니다.

- **CSP** — `index.html`·`posts.html`·`post.html`의 `<head>`에 `Content-Security-Policy` 메타가 있습니다.
  스크립트는 같은 사이트와 Giscus(`https://giscus.app`), 스타일은 같은 사이트·Pretendard CDN·Giscus의
  `default.css`, 프레임은 Giscus만 허용합니다. 그래서 **인라인 `<script>`는 쓰지 않습니다** — 테마 부트스트랩은
  `assets/theme-init.js`로 빼 두었습니다. 바깥에서 새 스크립트·스타일·폰트를 불러오면 그 출처를 CSP에도 함께
  적어야 화면이 깨지지 않습니다. GitHub Pages는 응답 헤더를 직접 못 붙여서 `frame-ancestors`·`X-Frame-Options`는
  포기하고, 나머지는 메타로만 겁니다.
- **마크다운 살균** — `renderMarkdown()`이 만든 HTML은 그대로 `innerHTML`에 넣지 않고 `mountMarkup()`을 거칩니다.
  `SAFE_TAGS`·`SAFE_ATTRS`에 있는 태그·속성만 남기고, `href`·`src`는 `safeUrl()`로 `http(s)`·`mailto`·사이트 안
  상대 경로만 통과시킵니다. `target="_blank"`에는 `rel="noopener noreferrer"`가 자동으로 붙습니다.
- **개인정보** — 실명·학교·학과·전화번호·개인 메일은 넣지 않습니다. 공개해도 되는 연락처는
  `seo_tudio_0@naver.com` 하나입니다.

## 주의

- **전화번호 등 공개하고 싶지 않은 정보는 넣지 마세요.** 이 블로그는 공개 페이지입니다.
- 커밋 작성자 이메일도 함께 공개됩니다. 원하지 않으면 GitHub의
  *Settings → Emails → Keep my email addresses private* 를 켜고
  `사용자명@users.noreply.github.com` 주소로 커밋하세요.

## 라이선스

저장소의 `LICENSE`(Unlicense, 퍼블릭 도메인)를 따릅니다. 글의 저작권은 작성자에게
있습니다.
