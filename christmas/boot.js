// Runs before the page first paints: the remembered day/night look and tree colour apply at once,
// so the first frame is already right and nothing fades in from the wrong colours.
(() => {
  const read = key => { try { return JSON.parse(localStorage.getItem('naiwa-christmas-' + key)); } catch { return null; } };
  const body = document.body; if (!body) return;
  if (read('appearance') === 'light') body.dataset.appearance = 'light';
  const tree = new URL(location.href).searchParams.get('tree'), theme = tree ? read('theme:' + tree) : read('preview-theme');
  if (['forest', 'pink', 'blue'].includes(theme)) body.dataset.theme = theme;
  body.classList.add('is-booting');
})();
