import { formatDate, loadPosts } from './posts.js';

const status = document.querySelector('.status');
const list = document.querySelector('.post-list');

function createElement(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function createItem(post) {
  const item = document.createElement('li');
  item.className = 'post-item';

  const date = createElement('time', 'post-item-date', formatDate(post.date));
  date.dateTime = post.date;

  const title = document.createElement('h2');
  title.className = 'post-item-title';
  const link = document.createElement('a');
  link.href = `post.html?slug=${post.slug}`;
  link.textContent = post.title;
  title.append(link);

  const content = document.createElement('div');
  content.append(title);
  if (post.description) content.append(createElement('p', 'post-item-description', post.description));
  if (post.tags.length) content.append(createElement('p', 'post-item-tags', post.tags.join(', ')));

  item.append(date, content);
  return item;
}

try {
  const { posts, errors } = await loadPosts();
  list.append(...posts.map(createItem));
  errors.forEach((error) => console.error(error));

  if (errors.length) status.textContent = `글 ${errors.length}개를 불러오지 못했습니다.`;
  else if (!posts.length) status.textContent = '아직 글이 없습니다.';
  else status.hidden = true;
} catch (error) {
  console.error(error);
  status.textContent = '글 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.';
}
