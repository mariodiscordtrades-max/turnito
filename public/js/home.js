import { $, api, esc, priceHtml, avatarHtml, coverHtml, renderNav, params, skeletonCards } from './common.js';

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
  history.replaceState(null, '', url.size ? `?${url}` : '/');

  results.innerHTML = skeletonCards(3);
  try {
    const { businesses } = await api(`/api/businesses?${new URLSearchParams({ q, city, category })}`);
    $('#results-title').textContent = q || city || category ? 'Resultados' : 'Negocios en Turnito';
    $('#results-count').textContent = businesses.length ? `${businesses.length} ${businesses.length === 1 ? 'negocio' : 'negocios'}` : '';
    results.innerHTML = businesses.length
      ? businesses.map(card).join('')
      : `<div class="empty reveal zoom">No encontramos negocios con esa búsqueda.<br>Prueba con otra ciudad o categoría, ¡o recomiéndale Turnito a tu barbero!</div>`;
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
        <div class="biz-meta">${esc(b.categoryLabel)} · ${esc(b.city)}, ${esc(b.countryName)}</div>
        ${b.minPrice != null ? `<div class="biz-price">Desde ${priceHtml(b.minPrice, b)}</div>` : ''}
        ${b.paymentMethods.length ? `<div class="biz-meta small" style="margin-top:4px">${b.paymentMethods.map((p) => esc(p.label)).join(' · ')}</div>` : ''}
      </div>
    </a>`;
}

loadCategories().catch(() => {});
search();
