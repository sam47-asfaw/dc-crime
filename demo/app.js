{
const D = window.CRIME, R = D.results;
const $ = id => document.getElementById(id);
const NAMES = {
  'THEFT/OTHER': 'Theft', 'THEFT F/AUTO': 'Theft from a vehicle', 'MOTOR VEHICLE THEFT': 'Vehicle stolen',
  'ROBBERY': 'Robbery', 'ASSAULT W/DANGEROUS WEAPON': 'Assault with a weapon', 'BURGLARY': 'Burglary',
  'HOMICIDE': 'Homicide', 'SEX ABUSE': 'Sex abuse', 'ARSON': 'Arson',
};
const OFFENSES = D.offenses.map(o => NAMES[o]);
const VIOLENT = new Set(['ROBBERY', 'ASSAULT W/DANGEROUS WEAPON', 'HOMICIDE', 'SEX ABUSE'].map(o => D.offenses.indexOf(o)));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov'];
const DAYS_COVERED = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 4];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const SHIFTS = [['DAY', 'Day, 7 am to 3 pm'], ['EVENING', 'Evening, 3 pm to 11 pm'], ['MIDNIGHT', 'Night, 11 pm to 7 am']];
const FIELDS = 6; // block, offense, month, weekday, hour, ward
const num = n => n.toLocaleString('en-US');
const pct = p => Math.round(p * 100) + '%';
const reports = n => `${num(n)} ${n === 1 ? 'report' : 'reports'}`;
const hourName = h => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
const title = s => s.toLowerCase().replace(/(^|[ (])[a-z]/g, c => c.toUpperCase())
  .replace(/\b(Ne|Nw|Se|Sw)\b/g, c => c.toUpperCase()).replace(/ (Block Of|And) /g, c => c.toLowerCase());

const filter = { offense: -1, ward: 0, month: 0 };
let perBlock, picked = -1;

function options(id, items) {
  $(id).innerHTML = items.map(([value, text]) => `<option value="${value}">${text}</option>`).join('');
}
options('offense', [[-1, 'All offenses'], ...OFFENSES.map((o, i) => [i, o])]);
options('ward', [[0, 'All wards'], ...[1, 2, 3, 4, 5, 6, 7, 8].map(w => [w, 'Ward ' + w])]);
options('month', [[0, 'All months'], ...MONTHS.map((m, i) => [i + 1, m])]);
options('psa', Object.keys(D.chances).map(p => [p, 'Area ' + p]));
options('day', DAYS.map((d, i) => [i, d]));

function bar(name, value, max, label, extra = '') {
  return `<div class="bar ${extra}"><span>${name}</span><span>${label}</span><u><i style="width:${value / max * 100}%"></i></u></div>`;
}

/* ---- tooltip ---- */
function tip(text, x, y) {
  const t = $('tip');
  t.hidden = !text;
  if (!text) return;
  t.textContent = text;
  t.style.left = Math.max(8, Math.min(x + 14, innerWidth - t.offsetWidth - 8)) + 'px';
  t.style.top = (y + 18 + t.offsetHeight > innerHeight ? y - t.offsetHeight - 12 : y + 18) + 'px';
}

/* ---- map ---- */
const canvas = $('map'), ctx = canvas.getContext('2d');
const SQUASH = Math.cos(38.9 * Math.PI / 180);
const X = D.blocks.map(b => b[1] * SQUASH), Y = D.blocks.map(b => -b[2]);
const range = a => a.reduce(([lo, hi], v) => [Math.min(lo, v), Math.max(hi, v)], [Infinity, -Infinity]);
const [x0, x1] = range(X), [y0, y1] = range(Y);
const view = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, zoom: 1 };
const scale = () => Math.min(canvas.clientWidth / (x1 - x0), canvas.clientHeight / (y1 - y0)) * .93 * view.zoom;
const place = i => [(X[i] - view.x) * scale() + canvas.clientWidth / 2, (Y[i] - view.y) * scale() + canvas.clientHeight / 2];
// Dots shrink with the map, so a phone shows the same picture.
const radius = n => Math.min(1.35, canvas.clientWidth / 520) * Math.sqrt(n) * Math.sqrt(view.zoom);
const WARD_CENTERS = [1, 2, 3, 4, 5, 6, 7, 8].map(w => {
  const ids = D.blocks.flatMap((b, i) => b[3] === w ? [i] : []);
  const mean = a => ids.reduce((s, i) => s + a[i], 0) / ids.length;
  return [w, mean(X), mean(Y)];
});

function drawMap() {
  const ratio = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const color = name => { canvas.style.color = `var(--${name})`; return getComputedStyle(canvas).color; };
  const red = color('red'), mute = color('mute'), ink = color('ink'), ground = color('wash');
  const dot = (i, r) => { const [x, y] = place(i); ctx.beginPath(); ctx.arc(x, y, r, 0, 7); };
  // Every block stays as a faint speck, which draws the street plan.
  ctx.fillStyle = mute; ctx.globalAlpha = .5;
  X.forEach((_, i) => { if (!perBlock[i]) { dot(i, .9 * Math.sqrt(view.zoom)); ctx.fill(); } });
  ctx.fillStyle = red; ctx.globalAlpha = .55;
  X.forEach((_, i) => { if (perBlock[i]) { dot(i, radius(perBlock[i])); ctx.fill(); } });
  ctx.globalAlpha = 1;
  if (picked >= 0) { dot(picked, Math.max(6, radius(perBlock[picked]) + 3)); ctx.strokeStyle = ink; ctx.lineWidth = 2.5; ctx.stroke(); }
  ctx.font = '600 14px "Public Sans", system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.lineJoin = 'round';
  for (const [ward, wx, wy] of WARD_CENTERS) {
    const x = (wx - view.x) * scale() + w / 2, y = (wy - view.y) * scale() + h / 2;
    ctx.strokeStyle = ground; ctx.lineWidth = 5; ctx.strokeText('Ward ' + ward, x, y);
    ctx.fillStyle = ink; ctx.fillText('Ward ' + ward, x, y);
  }
  $('key').innerHTML = [1, 10, 100].map(n => {
    const d = Math.max(2, 2 * radius(n)); return `<span><i style="width:${d}px;height:${d}px"></i>${n}</span>`;
  }).join('') + '<span>reports on a block</span>';
  $('out').disabled = view.zoom <= 1; $('in').disabled = view.zoom >= 16;
  canvas.style.touchAction = view.zoom > 1 ? 'none' : 'pan-y';
}
function zoomTo(z) {
  view.zoom = Math.max(1, Math.min(16, z));
  if (view.zoom === 1) { view.x = (x0 + x1) / 2; view.y = (y0 + y1) / 2; }
  drawMap();
}
function frameWard() {
  if (!filter.ward) return zoomTo(1);
  const ids = D.blocks.flatMap((b, i) => b[3] === filter.ward ? [i] : []);
  const [a, b] = range(ids.map(i => X[i])), [c, d] = range(ids.map(i => Y[i]));
  view.x = (a + b) / 2; view.y = (c + d) / 2; view.zoom = 1;
  zoomTo(Math.min(canvas.clientWidth / (b - a), canvas.clientHeight / (d - c)) * .9 / scale());
}
function nearest(e) {
  const box = canvas.getBoundingClientRect(), mx = e.clientX - box.left, my = e.clientY - box.top;
  let best = -1, gap = e.pointerType === 'touch' ? 24 : 12;
  X.forEach((_, i) => {
    if (!perBlock[i]) return;
    const [x, y] = place(i), d = Math.max(0, Math.hypot(x - mx, y - my) - radius(perBlock[i]));
    if (d < gap) { gap = d; best = i; }
  });
  return best;
}
function pick(i) {
  picked = i;
  if (i >= 0) {
    const [name, , , ward, psa] = D.blocks[i], counts = OFFENSES.map(() => 0);
    each((block, offense) => { if (block === i) counts[offense]++; });
    const parts = counts.map((n, o) => [n, OFFENSES[o]]).filter(p => p[0]).sort((a, b) => b[0] - a[0]);
    $('picked').textContent = `${title(name)}, ward ${ward}, police service area ${psa}. ${parts.map(p => `${p[1]}: ${p[0]}`).join(', ')}.`;
    $('psa').value = psa; drawChance();
  } else $('picked').textContent = 'Tap a dot to see what was reported on that block.';
  drawMap();
}
let drag = null;
canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, moved: false }; });
canvas.addEventListener('pointermove', e => {
  if (drag && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > (drag.moved ? 0 : 5)) {
    if (!drag.moved) canvas.setPointerCapture(e.pointerId);
    if (view.zoom > 1) { view.x -= (e.clientX - drag.x) / scale(); view.y -= (e.clientY - drag.y) / scale(); drawMap(); }
    drag = { x: e.clientX, y: e.clientY, moved: true };
    return tip();
  }
  const i = nearest(e);
  tip(i >= 0 && `${title(D.blocks[i][0])}: ${reports(perBlock[i])}`, e.clientX, e.clientY);
});
canvas.addEventListener('pointerup', e => { if (drag && !drag.moved) pick(nearest(e)); drag = null; });
canvas.addEventListener('pointercancel', () => { drag = null; });
canvas.addEventListener('pointerleave', () => tip());
$('in').onclick = () => zoomTo(view.zoom * 1.7);
$('out').onclick = () => zoomTo(view.zoom / 1.7);

/* ---- filtered charts ---- */
// Calls fn for incidents that pass the filters, ignoring any filter named in `skip`.
function each(fn, skip) {
  const a = D.incidents;
  for (let i = 0; i < a.length; i += FIELDS) {
    if (filter.offense >= 0 && skip !== 'offense' && a[i + 1] !== filter.offense) continue;
    if (filter.month && skip !== 'month' && a[i + 2] !== filter.month) continue;
    if (filter.ward && a[i + 5] !== filter.ward) continue;
    fn(a[i], a[i + 1], a[i + 2], a[i + 3], a[i + 4]);
  }
}
function draw() {
  perBlock = new Uint16Array(D.blocks.length);
  const hours = new Array(168).fill(0), byOffense = OFFENSES.map(() => 0), byMonth = MONTHS.map(() => 0);
  let total = 0;
  each((block, o, m, day, hour) => { total++; perBlock[block]++; hours[day * 24 + hour]++; });
  each((b, o) => byOffense[o]++, 'offense');
  each((b, o, m) => byMonth[m - 1]++, 'month');

  $('total').textContent = num(total);
  $('totalnote').textContent = [
    filter.offense < 0 ? (total === 1 ? 'crime' : 'crimes') : `${total === 1 ? 'report' : 'reports'} of ${OFFENSES[filter.offense].toLowerCase()}`,
    filter.ward ? `in ward ${filter.ward}` : 'across the city',
    filter.month ? `in ${$('month').selectedOptions[0].text}` : 'from January 1 to November 4',
  ].join(' ');
  const most = Math.max(...byOffense, 1);
  $('bars').innerHTML = byOffense.map((n, i) =>
    `<button class="bar ${filter.offense >= 0 && filter.offense !== i ? 'off' : ''}" data-i="${i}" aria-pressed="${filter.offense === i}"><span>${OFFENSES[i]}</span><span>${num(n)}</span><u><i style="width:${n / most * 100}%"></i></u></button>`).join('');

  const rate = byMonth.map((n, i) => n / DAYS_COVERED[i]), top = Math.max(...rate, .001);
  const short = r => r >= 10 ? Math.round(r) : r.toFixed(1);
  $('months').innerHTML = rate.map((r, i) =>
    `<button class="${filter.month && filter.month !== i + 1 ? 'off' : ''}" data-i="${i + 1}" aria-pressed="${filter.month === i + 1}" aria-label="${MONTHS[i]}: ${short(r)} a day" data-tip="${MONTHS[i]}: ${reports(byMonth[i])}, ${short(r)} a day">${short(r)}<i style="height:${r / top * 170}px"></i></button>`).join('');

  const peak = Math.max(...hours), at = hours.indexOf(peak);
  $('heat').innerHTML = '<span></span>' + [0, 6, 12, 18].map(h => `<b>${hourName(h)}</b>`).join('') +
    DAYS.map((d, i) => `<span>${d.slice(0, 3)}</span>` + hours.slice(i * 24, i * 24 + 24).map((n, h) =>
      `<i style="--p:${peak ? n / peak * 100 : 0}%" data-tip="${d}, ${hourName(h)}: ${reports(n)}"></i>`).join('')).join('');
  $('heatnote').textContent = peak
    ? `Busiest is ${DAYS[at / 24 | 0]} in the hour from ${hourName(at % 24)}, with ${reports(peak)}. Start times are often estimates.`
    : 'No reports match these filters.';
  if (picked >= 0 && !perBlock[picked]) pick(-1); else pick(picked);
}
function set(key, value) {
  filter[key] = value; $(key).value = value; draw();
  if (key === 'ward') frameWard();
}
for (const key of ['offense', 'ward', 'month']) $(key).onchange = e => set(key, +e.target.value);
$('clear').onclick = () => { set('offense', -1); set('month', 0); set('ward', 0); };
const toggler = (id, key, none) => $(id).addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const i = +b.dataset.i; set(key, filter[key] === i ? none : i);
  $(id).querySelector(`[data-i="${i}"]`).focus();
});
toggler('bars', 'offense', -1); toggler('months', 'month', 0);
$('mlab').innerHTML = MONTHS.map(m => `<span>${m}</span>`).join('');
document.addEventListener('pointerover', e => {
  const t = e.target.closest?.('[data-tip]');
  if (t) tip(t.dataset.tip, e.clientX, e.clientY); else if (e.target !== canvas) tip();
});

/* ---- models ---- */
function drawChance() {
  const area = D.chances[$('psa').value], day = +$('day').value;
  $('chance').innerHTML = `<h3>${DAYS[day]} in area ${$('psa').value}</h3>` + SHIFTS.map(([key, name]) =>
    `<div class="big">${pct(area[key][day])}</div>` + bar(name, area[key][day], 1, '')).join('');
}
$('psa').onchange = $('day').onchange = drawChance;

function drawCalibration() {
  const svg = $('cal'), w = svg.clientWidth, h = 290, max = .8, L = 44, B = 44;
  const x = v => L + v / max * (w - L - 14), y = v => h - B - v / max * (h - B - 12);
  const ticks = [0, .2, .4, .6, .8];
  svg.innerHTML = ticks.map(t => `<line x1="${L}" x2="${w - 14}" y1="${y(t)}" y2="${y(t)}" stroke="var(--line)"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${pct(t)}</text><text x="${x(t)}" y="${h - B + 18}" text-anchor="middle">${pct(t)}</text>`).join('')
    + `<line x1="${x(0)}" y1="${y(0)}" x2="${x(max)}" y2="${y(max)}" stroke="var(--mute)" stroke-width="2"/>`
    + `<text x="${x(.6)}" y="${y(.6) + 34}">perfect</text><text x="${(L + w) / 2}" y="${h - 4}" text-anchor="middle">Predicted chance (up: share that had a report)</text>`
    + R.count_model.calibration.map(c => `<circle cx="${x(c.predicted)}" cy="${y(c.observed)}" r="6" fill="var(--red)" stroke="var(--wash)" stroke-width="2" data-tip="Predicted ${pct(c.predicted)}, happened ${pct(c.observed)}"/>`).join('');
}
new ResizeObserver(() => { drawCalibration(); drawMap(); }).observe(document.body);
const cs = R.count_model.scores;
$('calnote').textContent = `Tested on ${num(R.count_model.n_test)} area shifts from September 1 on. Chances ran slightly low, because reports rose in the fall. Shown one shift with a report and one without, it picks the right one ${pct(cs['Poisson regression'].auc)} of the time, against ${pct(cs['Average for the area'].auc)} for each area's plain average and 50% for a coin toss.`;
const om = R.offense_model;
const labels = { 'Always guess the commonest': 'Always guessing theft', 'Original random forest': 'The project’s first model', 'LightGBM': 'New model' };
$('scores').innerHTML = Object.entries(om.scores).map(([k, s]) => bar(labels[k], s.accuracy, 1, pct(s.accuracy), k === 'LightGBM' ? '' : 'off')).join('');
$('recall').innerHTML = om.per_class.map(c => bar(NAMES[c.offense], c.recall, 1, `${pct(c.recall)} of ${num(c.n)}`)).join('');

/* ---- wards ---- */
const wards = [1, 2, 3, 4, 5, 6, 7, 8].map(() => [0, 0, 0]);
for (let i = 0; i < D.incidents.length; i += FIELDS) {
  const w = wards[D.incidents[i + 5] - 1], o = D.incidents[i + 1];
  w[0]++; if (VIOLENT.has(o)) w[1]++; if (D.offenses[o] === 'HOMICIDE') w[2]++;
}
$('wards').innerHTML = '<thead><tr><th>Ward</th><th>Reports</th><th>Violent</th><th>Violent share</th><th>Homicides</th></tr></thead><tbody>' +
  wards.map((w, i) => `<tr><td>${i + 1}</td><td>${num(w[0])}</td><td>${num(w[1])}</td><td>${pct(w[1] / w[0])}</td><td>${w[2]}</td></tr>`).join('') + '</tbody>';

new MutationObserver(drawMap).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', drawMap);
document.fonts?.ready.then(drawMap);
draw(); drawChance();
}
