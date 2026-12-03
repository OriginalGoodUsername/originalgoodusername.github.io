// Spotify listening history is public only through Vraj's allowlisted Worker.
const ranges = {short_term: '4 weeks', medium_term: '6 months', long_term: '1 year'};
const toronto = 'America/Toronto';
const timeLabel = new Intl.DateTimeFormat('en-CA', {
  timeZone: toronto, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});
const hourLabel = new Intl.DateTimeFormat('en-CA', {
  timeZone: toronto, hour: 'numeric', hourCycle: 'h23',
});

function el(tag, className, label) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (label) result.textContent = label;
  return result;
}

function svg(tag, attrs) {
  const result = document.createElementNS(document.querySelector('.bench svg').namespaceURI, tag);
  for (const [name, value] of Object.entries(attrs)) result.setAttribute(name, value);
  return result;
}

function safeURL(value, host) {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.host === host && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

function spotifyLink(item, label, className) {
  const url = safeURL(item.url, 'open.spotify.com');
  const link = el(url ? 'a' : 'span', className, label);
  if (url) link.href = url;
  return link;
}

function art(item, alt, size) {
  const url = safeURL(item.image, 'i.scdn.co');
  if (!url) return null;
  const image = el('img');
  image.width = image.height = size;
  image.alt = alt;
  image.loading = 'lazy';
  image.decoding = 'async';
  image.referrerPolicy = 'no-referrer';
  image.addEventListener('error', () => image.remove(), {once: true});
  image.src = url;
  return image;
}

function named(items) {
  return Array.isArray(items) ? items.filter(item => typeof item?.name === 'string' && item.name.trim()) : [];
}

function heading(title, note) {
  const header = el('header');
  header.append(el('h4', '', title));
  if (note) header.append(el('small', '', note));
  return header;
}

function listenURL(worker, range) {
  return worker + '?' + new URLSearchParams({range, limit: '50'});
}

function tintAlbum(panel, track) {
  const cover = safeURL(track.image, 'i.scdn.co');
  panel.style.setProperty('--bench-cover', cover ? 'url("' + cover.replace(/["\\]/g, '') + '")' : 'none');
}

function recordPlayer(track, playing) {
  const player = el('div', 'player');
  const image = art(track, 'Album cover for ' + (track.album || track.name), 300);
  if (image) {
    const sleeve = spotifyLink(track, '', 'sleeve');
    if (sleeve.href) sleeve.setAttribute('aria-label', 'Open ' + track.name + ' by ' + track.artists + ' on Spotify');
    sleeve.append(image);
    player.append(sleeve);
  }
  const song = el('div', 'song');
  const state = el('span', 'meta', playing ? 'Now playing' : 'Last played');
  if (playing) {
    const eq = el('span', 'bench-eq');
    eq.setAttribute('aria-hidden', 'true');
    eq.append(el('i'), el('i'), el('i'));
    state.append(eq);
  }
  song.append(state, el('h4', '', track.name), el('p', '', track.artists));
  if (!playing && Number.isFinite(Date.parse(track.played_at))) {
    const time = el('time', '', timeLabel.format(new Date(track.played_at)) + ' · Toronto');
    time.dateTime = track.played_at;
    song.append(time);
  }
  if (safeURL(track.url, 'open.spotify.com')) song.append(spotifyLink(track, 'Open in Spotify ↗', 'spotify'));
  player.append(song);
  return player;
}

function recentCovers(history) {
  const tracks = history.slice(0, 5);
  if (!tracks.length) return null;
  const recent = el('div', 'recent');
  recent.append(heading('Recent tracks', 'Last ' + tracks.length + (tracks.length === 1 ? ' play' : ' plays')));
  const list = el('ol', 'bench-covers');
  for (const [index, track] of tracks.entries()) {
    const item = el('li');
    const link = spotifyLink(track);
    const image = art(track, '', 112);
    if (image) link.append(image);
    if (index === 0) link.append(el('span', 'bench-last', 'Last'));
    link.append(el('b', '', track.name), el('small', '', track.artists));
    item.append(link);
    list.append(item);
  }
  recent.append(list);
  return recent;
}

function artistTrackTiles(groups) {
  const list = el('ol', 'bench-detail-tracks');
  for (const {track, count} of groups) {
    const li = el('li');
    const link = spotifyLink(track);
    const image = art(track, '', 96);
    if (image) link.append(image);
    link.append(el('span', 'bench-track-title', track.name));
    if (count > 1) {
      const chip = el('span', 'bench-chip', '×' + count);
      chip.setAttribute('aria-label', count + ' plays');
      link.append(chip);
    }
    li.append(link);
    list.append(li);
  }
  return list;
}

function artistDetail(panel, artist, groups, sampleSize) {
  const title = el('header');
  const close = el('button', 'bench-detail-close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close artist details');
  const plays = groups.reduce((total, group) => total + group.count, 0);
  const countLabel = sampleSize ? ' · ' + plays + ' of my last ' + sampleSize + (sampleSize === 1 ? ' play' : ' plays') : '';
  title.append(el('h5', '', artist.name + countLabel), close);
  panel.replaceChildren(title);
  if (groups.length) panel.append(artistTrackTiles(groups));
  if (safeURL(artist.url, 'open.spotify.com')) panel.append(spotifyLink(artist, 'Artist on Spotify ↗', 'bench-artist-link'));
  return close;
}

function recentArtistTracks(artist, history) {
  const counts = new Map();
  for (const track of history) {
    if (!track.artists?.split(', ').includes(artist.name)) continue;
    const key = track.url || track.name;
    if (!counts.has(key)) counts.set(key, {track, count: 0});
    counts.get(key).count++;
  }
  return [...counts.values()];
}

function rankedArtists(data, history, json, worker) {
  const section = el('div', 'artists');
  const initial = named(data.top_artists).slice(0, 5);
  if (!initial.length) return null;
  const supportsRanges = Object.hasOwn(ranges, data.range);
  const header = heading('Top artists', supportsRanges ? 'Spotify rank' : 'Spotify rank · about 4 weeks');
  const controls = el('div', 'ranges');
  controls.setAttribute('role', 'group');
  controls.setAttribute('aria-label', 'Artist ranking period');
  const list = el('ol', 'bench-artists');
  const panel = el('div', 'bench-artist-detail');
  panel.id = 'bench-artist-detail';
  panel.hidden = true;
  section.append(header, controls, list, panel);
  let activeButton = null;
  let latest = 0;
  let artistRequest = 0;
  function closeArtist(focus = false) {
    artistRequest++;
    if (activeButton) {
      activeButton.setAttribute('aria-expanded', 'false');
      if (focus) activeButton.focus();
    }
    activeButton = null;
    panel.hidden = true;
    panel.replaceChildren();
  }
  section.addEventListener('keydown', event => {
    if (event.key === 'Escape' && activeButton) {
      closeArtist(true);
      event.preventDefault();
    }
  });
  async function openArtist(button, artist, range) {
    if (button === activeButton) {
      closeArtist();
      return;
    }
    closeArtist();
    activeButton = button;
    button.setAttribute('aria-expanded', 'true');
    const sequence = artistRequest;
    const fallback = recentArtistTracks(artist, history);
    const close = artistDetail(panel, artist, fallback, history.length);
    close.addEventListener('click', () => closeArtist(true));
    panel.hidden = false;
    if (!/^[A-Za-z0-9]{22}$/.test(artist.id || '')) return;
    try {
      const response = await json(worker + '?' + new URLSearchParams({artist: artist.id, range}));
      const top = named(response.top_tracks);
      if (sequence === artistRequest && top.length && (!response.range || response.range === range)) {
        const label = response.top_tracks_source === 'listener'
          ? 'Among my top tracks · about ' + ranges[range] : 'Top tracks on Spotify';
        const ranking = el('div', 'bench-artist-ranking');
        ranking.append(el('small', '', label));
        ranking.append(artistTrackTiles(top.slice(0, 5).map(track => ({track}))));
        panel.insertBefore(ranking, panel.querySelector('.bench-artist-link'));
      }
    } catch {
      // The public artist page and any tracks in this listening sample still work.
    }
  }
  function render(artists, range) {
    closeArtist();
    list.replaceChildren();
    for (const [index, artist] of artists.entries()) {
      const button = el('button');
      button.type = 'button';
      button.setAttribute('aria-controls', panel.id);
      button.setAttribute('aria-expanded', 'false');
      button.setAttribute('aria-description', 'Show tracks for this artist');
      const portrait = art(artist, '', 190);
      if (portrait) button.append(portrait);
      button.append(el('span', 'rank-name', artist.name), el('span', 'rank-no', '#' + (index + 1)));
      button.addEventListener('click', () => openArtist(button, artist, range));
      const li = el('li');
      li.append(button);
      list.append(li);
    }
    for (const toggle of controls.children) toggle.setAttribute('aria-pressed', String(toggle.value === range));
  }
  if (supportsRanges) {
    for (const [range, label] of Object.entries(ranges)) {
      const toggle = el('button', '', label);
      toggle.type = 'button';
      toggle.value = range;
      toggle.setAttribute('aria-label', 'About ' + label);
      toggle.addEventListener('click', async () => {
        const request = ++latest;
        if (toggle.getAttribute('aria-pressed') === 'true') return;
        try {
          const result = await json(listenURL(worker, range));
          if (request !== latest) return;
          const artists = named(result.top_artists).slice(0, 5);
          if (!artists.length || result.range !== range) throw Error('Missing artist ranking');
          render(artists, range);
        } catch {
          if (request === latest) toggle.hidden = true;
        }
      });
      controls.append(toggle);
    }
  } else {
    controls.hidden = true;
  }
  render(initial, Object.hasOwn(ranges, data.range) ? data.range : 'short_term');
  return section;
}

// Find the shortest consecutive span on the 24-hour clock that contains every play,
// then leave one quiet hour at each end. Overnight listening stays in one group.
function chartHours(counts) {
  const used = counts.map((count, hour) => count ? hour : -1).filter(hour => hour >= 0);
  let largestGap = -1, start = used[0];
  for (const [i, hour] of used.entries()) {
    const next = used[(i + 1) % used.length];
    const gap = (next - hour + 23) % 24;
    if (gap > largestGap) {
      largestGap = gap;
      start = next;
    }
  }
  const length = Math.min(24, 26 - largestGap);
  return Array.from({length}, (_, index) => length === 24 ? index : (start + 23 + index) % 24);
}

function hourName(hour) {
  return (hour % 12 || 12) + (hour < 12 ? ' am' : ' pm');
}

function listeningClock(history) {
  const counts = Array(24).fill(0);
  let total = 0;
  for (const track of history) {
    const at = Date.parse(track.played_at);
    if (!Number.isFinite(at)) continue;
    counts[Number(hourLabel.format(at))]++;
    total++;
  }
  if (total < 10) return null;
  const hours = chartHours(counts);
  const box = el('div', 'clock');
  box.append(heading('Listening hours', 'Last ' + total + ' plays · Toronto'));
  const peak = Math.max(...counts);
  const chart = svg('svg', {viewBox: '0 0 ' + hours.length * 12 + ' 48', role: 'img', class: 'bench-clock-chart'});
  chart.setAttribute('aria-label', hours.filter(h => counts[h]).map(h => hourName(h) + ', ' + counts[h] + ' plays').join('. '));
  for (const [index, hour] of hours.entries()) {
    const height = Math.max(2, 44 * counts[hour] / peak);
    const bar = svg('rect', {x: index * 12 + 1, y: 46 - height, width: 9, height, rx: 1, fill: counts[hour] ? '#e3ba90' : '#626973'});
    const title = svg('title', {});
    title.textContent = hourName(hour) + ' · ' + counts[hour] + ' plays';
    bar.append(title);
    chart.append(bar);
  }
  const ticks = el('div', 'ticks');
  for (const hour of [hours[0], hours[Math.floor(hours.length / 2)], hours.at(-1)]) ticks.append(el('span', '', hourName(hour)));
  box.append(chart, ticks);
  return box;
}

function enablePreviews(section, album, history, now, json) {
  const tracks = new Map([...history, now].filter(Boolean).map(t => [safeURL(t.url, 'open.spotify.com'), t]));
  const panel = el('div', 'bench-preview');
  const status = el('span', 'bench-preview-status');
  status.setAttribute('role', 'status');
  panel.hidden = true;
  album.after(panel);
  let generation = 0, audio = null, timer = 0, trigger;

  function stop() {
    generation++;
    clearTimeout(timer);
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      audio = null;
    }
    panel.replaceChildren();
    panel.hidden = true;
  }
  window.addEventListener('pagehide', stop);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  section.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) {
      stop();
      if (trigger?.isConnected) trigger.focus();
      event.preventDefault();
    }
  });

  function markLinks() {
    for (const link of album.querySelectorAll('a.sleeve, .bench-covers a')) {
      const t = tracks.get(link.href);
      if (!t) continue;
      link.title = 'Preview ' + t.name + ' by ' + t.artists;
      if (link.matches('.sleeve')) {
        link.setAttribute('aria-label', link.title);
      } else {
        link.setAttribute('aria-description', 'Opens a preview with a Spotify link');
      }
    }
  }
  markLinks();
  const normalize = value => String(value ?? '').normalize('NFC').toLowerCase().trim();
  section.addEventListener('click', async event => {
    const link = event.target.closest('a.sleeve, .bench-covers a');
    if (!link && event.target.closest('.ranges button, .bench-artists button')) stop();
    const track = link && tracks.get(link.href);
    if (!track || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    stop();
    trigger = link;
    const request = generation;
    const fallback = spotifyLink(track, 'Open in Spotify ↗', 'bench-preview-link');
    const close = el('button', 'bench-detail-close', 'Close preview');
    close.type = 'button';
    close.addEventListener('click', () => {stop(); link.focus();});
    status.textContent = 'Looking for a preview of ' + track.name + '…';
    panel.append(status, fallback, close);
    panel.hidden = false;
    try {
      const query = new URLSearchParams({
        term: (track.artists + ' ' + track.name).replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), country: 'CA', media: 'music', entity: 'song', limit: '25',
      });
      const results = await json(section.dataset.previewSearch + '?' + query);
      if (request !== generation) return;
      const match = Array.isArray(results.results) && results.results.find(result =>
        normalize(result.artistName) === normalize(track.artists) &&
        normalize(result.trackName) === normalize(track.name) &&
        safeURL(result.previewUrl, 'audio-ssl.itunes.apple.com')
      );
      if (!match) throw Error('No matching preview');
      const player = el('audio');
      audio = player;
      player.controls = true;
      player.preload = 'none';
      player.setAttribute('aria-label', 'Preview of ' + track.name + ' by ' + track.artists);
      player.src = safeURL(match.previewUrl, 'audio-ssl.itunes.apple.com') + '#t=0,30';
      function finish() {
        if (audio !== player) return;
        player.pause();
        player.currentTime = 0;
      }
      function limit() {
        if (audio !== player) return;
        clearTimeout(timer);
        if (player.currentTime >= 30) finish();
        else if (!player.paused) timer = setTimeout(finish, (30 - player.currentTime) * 1000 / Math.max(.1, player.playbackRate));
      }
      for (const name of ['playing', 'seeking', 'ratechange', 'timeupdate']) player.addEventListener(name, limit);
      player.addEventListener('pause', () => { if (audio === player) clearTimeout(timer); });
      player.addEventListener('error', () => {
        if (request !== generation) return;
        status.textContent = 'Preview unavailable for ' + track.name + '.';
        player.remove();
      });
      status.textContent = 'Apple Music preview · ' + track.name + ' by ' + track.artists;
      panel.append(player);
      try { await player.play(); } catch {
        // Mobile browsers can require a second tap on the native audio controls.
      }
    } catch {
      if (request === generation) status.textContent = 'Preview unavailable for ' + track.name + '.';
    }
  });
  return () => { stop(); markLinks(); };
}

function soundtrack(section, commits, history) {
  section.replaceChildren();
  section.hidden = true;
  if (!history.length || !Array.isArray(commits)) return;
  const rows = el('ul');
  for (const commit of commits) {
    if (!commit?.message || !commit.repo) continue;
    const instant = Date.parse(commit.at);
    let nearest, delta = Infinity;
    for (const track of history) {
      const distance = Math.abs(Date.parse(track.played_at) - instant);
      if (distance < delta && distance <= 10 * 60 * 1000) {
        nearest = track;
        delta = distance;
      }
    }
    if (!nearest) continue;
    const item = el('li');
    const url = safeURL(commit.url, 'github.com');
    const message = el(url ? 'a' : 'b', '', commit.message);
    if (url) message.href = url;
    item.append(message, el('small', '', commit.repo + ' · ' + timeLabel.format(instant) + ' Toronto'),
      spotifyLink(nearest, nearest.artists + ' · ' + nearest.name));
    rows.append(item);
    if (rows.children.length === 5) break;
  }
  if (!rows.children.length) return;
  section.append(el('h3', '', 'Soundtrack of my commits'),
    el('small', '', 'From my last ' + history.length + ' plays · within 10 minutes'), rows);
  section.hidden = false;
}

export async function loadMusic(root, json) {
  const section = root.querySelector('.bench-music');
  const worker = section.dataset.musicEndpoint;
  const pairs = root.querySelector('.bench-soundtrack');
  let data;
  try {
    data = await json(listenURL(worker, 'short_term'));
  } catch {
    return;
  }
  const history = named(data?.recent).slice(0, 50);
  const now = named([data?.now])[0];
  const end = Date.parse(now?.ends_at);
  const playing = now?.playing === true && (!Number.isFinite(end) || end > Date.now());
  const track = playing ? now : history[0];
  const artists = rankedArtists(data || {}, history, json, worker);
  if (!track && !artists) return;
  const title = el('h3', '', 'On repeat while I build');
  const icon = el('span', 'glyph', '♫');
  icon.setAttribute('aria-hidden', 'true');
  title.prepend(icon);
  const layout = el('div', 'music-layout');
  if (track) {
    const album = el('div', 'album-area');
    tintAlbum(album, track);
    album.append(recordPlayer(track, playing));
    const recent = recentCovers(history);
    if (recent) album.append(recent);
    layout.append(album);
    const refreshPreview = enablePreviews(section, album, history, now, json);
    if (playing && Number.isFinite(end)) {
      const timer = setTimeout(expire, Math.max(0, end - Date.now()));
      document.addEventListener('visibilitychange', expire);
      window.addEventListener('pageshow', expire);
      function expire() {
        if (Date.now() < end) return;
        clearTimeout(timer);
        document.removeEventListener('visibilitychange', expire);
        window.removeEventListener('pageshow', expire);
        if (history.length) {
          const last = history[0];
          tintAlbum(album, last);
          album.querySelector('.player')?.replaceWith(recordPlayer(last, false));
        } else {
          album.remove();
          if (!artists) section.hidden = true;
        }
        refreshPreview();
      }
    }
  }
  const discovery = el('div', 'discovery');
  if (artists) discovery.append(artists);
  const clock = listeningClock(history);
  if (clock) discovery.append(clock);
  if (discovery.childElementCount) layout.append(discovery);
  section.replaceChildren(title, layout);
  section.hidden = false;
  if (pairs) {
    root.addEventListener('bench-commits', event => soundtrack(pairs, event.detail, history));
    soundtrack(pairs, root.benchCommits, history);
  }
}
