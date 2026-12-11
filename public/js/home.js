import { $, api, esc, priceHtml, avatarHtml, coverHtml, renderNav, params, skeletonCards, ratingHtml } from './common.js';

renderNav();

const form = $('#search');
const results = $('#results');
let category = params.get('categoria') || '';
form.q.value = params.get('q') || '';
form.city.value = params.get('ciudad') || '';

async function loadCategories() {
  const { categories, cities, defaultCountry } = await api('/api/config');
  $('#cities-list').innerHTML = (cities[defaultCountry] ?? []).map((c) => `<option value="${esc(c)}">`).join('');
  const chips = [['', 'Todo'], ...Object.entries(categories)];
  $('#cats').innerHTML = chips
    .map(([k, label]) => `<button type="button" class="chip ${k === category ? 'on' : ''}" data-cat="${esc(k)}">${esc(label)}</button>`)
    .join('');
}

$('#cats').addEventListener('click', (e) => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  category = chip.dataset.cat;
  for (const c of $('#cats').children) c.classList.toggle('on', c === chip);
  search();
});

form.addEventListener('submit', (e) => {
  e.preventDefault();
  search().then(() => $('#resultados').scrollIntoView({ behavior: 'smooth', block: 'start' }));
});

async function search() {
  const q = form.q.value.trim();
  const city = form.city.value.trim();
  const url = new URLSearchParams();
  if (q) url.set('q', q);
  if (city) url.set('ciudad', city);
  if (category) url.set('categoria', category);
  history.replaceState(null, '', (url.size ? `?${url}` : '/') + location.hash);

  results.innerHTML = skeletonCards(3);
  try {
    const { businesses } = await api(`/api/businesses?${new URLSearchParams({ q, city, category })}`);
    $('#results-title').textContent = q || city || category ? 'Resultados' : 'Negocios en Vení';
    $('#results-count').textContent = businesses.length ? `${businesses.length} ${businesses.length === 1 ? 'negocio' : 'negocios'}` : '';
    results.innerHTML = businesses.length
      ? businesses.map(card).join('')
      : `<div class="empty reveal zoom">No encontramos negocios con esa búsqueda.<br>Prueba con otra ciudad o categoría, ¡o recomiéndale Vení a tu barbero!</div>`;
  } catch (err) {
    results.innerHTML = `<div class="empty">${esc(err.message)}</div>`;
  }
}

function card(b, i) {
  return `
    <a class="biz-card reveal" style="--i:${i % 3}" href="/negocio?s=${encodeURIComponent(b.slug)}">
      ${coverHtml(b, 'biz-cover', avatarHtml(b))}
      <div class="biz-body">
        <h3>${esc(b.name)}</h3>
        ${ratingHtml(b.rating)}
        <div class="biz-meta">${esc(b.categoryLabel)} · ${esc(b.city)}, ${esc(b.countryName)}</div>
        ${b.minPrice != null ? `<div class="biz-price">Desde ${priceHtml(b.minPrice, b)}</div>` : ''}
        ${b.paymentMethods.length ? `<div class="biz-meta small" style="margin-top:4px">${b.paymentMethods.map((p) => esc(p.label)).join(' · ')}</div>` : ''}
      </div>
    </a>`;
}

loadCategories().catch(() => {});
// Si llegaron desde la pestaña «Negocios» (/#resultados), bajamos a la lista cuando ya está cargada.
const goToList = location.hash === '#resultados';
if (goToList) history.scrollRestoration = 'manual';
search().then(() => {
  if (goToList) $('#resultados').scrollIntoView({ block: 'start' });
});

/**
 * Teléfono de la portada: al bajar se endereza (--p de 0 a 1), elige la hora y confirma la cita.
 */
function phoneOnScroll() {
  const art = $('#hero-art');
  if (!art) return;
  const phone = art.querySelector('.phone');
  const pick = art.querySelector('[data-pick]');
  const cta = art.querySelector('[data-cta]');
  let shown = 0;
  let target = 0;
  let frame = 0;
  const paint = (p) => {
    art.style.setProperty('--p', p.toFixed(3));
    phone.style.setProperty('--p', p.toFixed(3));
    const chosen = p > 0.28;
    const booked = p > 0.62;
    pick.classList.toggle('on', chosen);
    cta.classList.toggle('idle', !chosen);
    cta.classList.toggle('done', booked);
    cta.textContent = booked ? '¡Reservada! ✓' : chosen ? 'Reservar a las 4:30 pm' : 'Elige una hora';
    art.classList.toggle('booked', booked);
  };
  const measure = () => {
    const vh = innerHeight;
    const rect = art.getBoundingClientRect();
    const top = rect.top + scrollY;
    // Empieza cuando el teléfono está a la vista (en computadora, desde arriba del todo).
    const start = Math.max(0, top + rect.height * 0.35 - vh);
    target = Math.min(1, Math.max(0, (scrollY - start) / (vh * 0.55)));
  };
  const tick = () => {
    shown += (target - shown) * 0.14;
    if (Math.abs(target - shown) < 0.002) shown = target;
    paint(shown);
    frame = shown === target ? 0 : requestAnimationFrame(tick);
  };
  const onScroll = () => {
    measure();
    if (!frame) frame = requestAnimationFrame(tick);
  };
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll);
  measure();
  shown = target;
  paint(shown);
}

phoneOnScroll();
