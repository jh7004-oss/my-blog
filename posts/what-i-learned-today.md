---
title: 오늘 배운 것
date: 2026-12-14
description: 클로드 코드로 블로그를 만들면서 알게 된 HTML, CSS, JavaScript의 역할을 정리했습니다.
tags: 배움, HTML, CSS, JavaScript
---

오늘 클로드 코드와 함께 이 블로그를 만들었습니다. 프레임워크 없이 HTML, CSS, JavaScript만 썼더니 셋이 각자 무슨 일을 하는지 잘 보였습니다. 잊어버리기 전에 간단히 정리합니다.

| 언어 | 역할 | 이 블로그에서 하는 일 |
| --- | --- | --- |
| HTML | 구조 | 제목, 글 목록, 본문이 들어갈 자리를 만든다 |
| CSS | 모양 | 글자 크기, 여백, 색을 정한다 |
| JavaScript | 동작 | 글을 불러오고 버튼에 반응한다 |

## HTML은 구조를 만든다

HTML은 화면에 무엇이 있는지를 적습니다. 태그로 "이것은 제목", "이것은 버튼"이라고 알려 주는 방식입니다.

```html
<h1 class="page-title">글 목록</h1>
<ul class="post-list"></ul>
```

이 블로그의 첫 화면에 실제로 있는 코드입니다. 목록을 뜻하는 `<ul>`이 비어 있는데, 이 빈자리는 나중에 JavaScript가 채웁니다.

## CSS는 모양을 정한다

CSS는 HTML로 만든 요소가 어떻게 보일지를 정합니다. 같은 HTML이라도 CSS에 따라 전혀 다른 화면이 됩니다.

```css
:root {
  --bg: light-dark(#ffffff, #15181b);
}

body {
  background: var(--bg);
}
```

다크 모드의 원리도 여기에 있었습니다. 라이트 모드와 다크 모드의 색을 한 쌍으로 적어 두면 브라우저가 상황에 맞는 색을 고릅니다. 휴대폰과 컴퓨터에서 화면 배치가 달라지는 것도 CSS가 하는 일입니다.

## JavaScript는 동작을 맡는다

JavaScript는 페이지가 열린 뒤에 일어나는 일을 처리합니다. 이 블로그에서는 크게 두 가지를 합니다.

- 마크다운 파일을 불러와 HTML로 바꾼 뒤 화면에 넣습니다.
- 다크 모드 버튼을 누르면 테마를 바꾸고, 그 선택을 기억합니다.

```js
button.addEventListener('click', () => {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  root.dataset.theme = next;
});
```

버튼을 누르면 실행되는 코드를 짧게 줄인 것입니다. JavaScript는 테마 이름만 바꾸고, 실제 색은 CSS가 바꿉니다.

## 셋이 함께 일하는 순서

글 하나를 열면 이런 일이 차례로 일어납니다.

1. HTML이 제목과 본문이 들어갈 빈자리를 만듭니다.
2. CSS가 그 자리의 글꼴, 여백, 색을 정합니다.
3. JavaScript가 마크다운 파일을 읽어 빈자리를 채웁니다.

## 한 줄 정리

> HTML은 구조, CSS는 모양, JavaScript는 동작.

역할이 나뉘어 있어서 고칠 곳을 찾기도 쉽습니다. 색이 마음에 들지 않으면 CSS를, 버튼이 동작하지 않으면 JavaScript를 먼저 보면 됩니다.
