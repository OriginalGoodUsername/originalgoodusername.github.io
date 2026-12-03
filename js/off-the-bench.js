const prefix = 'bench-v2:';
const ttl = 10 * 60 * 1000;
const pending = new Map();
const memory = new Map();

function read(key) {
  try { return JSON.parse(localStorage.getItem(prefix + key)) ?? memory.get(key); }
  catch { return memory.get(key); }
}

function write(key, value) {
  memory.set(key, value);
  try { localStorage.setItem(prefix + key, JSON.stringify(value)); } catch { /* Storage is optional. */ }
}

async function get(url) {
  const cached = read(url);
  if (cached && Date.now() < cached.until) return cached.data;
  const target = new URL(url);
  const github = target.origin === document.querySelector('#off-the-bench').dataset.githubApi;
  const bucket = target.pathname.startsWith('/search/') ? 'search' : 'core';
  const budget = 'reset-' + bucket;
  if (github && Date.now() < read(budget)) throw Error('GitHub request budget is exhausted');
  const response = await fetch(url, {credentials:'omit', referrerPolicy:'no-referrer', signal:AbortSignal.timeout(12000)});
  if (github && (response.headers.get('x-ratelimit-remaining') === '0' || response.status === 429 || response.status === 403)) {
    const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000;
    const retry = Number(response.headers.get('retry-after')) * 1000;
    write(budget, Math.max(reset, Date.now() + (retry || 60000)));
  }
  if (!response.ok) throw Error('Feed returned ' + response.status);
  const data = await response.json();
  write(url, {data, until:Date.now() + ttl});
  return data;
}

function json(url) {
  if (!pending.has(url)) pending.set(url, get(url).finally(() => pending.delete(url)));
  return pending.get(url);
}

async function loadCalendar(section) {
  const calendar = section.querySelector('.bench-heat[data-calendar]');
  if (!calendar) return;
  const response = await fetch(calendar.dataset.calendar);
  if (!response.ok) throw Error('Contribution calendar returned ' + response.status);
  const {startDay, cells} = await response.json();
  const day = new Date(startDay + 'T00:00:00Z');
  const dateLabel = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric',
  });
  const fragment = document.createDocumentFragment();
  cells.forEach(([x, y, count, level], index) => {
    const cell = document.createElementNS(calendar.namespaceURI, 'rect');
    cell.setAttribute('x', x);
    cell.setAttribute('y', y);
    cell.setAttribute('width', '18');
    cell.setAttribute('height', '18');
    cell.setAttribute('rx', '2');
    cell.setAttribute('class', 'bench-cell lv' + level);
    const label = dateLabel.format(day) + ' · ' + count + ' contribution' + (count === 1 ? '' : 's');
    cell.dataset.day = day.toISOString().slice(0, 10);
    cell.dataset.count = String(count);
    cell.dataset.level = String(level);
    cell.setAttribute('tabindex', index === cells.length - 1 ? '0' : '-1');
    cell.setAttribute('role', 'button');
    cell.setAttribute('aria-expanded', 'false');
    cell.setAttribute('aria-controls', 'bench-day');
    cell.setAttribute('aria-label', label);
    const title = document.createElementNS(calendar.namespaceURI, 'title');
    title.textContent = label;
    cell.append(title);
    fragment.append(cell);
    day.setUTCDate(day.getUTCDate() + 1);
  });
  calendar.append(fragment);
}

function start() {
  const root = document.querySelector('#off-the-bench');
  if (!root) return;
  if (root.querySelector('.bench-music')) {
    import('./bench-music.js').then(({loadMusic}) => loadMusic(root, json)).catch(() => {});
  }
  const section = root.querySelector('.bench-building');
  const calendar = section ? loadCalendar(section).catch(() => {}) : null;
  Promise.all([import('./bench-github.js'), calendar]).then(([{initGithub}]) =>
    initGithub(section, json)).then(commits => {
    root.benchCommits = commits;
    root.dispatchEvent(new CustomEvent('bench-commits', {detail:commits}));
  }).catch(() => {});
}

function afterFirstPaint() {
  if (document.hidden) start();
  else requestAnimationFrame(() => requestAnimationFrame(start));
}

if (document.readyState === 'complete') afterFirstPaint();
else window.addEventListener('load', afterFirstPaint, {once:true});

