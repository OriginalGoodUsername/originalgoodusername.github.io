const ZONE = 'America/Toronto';
const dateKey = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
});
const localTime = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONE, hour: 'numeric', minute: '2-digit',
});
const localStamp = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONE, dateStyle: 'full', timeStyle: 'short',
});
const calendarDay = new Intl.DateTimeFormat('en-US', {timeZone: 'UTC', month: 'short', day: 'numeric'});

function element(tag, value, className) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  if (className) node.className = className;
  return node;
}

function link(label, url) {
  const node = element('a', label);
  node.href = url;
  return node;
}

function relative(at) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(at)) / 60000));
  if (!minutes) return 'Just now';
  if (minutes < 60) return minutes + ' min ago';
  if (minutes < 1440) return Math.floor(minutes / 60) + ' h ago';
  return Math.floor(minutes / 1440) + ' d ago';
}

function commitRow(item, count = 1) {
  const li = element('li');
  const body = element('div', undefined, 'bench-commit-main');
  const title = link(item.message, item.url);
  title.className = 'bench-commit-title';
  body.append(title);
  if (count > 1) {
    const chip = element('span', '×' + count, 'bench-chip');
    chip.title = count + ' commits with this message on ' + item.day + ' (Toronto)';
    chip.setAttribute('aria-label', chip.title);
    body.append(' ', chip);
  }
  const repo = element('small', undefined, 'bench-commit-repo');
  if (item.project) repo.append(link(item.repo, item.project));
  else repo.textContent = item.repo;
  body.append(repo);
  const at = new Date(item.at);
  const time = element('time', relative(item.at));
  time.dateTime = item.at;
  time.title = localStamp.format(at) + ' · Toronto';
  time.append(element('small', localTime.format(at)));
  li.append(body, time);
  return li;
}

function groupCommits(commits) {
  const byKey = new Map();
  for (const item of commits) {
    const key = JSON.stringify([item.repo, item.message]);
    if (!byKey.has(key)) byKey.set(key, { item, count: 0 });
    const group = byKey.get(key);
    if (group.item.day === item.day) group.count += 1;
  }
  return Array.from(byKey.values());
}

function weekStart() {
  const midnight = new Date(dateKey.format(new Date()) + 'T00:00:00Z');
  midnight.setUTCDate(midnight.getUTCDate() - (midnight.getUTCDay() + 6) % 7);
  return midnight.toISOString().slice(0, 10);
}

function parseCommit(row, username, routes, profile) {
  const repo = row.repository;
  const owner = username.toLowerCase();
  if (repo?.private !== false || repo.owner?.login?.toLowerCase() !== owner ||
      repo.visibility === 'private' || row.author?.login?.toLowerCase() !== owner ||
      !/^[\w.-]+$/.test(repo.name) || !/^[0-9a-f]{40}$/.test(row.sha)) return null;
  const at = row.commit?.author?.date;
  const message = row.commit?.message?.split(/\r?\n/)[0].trim();
  if (!message || !Number.isFinite(Date.parse(at))) return null;
  return {
    repo: repo.name, at, day: dateKey.format(new Date(at)), message, sha: row.sha,
    url: profile + '/' + repo.name + '/commit/' + row.sha,
    project: routes[repo.name.toLowerCase()] || null,
  };
}

async function publicCommits(json, username, routes, profile, extra = '') {
  const query = 'author:' + username + ' user:' + username + extra;
  const base = '/search/commits?q=' + encodeURIComponent(query) + '&sort=author-date&order=desc&per_page=100';
  const results = new Map();
  let complete = false;
  let reliable = true;
  for (let page = 1; page <= 10; page++) {
    const data = await json(base + '&page=' + page);
    if (!Array.isArray(data.items)) throw Error('Missing public commit results');
    reliable = reliable && data.incomplete_results === false;
    for (const row of data.items) {
      const item = parseCommit(row, username, routes, profile);
      if (item) results.set(item.repo + '/' + item.sha, item);
    }
    if (data.items.length < 100 || page * 100 >= data.total_count) {
      complete = reliable;
      break;
    }
    const collected = Array.from(results.values());
    if (!extra && collected.length && collected.at(-1).day < weekStart() && groupCommits(collected).length >= 5) break;
  }
  const commits = Array.from(results.values()).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { commits, complete, reliable };
}

function renderFeed(section, profile, result) {
  const groups = groupCommits(result.commits).slice(0, 5);
  if (!groups.length) return;
  const panel = section.querySelector('.bench-commits');
  const header = element('header');
  header.append(element('h4', 'Latest public commits'), element('small', 'Toronto time'));
  const list = element('ul', undefined, 'bench-commit-list');
  const more = link('More on GitHub ↗', profile);
  more.className = 'bench-more';
  panel.replaceChildren(header, list, more);
  function displayLatest(day) {
    const visible = day ? groupCommits(result.commits.filter(row => row.day !== day)).slice(0, 5) : groups;
    header.querySelector('h4').textContent = day ? 'Recent commits on other days' : 'Latest public commits';
    list.replaceChildren(...visible.map(group => commitRow(group.item, group.count)));
    panel.hidden = !visible.length;
  }
  displayLatest(section.querySelector('.bench-cell[aria-expanded=true]')?.dataset.day);
  section.addEventListener('bench-day-change', event => displayLatest(event.detail));

  const start = weekStart();
  if (!result.reliable || (!result.complete && result.commits.at(-1).day >= start)) return;
  const counts = new Map();
  for (const item of result.commits.filter(item => item.day >= start)) {
    counts.set(item.repo, (counts.get(item.repo) || 0) + 1);
  }
  const sorted = Array.from(counts).sort((a, b) => b[1] - a[1]);
  if (!sorted.length || sorted[0][1] === sorted[1]?.[1]) return;
  const [name, count] = sorted[0];
  const winner = result.commits.find(item => item.repo === name);
  const week = section.querySelector('.bench-week');
  week.append(element('small', 'Most active this week'), link(name,
    winner.project || profile + '/' + name),
    element('span', count + ' public commit' + (count === 1 ? '' : 's') + ' since Monday'));
  const narrow = matchMedia('(max-width: 550px)');
  function updateWeek() {
    week.hidden = groups.slice(0, narrow.matches ? 3 : 5).every(group => group.item.repo === name);
  }
  updateWeek();
  narrow.addEventListener('change', updateWeek);
}

async function publicLanguages(json, username) {
  const repos = [];
  for (let page = 1; ; page++) {
    const batch = await json('/users/' + username + '/repos?type=owner&per_page=100&page=' + page);
    if (!Array.isArray(batch)) throw Error('Missing public repo results');
    repos.push(...batch.filter(repo => repo.private === false && repo.owner?.login === username &&
      /^[\w.-]+$/.test(repo.name)));
    if (batch.length < 100) break;
  }
  const storageKey = 'bench-lang-by-repo-v1:' + username;
  let previous = {};
  try { previous = JSON.parse(localStorage.getItem(storageKey)) || {}; } catch { /* Storage optional. */ }
  const verified = {};
  const totals = new Map();
  // A fresh public repository list gates reuse. A push or default-branch change
  // invalidates its language breakdown without polling every repo every 10 min.
  for (const repo of repos) {
    const signature = JSON.stringify([repo.name, repo.pushed_at, repo.size, repo.default_branch]);
    const saved = previous[repo.id];
    const bytes = saved?.signature === signature ? saved.bytes :
      await json('/repos/' + username + '/' + encodeURIComponent(repo.name) + '/languages');
    if (!bytes || typeof bytes !== 'object' || Array.isArray(bytes)) throw Error('Invalid language totals');
    for (const [language, amount] of Object.entries(bytes)) {
      if (!Number.isSafeInteger(amount) || amount < 0) throw Error('Invalid language byte count');
      totals.set(language, (totals.get(language) || 0) + amount);
    }
    verified[repo.id] = { signature, bytes };
  }
  try { localStorage.setItem(storageKey, JSON.stringify(verified)); } catch { /* Storage optional. */ }
  return { totals, count: repos.length };
}

function renderLanguages(panel, { totals, count }) {
  const sum = Array.from(totals.values()).reduce((a, b) => a + b, 0);
  if (!sum) return;
  const sorted = Array.from(totals).sort((a, b) => b[1] - a[1]);
  const shown = sorted.slice(0, 3);
  if (sorted.length > 3) shown.push(['Other', sorted.slice(3).reduce((n, row) => n + row[1], 0)]);
  const header = element('header');
  header.append(element('h4', 'Languages'), element('small', 'By code bytes · ' + count + ' public repos'));
  const bar = element('div', undefined, 'bench-lang-bar');
  bar.setAttribute('aria-hidden', 'true');
  const legend = element('ul', undefined, 'bench-lang-legend');
  shown.forEach(([language, bytes], index) => {
    const mark = element('i', undefined, 'bench-lang-' + index);
    mark.style.flexGrow = String(bytes / sum);
    bar.append(mark);
    const key = element('li');
    key.append(element('i', undefined, 'bench-lang-' + index), language + ' ',
      element('b', (100 * bytes / sum).toFixed(1) + '%'));
    legend.append(key);
  });
  panel.replaceChildren(header, bar, legend);
  panel.hidden = false;
}

function calendarControls(section, getDay) {
  const svg = section.querySelector('.bench-heat');
  if (!svg) return;
  const cells = Array.from(svg.querySelectorAll('[data-day]'));
  const hint = section.querySelector('.bench-day-hint');
  const panel = section.querySelector('.bench-day');
  const close = panel.querySelector('button');
  let selected = null;
  let calendarLabel;
  function selectLabel(value) {
    selected.setAttribute('aria-label', value);
    selected.querySelector('title').textContent = value;
    hint.textContent = value;
  }
  function clearSelection() {
    selectLabel(calendarLabel);
    selected.setAttribute('aria-expanded', 'false');
    selected = null;
  }
  function active(cell) {
    const previous = svg.querySelector('[tabindex="0"]');
    if (previous) previous.tabIndex = -1;
    cell.tabIndex = 0;
    hint.textContent = (selected || cell).getAttribute('aria-label');
  }
  async function open(cell) {
    if (selected) clearSelection();
    selected = cell;
    calendarLabel = cell.getAttribute('aria-label');
    active(cell);
    cell.setAttribute('aria-expanded', 'true');
    const body = panel.querySelector('.bench-day-body');
    const dayLabel = calendarDay.format(new Date(cell.dataset.day + 'T00:00:00Z'));
    const fullDate = dayLabel + ', ' + cell.dataset.day.slice(0, 4);
    selectLabel(fullDate);
    section.dispatchEvent(new CustomEvent('bench-day-change', {detail:cell.dataset.day}));
    const title = panel.querySelector('h4');
    title.textContent = dayLabel;
    body.replaceChildren(element('p', 'Loading public commits…'));
    panel.hidden = false;
    close.focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    let rows;
    try {
      rows = await getDay(cell.dataset.day);
    } catch {
      if (selected === cell) body.replaceChildren(element('p', 'Public commits unavailable for this day.'));
      return;
    }
    if (selected !== cell) return;
    const countLabel = rows.length + ' public commit' + (rows.length === 1 ? '' : 's');
    title.textContent = dayLabel + ' · ' + countLabel;
    selectLabel(fullDate + ' · ' + countLabel);
    body.replaceChildren();
    if (!rows.length) {
      return;
    }
    const list = element('ul', undefined, 'bench-commit-list');
    for (const {item, count} of groupCommits(rows)) list.append(commitRow(item, count));
    body.append(element('small', 'Toronto time'), list);
  }
  function dismiss() {
    if (!selected) return;
    panel.hidden = true;
    const cell = selected;
    clearSelection();
    cell.focus();
    section.dispatchEvent(new CustomEvent('bench-day-change', {detail:null}));
  }
  close.addEventListener('click', dismiss);
  section.addEventListener('keydown', event => {
    if (event.key === 'Escape' && selected) {
      event.preventDefault();
      dismiss();
    }
  });
  svg.addEventListener('focusin', event => { if (event.target.dataset.day) active(event.target); });
  svg.addEventListener('pointerover', event => {
    if (event.target.dataset.day) hint.textContent = (selected || event.target).getAttribute('aria-label');
  });
  svg.addEventListener('pointerleave', () => {
    hint.textContent = (selected || svg.querySelector(':focus'))?.getAttribute('aria-label') || 'Select a day';
  });
  svg.addEventListener('click', event => { if (event.target.dataset.day) open(event.target); });
  svg.addEventListener('keydown', event => {
    const cell = event.target;
    if (!cell.dataset.day) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      open(cell);
      return;
    }
    const index = cells.indexOf(cell);
    const move = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7, Home: -index, End: cells.length - index - 1 };
    if (Object.hasOwn(move, event.key)) {
      event.preventDefault();
      const target = cells[Math.max(0, Math.min(cells.length - 1, index + move[event.key]))];
      target.focus();
    }
  });
}

function revealStats(section) {
  if (!('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    section.classList.add('bench-in-view');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const stats = section.querySelectorAll('[data-target]');
    const start = performance.now();
    function frame(now) {
      const progress = Math.min((now - start) / 520, 1);
      for (const stat of stats) stat.textContent = Math.round(progress * Number(stat.dataset.target)).toLocaleString();
      if (progress < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
  observer.observe(section);
}

export async function initGithub(section, getJSON) {
  if (!section) return [];
  const username = section.dataset.user;
  const {githubApi, githubProfile} = section.closest('.bench').dataset;
  const json = path => getJSON(new URL(path, githubApi).href);
  const routes = JSON.parse(section.dataset.projects);
  const history = publicCommits(json, username, routes, githubProfile);
  calendarControls(section, async day => {
    const result = await history;
    if (result.complete || (result.reliable && result.commits.at(-1)?.day < day)) {
      return result.commits.filter(row => row.day === day);
    }
    // The search API accepts UTC dates. Cover both UTC days of a Toronto day,
    // then apply the same Toronto day test used for every visible time.
    const next = new Date(day + 'T00:00:00Z');
    next.setUTCDate(next.getUTCDate() + 1);
    const query = ' author-date:' + day + '..' + next.toISOString().slice(0, 10);
    const older = await publicCommits(json, username, routes, githubProfile, query);
    if (!older.complete) throw Error('Incomplete public commit search');
    return older.commits.filter(row => row.day === day);
  });
  revealStats(section);
  const languages = publicLanguages(json, username)
    .then(result => renderLanguages(section.querySelector('.bench-languages'), result))
    .catch(() => {}); // The calendar and commits do not depend on the languages API.
  Promise.allSettled([history, languages]).then(() => {
    if (!section.querySelector('.bench-calendar, .bench-commits:not([hidden]), .bench-languages:not([hidden])')) {
      section.hidden = true;
    }
  });
  try {
    const result = await history;
    renderFeed(section, githubProfile, result);
    return result.commits;
  } catch {
    return [];
  }
}
