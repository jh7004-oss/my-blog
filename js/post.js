import { renderMarkdown } from './markdown.js';
import { formatDate, loadPost, PostNotFoundError } from './posts.js';

const status = document.querySelector('.status');
const article = document.querySelector('.post');
const siteTitle = document.querySelector('.site-title').textContent;

function showPost(post) {
  document.title = `${post.title} | ${siteTitle}`;
  document.querySelector('meta[name="description"]').content = post.description;
  article.querySelector('.post-title').textContent = post.title;

  const date = document.createElement('time');
  date.dateTime = post.date;
  date.textContent = formatDate(post.date);
  const meta = article.querySelector('.post-meta');
  meta.append(date);
  if (post.tags.length) {
    const tags = document.createElement('span');
    tags.textContent = post.tags.join(', ');
    meta.append(tags);
  }

  article.querySelector('.post-body').innerHTML = renderMarkdown(post.body);
  article.hidden = false;
  status.hidden = true;
}

// 본문은 페이지가 열린 뒤에 채워지므로 #앵커 위치로 직접 이동한다.
function scrollToHash() {
  try {
    document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
  } catch {
    // 해석할 수 없는 앵커는 무시한다.
  }
}

try {
  showPost(await loadPost(new URLSearchParams(location.search).get('slug')));
  scrollToHash();
} catch (error) {
  if (error instanceof PostNotFoundError) {
    document.title = `글을 찾을 수 없음 | ${siteTitle}`;
    status.textContent = '글을 찾을 수 없습니다. 주소를 확인해 주세요.';
  } else {
    console.error(error);
    status.textContent = '글을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.';
  }
}
