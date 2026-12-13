import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from '../js/markdown.js';

// 줄바꿈 위치는 화면에 영향을 주지 않으므로 태그 사이의 줄바꿈은 무시하고 비교한다.
const compact = (html) => html.replace(/>\n+/g, '>').replace(/\n+</g, '<');

function check(name, cases) {
  test(name, () => {
    for (const [source, expected] of cases) {
      assert.equal(compact(renderMarkdown(source)), expected, `원문: ${JSON.stringify(source)}`);
    }
  });
}

check('제목', [
  ['# 하나', '<h1 id="하나">하나</h1>'],
  ['### 셋 ###', '<h3 id="셋">셋</h3>'],
  ['## C#', '<h2 id="c">C#</h2>'],
  ['## 같은 제목\n## 같은 제목\n## 같은 제목', '<h2 id="같은-제목">같은 제목</h2><h2 id="같은-제목-1">같은 제목</h2><h2 id="같은-제목-2">같은 제목</h2>'],
  ['#태그', '<p>#태그</p>'],
]);

check('문단과 줄바꿈', [
  ['가\n나\n\n다', '<p>가\n나</p><p>다</p>'],
  ['가  \n나', '<p>가<br>나</p>'],
  ['가\\\n나', '<p>가<br>나</p>'],
  ['가\r\n\r\n나', '<p>가</p><p>나</p>'],
  ['', ''],
]);

check('강조', [
  ['**굵게**는 *기울임*과 ~~취소~~', '<p><strong>굵게</strong>는 <em>기울임</em>과 <del>취소</del></p>'],
  ['**"인용"**은', '<p><strong>&quot;인용&quot;</strong>은</p>'],
  ['__굵게__ _기울임_은', '<p><strong>굵게</strong> <em>기울임</em>은</p>'],
  ['***둘 다***', '<p><em><strong>둘 다</strong></em></p>'],
  ['**가 *나***', '<p><strong>가 <em>나</em></strong></p>'],
  ['*가 **나***', '<p><em>가 <strong>나</strong></em></p>'],
  ['***가** 나*', '<p><em><strong>가</strong> 나</em></p>'],
  ['***가* 나**', '<p><strong><em>가</em> 나</strong></p>'],
  ['snake_case_name, 2 * 3 * 4, **안 닫힘', '<p>snake_case_name, 2 * 3 * 4, **안 닫힘</p>'],
  ['\\*별표\\*', '<p>*별표*</p>'],
  ['**`a**b`**', '<p><strong><code>a**b</code></strong></p>'],
]);

check('링크와 이미지', [
  ['[글](https://a.com/x_y_z "제목")', '<p><a href="https://a.com/x_y_z" title="제목">글</a></p>'],
  ['[위키](https://a.com/b_(c)) 끝', '<p><a href="https://a.com/b_(c)">위키</a> 끝</p>'],
  ['[**굵게**](#절)', '<p><a href="#절"><strong>굵게</strong></a></p>'],
  ['[상대](post.html?slug=a&b=c)', '<p><a href="post.html?slug=a&amp;b=c">상대</a></p>'],
  ['![설명](images/a.png)', '<p><img src="images/a.png" alt="설명" loading="lazy"></p>'],
  ['[![설명](a.png)](b.html)', '<p><a href="b.html"><img src="a.png" alt="설명" loading="lazy"></a></p>'],
  ['주소는 https://a.com/x_y. 끝', '<p>주소는 <a href="https://a.com/x_y">https://a.com/x_y</a>. 끝</p>'],
  ['(https://a.com)', '<p>(<a href="https://a.com">https://a.com</a>)</p>'],
  ['<mailto:a@b.c>', '<p><a href="mailto:a@b.c">a@b.c</a></p>'],
  ['[괄호]만 있음', '<p>[괄호]만 있음</p>'],
]);

check('목록', [
  ['- 가\n- 나', '<ul><li>가</li><li>나</li></ul>'],
  ['3. 가\n4. 나', '<ol start="3"><li>가</li><li>나</li></ol>'],
  ['- 가\n\n- 나', '<ul><li><p>가</p></li><li><p>나</p></li></ul>'],
  ['- 가\n  - 나\n    - 다\n- 라', '<ul><li>가<ul><li>나<ul><li>다</li></ul></li></ul></li><li>라</li></ul>'],
  ['- 가\n    - 나\n        - 다', '<ul><li>가<ul><li>나<ul><li>다</li></ul></li></ul></li></ul>'],
  ['1. 가\n  - 나\n    - 다\n2. 라', '<ol><li>가<ul><li>나<ul><li>다</li></ul></li></ul></li><li>라</li></ol>'],
  ['- 가\n\t- 나', '<ul><li>가<ul><li>나</li></ul></li></ul>'],
  ['- 가\n\n  문단', '<ul><li><p>가</p><p>문단</p></li></ul>'],
  ['- 가\n  ```\n  x\n\n    y\n  ```\n- 나', '<ul><li>가<pre><code>x\n\n  y</code></pre></li><li>나</li></ul>'],
  ['- 가\n이어짐\n\n끝', '<ul><li>가\n이어짐</li></ul><p>끝</p>'],
  ['설명\n- 가', '<p>설명</p><ul><li>가</li></ul>'],
  ['- 가\n\n1. 나', '<ul><li>가</li></ul><ol><li>나</li></ol>'],
  ['2026. 12. 14. 맑음', '<p>2026. 12. 14. 맑음</p>'],
  ['-', '<ul><li></li></ul>'],
]);

check('인용과 구분선', [
  ['> 가\n> 나\n\n다', '<blockquote><p>가\n나</p></blockquote><p>다</p>'],
  ['> 가\n>> 나', '<blockquote><p>가</p><blockquote><p>나</p></blockquote></blockquote>'],
  ['> - 가\n> - 나', '<blockquote><ul><li>가</li><li>나</li></ul></blockquote>'],
  ['가\n\n---\n\n* * *', '<p>가</p><hr><hr>'],
]);

check('코드', [
  ['`**a** <b>`', '<p><code>**a** &lt;b&gt;</code></p>'],
  ['`` a`b ``', '<p><code>a`b</code></p>'],
  ['```js\n# a\n\n- **b** <i>\n```', '<pre><code class="language-js"># a\n\n- **b** &lt;i&gt;</code></pre>'],
  ['````\n```\n````', '<pre><code>```</code></pre>'],
  ['~~~\n\ta\n~~~', '<pre><code>\ta</code></pre>'],
  ['```\n안 닫힘', '<pre><code>안 닫힘</code></pre>'],
]);

check('표', [
  ['| 가 | 나 | 다 |\n|---|:-:|--:|\n| 1 | **2** | 3 |', '<div class="table-wrap"><table><thead><tr><th>가</th><th class="align-center">나</th><th class="align-right">다</th></tr></thead><tbody><tr><td>1</td><td class="align-center"><strong>2</strong></td><td class="align-right">3</td></tr></tbody></table></div>'],
  ['가 | 나\n--- | ---\n`a|b` | c\\|d\n끝', '<div class="table-wrap"><table><thead><tr><th>가</th><th>나</th></tr></thead><tbody><tr><td><code>a|b</code></td><td>c|d</td></tr><tr><td>끝</td><td></td></tr></tbody></table></div>'],
  ['가 | 나', '<p>가 | 나</p>'],
]);

check('이스케이프', [
  ['<script>alert(1)</script>', '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>'],
  ['# <img src=x onerror=a>', '<h1 id="section">&lt;img src=x onerror=a&gt;</h1>'.replace('section', 'img-srcx-onerrora')],
  ['[a](javascript:alert)', '<p>a</p>'],
  ['[a](JaVaScRiPt:alert)', '<p>a</p>'],
  ['[a](<java\tscript:alert>)', '<p>a</p>'],
  ['[a](data:text/html,x)', '<p>a</p>'],
  ['![a](javascript:x)', '<p>a</p>'],
  ['[a](javascript&#58;x)', '<p><a href="javascript&amp;#58;x">a</a></p>'],
  ['[a](b"onclick="x)', '<p><a href="b&quot;onclick=&quot;x">a</a></p>'],
  ['![a"b](c.png)', '<p><img src="c.png" alt="a&quot;b" loading="lazy"></p>'],
  ['```"><script>\nx\n```', '<pre><code class="language-&quot;&gt;&lt;script&gt;">x</code></pre>'],
  ['A & B &copy; &lt;', '<p>A &amp; B &copy; &lt;</p>'],
]);

test('비정상적으로 긴 입력도 빨리 끝난다', () => {
  const started = performance.now();
  for (const piece of ['*a ', '[', '`a', '**a *b ', '_', '[a](', '~~a ', '<', '(', '- ', '| a ']) {
    renderMarkdown(piece.repeat(2000));
  }
  assert.ok(performance.now() - started < 5000);
});
