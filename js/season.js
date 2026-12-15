/* Сезон переключается одной строкой. Фотографии находятся в папке img.
   Если сезонная обложка ещё не добавлена, останется летняя.
   gallery: [] — все существующие фотографии дома; при желании добавьте
   объекты { src: 'img/winter-1.webp', alt: 'Терраса зимой' } в нужный сезон.
   Сезонные кадры будут добавлены в начало общей галереи. */
(() => {
  const SEASON = 'summer'; // winter | spring | summer | autumn

  const seasons = {
    winter: { cover: 'img/hero-winter.webp', gallery: [] },
    spring: { cover: 'img/hero-spring.webp', gallery: [] },
    summer: { cover: 'img/hero-summer.webp', gallery: [] },
    autumn: { cover: 'img/hero-autumn.webp', gallery: [] },
  };
  const season = seasons[SEASON] || seasons.summer;
  const cover = document.getElementById('season-cover');
  const track = document.getElementById('track');

  if (cover) {
    const fallback = cover.getAttribute('src');
    cover.addEventListener('error', () => {
      if (cover.getAttribute('src') !== fallback) cover.src = fallback;
    });
    if (season.cover !== fallback) cover.src = season.cover;
  }

  if (track && season.gallery.length) {
    const fragment = document.createDocumentFragment();
    for (const photo of season.gallery) {
      if (!photo.src) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'slider__photo';
      button.setAttribute('aria-label', 'Увеличить фото: ' + (photo.alt || 'На Ясной'));
      const img = document.createElement('img');
      img.alt = photo.alt || 'На Ясной';
      img.loading = 'lazy';
      img.decoding = 'async';
      // Если файл забыли добавить, не оставляем сломанный кадр в галерее.
      img.addEventListener('error', () => {
        button.remove();
        document.dispatchEvent(new Event('yas-gallery-changed'));
      }, { once: true });
      button.appendChild(img);
      fragment.appendChild(button);
      img.src = photo.src;
    }
    track.prepend(fragment);
  }
})();
