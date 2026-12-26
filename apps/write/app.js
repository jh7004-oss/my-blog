// 로그인 상태, 임시 저장, 미리보기, 글 올리기와 고치기, 지우기.
// 글을 다듬는 규칙은 서버와 같은 server/post.mjs를, 글을 읽는 규칙은 블로그와 같은 js/posts.js를 쓴다.

import { renderMarkdown } from '../../js/markdown.js';
import { formatDate, parsePost } from '../../js/posts.js';
import { makeSlug, parseDraft, parseEditDraft } from './draft.js';
import { cleanBody, cleanTitle, tidyBody, tidyTitle } from './server/post.mjs';

const BLOG_ORIGIN = 'https://jhri-blog.vercel.app';
const API = '../../api/write/';
const STORAGE_KEY = 'my-blog-write-draft';
const EDIT_STORAGE_KEY = 'my-blog-write-edit';
const SAVE_DELAY_MS = 300;
const REQUEST_TIMEOUT_MS = 60_000;
const CHECK_INTERVAL_MS = 5000;
const CHECK_LIMIT_MS = 3 * 60 * 1000;

const LOGIN_MESSAGES = {
  denied: '로그인을 취소했습니다.',
  'not-owner': '블로그 주인의 GitHub 계정이 아닙니다. GitHub에서 계정을 바꾼 뒤 다시 로그인해 주세요.',
  failed: '로그인하지 못했습니다. 다시 시도해 주세요. 계속 안 되면 GitHub 앱과 Vercel의 설정을 확인해 주세요.',
};
const NOT_CONFIGURED = '서버에 GitHub 앱 정보가 없습니다. Vercel의 환경 변수를 확인해 주세요.';
const BROKEN_INDEX = '글 목록 파일(posts/index.json)이 잘못되어 있어';
const GITHUB_DENIED = 'GitHub가 거절했습니다. GitHub 앱이 my-blog에 설치되어 있는지 확인해 주세요.';
const KEPT = '쓴 글은 그대로 있습니다.';
const PUBLISH_MESSAGES = {
  bad_title: `제목을 1자 이상 100자 이하로 써 주세요. ${KEPT}`,
  bad_body: `본문을 1자 이상 10만 자 이하로 써 주세요. ${KEPT}`,
  bad_slug: `글 주소를 만들지 못했습니다. 다시 올려 주세요. ${KEPT}`,
  bad_request: `서버가 글을 읽지 못했습니다. 다시 올려 주세요. ${KEPT}`,
  bad_origin: `이 주소에서는 글을 올릴 수 없습니다. ${KEPT}`,
  bad_index: `${BROKEN_INDEX} 올리지 못했습니다. ${KEPT}`,
  not_configured: `${NOT_CONFIGURED} ${KEPT}`,
  slug_taken: `앞서 올린 글이 이미 있습니다. 글 목록을 확인해 주세요. ${KEPT}`,
  conflict: `다른 변경과 겹쳐서 올리지 못했습니다. 잠시 후 다시 올려 주세요. ${KEPT}`,
  github_denied: `${GITHUB_DENIED} ${KEPT}`,
  github_failed: `올라갔는지 확인하지 못했습니다. 다시 올려 주세요. 이미 올라갔어도 글이 두 번 올라가지 않습니다. ${KEPT}`,
};

const EDIT_KEPT = '고친 내용은 그대로 있습니다.';
const BROKEN_POST = '글 파일의 맨 위 형식이 잘못되어 고칠 수 없습니다.';
const GONE = '이 글은 이미 지워졌습니다.';
const NOT_UPDATED = '그사이 이 글이 다른 곳에서 바뀌어 올리지 않았습니다.';
const NOT_REMOVED = '그사이 이 글이 다른 곳에서 바뀌어 지우지 않았습니다.';
const UPDATE_MESSAGES = {
  ...PUBLISH_MESSAGES,
  changed: `${NOT_UPDATED} 아래에서 지금 글을 확인해 주세요. ${EDIT_KEPT}`,
  gone: `${GONE} 고친 내용은 그대로 있으니, 필요하면 복사한 뒤 그만두기를 누르고 새 글로 올려 주세요.`,
  bad_post: `${BROKEN_POST} ${EDIT_KEPT}`,
  github_failed: `올라갔는지 확인하지 못했습니다. 다시 눌러 주세요. 이미 올라갔어도 괜찮습니다. ${EDIT_KEPT}`,
};
const REMOVE_MESSAGES = {
  bad_slug: '글 주소가 잘못되어 지우지 못했습니다.',
  bad_request: '서버가 요청을 읽지 못했습니다. 다시 눌러 주세요.',
  bad_origin: '이 주소에서는 글을 지울 수 없습니다.',
  bad_index: `${BROKEN_INDEX} 지우지 못했습니다.`,
  not_configured: NOT_CONFIGURED,
  conflict: '다른 변경과 겹쳐서 지우지 못했습니다. 잠시 후 다시 눌러 주세요.',
  changed: `${NOT_REMOVED} 아래에서 지금 글을 확인한 뒤 다시 눌러 주세요.`,
  github_denied: GITHUB_DENIED,
  github_failed: '지워졌는지 확인하지 못했습니다. 이 글 지우기를 다시 눌러 주세요. 이미 지워졌어도 괜찮습니다.',
};
const LOADING = '글을 불러오는 중입니다.';
const NOT_LOADED = '글을 불러오지 못했습니다. 잠시 후 다시 눌러 주세요.';
const LOAD_MESSAGES = {
  gone: GONE,
  bad_post: BROKEN_POST,
  bad_index: `${BROKEN_INDEX} ${NOT_LOADED}`,
  github_denied: `${GITHUB_DENIED} ${NOT_LOADED}`,
  github_failed: NOT_LOADED,
};
const OTHER_EDIT = '고치던 글이 있어 먼저 열었습니다. 올리거나 그만둔 뒤 다른 글을 열어 주세요.';
const UNKNOWN_RESULT = 'github_failed';
// 앞서 결과를 몰랐던 글이 올라갔는지 이 오류로는 알 수 있으므로 slug를 새로 만들어도 된다.
const SETTLING_CODES = ['slug_taken', 'conflict', 'bad_slug'];

const HEADINGS = { signedOut: '글쓰기', new: '글쓰기', list: '올린 글', edit: '글 고치기' };

const $ = (id) => document.getElementById(id);
const titleField = $('postTitle');
const bodyField = $('postBody');
const preview = $('bodyPreview');
const notice = $('noticeText');
const confirmDialog = $('confirmDialog');

let slug = null; // 올렸는지 모르는 새 글의 slug. 다시 올릴 때 같은 값을 써서 두 번 올라가지 않게 한다.
let editing = null; // 고치는 글 { slug, version, publishedTitle, latestVersion, dirty }. 새 글을 쓰는 중이면 null이다.
let newPost = null; // 고치는 동안 치워 둔 새 글 { title, body }. 저장소가 막혀 있어도 남아야 한다.
let canStore = true;
let saveTimer = null;
let watchId = 0;
let onConfirm = null;

function notify(...content) {
  notice.replaceChildren(...content);
}

// 누른 버튼의 결과는 화면 밖에 있으면 보이게 한다. 저절로 바뀌는 알림에 쓰면 글을 쓰는 중에 화면이 움직인다.
function report(...content) {
  notify(...content);
  notice.scrollIntoView({ block: 'nearest' });
}

// 임시 저장

function readStored(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

const loadDraft = () => parseDraft(readStored(STORAGE_KEY));
const loadEdit = () => parseEditDraft(readStored(EDIT_STORAGE_KEY));

const hasText = (draft) => Boolean(draft && (draft.title.trim() || draft.body.trim()));

function saveDraft() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const written = { title: titleField.value, body: bodyField.value };
  const draft = editing
    ? { slug: editing.slug, version: editing.version, publishedTitle: editing.publishedTitle, ...written }
    : { ...written, slug };
  try {
    localStorage.setItem(editing ? EDIT_STORAGE_KEY : STORAGE_KEY, JSON.stringify(draft));
    canStore = true;
  } catch {
    canStore = false;
  }
  $('draftStatus').textContent = canStore ? '이 기기에 저장했습니다.' : '';
  // 같은 글을 다시 넣으면 화면 낭독기가 저장할 때마다 되풀이해 읽을 수 있다.
  const warning = canStore ? '' : '이 브라우저에서는 임시 저장이 되지 않습니다. 나가기 전에 본문을 복사해 두세요.';
  if ($('saveWarning').textContent !== warning) $('saveWarning').textContent = warning;
}

// 화면의 글이 저장된 것과 같을 때만 지운다. 올리는 동안 다른 탭에서 저장한 글은 남긴다.
function removeStored() {
  const stored = editing ? loadEdit() : loadDraft();
  const isSame = stored?.slug === (editing ? editing.slug : slug)
    && stored.title === titleField.value
    && stored.body === bodyField.value;
  if (!isSame) return;
  try {
    localStorage.removeItem(editing ? EDIT_STORAGE_KEY : STORAGE_KEY);
  } catch {
    // 저장소를 쓸 수 없으면 지울 것도 없다.
  }
}

// 바뀐 것이 없을 때 저장하면 다른 탭에서 나중에 쓴 글을 덮어쓴다.
function savePending() {
  if (saveTimer !== null) saveDraft();
}

function fillFields({ title, body }) {
  clearTimeout(saveTimer);
  saveTimer = null;
  titleField.value = title;
  bodyField.value = body;
  for (const field of [titleField, bodyField]) field.removeAttribute('aria-invalid');
  setPreview(false);
}

for (const field of [titleField, bodyField]) {
  field.addEventListener('input', () => {
    if (editing) editing.dirty = true;
    field.removeAttribute('aria-invalid');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveDraft, SAVE_DELAY_MS);
  });
}
addEventListener('pagehide', savePending);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') savePending();
});
// 뒤로 가기로 되살아난 화면은 그사이 저장된 글을 모른다. 그대로 이어 쓰면 저장된 글을 덮어쓰므로 새로 읽는다.
addEventListener('pageshow', (event) => {
  if (event.persisted && canStore) location.reload();
});

// 화면 바꾸기

function setView(view) {
  watchId += 1; // 다른 화면으로 가면 블로그에 반영됐는지 그만 확인한다.
  document.querySelector('main').dataset.view = view;
  $('pageHeading').textContent = HEADINGS[view];
  $('publishButton').textContent = view === 'edit' ? '고친 글 올리기' : '올리기';
  for (const element of document.querySelectorAll('[data-views]')) {
    element.hidden = !element.dataset.views.split(' ').includes(view);
  }
  $('latestPost').hidden = true;
}

function focusHeading() {
  scrollTo(0, 0);
  $('pageHeading').focus({ preventScroll: true });
}

function showSignedOut() {
  setView('signedOut');
  $('draftNote').hidden = !hasText(loadDraft()) && !loadEdit();
}

function showDraftStatus(draft) {
  $('draftStatus').textContent = canStore && hasText(draft) ? '이 기기에 저장한 글을 불러왔습니다.' : '';
}

function showEditor() {
  const draft = loadDraft();
  if (draft) {
    fillFields(draft);
    slug = draft.slug;
  }
  saveDraft(); // 임시 저장이 되는지 쓰기 전에 알려 준다.
  showDraftStatus(draft);
  setView('new');

  const edit = loadEdit();
  if (edit) resumeEdit(edit);
}

// 쓰던 글은 화면에 둔 채 로그인 버튼을 보인다.
function showLoginExpired() {
  for (const id of ['publishButton', 'quitButton', 'openListButton', 'removeArea', 'logoutButton']) $(id).hidden = true;
  $('loginForm').hidden = false;
  $('loginButton').focus();
  report(canStore
    ? '로그인이 끝났습니다. 쓴 글은 저장되어 있습니다.'
    : '로그인이 끝났습니다. 쓴 글은 저장되지 않았으니 로그인하기 전에 본문을 복사해 두세요.');
}

function setBusy(busy) {
  titleField.readOnly = busy;
  bodyField.readOnly = busy;
  for (const button of document.querySelectorAll('main button')) button.disabled = busy;
}

function showError(code, messages) {
  if (code === 'login') {
    showLoginExpired();
    return;
  }
  const field = { bad_title: titleField, bad_body: bodyField }[code];
  if (!field) {
    report(messages[code]);
    return;
  }
  notify(messages[code]);
  if (field === bodyField) setPreview(false);
  field.setAttribute('aria-invalid', 'true');
  field.focus();
}

// 확인 창

function ask({ heading, title = '', text = '', cancel = '취소', confirm }, action) {
  $('confirmHeading').textContent = heading;
  $('confirmTitle').textContent = title;
  $('confirmText').textContent = text;
  $('cancelButton').textContent = cancel;
  $('confirmButton').textContent = confirm;
  onConfirm = action;
  confirmDialog.showModal();
}

$('cancelButton').addEventListener('click', () => confirmDialog.close());
$('confirmButton').addEventListener('click', () => {
  confirmDialog.close();
  onConfirm();
});

// Enter를 누르고 있으면 버튼이 되풀이해 눌려 확인 창이 저절로 넘어간다.
document.addEventListener('keydown', (event) => {
  if (event.repeat && event.key === 'Enter' && event.target !== bodyField) event.preventDefault();
});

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

// 서버 요청

// 성공하면 { result }, 실패하면 { code }를 돌려준다. 정해진 답이 아니면 결과를 모르는 것으로 본다.
async function callApi(path, { input, messages, isValid }) {
  try {
    const response = await fetch(`${API}${path}`, {
      ...(input
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }
        : { cache: 'no-store' }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const result = await response.json();
    if (response.ok && isValid(result)) return { result };
    const isKnown = result.error === 'login' || Object.hasOwn(messages, result.error);
    return { code: isKnown ? result.error : UNKNOWN_RESULT };
  } catch {
    return { code: UNKNOWN_RESULT };
  }
}

// 요청이 끝날 때까지 다른 조작을 막는다. 비활성이 되면서 잃은 포커스는 누른 버튼으로 되돌린다.
async function whileBusy(message, button, run) {
  watchId += 1;
  setBusy(true);
  report(message);
  const result = await run();
  setBusy(false);
  if (document.activeElement === document.body) button.focus({ preventScroll: true });
  return result;
}

// { post } 또는 { code }를 돌려준다.
async function loadPost(postSlug) {
  const { result, code } = await callApi(`posts?slug=${encodeURIComponent(postSlug)}`, {
    messages: LOAD_MESSAGES,
    isValid: (data) => data.slug === postSlug && typeof data.text === 'string' && typeof data.version === 'string',
  });
  if (code) return { code };
  try {
    const { title, body } = parsePost(postSlug, result.text);
    return { post: { slug: postSlug, version: result.version, publishedTitle: title, title, body: tidyBody(body) } };
  } catch {
    return { code: 'bad_post' };
  }
}

// 블로그에 반영됐는지 확인하기

async function isPublic(postSlug) {
  try {
    return (await fetch(`../../posts/${postSlug}.md`, { method: 'HEAD', cache: 'no-store' })).ok;
  } catch {
    return false;
  }
}

async function isUpdated({ slug: postSlug, title, body }) {
  try {
    const response = await fetch(`../../posts/${postSlug}.md`, { cache: 'no-store' });
    const published = parsePost(postSlug, await response.text());
    return tidyTitle(published.title) === cleanTitle(title) && tidyBody(published.body) === cleanBody(body);
  } catch {
    return false;
  }
}

async function isRemoved(postSlug) {
  try {
    return (await fetch(`../../posts/${postSlug}.md`, { method: 'HEAD', cache: 'no-store' })).status === 404;
  } catch {
    return false;
  }
}

async function watchBlog(isReflected, ...message) {
  watchId += 1;
  const id = watchId;
  const deadline = Date.now() + CHECK_LIMIT_MS;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, CHECK_INTERVAL_MS));
    const found = id === watchId && (await isReflected());
    if (id !== watchId) return;
    if (found) {
      notify(...message);
      return;
    }
  }
  notify('조금 더 걸리고 있습니다. 잠시 후 글 목록을 확인해 주세요.');
}

function createPostLink(post) {
  const link = document.createElement('a');
  link.href = `../../post.html?slug=${post.slug}`;
  link.textContent = cleanTitle(post.title);
  return link;
}

// 새 글 올리기

async function publish() {
  const isRetry = slug !== null;
  slug ??= makeSlug(Date.now());
  saveDraft();
  const post = { slug, title: titleField.value, body: bodyField.value };
  const { code } = await whileBusy('올리는 중입니다.', $('publishButton'), () => callApi('publish', {
    input: post,
    messages: PUBLISH_MESSAGES,
    isValid: (result) => result.slug === post.slug,
  }));

  if (!code) {
    removeStored();
    slug = null;
    fillFields({ title: '', body: '' });
    $('draftStatus').textContent = '';
    report('올렸습니다. 블로그에 나타날 때까지 보통 1~2분 걸립니다.');
    watchBlog(() => isPublic(post.slug), '이제 볼 수 있습니다: ', createPostLink(post));
    return;
  }
  const mayBePublished = code === UNKNOWN_RESULT || (isRetry && !SETTLING_CODES.includes(code));
  if (!mayBePublished) {
    slug = null;
    saveDraft();
  }
  showError(code, PUBLISH_MESSAGES);
}

// 올린 글 목록

function createRow({ slug: postSlug, title, date }) {
  const row = document.createElement('li');
  const text = document.createElement('div');
  const name = document.createElement('p');
  name.textContent = title;
  const time = document.createElement('time');
  time.dateTime = date;
  time.textContent = formatDate(date);
  text.append(name, time);

  const button = document.createElement('button');
  button.className = 'button';
  button.type = 'button';
  button.textContent = '고치기';
  button.setAttribute('aria-label', `‘${title}’ 고치기`);
  button.addEventListener('click', () => openPost(postSlug, button));
  row.append(text, button);
  return row;
}

function showList(items) {
  const posts = [];
  const broken = [];
  for (const { slug: postSlug, head } of items) {
    try {
      posts.push(parsePost(postSlug, head));
    } catch {
      broken.push(`${postSlug}.md`);
    }
  }
  posts.sort((a, b) => b.date.localeCompare(a.date));
  $('postRows').replaceChildren(...posts.map(createRow));
  setView('list');
  $('emptyList').hidden = items.length > 0;
  $('brokenPosts').hidden = broken.length === 0;
  $('brokenPosts').textContent = `파일에 문제가 있어 여기서 고칠 수 없는 글: ${broken.join(', ')}`;
}

async function openList() {
  const { result, code } = await whileBusy(LOADING, $('openListButton'), () => callApi('posts', {
    messages: LOAD_MESSAGES,
    isValid: (data) => Array.isArray(data.posts),
  }));
  if (code) {
    showError(code, LOAD_MESSAGES);
    return;
  }
  notify();
  showList(result.posts);
  focusHeading();
}

async function openPost(postSlug, button) {
  const { post, code } = await whileBusy(LOADING, button, () => loadPost(postSlug));
  if (code) {
    if (code === 'login') setView('new');
    showError(code, LOAD_MESSAGES);
    return;
  }
  notify();
  // 다른 탭에서 고치던 글이 있을 수 있다. 저장은 하나뿐이라 다른 글을 고치기 시작하면 덮어쓴다.
  const edit = loadEdit();
  if (edit) resumeEdit(edit);
  else startEdit(post);
  focusHeading();
  if (edit && edit.slug !== postSlug) report(OTHER_EDIT);
}

$('openListButton').addEventListener('click', openList);
$('newPostButton').addEventListener('click', () => {
  notify();
  setView('new');
  $('openListButton').focus();
});

// 올린 글 고치기와 지우기

function showPublishedTitle(title) {
  editing.publishedTitle = title;
  $('editTarget').textContent = `고치는 글: ${title}`;
}

function startEdit({ slug: postSlug, version, publishedTitle, title, body }) {
  savePending();
  newPost = { title: titleField.value, body: bodyField.value };
  editing = { slug: postSlug, version, publishedTitle, latestVersion: version, dirty: false };
  showPublishedTitle(publishedTitle);
  fillFields({ title, body });
  $('draftStatus').textContent = '';
  setView('edit');
}

function resumeEdit(edit) {
  startEdit(edit);
  editing.dirty = true;
  $('draftStatus').textContent = '고치던 글을 불러왔습니다.';
}

// 고치던 내용을 치우고 쓰던 새 글로 돌아간다.
function finishEdit() {
  removeStored();
  editing = null;
  fillFields(newPost);
  showDraftStatus(newPost);
  setView('new');
  focusHeading();
}

function showLatest({ version, publishedTitle, body }) {
  editing.latestVersion = version;
  showPublishedTitle(publishedTitle);
  $('latestText').value = `제목: ${publishedTitle}\n\n${body}`;
  $('latestPost').hidden = false;
  $('latestPost').scrollIntoView({ block: 'nearest' });
}

// 고치거나 지우는 요청을 보낸다. 성공하면 결과를, 실패하면 이유를 알리고 null을 돌려준다.
async function sendChange(path, input, { message, button, messages, notChanged }) {
  savePending();
  const { result, code, latest } = await whileBusy(message, button, async () => {
    const reply = await callApi(path, {
      input,
      messages,
      isValid: (data) => data.slug === input.slug && typeof data.committed === 'boolean',
    });
    return reply.code === 'changed' ? { ...reply, latest: await loadPost(input.slug) } : reply;
  });
  if (result) return result;

  if (latest?.post) showLatest(latest.post);
  // 지워진 글을 "지금 블로그에 있는 글"로 보이지 않게 한다.
  if (code === 'gone' || latest?.code === 'gone') $('latestPost').hidden = true;
  if (!latest?.code) showError(code, messages);
  else if (latest.code === 'login') showLoginExpired();
  else report(latest.code === 'gone' ? messages.gone ?? GONE : `${notChanged} ${LOAD_MESSAGES[latest.code]}`);
  return null;
}

async function update() {
  const post = {
    slug: editing.slug, version: editing.latestVersion, title: titleField.value, body: bodyField.value,
  };
  const result = await sendChange('update', post, {
    message: '올리는 중입니다.', button: $('publishButton'), messages: UPDATE_MESSAGES, notChanged: NOT_UPDATED,
  });
  if (!result) return;
  finishEdit();
  if (!result.committed) {
    report('이 내용은 이미 올라가 있습니다.');
    return;
  }
  report('고친 글을 올렸습니다. 블로그에 나타날 때까지 보통 1~2분 걸립니다.');
  watchBlog(() => isUpdated(post), '고친 글을 이제 볼 수 있습니다: ', createPostLink(post));
}

async function remove() {
  const input = { slug: editing.slug, version: editing.latestVersion };
  const result = await sendChange('remove', input, {
    message: '지우는 중입니다.', button: $('removeButton'), messages: REMOVE_MESSAGES, notChanged: NOT_REMOVED,
  });
  if (!result) return;
  finishEdit();
  report('지웠습니다. 블로그에서 사라질 때까지 보통 1~2분 걸립니다.');
  watchBlog(() => isRemoved(input.slug), '이제 블로그에서 보이지 않습니다.');
}

$('publishButton').addEventListener('click', () => {
  let title;
  try {
    title = cleanTitle(titleField.value);
    cleanBody(bodyField.value);
  } catch (error) {
    showError(error.code, PUBLISH_MESSAGES);
    return;
  }
  if (!editing) {
    notify();
    ask({ heading: '이 글을 공개할까요?', title, confirm: '공개하기' }, publish);
  } else if (editing.latestVersion !== editing.version) {
    ask({ heading: '지금 블로그에 있는 글을 이 내용으로 바꿀까요?', confirm: '바꾸기' }, update);
  } else {
    update();
  }
});

$('quitButton').addEventListener('click', () => {
  const quit = () => {
    notify();
    finishEdit();
  };
  savePending();
  if (editing.dirty) ask({ heading: '고치던 내용을 버릴까요?', cancel: '계속 고치기', confirm: '버리기' }, quit);
  else quit();
});

$('removeButton').addEventListener('click', () => {
  ask({
    heading: '이 글을 지울까요?',
    title: editing.publishedTitle,
    text: '블로그에서는 사라지지만 GitHub의 공개 기록에는 내용이 남아 누구나 찾아볼 수 있습니다. 다른 글에 이 글로 가는 링크가 있으면 열리지 않게 됩니다.',
    confirm: '지우기',
  }, remove);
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
