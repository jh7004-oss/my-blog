# 글쓰기 페이지 구현 계획

## 1. 어떤 페이지인지
블로그 주인만 쓰는 글쓰기 화면이다. GitHub 계정으로 로그인해 제목과 본문을 쓰고 "올리기"를 누르면 블로그에 글이 올라간다. 컴퓨터와 휴대폰에서 모두 쓸 수 있고, 비용은 들지 않는다(Vercel 무료 요금제의 함수 사용량은 월 100만 번). 주소는 `https://jhri-blog.vercel.app/apps/write/`이다.

## 2. 글을 올리는 순서
1. 글쓰기 페이지를 열고 "GitHub로 로그인"을 누른다. 처음 한 번은 GitHub에서 허용을 누른다.
2. 제목과 본문을 쓴다. 쓰는 동안 이 기기에 자동으로 임시 저장된다. "미리보기"로 실제 모양을 볼 수 있다.
3. "올리기"를 누르고 확인 창에서 "공개하기"를 누른다. 파일 이름과 날짜(한국 시간)는 자동으로 정해진다.
4. "올렸습니다. 블로그에 나타날 때까지 보통 1~2분 걸립니다"가 나오고, 글이 실제로 열리면 "이제 볼 수 있습니다"와 글 링크로 바뀐다. GitHub Pages 주소는 배포와 캐시 때문에 10분 이상 늦을 수 있다. "1~2분"은 예상치이므로 첫 글을 올릴 때 실제 시간을 확인한다.

## 3. 로그인과 보안
**추천: ② GitHub 로그인 + Vercel 함수.** 이 저장소의 파일 권한만 가진 작은 GitHub 앱을 사용자가 자기 계정에 만든다.

| | ① 토큰을 브라우저에 저장 | ② GitHub 로그인 (추천) | ③ 비밀번호 + 서버에 둔 토큰 |
|---|---|---|---|
| 안전성 | 오래 쓰는 토큰이 휴대폰에 남고, 훔치면 저장소 전체를 바꿀 수 있다. `posts/` 제한도 화면에서만 된다 | 토큰은 8시간짜리이고 화면 코드가 읽을 수 없다. GitHub의 2단계 인증을 그대로 쓴다 | 비밀번호만 알면 누구나 올린다. 반복 시도를 막는 저장소가 따로 필요하다 |
| 처음 설정 | 토큰을 만들어 기기마다 붙여 넣기 | GitHub 앱 만들기, Vercel에 값 2개 입력 (약 10분) | 토큰 만들기, Vercel에 값 2~3개 입력 |
| 휴대폰 | 긴 토큰을 옮겨야 한다 | 버튼 한두 번 | 비밀번호 입력 |
| 관리 | 토큰이 만료되면 모든 기기에서 교체 (무기한은 더 위험) | 정기적으로 바꿀 것이 없다 | 토큰이 만료되면 교체 |

**지키는 방법**
- **주인만**: 서버가 GitHub 사용자 번호를 `jh7004-oss`의 번호와 비교한다. 이름과 달리 번호는 바뀌지 않는다. 이 확인이 뚫려도 저장소 쓰기 권한이 없는 사람의 요청은 GitHub가 거절한다.
- **최소 권한**: 앱 권한은 `Contents`(파일) 읽기와 쓰기 하나이고 `my-blog`에만 설치한다. 서버 코드는 새 `posts/<slug>.md`와 `posts/index.json`만 쓴다.
- **로그인 유지**: 최대 8시간(GitHub 토큰의 수명). 이후 버튼을 누르면 대개 비밀번호 없이 돌아온다. 오래 쓰는 갱신 토큰은 저장하지 않는다. 로그아웃하면 GitHub 토큰도 폐기한다.
- **몰래 보내는 요청(CSRF)**: 쿠키는 `HttpOnly`, `Secure`, `SameSite=Strict`이고, 올리기와 로그아웃은 요청의 `Origin`이 블로그 주소일 때만 받는다. 로그인에는 `state`와 PKCE(가로챈 로그인 코드를 못 쓰게 하는 방법)를 쓴다.
- **반복 시도**: 맞힐 비밀번호가 우리 쪽에 없다. 로그인 시도 제한은 GitHub가 맡는다.
- **이메일**: 커밋 작성자를 GitHub의 공개용 `noreply` 주소로 고정한다.

**남는 위험**
- GitHub의 파일 권한은 폴더 단위로 줄일 수 없다. `posts/` 제한은 우리 서버 코드가 지키므로, 유효한 토큰 자체가 유출되면 만료 전까지 저장소의 다른 파일도 바뀔 수 있다.
- GitHub나 Vercel 계정을 빼앗기면 막을 수 없다. 두 계정에 2단계 인증을 켜 두는 것이 좋다.
- 같은 주소에 있는 웹앱의 코드는 로그인된 동안 올리기를 요청할 수 있다. 출처를 모르는 스크립트를 블로그에 넣지 않는다.
- 올린 글은 나중에 지워도 공개 저장소의 기록에 남는다.

## 4. 사용자가 직접 해야 할 준비 (한 번만)
비밀 값은 직접 입력하고 채팅이나 파일에 적지 않는다. 메뉴 이름은 조금 다를 수 있다.

1. `jh7004-oss` 계정으로 GitHub에 로그인하고 Settings → Developer settings → GitHub Apps → **New GitHub App**을 연다.
2. 다음처럼 입력하고 만든다. 나머지는 그대로 둔다.
   - 이름: `jhri-blog-write` (이미 있으면 다른 이름) / Homepage URL: `https://jhri-blog.vercel.app`
   - Callback URL: `https://jhri-blog.vercel.app/api/write/callback`
   - Expire user authorization tokens: 켜진 그대로 / Webhook의 Active: 끄기
   - Repository permissions → Contents: **Read and write** / 설치 범위: **Only on this account**
3. 앱 화면의 **Install App**에서 **Only select repositories**를 고르고 `my-blog`만 선택해 설치한다.
4. 앱 설정의 **Client ID**를 확인하고 **Generate a new client secret**을 누른다. 비밀 값은 이때만 보이므로 창을 열어 둔다.
5. Vercel의 블로그 프로젝트 → Settings → Environment Variables에 **Production**용으로 넣는다.
   - `GITHUB_CLIENT_ID`: Client ID (종류 Config)
   - `GITHUB_CLIENT_SECRET`: 방금 만든 비밀 값 (종류 Secret)
6. 값은 다음 배포부터 적용된다. 이 페이지를 푸시하기 전에 넣었다면 할 일이 없고, 나중에 넣었다면 Vercel에서 Redeploy를 누른다.

## 5. 화면과 조작
- **구성**: 블로그와 같은 머리말(블로그 이름, 테마 버튼), 제목 "글쓰기", 안내, 제목 칸, 본문 칸, "미리보기"와 "올리기" 버튼, 임시 저장 상태, 알림, "로그아웃", "글 목록으로".
- **로그인 전**: "블로그 주인만 글을 올릴 수 있습니다."와 "GitHub로 로그인"만 보인다. 임시 저장한 글이 있으면 "이 기기에 쓰던 글이 있습니다. 로그인하면 이어서 쓸 수 있습니다."를 더한다.
- **사용법 안내**: "제목과 본문을 쓰고 올리기를 누르세요. 쓰는 동안 이 기기에 자동으로 저장됩니다. 올린 글은 누구나 볼 수 있고, 이 페이지에서는 고치거나 지울 수 없습니다."
- **꾸미기 안내** (접어 둠, "글 꾸미는 방법"): "빈 줄을 넣으면 문단이 나뉩니다. `## 소제목`, `**굵게**`, `- 목록`, `> 인용`, `[글자](https://주소)`를 쓸 수 있습니다."
- **확인 창** (요청에 없던 기능): "이 글을 공개할까요?", 글 제목, "취소", "공개하기". 이 페이지에서 되돌릴 수 없어서 넣는다.
- **미리보기** (요청에 없던 기능): 본문 칸과 바꿔 보여준다. 휴대폰에서 마크다운이 의도대로 나오는지 볼 다른 방법이 없어서 넣는다.
- **임시 저장**: 입력이 0.3초 멈추거나 화면을 떠날 때 저장한다. 새로고침, 로그인 만료, 올리기 실패, 로그아웃 뒤에도 남고, 올리기에 성공했을 때만 지운다. 저장할 수 없으면 "이 브라우저에서는 임시 저장이 되지 않습니다. 나가기 전에 본문을 복사해 두세요."를 계속 보인다. 기기끼리는 옮겨지지 않고, 두 탭에서 쓰면 나중에 저장한 글이 남는다.
- **터치와 크기**: 버튼 높이 44px 이상, 입력 글자 16px 이상(아이폰의 자동 확대 방지). 360px에서 가로 스크롤이 없다. 본문 칸은 최소 40dvh이고 세로로 늘릴 수 있다.
- **키보드와 접근성**: 모든 조작이 Tab, Enter, Space로 되고, 제목 칸의 Enter로는 올라가지 않는다. 칸마다 `<label>`, 알림에 `role="status"`를 쓴다. 오류가 나면 해당 칸으로 포커스를 옮긴다. 명암비는 4.5:1 이상이고, 다크 모드는 블로그에서 고른 테마를 따른다.
- **다른 주소에서 열었을 때**: GitHub Pages에는 서버 기능이 없다. 편집 화면 대신 "글쓰기는 아래 주소에서만 됩니다."와 Vercel 주소의 링크를 보인다.

## 6. 파일 구조
```
apps/write/
  index.html, style.css     화면, 이 화면에만 필요한 모양
  app.js                    로그인 상태, 임시 저장, 미리보기, 올리기
  draft.js                  화면용 순수 함수
  server/post.mjs           글 파일을 만드는 순수 함수
  server/session.mjs        쿠키 암호화와 읽기
  server/github.mjs         GitHub 요청, 한 커밋으로 올리기
  server/handlers.mjs       서버 요청 처리
  dev/server.mjs            가짜 GitHub를 쓰는 확인용 로컬 서버
  *.test.mjs                draft.js와 server/ 테스트 (각 파일 옆)
```

**`apps/write/` 밖에 새로 생기는 파일**: `api/write/login.mjs`, `callback.mjs`, `session.mjs`, `logout.mjs`, `publish.mjs`. Vercel은 루트의 `api/`에 있는 파일만 함수로 만들기 때문이다. 각 파일은 `server/handlers.mjs`의 함수를 연결하는 몇 줄뿐이다. `package.json`이 없어도 ES 모듈로 실행되도록 `.mjs`를 쓴다. `vercel.json`은 만들지 않는다.

**바뀌는 파일** (Embed 단계): `index.html`과 `css/style.css`(9절의 링크), `docs/blog.md`(Vercel 배포와 글쓰기 페이지 설명).

**"자체 완결" 규칙의 예외**: `css/style.css`, `js/theme.js`, `js/markdown.js`를 상대 경로로 그대로 불러온다. 복사하면 미리보기와 실제 글이 달라질 수 있고, 이 페이지는 블로그 없이는 쓸모가 없다. 이 파일들을 고치지는 않는다.

## 7. 코드 설계
**`draft.js`**: `makeSlug(ms)`는 한국 시간으로 `2026-12-25-143012` 형식을 돌려준다(`ms + 9시간`의 `toISOString()` 사용). 한글 제목을 영문으로 바꾸면 어색하고 겹칠 수 있어 시각을 쓴다. `parseDraft(text)`는 `{ title, body, slug }` 또는 `null`(예외 없음, `slug`는 문자열이나 `null`)을 돌려준다.

**`server/post.mjs`**
- `cleanTitle(v)`: 공백과 제어 문자(`/[\s\p{Cc}]+/gu`)를 빈칸 하나로 바꾸고 앞뒤를 자른다. 비었거나 100자를 넘으면 `PostError('bad_title')`.
- `cleanBody(v)`: 줄바꿈을 `\n`으로 통일하고 NUL을 지우고 `toWellFormed()`를 적용한 뒤 끝 공백을 자른다. 앞쪽은 빈 줄만 지운다. 비었거나 10만 자를 넘으면 `PostError('bad_body')`. 두 함수 모두 문자열이 아니면 같은 오류를 낸다.
- `checkSlug(v)`: `/^\d{4}-\d{2}-\d{2}-\d{6}$/`이고 실제 있는 날짜와 시각이어야 한다. 아니면 `PostError('bad_slug')`.
- `buildPost({ slug, title, body })`: `---\ntitle: 제목\ndate: slug 앞 10자\n---\n\n본문\n`. 제목의 앞뒤가 같은 따옴표면 `parsePost`가 벗겨 내므로 `"`로 한 번 더 감싼다. 콜론과 `#`은 그대로 둔다.
- `addSlug(indexText, slug)`: 배열 맨 앞에 넣은 JSON(두 칸 들여쓰기, 끝 줄바꿈). 같은 날짜의 글은 새 글이 위에 온다. 올바른 slug의 배열이 아니면 `PostError('bad_index')`.

**`server/session.mjs`**: `seal(data, secret, purpose)`와 `open(text, secret, purpose)`. `node:crypto`의 AES-256-GCM을 쓰고, 키는 `GITHUB_CLIENT_SECRET`에서 HKDF-SHA256으로 `purpose`(`login`, `session`)별로 만든다. 그래서 비밀 값을 하나 더 만들 필요가 없다. `data.expiresAt`이 지났거나 변조됐으면 `open`은 `null`이다.

**`server/handlers.mjs`**: `createHandlers({ env, fetch, now, config })`가 아래 다섯 함수를 돌려준다. `config` 기본값은 블로그 주소, 저장소와 번호 `1495172408`, 주인 번호 `363516773`, 브랜치 `main`, GitHub 주소들이다. 응답에는 모두 `Cache-Control: no-store`를 넣는다. 토큰, 코드, 쿠키는 기록(log)하지 않는다.

| 요청 | 동작 |
|---|---|
| `GET login` | `state`와 PKCE 값을 봉인해 `__Host-write-login` 쿠키(10분, `SameSite=Lax`)에 넣고 GitHub 로그인으로 보낸다 |
| `GET callback` | `state`를 비교하고 `code`를 토큰으로 바꾼다(`code_verifier`, `redirect_uri`, `repository_id` 포함). `GET /user`의 번호가 주인이면 `{ token, expiresAt }`을 봉인해 `__Host-write-session` 쿠키(`HttpOnly; Secure; SameSite=Strict; Path=/`)에 넣는다. 수명은 `expires_in`과 8시간 중 짧은 쪽에서 5분을 뺀다. 주인이 아니면 토큰을 폐기한다. 로그인 쿠키는 항상 지우고 `/apps/write/`로 보낸다. 실패는 `#login=denied`(취소), `not-owner`, `failed`로 알린다 |
| `GET session` | `{ loggedIn, expiresAt }`. 환경 변수가 없으면 500 `not_configured` |
| `POST logout` | `DELETE /applications/{client_id}/token`으로 폐기하고 쿠키를 지운다. 폐기에 실패해도 쿠키는 지우고 `{ revoked: false }`로 알린다 |
| `POST publish` | 입력 `{ slug, title, body }`. 순서대로 `Origin`(403 `bad_origin`), 세션(401 `login`), JSON 형식과 크기 1MB(400 `bad_request`), 값(400 `PostError` 코드)을 확인하고 올린다. 성공은 200 `{ slug }` |

`logout`도 `Origin`을 확인한다. 정해진 방식이 아닌 요청은 405다.

**`server/github.mjs`의 `publishPost({ api, slug, title, body })`**: 새 글과 목록을 한 커밋에 담아 중간 상태가 없게 한다.
1. `main`의 최신 커밋과 그 트리, 그 커밋 시점의 `posts/index.json`을 읽는다.
2. 목록에 `slug`가 이미 있으면 파일을 비교한다. 내용이 같으면 성공(응답만 잃은 재시도), 다르면 409 `slug_taken`.
3. `base_tree`에 두 파일을 더한 트리를 만들고 커밋한다. 메시지는 `글 추가: <slug>`, `author`와 `committer`는 `jh7004-oss`와 `noreply` 주소다.
4. `main`을 `force: false`로 옮긴다. 그 사이 다른 커밋이 생겨 409나 422가 오면 1번부터 다시 한다(모두 세 번). 끝내 안 되면 409 `conflict`.

GitHub의 401은 쿠키를 지우고 401 `login`, 403과 404는 502 `github_denied`, 나머지와 시간 초과(요청마다 10초)는 502 `github_failed`로 바꾼다.

**`app.js`**
- 시작할 때 `location.origin`이 블로그 주소나 `localhost`가 아니면 5절의 다른 주소 안내만 보인다. 맞으면 `session`을 확인한다.
- 임시 저장 키는 `my-blog-write-draft`. `slug`는 처음 올릴 때 만들어 먼저 저장하고, `github_failed`나 응답 없음처럼 **결과를 모르는 실패**에서만 남긴다. 다시 눌러도 글이 두 번 올라가지 않는다. 그 밖의 오류에서는 `null`로 지워 다음에 새로 만든다.
- 보내는 동안 입력 칸은 읽기 전용, 버튼은 비활성이다. 401이면 글을 둔 채 "로그인이 끝났습니다. 쓴 글은 저장되어 있습니다."와 로그인 버튼을 보인다.
- 오류 문구는 코드별로 두고 모두 "쓴 글은 그대로 있습니다"를 포함한다. `slug_taken`은 "앞서 올린 글이 이미 있습니다. 글 목록을 확인해 주세요", `github_denied`는 "GitHub 앱이 my-blog에 설치되어 있는지 확인해 주세요"를 더한다.
- 미리보기의 `innerHTML`에는 `renderMarkdown` 결과만 넣는다. 블로그 루트 기준인 상대 경로의 `src`와 `href`는 `../../` 기준으로 고치고, 링크는 새 탭으로 연다.
- 성공하면 5초마다 최대 3분 동안 `../../posts/<slug>.md`를 확인한다. 3분이 지나면 "조금 더 걸리고 있습니다. 잠시 후 글 목록을 확인해 주세요"라고 알린다.

## 8. 확인할 항목
**공개 블로그에 올리지 않고 확인** (`node apps/write/dev/server.mjs`, Chrome에서 `http://localhost:8787/apps/write/`). 이 서버는 `127.0.0.1`에서만 열리고 저장소 파일을 보여주되, 로그인과 올리기는 메모리의 가짜 GitHub로 처리한다. 다른 사용자, 401, 403, 충돌, 응답 끊김을 고를 수 있다.
- [ ] `node --test`가 통과한다. 제목의 줄바꿈, 콜론, 따옴표, 이모지와 `---`가 든 본문이 `parsePost`로 다시 읽었을 때 같다. 한국 시간 자정 전후의 날짜가 맞다.
- [ ] 로그인, 쓰기, 미리보기, 올리기, 로그아웃이 되고 커밋 하나에 파일 두 개만 있다. 기존 목록이 그대로 남고 작성자가 `noreply`다.
- [ ] 주인이 아닌 사용자, 틀린 `state`, 변조되거나 만료된 쿠키, 다른 `Origin`, `../`가 든 slug가 서버에서 거절된다.
- [ ] 충돌하면 다시 시도해 두 변경이 모두 남는다. 응답이 끊긴 뒤 다시 올려도 글은 하나다.
- [ ] 새로고침, 401, 실패 뒤에 글이 남는다. `localStorage`를 막으면 안내가 나온다.
- [ ] 본문의 `<script>`와 `javascript:` 링크가 미리보기에서 실행되지 않는다. 화면 코드와 응답에 토큰이 보이지 않는다.
- [ ] 360px과 데스크톱, 라이트와 다크, 키보드만으로 문제가 없고 콘솔 오류가 없다.
- [ ] 저장소에 비밀 값이 없고 6절에 적은 파일만 바뀌었다.

**배포와 실제 계정이 있어야 확인** (사용자와 함께)
- [ ] 로그인하지 않고 `publish`를 부르면 401이다. GitHub Pages 주소에서는 안내가 나온다.
- [ ] 실제 휴대폰에서 로그인하고 로그아웃할 수 있다. 가능하면 다른 GitHub 계정이 거절되는지 본다.
- [ ] 사용자가 실제로 공개할 첫 글을 올려 커밋 작성자, 두 주소의 반영과 걸린 시간을 확인한다. 시험 글은 올리지 않는다.

## 9. 첫 화면에 넣을 링크
카드 대신 첫 화면 맨 아래에 작은 "글쓰기" 링크(`apps/write/`)를 넣는다. 방문자가 쓸 수 없는 도구라서 웹앱 카드로 소개하면 혼란스럽다. 링크가 보여도 주인만 로그인할 수 있다.

## 10. 제외한 것
- **글 수정과 삭제**: 목록, 불러오기, 덮어쓰기 방지까지 필요해 크기가 두 배쯤 된다. 다음 단계로 추천한다. 그동안은 Claude에게 부탁하거나 GitHub에서 고친다.
- **이미지 올리기**: 사진 크기 줄이기와 위치 정보 지우기가 필요하다. 지금은 인터넷 주소가 있는 이미지만 넣을 수 있다.
- 요약과 태그 입력, 날짜와 파일 이름 직접 정하기, 예약 글, 기기 간 임시 저장, 서식 버튼, 여러 명의 글쓴이

## 11. 사용자가 정할 것
1. **로그인 방식**: 추천은 ② GitHub 로그인이다. 4절의 준비를 직접 해야 한다.
2. **첫 화면의 "글쓰기" 링크**: 추천은 맨 아래에 작게 넣기다. 원하지 않으면 빼고 즐겨찾기로 연다.
