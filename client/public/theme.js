try {
  document.documentElement.dataset.theme = localStorage.getItem('grammer.inventory.theme') === 'dark' ? 'dark' : 'light';
} catch {
  document.documentElement.dataset.theme = 'light';
}
document.querySelector('meta[name="theme-color"]')?.setAttribute(
  'content', document.documentElement.dataset.theme === 'dark' ? '#0c1724' : '#00558c',
);
