// Runs before the page first paints: the remembered day/night look and tree colour apply at once,
// so the first frame is already right and nothing fades in from the wrong colours.
(() => {
  const read = key => { try { return JSON.parse(localStorage.getItem('naiwa-christmas-' + key)); } catch { return null; } };
  const body = document.body; if (!body) return;
  if (read('appearance') === 'light') body.dataset.appearance = 'light';
  const tree = new URL(location.href).searchParams.get('tree'), theme = tree ? read('theme:' + tree) : read('preview-theme');
  if (['forest', 'pink', 'blue'].includes(theme)) body.dataset.theme = theme;
  body.classList.add('is-booting');
  // Match the browser's toolbar and overscroll background to the actual page, including on first paint.
  // Watch just the two appearance attributes; this also covers tree colours arriving from the server.
  // The scheme comes from the appearance itself, never from computed style: once the root is written, the body
  // would inherit that value back and a night page could keep reporting "light".
  const meta = document.querySelector('meta[name="theme-color"]'), root = document.documentElement; let applied = '';
  const syncBrowserSurface = () => {
    const color = getComputedStyle(body).getPropertyValue('--page').trim(), scheme = body.dataset.appearance === 'light' ? 'light' : 'dark';
    if (!color || applied === color + scheme) return; applied = color + scheme;
    if (meta) meta.content = color;
    root.style.backgroundColor = color; root.style.colorScheme = scheme;
  };
  syncBrowserSurface();
  new MutationObserver(syncBrowserSurface).observe(body, { attributes: true, attributeFilter: ['data-appearance', 'data-theme'] });
})();
