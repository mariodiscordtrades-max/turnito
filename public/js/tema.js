// Modo claro / oscuro del panel. Se carga en <head> (sin defer) para pintar ya con el tema correcto.
// Sin elección guardada, sigue el modo del teléfono o computadora.
(() => {
  const KEY = 'turnito:tema';
  const root = document.documentElement;
  const saved = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const system = matchMedia('(prefers-color-scheme: dark)');
  const apply = (tema) => {
    root.dataset.tema = tema;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', tema === 'oscuro' ? '#0f0822' : '#140b2b');
    const btn = document.getElementById('tema-btn');
    if (btn) {
      btn.textContent = tema === 'oscuro' ? '☀️' : '🌙';
      btn.title = btn.ariaLabel = tema === 'oscuro' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
    }
  };
  const current = () => saved() || (system.matches ? 'oscuro' : 'claro');
  apply(current());
  system.addEventListener('change', () => { if (!saved()) apply(current()); });
  window.veniTema = {
    button() {
      const b = document.createElement('button');
      b.type = 'button'; b.id = 'tema-btn'; b.className = 'tema-btn';
      b.onclick = () => {
        const next = root.dataset.tema === 'oscuro' ? 'claro' : 'oscuro';
        try { localStorage.setItem(KEY, next); } catch {}
        root.classList.add('tema-anim');
        apply(next);
        setTimeout(() => root.classList.remove('tema-anim'), 350);
      };
      queueMicrotask(() => apply(root.dataset.tema));
      return b;
    },
  };
})();
