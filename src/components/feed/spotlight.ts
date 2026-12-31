/** Dims everything around an element for a few seconds. The dim layer follows it while the page scrolls. */
export function spotlight(el: HTMLElement, ms = 2500) {
  document.getElementById('feed-spotlight')?.remove();
  const hole = document.createElement('div');
  hole.id = 'feed-spotlight';
  hole.setAttribute('aria-hidden', 'true');
  hole.style.cssText = 'position:fixed;z-index:60;pointer-events:none;border-radius:26px;box-shadow:0 0 0 200vmax rgba(0,0,0,.55);opacity:0;transition:opacity .3s';
  document.body.appendChild(hole);
  const follow = () => {
    if (!hole.isConnected) return;
    const r = el.getBoundingClientRect();
    Object.assign(hole.style, { top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px`, height: `${r.height}px` });
    requestAnimationFrame(follow);
  };
  follow();
  requestAnimationFrame(() => { hole.style.opacity = '1'; });
  window.setTimeout(() => {
    hole.style.opacity = '0';
    window.setTimeout(() => hole.remove(), 300);
  }, ms);
}
