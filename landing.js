// Landing page — light interactions only
document.querySelectorAll('a[href^="#"]').forEach((a) => {
  a.addEventListener('click', (e) => {
    const id = a.getAttribute('href').slice(1);
    if (!id) return;
    const target = document.getElementById(id);
    if (target) {
      e.preventDefault();
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
});

if (typeof posthog !== 'undefined') {
  posthog.capture('landing_view', { path: window.location.pathname });
  document.querySelectorAll('a.btn-primary, .nav-cta').forEach((cta) => {
    cta.addEventListener('click', () => {
      posthog.capture('cta_click', { label: cta.textContent.trim() });
    });
  });
}
