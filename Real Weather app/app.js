'use strict';
/* Climora. Weather data from Open-Meteo, no API key needed. */
const API = 'https://api.open-meteo.com/v1/forecast';
const GEO = 'https://geocoding-api.open-meteo.com/v1/search?count=5&language=en&format=json&name=';
const AIR = 'https://air-quality-api.open-meteo.com/v1/air-quality?timezone=auto&current=us_aqi,pm2_5,pm10,ozone,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide';
const FC = API + '?timezone=auto&forecast_days=16&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m,visibility,surface_pressure,cloud_cover'
  + '&hourly=temperature_2m,weather_code,is_day,precipitation_probability,wind_speed_10m'
  + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } }
};

const W = {}, UNK = ['Unknown', 'cloud', 'cloud', 'cloud'];
const add = (codes, label, theme, d, n = d) => codes.forEach(c => (W[c] = [label, theme, d, n]));
add([0], 'Clear sky', 'clear', 'sun', 'moon'); add([1], 'Mainly clear', 'clear', 'cloud-sun', 'cloud-moon');
add([2], 'Partly cloudy', 'cloud', 'cloud-sun', 'cloud-moon'); add([3], 'Overcast', 'cloud', 'cloud');
add([45, 48], 'Fog', 'fog', 'cloud-fog'); add([51, 53, 55, 56, 57], 'Drizzle', 'rain', 'cloud-drizzle');
add([61, 63, 65, 66, 67], 'Rain', 'rain', 'cloud-rain'); add([80, 81, 82], 'Rain showers', 'rain', 'cloud-sun-rain', 'cloud-moon-rain');
add([71, 73, 75, 77, 85, 86], 'Snow', 'snow', 'cloud-snow'); add([95, 96, 99], 'Thunderstorm', 'storm', 'cloud-lightning');
const icon = (code, day) => { const x = W[code] || W[3]; return ic(day ? x[2] : x[3]); };

const VIEWS = [['dash', 'Dashboard', 'layout-dashboard'], ['maps', 'Maps', 'map'], ['charts', 'Charts', 'chart-line'], ['saved', 'Saved locations', 'heart'],
  ['cal', 'Calendar', 'calendar-days'], ['air', 'Air quality', 'leaf'], ['set', 'Settings', 'settings']];
const S = { view: 'dash', tab: 'week', unit: store.get('unit', 'c'), mode: store.get('mode', 'light'), h24: store.get('h24', false) };
let data = null, aq = null, place = null, last = () => {};

const t = c => Math.round(S.unit === 'c' ? c : c * 9 / 5 + 32) + '°';
const tu = c => t(c) + (S.unit === 'c' ? 'C' : 'F');
const speed = k => S.unit === 'c' ? Math.round(k) + ' km/h' : Math.round(k / 1.609) + ' mph';
const dist = m => S.unit === 'c' ? (m / 1000).toFixed(m >= 10000 ? 0 : 1) + ' km' : (m / 1609.34).toFixed(m >= 16093 ? 0 : 1) + ' mi';
const hr = tm => { const h = +tm.slice(11, 13); return S.h24 ? tm.slice(11, 16) : (h % 12 || 12) + (h < 12 ? 'am' : 'pm'); };
const dayName = (dt, i) => i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : new Date(dt + 'T12:00').toLocaleDateString('en', { weekday: 'long' });
const dayDate = dt => new Date(dt + 'T12:00').toLocaleDateString('en', { day: 'numeric', month: 'short' });
const level = (v, steps, names) => names[steps.findIndex(s => v < s) < 0 ? names.length - 1 : steps.findIndex(s => v < s)];
const idx = () => Math.max(0, data.hourly.time.findIndex(x => x >= data.current.time.slice(0, 13)));

async function getJSON(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`The weather service returned an error (${r.status}). Try again in a moment.`);
  return r.json();
}
const errMsg = e => (e instanceof TypeError || e.name === 'TimeoutError') ? 'We couldn’t reach the weather service. Check your connection and try again.' : e.message;

function curve(v, w, h, pad = 8) {
  const mn = Math.min(...v), s = (Math.max(...v) - mn) || 1;
  const p = v.map((y, i) => [i / (v.length - 1) * w, h - pad - (y - mn) / s * (h - 2 * pad)]);
  let d = 'M' + p[0];
  for (let i = 1; i < p.length; i++) { const cx = (p[i - 1][0] + p[i][0]) / 2; d += `C${cx},${p[i - 1][1]} ${cx},${p[i][1]} ${p[i][0]},${p[i][1]}`; }
  return d;
}
const area = (v, id, fill = true) => `<svg class="spark" viewBox="0 0 300 100" preserveAspectRatio="none" role="img" aria-label="Chart">${fill ? `<path d="${curve(v, 300, 100)}L300,100L0,100Z" style="fill:var(--acc2);opacity:.14"/>` : ''}<path d="${curve(v, 300, 100)}" fill="none" style="stroke:var(--acc2)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
const bars = v => `<svg class="spark" viewBox="0 0 ${v.length * 10} 100" preserveAspectRatio="none" role="img" aria-label="Chart">${v.map((y, i) => `<rect x="${i * 10 + 1}" y="${100 - y}" width="8" height="${y}" rx="2" style="fill:var(--acc2)"/>`).join('')}</svg>`;
const ring = (pct, txt) => `<svg class="ring" viewBox="0 0 120 120" role="img" aria-label="${txt}"><circle class="rt" cx="60" cy="60" r="50"/><circle class="rf" cx="60" cy="60" r="50" stroke-dasharray="${Math.max(0, Math.min(100, pct)) * 3.1416} 314.16" transform="rotate(-90 60 60)"/><text x="60" y="67" text-anchor="middle">${txt}</text></svg>`;

function show(mode, msg) {
  const s = $('#state');
  $('#view').hidden = mode !== 'data'; s.hidden = mode === 'data';
  if (mode === 'data') { s.innerHTML = ''; return; }
  s.innerHTML = {
    loading: '<div class="spin" role="status" aria-label="Loading"></div><p>Loading forecast</p>',
    welcome: '<div class="big">' + ic('cloud-sun', 40) + '</div><h2>No city selected</h2><p>Search for a city, or pick one below.</p><div class="chips">'
      + ['London', 'Lagos', 'New York', 'Tokyo', 'Sydney'].map(c => `<button type="button" data-city="${c}">${c}</button>`).join('') + '</div>',
    empty: `<div class="big">${ic('search', 40)}</div><h2>No matching locations</h2><p>${esc(msg)}</p>`,
    error: `<div class="big">${ic('triangle-alert', 40)}</div><h2>Forecast unavailable</h2><p>${esc(msg)}</p><button type="button" class="btn" id="retry">Try again</button>`
  }[mode];
  if (mode === 'error') $('#retry').onclick = () => last();
  s.querySelectorAll('[data-city]').forEach(b => (b.onclick = () => search(b.dataset.city, true)));
}

async function search(q, auto) {
  q = q.trim(); if (!q) return;
  last = () => search(q, auto); hideSugg(); show('loading');
  try {
    const r = (await getJSON(GEO + encodeURIComponent(q))).results || [];
    if (!r.length) return show('empty', `We couldn’t find “${q}”. Check the spelling or try a nearby city.`);
    if (auto || r.length === 1) return loadPlace(r[0]);
    show(data ? 'data' : 'welcome'); showSugg(r);
  } catch (e) { show('error', errMsg(e)); }
}
function showSugg(list, title) {
  const ul = $('#sugg');
  ul.innerHTML = (title ? `<li class="h">${title}</li>` : '') + list.map((p, i) => `<li><button type="button" data-i="${i}">${esc(p.name)}<br><small>${esc([p.admin1, p.country].filter(Boolean).join(', '))}</small></button></li>`).join('');
  ul.hidden = false;
  ul.querySelectorAll('button').forEach(b => (b.onclick = () => loadPlace(list[b.dataset.i])));
  if (!title) ul.querySelector('button').focus();
}
const hideSugg = () => { $('#sugg').hidden = true; };

async function loadPlace(p) {
  place = p; last = () => loadPlace(p); hideSugg(); show('loading');
  const q = `&latitude=${p.latitude}&longitude=${p.longitude}`;
  try {
    const [f, a] = await Promise.all([getJSON(FC + q), getJSON(AIR + q).catch(() => null)]);
    data = f; aq = a; saveRecent(p); $('#q').value = '';
    $('#locName').textContent = `${p.name}, ${t(f.current.temperature_2m).replace(' ', '')}`;
    show('data'); draw();
  } catch (e) { show('error', errMsg(e)); }
}

const slim = p => ({ name: p.name, admin1: p.admin1, country: p.country, country_code: p.country_code, latitude: p.latitude, longitude: p.longitude });
const same = (a, b) => a.latitude === b.latitude && a.longitude === b.longitude;
function saveRecent(p) { store.set('recent', [slim(p), ...store.get('recent', []).filter(x => !same(x, p))].slice(0, 6)); }
const isSaved = () => place && store.get('saved', []).some(x => same(x, place));
function toggleFav() {
  if (!place) return;
  const l = store.get('saved', []);
  store.set('saved', isSaved() ? l.filter(x => !same(x, place)) : [...l, slim(place)]);
  favBtn();
}
function favBtn() { const b = $('#fav'); b.hidden = !place; b.innerHTML = ic('heart', 22, isSaved()); b.setAttribute('aria-label', isSaved() ? 'Remove from saved locations' : 'Save location'); }

function alerts() {
  const c = data.current, d = data.daily, a = [], aqi = aq?.current?.us_aqi;
  if (d.uv_index_max[0] >= 6) a.push(['sun', `High UV today (${Math.round(d.uv_index_max[0])}). Use sunscreen.`]);
  if (c.wind_speed_10m >= 40) a.push(['wind', `Strong wind: ${speed(c.wind_speed_10m)}.`]);
  if (d.precipitation_probability_max[0] >= 70) a.push(['cloud-rain', `Rain is likely today (${d.precipitation_probability_max[0]}%).`]);
  if (data.hourly.weather_code.slice(0, 24).some(x => x >= 95)) a.push(['cloud-lightning', 'Thunderstorms possible today.']);
  if (c.temperature_2m <= 0) a.push(['snowflake', 'Freezing temperatures right now.']);
  if (c.temperature_2m >= 35) a.push(['flame', 'Extreme heat. Stay hydrated.']);
  if (aqi > 100) a.push(['triangle-alert', `Air quality is unhealthy for sensitive groups (AQI ${aqi}).`]);
  return a;
}

function rows() {
  const h = data.hourly, d = data.daily, i0 = idx();
  if (S.tab === 'day') return h.time.slice(i0, i0 + 24).map((tm, k) => { const i = i0 + k; return `<li><div><b>${k ? hr(tm) : 'Now'}</b><br><small>${(W[h.weather_code[i]] || UNK)[0]}</small></div><span class="t">${t(h.temperature_2m[i])}</span><i class="ico">${icon(h.weather_code[i], h.is_day[i])}</i></li>`; }).join('');
  return d.time.slice(0, S.tab === 'week' ? 7 : 16).map((dt, i) => `<li><div><b>${dayName(dt, i)}</b><br><small>${dayDate(dt)}</small></div><span class="t">${t(d.temperature_2m_max[i])}<br><small>${t(d.temperature_2m_min[i])}</small></span><i class="ico">${icon(d.weather_code[i], 1)}</i></li>`).join('');
}

function dash() {
  const c = data.current, h = data.hourly, d = data.daily, i0 = idx(), w = W[c.weather_code] || UNK, day = !!c.is_day;
  const avg = (a, b) => t(h.temperature_2m.slice(a, b).reduce((x, y) => x + y, 0) / (b - a));
  const pop = h.precipitation_probability[i0] ?? 0, uv = d.uv_index_max[0];
  const strip = h.time.slice(i0, i0 + 24).map((tm, k) => `<div class="hc"><span>${k ? hr(tm) : 'Now'}</span><i class="ico">${icon(h.weather_code[i0 + k], h.is_day[i0 + k])}</i><b>${t(h.temperature_2m[i0 + k]).replace(' ', '')}</b></div>`).join('');
  return `<div class="dash">
  <section class="card top hero"><div>
      <i class="ico xl" role="img" aria-label="${w[0]}">${icon(c.weather_code, day)}</i>
      <p class="big">${tu(c.temperature_2m)}</p>
      <p class="city">${esc(place.name)}${place.country_code ? ', ' + place.country_code : ''}</p>
      <p>${ic('thermometer', 18)}<span>${w[0]}, feels like ${t(c.apparent_temperature)}</span></p><hr>
      <p>${ic('calendar', 18)}<span id="dt"></span></p><p>${ic('clock', 18)}<span id="clk"></span></p></div>
    <div><h2>Temperature</h2>${area(h.temperature_2m.slice(0, 24), 'g1')}
      <div class="per">${[['Morning', avg(6, 12)], ['Afternoon', avg(12, 18)], ['Evening', avg(18, 24)], ['Night', avg(0, 6)]].map(p => `<div><small>${p[0]}</small><b>${p[1]}</b></div>`).join('')}</div>
      <div class="mini"><span>${ic('gauge', 16)}${Math.round(c.surface_pressure)} hPa</span><span>${ic('droplets', 16)}${Math.round(c.relative_humidity_2m)}%</span><span>${ic('eye', 16)}${dist(c.visibility ?? 0)}</span></div></div></section>
  <section class="card sm"><div class="hd"><h2>${ic('wind', 18)}Wind</h2></div>${area(h.wind_speed_10m.slice(i0, i0 + 24), 'g2', false)}<p class="val">${speed(c.wind_speed_10m)}</p></section>
  <section class="card sm"><div class="hd"><h2>${ic('umbrella', 18)}Rain chance</h2><span>${level(pop, [30, 60], ['Low', 'Moderate', 'High'])}</span></div>${ring(pop, pop + '%')}</section>
  <section class="card sm"><div class="hd"><h2>${ic('sun', 18)}UV index</h2><span>${level(uv, [3, 6, 8], ['Low', 'Moderate', 'High', 'Very high'])}</span></div>${ring(uv / 11 * 100, uv.toFixed(1))}</section>
  <section class="card sm"><div class="hd"><h2>${ic('cloud', 18)}Cloud cover</h2><span>${level(c.cloud_cover, [30, 70], ['Low', 'Moderate', 'High'])}</span></div>${ring(c.cloud_cover, c.cloud_cover + '%')}</section>
  <aside class="card week"><h2>${{ day: 'Next 24 hours', week: 'This week', ext: 'Next 16 days' }[S.tab]}</h2><div class="strip">${strip}</div><ul class="rows">${rows()}</ul></aside></div>`;
}

function charts() {
  const h = data.hourly, i0 = idx(), r = k => h[k].slice(i0, i0 + 48), tm = h.time.slice(i0, i0 + 48);
  const lbl = `<div class="per"><small>${hr(tm[0])}</small><small>${hr(tm[16])}</small><small>${hr(tm[32])}</small><small>${hr(tm[47])}</small></div>`;
  const tp = r('temperature_2m'), ws = r('wind_speed_10m');
  return `<div class="cols">
  <section class="card"><h2>Temperature, next 48 hours</h2>${area(tp, 'c1')}${lbl}<p><small>Low ${t(Math.min(...tp))}, high ${t(Math.max(...tp))}</small></p></section>
  <section class="card"><h2>Rain chance, next 48 hours</h2>${bars(r('precipitation_probability').map(x => x ?? 0))}${lbl}<p><small>Peak ${Math.max(...r('precipitation_probability').map(x => x ?? 0))}%</small></p></section>
  <section class="card"><h2>Wind, next 48 hours</h2>${area(ws, 'c3')}${lbl}<p><small>Peak ${speed(Math.max(...ws))}</small></p></section></div>`;
}

function cal() {
  const d = data.daily;
  return `<section class="card"><h2>16-day calendar</h2><div class="grid">${d.time.map((dt, i) => `<div class="tile ${i ? '' : 'now'}"><b>${new Date(dt + 'T12:00').toLocaleDateString('en', { weekday: 'short' })}</b><small>${dayDate(dt)}</small><i class="ico">${icon(d.weather_code[i], 1)}</i><span>${t(d.temperature_2m_max[i])}</span><small>${t(d.temperature_2m_min[i])}, rain ${d.precipitation_probability_max[i] ?? 0}%</small></div>`).join('')}</div></section>`;
}

function air() {
  const c = aq?.current;
  if (!c) return '<section class="card"><h2>Air quality</h2><p><small>Air quality data isn’t available for this location right now.</small></p></section>';
  const lv = level(c.us_aqi, [51, 101, 151, 201, 301], ['Good', 'Moderate', 'Unhealthy for sensitive groups', 'Unhealthy', 'Very unhealthy', 'Hazardous']);
  const P = [['PM2.5', c.pm2_5], ['PM10', c.pm10], ['Ozone', c.ozone], ['Nitrogen dioxide', c.nitrogen_dioxide], ['Sulphur dioxide', c.sulphur_dioxide], ['Carbon monoxide', c.carbon_monoxide]];
  return `<section class="card"><h2>Air quality index (US)</h2><p class="bigaqi">${c.us_aqi ?? 'n/a'}</p><p>${lv}</p>
  <div class="grid">${P.map(p => `<div class="tile"><small>${p[0]}</small><b>${p[1] != null ? Math.round(p[1] * 10) / 10 : 'n/a'}</b><small>µg/m³</small></div>`).join('')}</div></section>`;
}

function maps() {
  const { latitude: la, longitude: lo } = place;
  return `<section class="card"><h2>${esc(place.name)} on the map</h2><iframe class="map" title="Map of ${esc(place.name)}" loading="lazy" src="https://www.openstreetmap.org/export/embed.html?bbox=${lo - .2}%2C${la - .12}%2C${lo + .2}%2C${la + .12}&layer=mapnik&marker=${la}%2C${lo}"></iframe>
  <p><small>Map data from OpenStreetMap contributors.</small></p></section>`;
}

async function saved() {
  const l = store.get('saved', []);
  if (!l.length) return '<section class="card"><h2>Saved locations</h2><p><small>Nothing saved yet. Use the heart next to the city name to save a place.</small></p></section>';
  $('#view').innerHTML = '<div class="state"><div class="spin" role="status" aria-label="Loading"></div></div>';
  try {
    const r = await getJSON(`${API}?timezone=auto&current=temperature_2m,weather_code,is_day&latitude=${l.map(p => p.latitude)}&longitude=${l.map(p => p.longitude)}`);
    const arr = Array.isArray(r) ? r : [r];
    return `<section class="card"><h2>Saved locations</h2><div class="grid">${l.map((p, i) => { const c = arr[i].current; return `<div class="tile"><i class="ico">${icon(c.weather_code, c.is_day)}</i><b>${t(c.temperature_2m)}</b><span>${esc(p.name)}</span><small>${esc(p.country || '')}</small><div class="seg"><button type="button" data-a="open:${i}">Open</button><button type="button" data-a="rm:${i}" aria-label="Remove ${esc(p.name)}">${ic('x', 16)}</button></div></div>`; }).join('')}</div></section>`;
  } catch (e) { return `<section class="card"><h2>Saved locations</h2><p><small>${esc(errMsg(e))}</small></p></section>`; }
}

function set() {
  const seg = (k, opts) => `<div class="seg">${opts.map(o => `<button type="button" data-a="${k}:${o[0]}" aria-pressed="${String(S[k]) === String(o[0])}">${o[1]}</button>`).join('')}</div>`;
  return `<section class="card set"><h2>Settings</h2>
  <div><b>Temperature unit</b>${seg('unit', [['c', 'Celsius'], ['f', 'Fahrenheit']])}</div>
  <div><b>Theme</b>${seg('mode', [['dark', 'Dark'], ['light', 'Light']])}</div>
  <div><b>Clock</b>${seg('h24', [[false, '12-hour'], [true, '24-hour']])}</div>
  <div><b>Stored data</b><div class="seg"><button type="button" data-a="clear:recent">Clear recent searches</button><button type="button" data-a="clear:saved">Clear saved locations</button></div></div></section>`;
}

const V = { dash, charts, cal, air, maps, saved, set };
async function draw() {
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.v === S.view));
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === S.tab));
  $('#tabs').hidden = S.view !== 'dash';
  $('#mode').innerHTML = ic(S.mode === 'dark' ? 'moon' : 'sun', 18);
  $('#mode').setAttribute('aria-label', S.mode === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
  $('#unit').textContent = S.unit === 'c' ? '°C' : '°F';
  $('#unit').setAttribute('aria-label', S.unit === 'c' ? 'Switch to Fahrenheit' : 'Switch to Celsius');
  favBtn();
  if (!data) return;
  const c = data.current, w = W[c.weather_code] || UNK;
  document.body.dataset.theme = w[1] + '-' + (c.is_day ? 'day' : 'night');
  const a = alerts(), b = $('#badge'); b.hidden = !a.length; b.textContent = a.length;
  $('#alerts').innerHTML = a.length ? a.map(x => `<p>${ic(x[0], 18)}<span>${x[1]}</span></p>`).join('') : `<p>No weather alerts for ${esc(place.name)}.</p>`;
  $('#locName').textContent = `${place.name}, ${t(c.temperature_2m).replace(' ', '')}`;
  const html = await V[S.view]();
  $('#view').innerHTML = html; tick();
}
function tick() {
  if (!data) return;
  const n = new Date(Date.now() + data.utc_offset_seconds * 1000), o = { timeZone: 'UTC' };
  const dt = $('#dt'), ck = $('#clk');
  if (dt) dt.textContent = n.toLocaleDateString('en-GB', { ...o, day: 'numeric', month: 'long', year: 'numeric' });
  if (ck) ck.textContent = n.toLocaleTimeString('en-GB', { ...o, hour12: !S.h24, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
function setPref(k, v) { S[k] = v; store.set(k, v); document.documentElement.dataset.mode = S.mode; draw(); }

$('#nav').innerHTML = VIEWS.map(v => `<button type="button" data-v="${v[0]}"><span class="g">${ic(v[2], 20)}</span><span class="lbl">${v[1]}</span></button>`).join('');
$('#nav').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.view = b.dataset.v; draw(); };
$('.tabs').onclick = e => { const b = e.target.closest('button'); if (b) { S.tab = b.dataset.tab; draw(); } };
$('#mode').onclick = () => setPref('mode', S.mode === 'dark' ? 'light' : 'dark');
$('#unit').onclick = () => setPref('unit', S.unit === 'c' ? 'f' : 'c');
$('#fav').onclick = toggleFav;
$('#bell').onclick = () => { $('#alerts').hidden = !$('#alerts').hidden; };
$('#form').onsubmit = e => { e.preventDefault(); search($('#q').value); };
$('#q').onfocus = () => { const r = store.get('recent', []); if (r.length && !$('#q').value) showSugg(r, 'Recent searches'); };
$('#view').onclick = e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const [a, x] = b.dataset.a.split(':'), l = store.get('saved', []);
  if (a === 'open') { S.view = 'dash'; loadPlace(l[x]); }
  else if (a === 'rm') { store.set('saved', l.filter((_, i) => i !== +x)); draw(); }
  else if (a === 'clear') { store.set(x, []); draw(); }
  else setPref(a, a === 'h24' ? x === 'true' : x);
};
document.addEventListener('keydown', e => { if (e.key === 'Escape') { hideSugg(); $('#alerts').hidden = true; } });
document.addEventListener('click', e => {
  if (!e.target.closest('.search')) hideSugg();
  if (!e.target.closest('.bellwrap')) $('#alerts').hidden = true;
});
document.documentElement.dataset.mode = S.mode;
$('#pin').innerHTML = ic('map-pin', 22);
$('#logoMark').innerHTML = ic('cloud-sun', 24);
$('#sbtn').innerHTML = ic('search', 18);
$('#bell').insertAdjacentHTML('afterbegin', ic('bell', 20));
setInterval(tick, 1000);
draw();
const r0 = store.get('recent', []);
r0.length ? loadPlace(r0[0]) : show('welcome');
