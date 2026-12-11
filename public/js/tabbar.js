// Barra de abajo en el celular (y en la app): Buscar · Negocios · Mis citas · Mi negocio.
// En computadora no se muestra (lo decide el CSS: .tabbar en styles.css).
(() => {
  const ICON = {
    buscar: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg>',
    negocios: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5 5.5 4h13L20 9.5"/><path d="M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0"/><path d="M5.5 12.5V20h13v-7.5"/><path d="M10 20v-4.5h4V20"/></svg>',
    citas: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10a2 2 0 0 1 2 2v14l-3-2-2 2-2-2-2 2-2-2-3 2V6a2 2 0 0 1 2-2Z"/><path d="M9 9h6M9 13h4"/></svg>',
    panel: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/><path d="m9.5 14.5 1.8 1.8 3.4-3.6"/></svg>',
  };
  const ITEMS = [
    { key: 'buscar', href: '/', label: 'Buscar' },
    { key: 'negocios', href: '/#resultados', label: 'Negocios' },
    { key: 'citas', href: '/mis-citas', label: 'Mis citas' },
    { key: 'panel', href: localStorage.getItem('turnito:sesion') ? '/panel' : '/entrar', label: 'Mi negocio' },
  ];

  const path = location.pathname;
  const home = path === '/' || path === '/index.html';

  const bar = document.createElement('nav');
  bar.className = 'tabbar';
  bar.setAttribute('aria-label', 'Secciones');
  bar.innerHTML = ITEMS.map(
    (i) => `<a href="${i.href}" data-tab="${i.key}">${ICON[i.key]}<span>${i.label}</span></a>`,
  ).join('');
  document.body.append(bar);
  document.body.classList.add('has-tabbar');

  // Las otras pestañas se descargan de antemano (cuando el teléfono está libre, y al tocar), así abren al instante.
  const fetched = new Set([path]);
  const prefetch = (href) => {
    const url = href.split('#')[0] || '/';
    if (fetched.has(url)) return;
    fetched.add(url);
    const l = document.createElement('link');
    l.rel = 'prefetch';
    l.href = url;
    document.head.append(l);
  };
  bar.addEventListener('pointerdown', (e) => {
    const a = e.target.closest('a');
    if (a) prefetch(a.getAttribute('href'));
  }, { passive: true });
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1500));
  addEventListener('load', () => idle(() => ITEMS.forEach((i) => prefetch(i.href))), { once: true });

  const setActive = (key) => {
    for (const a of bar.querySelectorAll('a')) {
      const on = a.dataset.tab === key;
      a.classList.toggle('on', on);
      if (on) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
  };

  if (path.startsWith('/panel') || path.startsWith('/entrar')) setActive('panel');
  else if (path.startsWith('/mis-citas') || path.startsWith('/reserva')) setActive('citas');
  else if (!home) setActive('negocios');
  else {
    // En la portada: la pestaña sigue a lo que se ve (arriba el buscador, abajo la lista).
    const list = () => document.getElementById('resultados');
    const onScroll = () => {
      const el = list();
      setActive(el && el.getBoundingClientRect().top < innerHeight * 0.55 ? 'negocios' : 'buscar');
    };
    addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    bar.addEventListener('click', (e) => {
      const a = e.target.closest('a');
      if (!a || a.dataset.tab === 'panel' || a.dataset.tab === 'citas') return;
      e.preventDefault();
      if (a.dataset.tab === 'negocios') {
        list()?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  }
})();
