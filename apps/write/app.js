// 로그인 상태, 임시 저장, 미리보기, 올리기. 글을 다듬는 규칙은 서버와 같은 server/post.mjs를 쓴다.

import { renderMarkdown } from '../../js/markdown.js';
import { makeSlug, parseDraft } from './draft.js';
import { cleanBody, cleanTitle } from './server/post.mjs';

const BLOG_ORIGIN = 'https://jhri-blog.vercel.app';
const API = '../../api/write/';
const STORAGE_KEY = 'my-blog-write-draft';
const SAVE_DELAY_MS = 300;
const PUBLISH_TIMEOUT_MS = 60_000;
const CHECK_INTERVAL_MS = 5000;
const CHECK_LIMIT_MS = 3 * 60 * 1000;

const LOGIN_MESSAGES = {
  denied: '로그인을 취소했습니다.',
  'not-owner': '블로그 주인의 GitHub 계정이 아닙니다. GitHub에서 계정을 바꾼 뒤 다시 로그인해 주세요.',
  failed: '로그인하지 못했습니다. 다시 시도해 주세요. 계속 안 되면 GitHub 앱과 Vercel의 설정을 확인해 주세요.',
};
const NOT_CONFIGURED = '서버에 GitHub 앱 정보가 없습니다. Vercel의 환경 변수를 확인해 주세요.';
const KEPT = '쓴 글은 그대로 있습니다.';
const PUBLISH_MESSAGES = {
  bad_title: `제목을 1자 이상 100자 이하로 써 주세요. ${KEPT}`,
  bad_body: `본문을 1자 이상 10만 자 이하로 써 주세요. ${KEPT}`,
  bad_slug: `글 주소를 만들지 못했습니다. 다시 올려 주세요. ${KEPT}`,
  bad_request: `서버가 글을 읽지 못했습니다. 다시 올려 주세요. ${KEPT}`,
  bad_origin: `이 주소에서는 글을 올릴 수 없습니다. ${KEPT}`,
  bad_index: `글 목록 파일(posts/index.json)이 잘못되어 있어 올리지 못했습니다. ${KEPT}`,
  not_configured: `${NOT_CONFIGURED} ${KEPT}`,
  slug_taken: `앞서 올린 글이 이미 있습니다. 글 목록을 확인해 주세요. ${KEPT}`,
  conflict: `다른 변경과 겹쳐서 올리지 못했습니다. 잠시 후 다시 올려 주세요. ${KEPT}`,
  github_denied: `GitHub가 거절했습니다. GitHub 앱이 my-blog에 설치되어 있는지 확인해 주세요. ${KEPT}`,
  github_failed: `올라갔는지 확인하지 못했습니다. 다시 올려 주세요. 이미 올라갔어도 글이 두 번 올라가지 않습니다. ${KEPT}`,
};
const UNKNOWN_RESULT = 'github_failed';
// 앞서 결과를 몰랐던 글이 올라갔는지 이 오류로는 알 수 있으므로 slug를 새로 만들어도 된다.
const SETTLING_CODES = ['slug_taken', 'conflict', 'bad_slug'];

const $ = (id) => document.getElementById(id);
const titleField = $('postTitle');
const bodyField = $('postBody');
const preview = $('bodyPreview');
const notice = $('noticeText');
const confirmDialog = $('confirmDialog');

let slug = null; // 올렸는지 모르는 글의 slug. 다시 올릴 때 같은 값을 써서 두 번 올라가지 않게 한다.
let canStore = true;
let saveTimer = null;
let watchId = 0;

function notify(...content) {
  notice.replaceChildren(...content);
}

// 임시 저장

function loadDraft() {
  try {
    return parseDraft(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

const hasText = (draft) => Boolean(draft && (draft.title.trim() || draft.body.trim()));

const draftText = () => JSON.stringify({ title: titleField.value, body: bodyField.value, slug });

function saveDraft() {
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    localStorage.setItem(STORAGE_KEY, draftText());
    canStore = true;
  } catch {
    canStore = false;
  }
  $('draftStatus').textContent = canStore ? '이 기기에 저장했습니다.' : '';
  // 같은 글을 다시 넣으면 화면 낭독기가 저장할 때마다 되풀이해 읽을 수 있다.
  const warning = canStore ? '' : '이 브라우저에서는 임시 저장이 되지 않습니다. 나가기 전에 본문을 복사해 두세요.';
  if ($('saveWarning').textContent !== warning) $('saveWarning').textContent = warning;
}

function clearDraft() {
  try {
    // 올리는 동안 다른 탭에서 저장한 글은 지우지 않는다.
    if (localStorage.getItem(STORAGE_KEY) === draftText()) localStorage.removeItem(STORAGE_KEY);
  } catch {
    // 저장소를 쓸 수 없으면 지울 것도 없다.
  }
  titleField.value = '';
  bodyField.value = '';
  slug = null;
  clearTimeout(saveTimer);
  saveTimer = null;
  $('draftStatus').textContent = '';
}

// 바뀐 것이 없을 때 저장하면 다른 탭에서 나중에 쓴 글을 덮어쓴다.
function savePending() {
  if (saveTimer !== null) saveDraft();
}

for (const field of [titleField, bodyField]) {
  field.addEventListener('input', () => {
    field.removeAttribute('aria-invalid');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveDraft, SAVE_DELAY_MS);
  });
}
addEventListener('pagehide', savePending);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') savePending();
});

// 화면 바꾸기

function showSignedOut() {
  $('postEditor').hidden = true;
  $('logoutButton').hidden = true;
  $('signedOut').hidden = false;
  $('loginForm').hidden = false;
  $('draftNote').hidden = !hasText(loadDraft());
}

function showEditor() {
  const draft = loadDraft();
  if (draft) {
    titleField.value = draft.title;
    bodyField.value = draft.body;
    slug = draft.slug;
  }
  saveDraft(); // 임시 저장이 되는지 쓰기 전에 알려 준다.
  $('draftStatus').textContent = canStore && hasText(draft) ? '이 기기에 저장한 글을 불러왔습니다.' : '';
  $('postEditor').hidden = false;
  $('logoutButton').hidden = false;
}

// 쓰던 글은 화면에 둔 채 로그인 버튼을 보인다.
function showLoginExpired() {
  $('publishButton').hidden = true;
  $('logoutButton').hidden = true;
  $('loginForm').hidden = false;
  $('loginButton').focus();
  notify(canStore
    ? '로그인이 끝났습니다. 쓴 글은 저장되어 있습니다.'
    : '로그인이 끝났습니다. 쓴 글은 저장되지 않았으니 로그인하기 전에 본문을 복사해 두세요.');
}

function setBusy(busy) {
  titleField.readOnly = busy;
  bodyField.readOnly = busy;
  for (const id of ['previewButton', 'publishButton', 'logoutButton']) $(id).disabled = busy;
}

// 미리보기

// 글의 상대 경로는 post.html 기준이므로 이 페이지에서도 열리게 고친다.
function fixAddress(element, attribute) {
  try {
    element.setAttribute(attribute, new URL(element.getAttribute(attribute), new URL('../../post.html', location.href)).href);
  } catch {
    // 해석할 수 없는 주소는 그대로 둔다.
  }
}

function renderPreview() {
  // template 안에서는 이미지를 불러오지 않으므로, 주소를 고친 뒤 화면에 넣는다.
  const template = document.createElement('template');
  template.innerHTML = renderMarkdown(bodyField.value);
  for (const image of template.content.querySelectorAll('img')) fixAddress(image, 'src');
  for (const link of template.content.querySelectorAll('a:not([href^="#"])')) {
    fixAddress(link, 'href');
    link.target = '_blank';
    link.rel = 'noopener';
  }
  preview.replaceChildren(template.content);
}

function setPreview(on) {
  if (on) renderPreview();
  preview.hidden = !on;
  bodyField.hidden = on;
  $('previewButton').textContent = on ? '계속 쓰기' : '미리보기';
  const shown = on ? preview : bodyField;
  if (shown.getBoundingClientRect().top < 0) shown.scrollIntoView();
}

$('previewButton').addEventListener('click', () => setPreview(preview.hidden));

// 올리기

function showPublishError(code) {
  if (code === 'login') {
    showLoginExpired();
    return;
  }
  notify(PUBLISH_MESSAGES[code]);
  const field = { bad_title: titleField, bad_body: bodyField }[code];
  if (!field) return;
  if (field === bodyField) setPreview(false);
  field.setAttribute('aria-invalid', 'true');
  field.focus();
}

function askToPublish() {
  try {
    $('confirmTitle').textContent = cleanTitle(titleField.value);
    cleanBody(bodyField.value);
  } catch (error) {
    showPublishError(error.code);
    return;
  }
  notify();
  confirmDialog.showModal();
}

// 성공하면 null, 실패하면 오류 코드를 돌려준다. 정해진 답이 아니면 결과를 모르는 것으로 본다.
async function sendPost(post) {
  try {
    const response = await fetch(`${API}publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(post),
      signal: AbortSignal.timeout(PUBLISH_TIMEOUT_MS),
    });
    const result = await response.json();
    if (response.ok && result.slug === post.slug) return null;
    return result.error === 'login' || Object.hasOwn(PUBLISH_MESSAGES, result.error) ? result.error : UNKNOWN_RESULT;
  } catch {
    return UNKNOWN_RESULT;
  }
}

async function publish() {
  const isRetry = slug !== null;
  slug ??= makeSlug(Date.now());
  saveDraft();
  const post = { slug, title: titleField.value, body: bodyField.value };
  watchId += 1;
  setBusy(true);
  notify('올리는 중입니다.');
  const code = await sendPost(post);
  setBusy(false);
  if (document.activeElement === document.body) $('publishButton').focus();

  if (code === null) {
    clearDraft();
    setPreview(false);
    notify('올렸습니다. 블로그에 나타날 때까지 보통 1~2분 걸립니다.');
    watchPost(post);
    return;
  }
  const mayBePublished = code === UNKNOWN_RESULT || (isRetry && !SETTLING_CODES.includes(code));
  if (!mayBePublished) {
    slug = null;
    saveDraft();
  }
  showPublishError(code);
}

async function isPublic(postSlug) {
  try {
    return (await fetch(`../../posts/${postSlug}.md`, { method: 'HEAD', cache: 'no-store' })).ok;
  } catch {
    return false;
  }
}

async function watchPost(post) {
  watchId += 1;
  const id = watchId;
  const deadline = Date.now() + CHECK_LIMIT_MS;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, CHECK_INTERVAL_MS));
    const found = id === watchId && (await isPublic(post.slug));
    if (id !== watchId) return;
    if (found) {
      const link = document.createElement('a');
      link.href = `../../post.html?slug=${post.slug}`;
      link.textContent = cleanTitle(post.title);
      notify('이제 볼 수 있습니다: ', link);
      return;
    }
  }
  notify('조금 더 걸리고 있습니다. 잠시 후 글 목록을 확인해 주세요.');
}

$('publishButton').addEventListener('click', askToPublish);
$('cancelButton').addEventListener('click', () => confirmDialog.close());
$('confirmButton').addEventListener('click', () => {
  confirmDialog.close();
  publish();
});

// Enter를 누르고 있으면 버튼이 되풀이해 눌려 확인 창이 저절로 넘어간다.
document.addEventListener('keydown', (event) => {
  if (event.repeat && event.key === 'Enter' && event.target !== bodyField) event.preventDefault();
});

// 로그아웃

$('logoutButton').addEventListener('click', async () => {
  savePending();
  watchId += 1;
  setBusy(true);
  let result;
  try {
    const response = await fetch(`${API}logout`, { method: 'POST' });
    if (response.ok) result = await response.json();
  } catch {
    // 아래에서 알린다.
  }
  setBusy(false);
  if (!result) {
    notify('로그아웃하지 못했습니다. 다시 시도해 주세요.');
    $('logoutButton').focus();
    return;
  }
  showSignedOut();
  $('loginButton').focus();
  notify(result.revoked
    ? '로그아웃했습니다.'
    : '로그아웃했습니다. GitHub의 로그인 정보는 바로 지우지 못했지만 늦어도 8시간 안에 만료됩니다.');
});

// 시작

function takeLoginResult() {
  const reason = location.hash.match(/^#login=([a-z-]+)$/)?.[1];
  if (!reason) return '';
  history.replaceState(null, '', location.pathname);
  return Object.hasOwn(LOGIN_MESSAGES, reason) ? LOGIN_MESSAGES[reason] : '';
}

async function start() {
  if (location.origin !== BLOG_ORIGIN && location.hostname !== 'localhost') {
    $('otherAddress').hidden = false;
    return;
  }
  const loginMessage = takeLoginResult();
  notify('로그인 상태를 확인하는 중입니다.');
  let session;
  try {
    session = await (await fetch(`${API}session`, { cache: 'no-store' })).json();
  } catch {
    // 아래에서 알린다.
  }
  if (typeof session?.loggedIn !== 'boolean') {
    notify(session?.error === 'not_configured'
      ? NOT_CONFIGURED
      : '로그인 상태를 확인하지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요.');
    return;
  }
  notify(loginMessage);
  if (session.loggedIn) showEditor();
  else showSignedOut();
}

start();
