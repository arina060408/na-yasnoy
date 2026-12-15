(() => {
  const slider = document.getElementById('slider');
  const track = document.getElementById('track');
  const dots = document.getElementById('dots');
  const prev = document.getElementById('prev-slide');
  const next = document.getElementById('next-slide');
  const pause = document.getElementById('gallery-autoplay');
  const dialog = document.getElementById('gallery-lightbox');
  const large = document.getElementById('gallery-large-image');
  const caption = document.getElementById('gallery-photo-caption');
  const count = document.getElementById('gallery-photo-count');
  const close = document.getElementById('gallery-close');
  const photoPrev = document.getElementById('gallery-photo-prev');
  const photoNext = document.getElementById('gallery-photo-next');

  if (!slider || !track || !dots || !prev || !next || !pause ||
      !dialog || !large || !caption || !count || !close || !photoPrev || !photoNext) return;

  const DELAY = 5000;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let manuallyPaused = reducedMotion.matches;
  let hovered = false;
  let touching = false;
  let visible = true;
  let timer = null;
  let positions = [0];
  let selectedPhoto = null;
  let returnFocus = null;
  let swipeStart = null;

  const slides = () => Array.from(track.querySelectorAll('.slider__photo'));

  function calcPositions() {
    const max = Math.max(0, track.scrollWidth - track.clientWidth);
    const values = slides().map(slide => Math.round(Math.min(max, Math.max(0, slide.offsetLeft))));
    // Последняя точка соответствует реальному концу прокрутки, даже если
    // последнее фото не может встать точно к левому краю.
    return [...new Set([0, ...values, Math.round(max)])].sort((a, b) => a - b);
  }

  function currentPage() {
    return positions.reduce((best, value, i) =>
      Math.abs(value - track.scrollLeft) < Math.abs(positions[best] - track.scrollLeft) ? i : best, 0);
  }

  function markDots() {
    const current = currentPage();
    Array.from(dots.children).forEach((button, i) => {
      button.classList.toggle('active', i === current);
      if (i === current) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    });
  }

  function goTo(index) {
    const length = positions.length;
    const wrapped = ((index % length) + length) % length;
    track.scrollTo({
      left: positions[wrapped],
      behavior: reducedMotion.matches ? 'instant' : 'smooth',
    });
  }

  function updatePause() {
    pause.textContent = manuallyPaused ? '▶' : 'Ⅱ';
    pause.setAttribute('aria-label', manuallyPaused
      ? 'Включить автоматическое перелистывание'
      : 'Приостановить автоматическое перелистывание');
    pause.setAttribute('aria-pressed', String(manuallyPaused));
  }

  function restart() {
    clearInterval(timer);
    timer = null;
    if (positions.length <= 1 || manuallyPaused) return;
    timer = setInterval(() => {
      // Не перелистываем фото, пока посетитель смотрит их, пользуется
      // клавиатурой, листает пальцем или находится в другой вкладке.
      if (
        !visible || document.hidden || hovered || touching ||
        (slider.contains(document.activeElement) && document.activeElement !== pause) ||
        document.querySelector('dialog[open]')
      ) return;
      goTo(currentPage() + 1);
    }, DELAY);
  }

  function refresh() {
    positions = calcPositions();
    slider.classList.toggle('slider--static', positions.length <= 1);
    dots.replaceChildren();
    positions.forEach((_, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-label', 'Позиция галереи ' + (i + 1));
      button.addEventListener('click', () => { goTo(i); restart(); });
      dots.appendChild(button);
    });
    markDots();
    updatePause();
    restart();
  }

  prev.addEventListener('click', () => { goTo(currentPage() - 1); restart(); });
  next.addEventListener('click', () => { goTo(currentPage() + 1); restart(); });
  pause.addEventListener('click', () => {
    manuallyPaused = !manuallyPaused;
    updatePause();
    restart();
  });
  const motionChange = () => {
    if (reducedMotion.matches) {
      manuallyPaused = true;
      updatePause();
      restart();
    }
  };
  if (reducedMotion.addEventListener) reducedMotion.addEventListener('change', motionChange);
  track.addEventListener('scroll', markDots, { passive: true });
  slider.addEventListener('mouseenter', () => { hovered = true; });
  slider.addEventListener('mouseleave', () => { hovered = false; restart(); });
  slider.addEventListener('touchstart', () => { touching = true; }, { passive: true });
  slider.addEventListener('touchend', () => { touching = false; restart(); }, { passive: true });
  slider.addEventListener('touchcancel', () => { touching = false; restart(); }, { passive: true });
  document.addEventListener('visibilitychange', restart);
  document.addEventListener('yas-gallery-changed', refresh);

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      if (visible) restart();
    }, { threshold: 0.1 });
    observer.observe(slider);
  }
  if ('ResizeObserver' in window) {
    new ResizeObserver(refresh).observe(track);
  } else {
    window.addEventListener('resize', refresh);
  }
  window.addEventListener('load', refresh);

  function showPhoto(button) {
    const all = slides();
    if (!all.length) return;
    const chosen = all.includes(button) ? button : all[0];
    const image = chosen.querySelector('img');
    if (!image) return;
    selectedPhoto = chosen;
    large.src = image.currentSrc || image.src;
    large.alt = image.alt;
    caption.textContent = image.alt;
    count.textContent = (all.indexOf(chosen) + 1) + ' / ' + all.length;
    photoPrev.disabled = photoNext.disabled = all.length <= 1;
  }

  function movePhoto(change) {
    const all = slides();
    if (!all.length) return;
    const index = Math.max(0, all.indexOf(selectedPhoto));
    showPhoto(all[(index + change + all.length) % all.length]);
  }

  track.addEventListener('click', event => {
    const button = event.target.closest('.slider__photo');
    if (!button || !track.contains(button)) return;
    returnFocus = button;
    showPhoto(button);
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
      close.focus();
    } else {
      window.open(large.src, '_blank', 'noopener');
    }
    restart();
  });

  close.addEventListener('click', () => dialog.close());
  photoPrev.addEventListener('click', () => movePhoto(-1));
  photoNext.addEventListener('click', () => movePhoto(1));
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      movePhoto(event.key === 'ArrowLeft' ? -1 : 1);
    }
    // Escape обрабатывается нативным dialog.
  });
  dialog.addEventListener('close', () => {
    selectedPhoto = null;
    if (returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
    returnFocus = null;
    restart();
  });

  // Свайп в окне увеличенного фото. Вертикальная прокрутка не блокируется.
  large.addEventListener('touchstart', event => {
    if (event.touches.length === 1) {
      const t = event.touches[0];
      swipeStart = { x: t.clientX, y: t.clientY };
    }
  }, { passive: true });
  large.addEventListener('touchend', event => {
    if (!swipeStart || !event.changedTouches.length) return;
    const t = event.changedTouches[0];
    const dx = t.clientX - swipeStart.x;
    const dy = t.clientY - swipeStart.y;
    swipeStart = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) movePhoto(dx < 0 ? 1 : -1);
  }, { passive: true });
  large.addEventListener('touchcancel', () => { swipeStart = null; }, { passive: true });

  refresh();
})();
