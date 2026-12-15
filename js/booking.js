(function () {
  // ===================== НАСТРОЙКИ =====================
  // Адрес веб-приложения Apps Script (оканчивается на /exec)
  const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbx0jHcaKN--qWaxPMAev5sT7C8g2Lc32IQDXojUSHPbheFrniKYsMuvkKtatDYMJR-V/exec';

  // Цена дома за ночь. Пары [до скольки человек включительно, цена, р]
  const RATES = {
    // Пн–Чт
    weekday: [[2, 200], [4, 300], [6, 400], [8, 450], [9, 470],
              [10, 490], [11, 510], [12, 530], [13, 550], [14, 570]],
    // Пт–Вс
    weekend: [[2, 300], [4, 400], [6, 550], [8, 600], [9, 625],
              [10, 650], [11, 675], [12, 700], [13, 725], [14, 750]],
  };

  const PRICING = {
    petFee: 0,             // доплата за питомца, разово (р); 0 = бесплатно
    banya: 150,            // Русская баня, р
    chan: 200,             // Сибирский чан, р
    extrasPerNight: false, // false = один раз за весь заезд, true = за каждую ночь
  };
  // =====================================================

  const $ = (id) => document.getElementById(id);
  const daysEl = $('days'), titleEl = $('month-title');
  const summaryEl = $('summary-dates');
  const totalEl = $('total'), detailsEl = $('total-details'), statusEl = $('form-status');
  const form = $('booking-form'), submitBtn = $('submit-btn');
  const extraBanya = $('extra-banya'), extraChan = $('extra-chan');
  const petsOn = $('f-pets'), petsWrap = $('pets-wrap');

  const guestInputs = ['f-adults', 'f-children-3', 'f-children-under-3'].map($);
  const minsk = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Minsk', dateStyle: 'short' });
  const monthFormat = new Intl.DateTimeFormat('ru', { timeZone: 'UTC', month: 'long', year: 'numeric' });
  const dayFormat = new Intl.DateTimeFormat('ru', { timeZone: 'UTC', dateStyle: 'full' });
  const todayKey = () => minsk.format(new Date());
  const DAY_MS = 86400000;
  const MAX_NIGHTS = 366;
  const MAX_ADVANCE_DAYS = 730;
  let busy = new Set();
  let availability = 'loading';
  let canRetrySafely = false;
  let sending = false;
  let calendarNotice = '';
  let view = todayKey().slice(0, 7) + '-01';
  let start = null, end = null;
  let quote = null;            // последний расчёт цены
  const pendingRequests = new Map();

  const iso = (d) => d.toISOString().slice(0, 10);
  const toDate = (s) => new Date(s + 'T00:00:00Z');
  const horizon = (today) => iso(new Date(+toDate(today) + MAX_ADVANCE_DAYS * DAY_MS));
  const fitsStay = (a, b) => +toDate(b) - +toDate(a) <= MAX_NIGHTS * DAY_MS;
  const fmt = (s) => s.split('-').reverse().join('.');
  const money = (n) => n.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' BYN';

  // ночь с воскресенья, пятницы и субботы считаем выходной, остальные будни
  const isWeekend = (d) => { const wd = d.getUTCDay(); return wd === 0 || wd === 5 || wd === 6; };

  // цена за ночь для числа гостей: берём первую подходящую строку тарифа
  function priceFor(kind, guests) {
    const tiers = RATES[kind];
    for (const [upTo, price] of tiers) {
      if (guests <= upTo) return price;
    }
    return tiers[tiers.length - 1][1];
  }

  // цены услуг в подписях флажков
  const suffix = PRICING.extrasPerNight ? ' / ночь' : '';
  $('price-banya').textContent = money(PRICING.banya) + suffix;
  $('price-chan').textContent = money(PRICING.chan) + suffix;

  // ---------- календарь ----------
  function render(focusKey) {
    const today = todayKey();
    const lastDate = horizon(today);
    const currentMonth = today.slice(0, 7) + '-01';
    if (view < currentMonth) view = currentMonth;
    const month = toDate(view);
    titleEl.textContent = monthFormat.format(month);
    $('prev').disabled = sending || view === currentMonth;
    $('next').disabled = sending || view >= lastDate.slice(0, 7) + '-01';
    $('reset-dates').disabled = sending || !start;
    $('calendar-hint').textContent = calendarNotice || (availability !== 'ready' || sending ? '' :
      !start ? 'Выберите дату заезда и дату выезда.' :
      !end ? 'Выберите дату выезда. Выезд до 12:00. Ночь выезда не оплачивается. До 366 ночей за заявку.' :
      'Заезд: ' + fmt(start) + ' с 14:00. Выезд: ' + fmt(end) + ' до 12:00.');
    const active = focusKey || document.activeElement?.dataset?.date;
    daysEl.innerHTML = '';
    const y = month.getUTCFullYear(), m = month.getUTCMonth();
    const offset = (month.getUTCDay() + 6) % 7;
    for (let i = 0; i < offset; i++) daysEl.appendChild(document.createElement('span'));

    const count = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    let focusTarget;
    for (let d = 1; d <= count; d++) {
      const date = new Date(Date.UTC(y, m, d));
      const key = iso(date);
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.date = key;
      const isPast = key < today;
      const nightBusy = busy.has(key);
      const inRange = start && key >= start && key <= (end || start);
      const choosingEnd = start && !end && key > start;
      const ready = availability === 'ready';
      const checkout = ready && choosingEnd && !isPast && key <= lastDate && fitsStay(start, key) && !hasBusyBetween(start, key);
      const tooFar = key >= lastDate && !checkout;
      const [state, label, symbol] = isPast ? ['past', 'прошедшая дата', '–'] :
        !ready ? ['unknown', 'доступность не подтверждена', '?'] :
        inRange ? ['picked', key === start ? 'заезд' : key === end ? 'выезд до 12:00' : 'выбранная ночь', key === end ? 'до 12:00' : '✓'] :
        checkout ? ['checkout', 'возможный выезд до 12:00', '↗'] :
        tooFar ? ['unavailable', 'за пределами календаря бронирования', '×'] :
        nightBusy ? ['busy', 'занятая ночь', '×'] :
        choosingEnd ? ['unavailable', 'выезд недоступен', '×'] : ['free', 'свободная ночь', ''];
      b.classList.add(state);
      b.setAttribute('aria-label', dayFormat.format(date) + ', ' + label);
      b.textContent = d;
      if (symbol) {
        const marker = document.createElement('span');
        marker.setAttribute('aria-hidden', 'true');
        if (state === 'picked' && key === end) marker.className = 'departure-time';
        marker.textContent = symbol;
        b.appendChild(marker);
      }
      b.disabled = sending || !ready || isPast || tooFar || (choosingEnd ? !checkout : nightBusy);
      b.addEventListener('click', () => pick(key));
      daysEl.appendChild(b);
      if (key === active && !b.disabled) focusTarget = b;
    }
    if (active && !sending) (focusTarget || ($('next').disabled ? $('prev') : $('next'))).focus();
  }

  // есть ли занятые ночи между заездом и выездом
  function hasBusyBetween(a, b) {
    for (const key of busy) if (key >= a && key < b) return true;
    return false;
  }

  function pick(key) {
    const today = todayKey();
    if (sending || availability !== 'ready' || key < today || key > horizon(today)) return;
    if (start && !end && key > start) {
      if (!fitsStay(start, key) || hasBusyBetween(start, key)) return;
      end = key;
    } else {
      if (busy.has(key) || key === horizon(today)) return;
      start = key;
      end = null;
    }
    calendarNotice = '';
    setStatus('');
    render(key);
    calc();
  }

  // ---------- расчёт цены ----------
  function guestsForBooking() {
    const [adults, children3Plus, childrenUnder3] = guestInputs.map((input) => input.valueAsNumber);
    const payingGuests = adults + children3Plus;
    const totalGuests = payingGuests + childrenUnder3;
    if (![adults, children3Plus, childrenUnder3, totalGuests].every(Number.isSafeInteger) ||
        adults < 1 || children3Plus < 0 || childrenUnder3 < 0 || payingGuests > 14) return null;
    return { adults, children3Plus, childrenUnder3, payingGuests, totalGuests };
  }

  function calc() {
    petsWrap.hidden = !petsOn.checked;
    quote = null;
    detailsEl.textContent = '';
    const composition = guestsForBooking();
    const validGuests = Boolean(composition);
    $('guest-summary').textContent = validGuests
      ? `Всего гостей: ${composition.totalGuests}. Оплачиваемых: ${composition.payingGuests}.`
      : 'Укажите целые количества гостей. Нужен хотя бы один взрослый, допустимо до 14 оплачиваемых гостей.';
    submitBtn.disabled = sending || availability !== 'ready' || !end || !validGuests;

    // день ещё не выбран: цен не видно
    if (!start) {
      summaryEl.textContent = 'Выберите дату заезда и дату выезда';
      totalEl.textContent = '';
      return;
    }

    summaryEl.textContent = end ? `${fmt(start)} → ${fmt(end)} до 12:00` : `Заезд: ${fmt(start)}. Выберите дату выезда.`;
    if (!validGuests) {
      totalEl.textContent = '';
      return;
    }
    const guests = composition.payingGuests;

    // выбран только заезд: показываем цену этой ночи
    if (!end) {
      const price = priceFor(isWeekend(toDate(start)) ? 'weekend' : 'weekday', guests);
      totalEl.textContent = `Ночь с ${fmt(start)}: ${money(price)}`;
      detailsEl.textContent = `Цена указана для ${guests} чел.`;
      return;
    }

    // выбраны заезд и выезд: считаем всё
    let weekdayNights = 0, weekendNights = 0;
    for (let d = toDate(start); iso(d) < end; d.setUTCDate(d.getUTCDate() + 1)) {
      if (isWeekend(d)) weekendNights++; else weekdayNights++;
    }
    const nights = weekdayNights + weekendNights;

    const lines = [];
    let sum = 0;

    [['weekday', 'Будни (Пн–Чт)', weekdayNights],
     ['weekend', 'Выходные (Пт–Вс)', weekendNights]].forEach(([kind, label, n]) => {
      if (!n) return;
      const price = priceFor(kind, guests);
      const v = n * price;
      sum += v;
      lines.push(`${label}: ${n} ноч. × ${money(price)} = ${money(v)}`);
    });

    if (petsOn.checked && PRICING.petFee) {
      sum += PRICING.petFee; lines.push(`Питомец: ${money(PRICING.petFee)}`);
    }

    // баня и чан: фиксированная цена
    const times = PRICING.extrasPerNight ? nights : 1;
    const chosen = [];
    [[extraBanya, 'Баня', PRICING.banya], [extraChan, 'Чан', PRICING.chan]].forEach(([box, label, price]) => {
      if (!box.checked) return;
      const v = price * times;
      sum += v;
      chosen.push(label);
      lines.push(times > 1
        ? `${label}: ${times} × ${money(price)} = ${money(v)}`
        : `${label}: ${money(v)}`);
    });

    quote = { nights, total: sum, details: lines.join('\n'), extras: chosen.join(', ') };
    summaryEl.textContent = `${fmt(start)} → ${fmt(end)} до 12:00 (${nights} ноч.)`;
    totalEl.textContent = `Предварительно: ${money(sum)}`;
    detailsEl.textContent = [...lines, `Предоплата 20%: ${money(sum / 5)}`, `Остаток: ${money(sum * 4 / 5)}`].join('\n');
  }

  function setStatus(text, isError) {
    statusEl.textContent = text;
    statusEl.classList.toggle('form-status--error', !!isError);
  }

  // ---------- занятые даты из таблицы ----------
  async function loadBusy() {
    availability = 'loading';
    $('availability-status').textContent = 'Загружаем занятые даты…';
    $('availability-recovery').hidden = true;
    render();
    calc();
    try {
      const res = await fetch(SCRIPT_URL + '?action=busy', { cache: 'no-store', signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (data?.ok === false || !Array.isArray(data?.busy) || !data.busy.every((key) => {
        if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
        const date = toDate(key);
        return Number.isFinite(+date) && iso(date) === key;
      })) throw new Error('Некорректный список занятых дат');
      busy = new Set(data.busy);
      canRetrySafely = data.idempotency === true;
      availability = 'ready';
      $('availability-status').textContent = 'Занятые даты загружены.';
      if (start && (start < todayKey() || (end ? hasBusyBetween(start, end) : busy.has(start)))) {
        start = end = null;
        calendarNotice = 'Выбранные даты больше недоступны. Выберите новый период.';
        setStatus(calendarNotice, true);
      }
    } catch (e) {
      availability = 'error';
      $('availability-status').textContent = 'Не удалось проверить доступность. Повторите загрузку или свяжитесь с нами.';
      $('availability-recovery').hidden = false;
    } finally {
      render();
      calc();
    }
    return availability === 'ready';
  }

  // ---------- отправка заявки ----------
  function resetForm() {
    form.reset();
    start = end = null;
    calendarNotice = '';
    render();
    calc();
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (sending || availability !== 'ready') return;
    setStatus('');

    if (!start || !end || !quote) return setStatus('Выберите даты заезда и выезда в календаре', true);

    const name = $('f-name').value.trim();
    const contact = $('f-contact').value.trim();
    if (name.length < 3) return setStatus('Укажите ФИО', true);
    if (contact.length < 5) return setStatus('Укажите телефон или ник в Telegram', true);
    if (!$('f-agree').checked) return setStatus('Нужно согласие на обработку данных', true);

    const composition = guestsForBooking();
    if (!composition) return setStatus('Проверьте количество гостей.', true);
    calc();
    const payload = {
      name,
      contact,
      guests: composition.totalGuests,
      ...composition,
      pets: petsOn.checked ? ($('f-pets-info').value.trim() || 'да') : 'нет',
      comment: $('f-comment').value.trim(),
      checkIn: start,
      checkOut: end,
      nights: quote.nights,
      extras: quote.extras,       // например «Баня, Чан»
      banya: extraBanya.checked,
      chan: extraChan.checked,
      total: quote.total,
      details: quote.details,
      website: $('f-trap').value, // ловушка для ботов
    };

    const requestKey = JSON.stringify(payload);
    const pending = pendingRequests.get(requestKey);
    if (pending && !pending.retryable) {
      return setStatus('Статус предыдущей отправки неизвестен. Уточните его в Instagram или Telegram.', true);
    }
    sending = true;
    const controls = [...form.querySelectorAll('input:not(:disabled), select:not(:disabled), textarea:not(:disabled)')];
    controls.forEach((control) => { control.disabled = true; });
    submitBtn.textContent = 'Проверяем даты…';
    try {
      let requestId = pending?.id;
      if (!requestId) {
        if (!await loadBusy()) {
          setStatus('Отправка недоступна. Повторите загрузку дат в календаре.', true);
          $('retry-busy').focus();
          return;
        }
        if (!end) return;
        requestId = crypto.randomUUID();
        pendingRequests.set(requestKey, { id: requestId, retryable: canRetrySafely });
      }
      submitBtn.textContent = 'Отправляем…';
      // Content-Type не указываем: так браузер не делает лишний предзапрос, который Google не поддерживает
      const res = await fetch(SCRIPT_URL, {
        method: 'POST', body: JSON.stringify({ ...payload, requestId }), signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const result = await res.json();

      if (result?.ok !== true) {
        if (result?.error === 'busy') {
          pendingRequests.delete(requestKey);
          start = end = null;
          calendarNotice = 'Эти даты уже заняты. Выберите другие.';
          await loadBusy();
          return setStatus('Эти даты уже заняты. Выберите другие.', true);
        }
        const messages = {
          bad_request: 'Проверьте даты, количество гостей и данные заявки.',
          date_limit: 'Выберите доступный период до 366 ночей с выездом в пределах 730 дней.',
          id_conflict: 'Эта попытка уже связана с другой заявкой. Уточните её статус у нас.',
        };
        if (Object.hasOwn(messages, result?.error)) {
          pendingRequests.delete(requestKey);
          return setStatus(messages[result.error], true);
        }
        if (result?.error === 'try_again') {
          pendingRequests.delete(requestKey);
          return setStatus('Система занята. Попробуйте отправить заявку ещё раз.', true);
        }
        throw new Error('Некорректный ответ на заявку');
      }

      pendingRequests.delete(requestKey);
      resetForm();
      const number = typeof result.requestId === 'string' ? ` № ${result.requestId}` : '';
      const updatedQuote = result.quoteChanged === true && Number.isFinite(result.quote?.total)
        ? ` Предварительная сумма по расчёту сервера: ${money(result.quote.total)}.` : '';
      setStatus(`Спасибо! Заявка${number} принята.${updatedQuote} Мы свяжемся с вами для подтверждения.`);
      if (typeof gtag === 'function') {
        try {
          gtag('event', 'conversion', { send_to: 'AW-18553687776/y0L8CJqWtL4dEOCdi49F' });
        } catch {
          // Подтверждение заявки не зависит от аналитики.
        }
      }
    } catch {
      setStatus(pendingRequests.get(requestKey)?.retryable
        ? 'Не удалось подтвердить отправку. Повторите с теми же данными или уточните статус в Instagram или Telegram.'
        : 'Не удалось подтвердить отправку. Уточните статус в Instagram или Telegram.', true);
    } finally {
      sending = false;
      controls.forEach((control) => { control.disabled = false; });
      submitBtn.textContent = 'Забронировать на сайте';
      render();
      calc();
    }
  });

  // ---------- события ----------
  function moveMonth(step) {
    if (sending || (step < 0 ? $('prev').disabled : $('next').disabled)) return;
    const month = toDate(view);
    month.setUTCMonth(month.getUTCMonth() + step);
    view = iso(month);
    render();
    if ($('prev').disabled && step < 0) $('next').focus();
  }
  $('prev').addEventListener('click', () => moveMonth(-1));
  $('next').addEventListener('click', () => moveMonth(1));
  $('retry-busy').addEventListener('click', async () => {
    if (availability !== 'error' || sending) return;
    const loaded = await loadBusy();
    (loaded ? daysEl.querySelector('button:not(:disabled)') || $('next') : $('retry-busy')).focus();
  });
  $('reset-dates').addEventListener('click', () => {
    if (sending) return;
    start = end = null;
    calendarNotice = '';
    setStatus('');
    render();
    calc();
    (daysEl.querySelector('button:not(:disabled)') || $('next')).focus();
  });
  [extraBanya, extraChan, petsOn].forEach((el) => {
    el.addEventListener('change', calc);
  });
  guestInputs.forEach((input) => input.addEventListener('input', calc));

  loadBusy();
})();
