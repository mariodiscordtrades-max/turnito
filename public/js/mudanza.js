// Vení se mudó de turnito-eta.vercel.app a veniapp.vercel.app. Lo guardado en el teléfono (citas de
// «Mis citas», datos del cliente, tema) es de cada dirección, así que lo llevamos en el «#» del enlace:
// no viaja al servidor. En la dirección nueva lo recibe common.js.
(() => {
  const NEW = 'https://veniapp.vercel.app';
  const KEYS = ['turnito:citas', 'turnito:cliente', 'turnito:tema', 'turnito:voz-habla'];
  const p = new URLSearchParams(location.search);
  let path = p.get('a') || '/';
  if (!path.startsWith('/') || path.startsWith('//')) path = '/';
  p.delete('a');
  const qs = p.toString();
  const data = {};
  try {
    for (const k of KEYS) {
      const v = localStorage.getItem(k);
      if (v != null) data[k] = v;
    }
  } catch {}
  const hash = Object.keys(data).length ? `#mudanza=${encodeURIComponent(JSON.stringify({ d: data, h: location.hash }))}` : location.hash;
  const url = `${NEW}${path}${qs ? `?${qs}` : ''}${hash}`;
  const link = document.getElementById('destino');
  if (link) link.href = url;
  if (location.hostname === 'localhost') return; // en pruebas solo se muestra el enlace
  location.replace(url);
})();
