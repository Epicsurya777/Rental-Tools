(() => {
  const isLocalFrontend = location.protocol === 'file:' || location.port === '5500';
  window.RENTAL_TOOLS_API_BASE = isLocalFrontend
    ? 'http://127.0.0.1:5000/api'
    : '/api';

  window.RENTAL_TOOLS_IMAGE_FALLBACK = new URL(
    'assets/tool-placeholder.svg',
    document.currentScript.src
  ).href;
  window.RENTAL_TOOLS_IMAGE_URL = value => {
    if (typeof value !== 'string' || !value.trim() || value.startsWith('data:')) {
      return window.RENTAL_TOOLS_IMAGE_FALLBACK;
    }

    try {
      const imageUrl = value.trim();
      if (/^https?:\/\//i.test(imageUrl)) return imageUrl;
      if (/^[a-z][a-z0-9+.-]*:/i.test(imageUrl)) {
        return window.RENTAL_TOOLS_IMAGE_FALLBACK;
      }
      const apiBase = new URL(window.RENTAL_TOOLS_API_BASE, location.href);
      if (imageUrl.startsWith('/uploads/')) {
        return new URL(imageUrl, apiBase.origin).href;
      }
      return new URL(imageUrl, location.href).href;
    } catch {
      return window.RENTAL_TOOLS_IMAGE_FALLBACK;
    }
  };
  document.addEventListener('error', event => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || image.dataset.fallbackApplied) return;
    image.dataset.fallbackApplied = 'true';
    image.src = window.RENTAL_TOOLS_IMAGE_FALLBACK;
  }, true);
})();
