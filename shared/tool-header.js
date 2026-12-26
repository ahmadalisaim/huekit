// Single canonical sun/moon toggle SVG and header breadcrumb normalization.
// Static <a href="../../"><img src="/hub-mark.svg"></a> stays untouched in HTML
// so Vite rewrites subpath asset references and no-JS fallback continues working.
export const MOON_SVG =
  '<svg class="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.461.402.803a6.5 6.5 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/>' +
  '</svg>'

export const SUN_SVG =
  '<svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<circle cx="12" cy="12" r="4"/>' +
  '<path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>' +
  '</svg>'

export function initToolHeader(button) {
  if (button && (button.classList.contains('hk-theme-toggle') || button.classList.contains('hub-theme') || !button.querySelector('.moon'))) {
    button.innerHTML = MOON_SVG + SUN_SVG
  }
  const homeLink = document.querySelector('body > header a[href="../../"]')
  if (!homeLink) return
  const nav = homeLink.closest('nav')
  if (nav && !nav.hasAttribute('aria-label')) {
    nav.setAttribute('aria-label', 'Breadcrumb')
  }
  const scope = nav || homeLink.parentElement
  if (scope) {
    for (const span of scope.querySelectorAll(':scope > span')) {
      if (span.textContent.trim() === '/') span.setAttribute('aria-hidden', 'true')
    }
  }
  const logo = homeLink.querySelector('img')
  if (logo) {
    logo.setAttribute('width', '32')
    logo.setAttribute('height', '32')
  }
}
