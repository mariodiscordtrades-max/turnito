// Visor de fotos a pantalla completa: flechas, teclado (← → Esc), deslizar en el celular.

export function openLightbox(photos, start = 0) {
  if (!photos.length) return;
  let i = start;
  const lastFocus = document.activeElement;

  const el = document.createElement('div');
  el.className = 'lightbox';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Galería de trabajos');
  el.innerHTML = `
    <button type="button" class="lb-close" aria-label="Cerrar">✕</button>
    <button type="button" class="lb-nav lb-prev" aria-label="Foto anterior">‹</button>
    <figure class="lb-figure"><img class="lb-img" alt=""><figcaption class="lb-caption"></figcaption></figure>
    <button type="button" class="lb-nav lb-next" aria-label="Foto siguiente">›</button>
    <div class="lb-count" aria-live="polite"></div>`;

  const img = el.querySelector('.lb-img');
  const caption = el.querySelector('.lb-caption');
  const count = el.querySelector('.lb-count');
  const single = photos.length === 1;
  el.querySelector('.lb-prev').hidden = single;
  el.querySelector('.lb-next').hidden = single;

  function show() {
    const p = photos[i];
    img.classList.remove('in');
    img.onload = () => img.classList.add('in');
    img.src = p.url;
    img.alt = p.caption || 'Trabajo realizado';
    caption.textContent = p.caption || '';
    count.textContent = `${i + 1} / ${photos.length}`;
    // Precarga la anterior y la siguiente para que pasar de foto sea instantáneo.
    for (const d of [-1, 1]) new Image().src = photos[(i + d + photos.length) % photos.length].url;
  }
  const go = (d) => {
    i = (i + d + photos.length) % photos.length;
    show();
  };

  function close() {
    document.removeEventListener('keydown', onKey);
    el.classList.add('closing');
    document.body.style.overflow = '';
    setTimeout(() => el.remove(), 200);
    lastFocus?.focus?.();
  }
  function onKey(e) {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'ArrowRight') go(1);
  }

  el.addEventListener('click', (e) => {
    if (e.target.closest('.lb-close')) return close();
    if (e.target.closest('.lb-prev')) return go(-1);
    if (e.target.closest('.lb-next')) return go(1);
    if (e.target === el || e.target.classList.contains('lb-figure')) close(); // clic fuera de la foto
  });

  // Deslizar con el dedo
  let startX = null;
  el.addEventListener('touchstart', (e) => (startX = e.touches[0].clientX), { passive: true });
  el.addEventListener('touchend', (e) => {
    if (startX === null || single) return;
    const dx = e.changedTouches[0].clientX - startX;
    if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
    startX = null;
  });

  document.addEventListener('keydown', onKey);
  document.body.style.overflow = 'hidden';
  document.body.append(el);
  show();
  el.querySelector('.lb-close').focus();
}
