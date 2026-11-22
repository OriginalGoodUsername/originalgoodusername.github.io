const header = document.querySelector('.site-header');
if (header) {
  const button = header.querySelector('.nav-toggle');
  const navigation = header.querySelector('#main-navigation');
  const phone = matchMedia('(max-width: 800px)');
  let open = false;
  function render() {
    button.hidden = !phone.matches;
    button.setAttribute('aria-expanded', String(open));
    navigation.hidden = phone.matches && !open;
  }
  button.addEventListener('click', () => { open = !open; render(); });
  header.addEventListener('keydown', event => {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      open = false;
      render();
      button.focus();
    }
  });
  document.addEventListener('click', event => {
    if (open && !header.contains(event.target)) { open = false; render(); }
  });
  navigation.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (!link) return;
    open = false;
    render();
    if (location.pathname === '/' && link.hash) {
      const target = document.querySelector(link.hash);
      if (target) {
        target.tabIndex = -1;
        target.focus({ preventScroll: true });
      }
    }
  });
  phone.addEventListener('change', () => { open = false; render(); });
  render();
  if (location.pathname === '/') {
    const links = [...navigation.querySelectorAll('a[href^="/#"]')];
    function current() {
      // The hero has no current section. Follow the viewport, including scrolls
      // that do not change the URL fragment.
      const visible = links.filter(link => {
        const rect = document.querySelector(link.hash)?.getBoundingClientRect();
        return scrollY > 1 && rect && rect.top < innerHeight && rect.bottom > 0;
      });
      // A requested section becomes current as it enters the viewport during
      // smooth anchor scrolling. Without a matching fragment use the visible one.
      const hash = (visible.find(link => link.hash === location.hash) || visible[0])?.hash;
      for (const link of links) {
        if (link.hash === hash) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      }
    }
    window.addEventListener('hashchange', current);
    window.addEventListener('scroll', current, { passive: true });
    window.addEventListener('resize', current);
    current();
  }
}
