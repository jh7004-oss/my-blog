// 테마 전환 버튼. 저장된 테마를 처음 적용하는 일은 각 HTML의 <head>에서 한다.

const STORAGE_KEY = 'my-blog-theme';
const root = document.documentElement;
const button = document.querySelector('.theme-toggle');
const systemDark = matchMedia('(prefers-color-scheme: dark)');

function currentTheme() {
  return root.dataset.theme ?? (systemDark.matches ? 'dark' : 'light');
}

function updateButton() {
  button.textContent = currentTheme() === 'dark' ? '라이트 모드' : '다크 모드';
}

button.addEventListener('click', () => {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  root.dataset.theme = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // 저장소를 쓸 수 없는 환경에서는 현재 페이지에만 적용한다.
  }
  updateButton();
});

systemDark.addEventListener('change', updateButton);
updateButton();
button.hidden = false;
