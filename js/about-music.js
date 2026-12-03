function allowedURL(value, host) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.host === host && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function musicName(item) {
  return typeof item?.name === 'string' && item.name.trim();
}

function displayTrack(track) {
  return musicName(track) ? track : null;
}

function sameTrack(a, b) {
  if (!a || !b) return false;
  if (a.url && b.url) return a.url === b.url;
  return a.name === b.name && a.artists === b.artists;
}

function itemName(item, nameWithArtist = false) {
  const url = allowedURL(item.url, 'open.spotify.com');
  const name = document.createElement(url ? 'a' : 'span');
  const label = document.createElement('span');
  label.className = 'track-name';
  label.textContent = musicName(item);
  name.append(label);
  if (nameWithArtist && typeof item.artists === 'string' && item.artists.trim()) {
    const artists = document.createElement('span');
    artists.className = 'about-track-artists';
    artists.textContent = item.artists;
    name.append(artists);
  }
  if (url) name.href = url;
  return name;
}

function trackName(item) {
  return itemName(item, true);
}

function showCurrentTrack(section, track, playing) {
  const coverURL = allowedURL(track.image, 'i.scdn.co');
  const row = section.querySelector('[data-music-track]');
  if (coverURL) {
    const cover = document.createElement('img');
    cover.alt = track.album ? 'Album cover for ' + track.album : 'Cover art for ' + track.name;
    cover.width = 64;
    cover.height = 64;
    cover.loading = 'lazy';
    cover.referrerPolicy = 'no-referrer';
    cover.addEventListener('error', () => cover.remove(), {once: true});
    cover.src = coverURL;
    row.append(cover);
  }
  row.append(trackName(track));
  section.querySelector('h3').textContent = playing ? 'Now playing' : 'Last played';
  section.hidden = false;
}

function showList(section, items, renderItem) {
  if (!items.length) return;
  const list = section.querySelector('ol');
  for (const item of items) {
    const row = document.createElement('li');
    row.append(renderItem(item));
    list.append(row);
  }
  section.hidden = false;
}

async function loadMusic(card) {
  try {
    const response = await fetch(card.dataset.musicEndpoint, {
      credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) return;
    const data = await response.json();
    const history = Array.isArray(data.recent) ? data.recent.map(displayTrack).filter(Boolean) : [];
    const top = Array.isArray(data.top_artists) ? data.top_artists.filter(musicName).slice(0, 5) : [];
    const now = displayTrack(data.now);
    const playing = now?.playing === true;
    const current = playing ? now : history[0] || now;
    const recent = history.filter((track, i) => !sameTrack(track, i ? history[i - 1] : current)).slice(0, 5);
    if (current) showCurrentTrack(card.querySelector('[data-music-current]'), current, playing);
    showList(card.querySelector('[data-music-recent]'), recent, trackName);
    showList(card.querySelector('[data-music-top]'), top, itemName);
    card.querySelector('[data-music-live]').hidden = !(current || recent.length || top.length);
  } catch {
    // The static favourite bands stay visible if the worker is unavailable.
  }
}

const card = document.querySelector('[data-music-endpoint]');
if (card?.dataset.musicEndpoint) {
  if (document.readyState === 'complete') loadMusic(card);
  else window.addEventListener('load', () => loadMusic(card), {once: true});
}
