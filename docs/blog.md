# 블로그 관리 규칙

블로그 자체(글, 목록·상세 페이지, 마크다운 변환)에 적용한다. `apps/` 안의 웹앱에는 `CLAUDE.md`의 웹앱 규칙을 적용한다.

마크다운 파일을 읽어 블로그 웹사이트로 보여주는 정적 사이트. 브라우저가 `.md` 파일을 `fetch`로 불러와 HTML로 변환한다.

## 핵심 제약

- HTML, CSS, JavaScript만 사용한다. 프레임워크, CSS 라이브러리, 런타임 npm 패키지, CDN 스크립트를 추가하지 않는다.
- 빌드 단계가 없다. 저장소의 파일을 그대로 정적 호스팅에 올리면 동작해야 한다.
- 마크다운 파서도 직접 구현한다. 외부 라이브러리가 필요해 보이면 먼저 사용자에게 확인한다.

## 구조

```
index.html          글 목록
post.html           글 상세 (post.html?slug=hello-world)
css/style.css       전체 스타일, 색상 변수
js/markdown.js      마크다운 → HTML 변환 (DOM에 의존하지 않는 순수 함수)
js/posts.js         글 목록·본문 불러오기, front matter 파싱
js/theme.js         다크 모드 전환
js/index.js         목록 페이지 진입점
js/post.js          상세 페이지 진입점
posts/index.json    글 slug 목록
posts/<slug>.md     글 본문
images/             글에 쓰는 이미지, 파비콘
tests/              Node.js 내장 테스트 (설치할 패키지 없음)
apps/write/         글쓰기 페이지와 서버 코드 (블로그 주인만 로그인)
api/write/          글쓰기 페이지의 Vercel 함수. apps/write/server/를 연결만 한다
```

블로그 이름은 `index.html`, `post.html`, `apps/write/index.html`의 `<title>`과 `.site-title`에 있다. 바꿀 때는 세 파일을 모두 고친다.

## 실행

`file://`로 열면 `fetch`와 ES 모듈이 막히므로 로컬 서버가 필요하다. 이 PC에는 Node.js가 있고 Python은 없다.

```
npx http-server -c-1
```

`http://localhost:8080`에서 확인한다. 개발용 도구일 뿐이므로 `package.json`에 추가하지 않는다.

## 배포

`main`에 push하면 Vercel(https://jhri-blog.vercel.app)과 GitHub Pages(https://jh7004-oss.github.io/my-blog/)에 모두 반영된다. 글쓰기 페이지는 서버 기능이 필요해 Vercel 주소에서만 된다.

글쓰기 페이지는 Vercel 환경 변수 `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`을 쓴다. 값을 저장소에 적지 않는다. 바꾸면 Vercel에서 다시 배포해야 적용된다. Vercel 주소, 저장소, 주인 계정이 바뀌면 `apps/write/server/handlers.mjs`의 `CONFIG`와 `apps/write/app.js`의 `BLOG_ORIGIN`, `apps/write/index.html`의 안내 주소도 고친다.

`.nojekyll`을 지우지 않는다. 없으면 GitHub가 front matter가 있는 `.md`를 HTML로 바꿔 버려 글을 불러올 수 없다.

## 글 추가

글쓰기 페이지(https://jhri-blog.vercel.app/apps/write/)에서 올리면 아래 두 단계가 한 커밋으로 처리된다. 이 커밋은 GitHub에 바로 생기므로, PC에서 작업하기 전에 `git pull`로 먼저 받아 온다.

직접 추가할 때:

1. `posts/<slug>.md`를 만든다. slug는 영문 소문자, 숫자, 하이픈만 쓴다.
2. `posts/index.json` 배열에 slug를 추가한다. 브라우저는 폴더 안의 파일 목록을 읽을 수 없으므로, 빠뜨리면 목록에 나오지 않는다.

```markdown
---
title: 글 제목
date: 2026-01-31
description: 목록에 보일 한 줄 요약
tags: 일상, 개발
---

본문
```

본문의 이미지와 링크 경로는 글 파일이 아니라 `post.html` 기준이다. 이미지는 `images/파일이름`, 다른 글은 `post.html?slug=<slug>`로 쓴다.

`title`과 `date`는 필수다. 제목, 날짜 등은 front matter에만 두고 `index.json`에 중복해서 적지 않는다. 목록은 날짜 내림차순으로 정렬한다.

## 글 수정과 삭제

글쓰기 페이지의 "올린 글 고치기·지우기"에서 한다. 제목과 본문만 바뀌고 날짜, 주소, 요약, 태그는 그대로다. 요약과 태그를 바꾸려면 `posts/<slug>.md`를 직접 고친다. 새 글과 마찬가지로 GitHub에 바로 커밋되므로, PC에서 작업하기 전에 `git pull`로 받아 온다.

직접 지울 때는 `posts/<slug>.md`와 `posts/index.json`의 slug를 함께 지운다. 그 글로 가는 링크가 다른 글에 있는지 `posts/`에서 찾아본다.

지운 글을 되살릴 때:

1. `git log --diff-filter=D --oneline -- posts/`로 지운 커밋을 찾는다. 글쓰기 페이지에서 지운 커밋의 메시지는 `글 삭제: <slug>`다.
2. `git restore --source=<지운 커밋>^ -- posts/<slug>.md`로 파일을 되돌리고, `posts/index.json`에 slug를 다시 넣는다.

고치기 전 내용은 `git log -p -- posts/<slug>.md`로 본다. 지우거나 고쳐도 예전 내용은 공개 저장소의 기록에 남으므로, 알려지면 안 되는 내용은 처음부터 올리지 않는다.

## 마크다운 변환

- 지원 문법: 제목, 문단, 굵게, 기울임, 취소선, 링크, 이미지, 순서 있는/없는 목록(중첩 포함), 인용, 인라인 코드, 코드 블록, 표, 구분선
- 원문의 HTML은 이스케이프한다. 링크와 이미지 URL은 `http:`, `https:`, `mailto:`, 상대 경로, `#` 앵커만 허용한다.
- CommonMark와 일부러 다르게 한 점: 하위 목록은 두 칸만 들여 써도 인정하고, 목록 번호는 세 자리까지만 인정한다(`2026. 12. 14.` 같은 날짜 때문). 들여쓰기 코드 블록과 밑줄식 제목(`===`)은 지원하지 않는다.
- 코드 블록과 인라인 코드 안에서는 다른 문법을 해석하지 않는다.
- URL의 `slug`는 `fetch` 경로에 쓰기 전에 `/^[a-z0-9-]+$/`로 검증한다.

## 디자인

- 깔끔하고 읽기 좋은 것이 최우선이다. 장식보다 여백과 글자 크기 차이로 위계를 만든다.
- 본문은 최대 너비 약 680px, 글자 크기 16~18px, 줄 간격 1.7 이상. 글꼴은 한글이 잘 보이는 시스템 글꼴을 쓴다.
- 한글 줄바꿈은 `word-break: keep-all`과 `overflow-wrap: anywhere`를 함께 쓴다.
- **다크 모드**: 색상은 모두 `:root`의 CSS 변수에 `light-dark(라이트, 다크)`로 정의하고 다른 곳에 직접 적지 않는다. 기본은 시스템 설정(`prefers-color-scheme`)을 따르고, 사용자가 버튼으로 바꾸면 `<html data-theme>`과 `localStorage`에 저장한다. 첫 화면이 깜빡이지 않도록 `<head>`의 짧은 인라인 스크립트로 테마를 먼저 적용한다.
- **모바일**: 모바일 스타일을 기본으로 쓰고 `min-width` 미디어 쿼리로 확장한다. 360px 너비에서 페이지에 가로 스크롤이 없어야 한다. 코드 블록과 표는 자기 영역 안에서만 스크롤하고, 이미지는 `max-width: 100%`로 둔다.
- **접근성**: 시맨틱 태그를 쓰고, 두 테마 모두 본문 명암비 4.5:1 이상을 지킨다. 키보드 포커스가 보여야 한다.

## 코드 규칙

- ES 모듈(`<script type="module">`)과 `const`/`let`을 쓴다. 전역 변수를 만들지 않는다.
- 링크와 `fetch` 경로는 상대 경로로 쓴다. GitHub Pages처럼 하위 경로에 배포해도 동작해야 한다.
- `innerHTML`에는 `markdown.js`의 변환 결과만 넣는다. 제목, 태그 등은 `textContent`로 넣는다.
- 글이 없거나 불러오지 못하면 빈 화면 대신 안내 메시지를 보여준다.
- 화면 문구는 한국어로 쓰고 `<html lang="ko">`를 지정한다.

## 변경 후 확인

- `node --test`를 실행한다. 파서 문법, HTML 이스케이프, `posts/`에 있는 모든 글의 front matter를 검사한다.
- 목록과 상세 페이지를 브라우저에서 열어 콘솔 오류가 없는지 확인한다.
- 화면을 바꿨다면 라이트/다크 모드와 360px/데스크톱 너비를 모두 확인한다.
- 파서를 바꿨다면 `tests/markdown.test.mjs`에 해당 사례를 추가한다.
- `css/style.css`, `js/theme.js`, `js/markdown.js`, `js/posts.js`는 글쓰기 페이지도 불러온다. `js/posts.js`의 머리 부분 해석을 바꾸면 `apps/write/server/post.mjs`의 `HEAD`, `TITLE_LINE`도 맞춘다. 바꿨다면 `node apps/write/dev/server.mjs`를 켜고 `http://localhost:8787/apps/write/`도 확인한다. 이 서버는 가짜 GitHub를 쓰므로 실제 글이 올라가지 않는다.
