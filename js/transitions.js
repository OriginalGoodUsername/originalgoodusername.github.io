// Give only the selected source a name: the stage and its thumbnail must never
// share one in a snapshot. The destination lead keeps the matching CSS name.
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
document.querySelectorAll('[data-transition-lead]').forEach(element => {
  element.style.setProperty('--transition-name', 'project-' + element.dataset.transitionLead);
});
let source;
function clearSource() {
  if (!source) return;
  source.style.removeProperty('view-transition-name');
  delete source.dataset.transitionSource;
  source = null;
}
function slugFrom(url) {
  const target = new URL(url, location.href);
  if (target.origin !== location.origin) return null;
  return target.pathname.match(/^\/(?:projects|teams)\/([a-z0-9-]+)\/$/)?.[1] || null;
}
function visibleImage(frame) {
  if (!frame) return null;
  return [...frame.querySelectorAll('img, video, canvas')].reverse().find(element => {
    const style = getComputedStyle(element), box = element.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > .5 && box.width > 0 && box.height > 0;
  });
}
function mark(link, slug) {
  clearSource();
  if (reduced.matches || !slug || !document.querySelector('.showreel')) return;
  const stage = link?.closest('.reel-desktop')?.querySelector('.reel-stage');
  const card = link?.closest('[data-reel-item]');
  const fallback = [...document.querySelectorAll('[data-reel-item]')].find(item => JSON.parse(item.dataset.reelItem).slug === slug);
  source = visibleImage(stage || card?.querySelector('.reel-frame') || fallback?.querySelector('.reel-frame'));
  if (source) {
    source.dataset.transitionSource = slug;
    source.style.viewTransitionName = 'project-' + slug;
  }
}
document.addEventListener('click', event => {
  const link = event.target.closest('a[href]');
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || link.target === '_blank') return;
  mark(link, slugFrom(link.href));
});
window.addEventListener('pageswap', event => {
  if (!event.viewTransition || reduced.matches) return;
  const slug = slugFrom(event.activation?.entry?.url || location.href);
  if (!source && slug) mark(null, slug);
  event.viewTransition.finished.finally(clearSource).catch(() => {});
});
window.addEventListener('pagereveal', event => {
  if (!event.viewTransition || reduced.matches) { clearSource(); return; }
  const from = window.navigation?.activation?.from?.url;
  // Back navigation into the index can match the prior project's thumbnail.
  if (from && document.querySelector('.showreel')) mark(null, slugFrom(from));
  event.viewTransition.finished.finally(clearSource).catch(() => {});
});
reduced.addEventListener('change', clearSource);
