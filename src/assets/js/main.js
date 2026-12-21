/* Victoria Specialty Pharmacy — site behaviour. No dependencies. */
(() => {
  'use strict';
  const S = window.SITE || {};
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const DAY_LABEL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const fmt = (t) => {
    let [h, m] = t.split(':').map(Number);
    const ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return m ? `${h}:${String(m).padStart(2, '0')} ${ap}` : `${h} ${ap}`;
  };

  /* ---------- Store clock (always in the pharmacy's timezone) ---------- */
  function storeNow(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: S.timezone || undefined, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(date);
    const g = (t) => parts.find((p) => p.type === t).value;
    return {
      day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(g('weekday')),
      min: Number(g('hour')) * 60 + Number(g('minute')),
      iso: `${g('year')}-${g('month')}-${g('day')}`,
    };
  }

  function openStatus() {
    const hours = S.hours || {};
    const { day, min } = storeNow();
    const today = hours[DAYS[day]];
    if (today && min >= toMin(today[0]) && min < toMin(today[1])) {
      const left = toMin(today[1]) - min;
      return { open: true, text: left <= 60 ? `Open now · Closes soon (${fmt(today[1])})` : `Open now · Until ${fmt(today[1])} today` };
    }
    for (let i = 0; i < 8; i++) {
      const d = (day + i) % 7;
      const h = hours[DAYS[d]];
      if (!h) continue;
      if (i === 0 && min < toMin(h[0])) return { open: false, text: `Closed now · Opens today at ${fmt(h[0])}` };
      if (i > 0) return { open: false, text: `Closed now · Opens ${i === 1 ? 'tomorrow' : DAY_LABEL[d]} at ${fmt(h[0])}` };
    }
    return { open: false, text: 'Closed' };
  }

  function paintStatus() {
    const st = openStatus();
    $$('[data-open-status]').forEach((el) => { el.textContent = st.text; });
    $$('[data-open-dot]').forEach((el) => { el.classList.toggle('is-open', st.open); el.classList.toggle('is-closed', !st.open); });
    const { day } = storeNow();
    $$('[data-hours] li').forEach((li) => li.classList.toggle('is-today', Number(li.dataset.day) === day));
  }
  paintStatus();
  setInterval(paintStatus, 60_000);

  /* ---------- Header ---------- */
  const header = $('[data-header]');
  const onScroll = () => header && header.classList.toggle('is-scrolled', window.scrollY > 8);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  const toggle = $('[data-nav-toggle]');
  const setNav = (open) => {
    if (open && header) document.documentElement.style.setProperty('--drawer-top', `${Math.round(header.getBoundingClientRect().bottom)}px`);
    document.body.classList.toggle('nav-open', open);
    toggle?.setAttribute('aria-expanded', String(open));
    const label = toggle?.querySelector('.visually-hidden');
    if (label) label.textContent = open ? 'Close menu' : 'Menu';
  };
  toggle?.addEventListener('click', () => setNav(!document.body.classList.contains('nav-open')));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('nav-open')) { setNav(false); toggle?.focus(); } });
  $$('[data-drawer] a').forEach((a) => a.addEventListener('click', () => setNav(false)));
  window.matchMedia('(min-width: 1121px)').addEventListener('change', (m) => { if (m.matches) setNav(false); });

  /* ---------- Reveal on scroll ---------- */
  const reveals = $$('.reveal');
  if ('IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('is-visible'); io.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    reveals.forEach((el) => io.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add('is-visible'));
  }

  /* ---------- Services table of contents highlight ---------- */
  const tocLinks = $$('.toc a');
  if (tocLinks.length && 'IntersectionObserver' in window) {
    const map = new Map(tocLinks.map((a) => [a.getAttribute('href').slice(1), a]));
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) { tocLinks.forEach((a) => a.classList.remove('is-active')); map.get(en.target.id)?.classList.add('is-active'); }
      });
    }, { rootMargin: '-30% 0px -60% 0px' });
    map.forEach((_, id) => { const el = document.getElementById(id); if (el) io.observe(el); });
  }

  /* ---------- Delivery ZIP checker ---------- */
  $$('[data-zip-check]').forEach((form) => {
    const out = $('[data-zip-result]', form.parentElement);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const zip = (new FormData(form).get('zip') || '').toString().trim().slice(0, 5);
      if (!/^\d{5}$/.test(zip)) { out.className = 'zip-result is-no'; out.textContent = 'Please enter a 5-digit ZIP code.'; return; }
      const yes = (S.delivery?.zips || []).includes(zip);
      out.className = `zip-result ${yes ? 'is-yes' : 'is-no'}`;
      out.textContent = yes
        ? `Yes, we deliver to ${zip}. Choose "Free delivery" when you request a refill, or call ${S.phone} to confirm your address.`
        : `${zip} may be outside our usual delivery area. Call ${S.phone} and we'll let you know if we can deliver to you.`;
    });
  });

  /* ---------- Generic filter (FAQ) ---------- */
  $$('[data-filter]').forEach((root) => {
    const items = $$('[data-filter-item]', root);
    const chips = $$('[data-filter-chip]', root);
    const search = $('[data-filter-search]', root);
    const empty = $('[data-filter-empty]', root);
    let tag = 'all';
    const apply = () => {
      const q = (search?.value || '').trim().toLowerCase();
      let shown = 0;
      items.forEach((it) => {
        const okTag = tag === 'all' || (it.dataset.tags || '').split(' ').includes(tag);
        const okText = !q || it.textContent.toLowerCase().includes(q);
        const show = okTag && okText;
        it.hidden = !show;
        if (show) shown++;
        if (q && show && it.tagName === 'DETAILS') it.open = true;
      });
      empty?.classList.toggle('is-visible', shown === 0);
    };
    chips.forEach((c) => c.addEventListener('click', () => {
      tag = c.dataset.filterChip;
      chips.forEach((x) => x.setAttribute('aria-pressed', String(x === c)));
      apply();
    }));
    search?.addEventListener('input', apply);
  });

  /* ---------- Forms ---------- */
  const MESSAGES = {
    valueMissing: 'This field is required.',
    typeMismatch: { email: 'Enter a valid email address.', tel: 'Enter a valid phone number.', default: 'Please check this value.' },
    patternMismatch: 'Please check the format.',
    tooShort: 'This looks too short.',
  };
  function errorFor(el) {
    const v = el.validity;
    if (v.valid) return '';
    if (v.valueMissing) return el.type === 'checkbox' ? 'Please confirm to continue.' : el.type === 'radio' ? 'Please choose an option.' : MESSAGES.valueMissing;
    if (v.typeMismatch) return MESSAGES.typeMismatch[el.type] || MESSAGES.typeMismatch.default;
    if (v.patternMismatch) return el.dataset.patternMsg || MESSAGES.patternMismatch;
    if (v.tooShort) return MESSAGES.tooShort;
    if (v.rangeUnderflow || v.rangeOverflow) return el.dataset.rangeMsg || 'Please choose a valid date.';
    return el.validationMessage;
  }
  function fieldOf(el) { return el.closest('.field') || el.closest('[data-field]'); }
  function showError(el, msg) {
    const f = fieldOf(el);
    if (!f) return;
    let box = $('.field-error', f);
    if (!box) {
      box = document.createElement('p');
      box.className = 'field-error';
      box.id = `err-${Math.random().toString(36).slice(2, 8)}`;
      f.appendChild(box);
    }
    box.textContent = msg;
    f.classList.toggle('has-error', !!msg);
    const ids = new Set((el.getAttribute('aria-describedby') || '').split(' ').filter(Boolean));
    msg ? ids.add(box.id) : ids.delete(box.id);
    ids.size ? el.setAttribute('aria-describedby', [...ids].join(' ')) : el.removeAttribute('aria-describedby');
    el.setAttribute('aria-invalid', msg ? 'true' : 'false');
  }

  function evaluateConditions(form) {
    $$('[data-show-when]', form).forEach((block) => {
      const [name, value] = block.dataset.showWhen.split('=');
      const checked = form.querySelector(`[name="${name}"]:checked`);
      const sel = form.querySelector(`select[name="${name}"]`);
      const current = checked ? checked.value : sel ? sel.value : '';
      const show = value.split('|').includes(current);
      block.hidden = !show;
      $$('input, select, textarea', block).forEach((el) => { el.disabled = !show; });
    });
  }

  function setupRepeat(form) {
    $$('[data-repeat]', form).forEach((wrap) => {
      const tpl = $('template', wrap);
      const list = $('[data-repeat-list]', wrap);
      const add = $('[data-repeat-add]', wrap);
      const max = Number(wrap.dataset.repeat) || 8;
      let n = 0;
      const addRow = () => {
        if ($$('.repeat-row', list).length >= max) return;
        n++;
        const frag = tpl.content.cloneNode(true);
        $$('[id]', frag).forEach((el) => { el.id = `${el.id}-${n}`; });
        $$('label[for]', frag).forEach((el) => { el.htmlFor = `${el.htmlFor}-${n}`; });
        const row = frag.firstElementChild;
        list.appendChild(frag);
        $('[data-repeat-remove]', row)?.addEventListener('click', () => {
          if ($$('.repeat-row', list).length > 1) row.remove();
          add.hidden = false;
        });
        add.hidden = $$('.repeat-row', list).length >= max;
        return row;
      };
      addRow();
      add.addEventListener('click', () => { const row = addRow(); row?.querySelector('input')?.focus(); });
    });
  }

  function setupFiles(form) {
    $$('.file-drop', form).forEach((drop) => {
      const input = $('input[type=file]', drop);
      const name = $('[data-file-name]', drop);
      input.addEventListener('change', () => {
        const f = input.files?.[0];
        if (f && f.size > 10 * 1024 * 1024) { input.value = ''; showError(input, 'Files must be under 10 MB.'); return; }
        showError(input, '');
        drop.classList.toggle('has-file', !!f);
        if (name) name.textContent = f ? f.name : name.dataset.empty;
      });
    });
  }

  function prefill(form) {
    const params = new URLSearchParams(location.search);
    params.forEach((value, key) => {
      const el = form.elements.namedItem(key);
      if (!el) return;
      if (el instanceof RadioNodeList) { [...el].forEach((r) => { if (r.value === value) r.checked = true; }); }
      else if (el.tagName === 'SELECT' && [...el.options].some((o) => o.value === value)) el.value = value;
    });
  }

  // Turns the form into { "Readable label": "value" } in page order, for a clean email.
  function labelFor(el) {
    if (el.type === 'radio' || el.type === 'checkbox') {
      const legend = el.closest('fieldset')?.querySelector('legend');
      if (el.type === 'radio' && legend) return legend.textContent;
      if (el.type === 'checkbox') return el.dataset.label || el.name;
    }
    const lab = el.labels?.[0] || el.closest('.field')?.querySelector('.label');
    return lab ? lab.textContent : el.name;
  }
  const clean = (s) => s.replace(/\(optional\)|\(if no Rx #\)|\(if known\)|\*/gi, '').replace(/\s+/g, ' ').trim();
  function collect(form) {
    const out = {};
    $$('input, select, textarea', form).forEach((el) => {
      if (!el.name || el.disabled || el.name === 'company_website' || el.type === 'file') return;
      if ((el.type === 'radio' || el.type === 'checkbox') && !el.checked) return;
      let value = el.tagName === 'SELECT' ? el.selectedOptions[0]?.textContent : el.type === 'radio' ? (el.dataset.text || el.labels?.[0]?.querySelector('strong')?.textContent || el.value) : el.value;
      value = (value || '').trim();
      if (!value) return;
      const key = clean(labelFor(el));
      out[key] = out[key] ? `${out[key]}, ${value}` : value;
    });
    return out;
  }

  const refCode = (prefix) => `${prefix}-${Date.now().toString(36).slice(-4).toUpperCase()}${Math.floor(Math.random() * 90 + 10)}`;

  $$('form[data-form]').forEach((form) => {
    form.noValidate = true;
    setupRepeat(form);
    setupFiles(form);
    prefill(form);
    evaluateConditions(form);
    form.addEventListener('change', () => evaluateConditions(form));

    // Dates of birth can't be in the future
    const today = storeNow().iso;
    $$('input[type=date][data-past]', form).forEach((el) => { el.max = today; });

    form.addEventListener('input', (e) => {
      const el = e.target;
      if (el.getAttribute('aria-invalid') === 'true') showError(el, errorFor(el));
    });
    form.addEventListener('blur', (e) => {
      const el = e.target;
      if (el.matches('input, select, textarea') && el.value) showError(el, errorFor(el));
    }, true);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fields = $$('input, select, textarea', form).filter((el) => !el.disabled && el.type !== 'hidden' && el.type !== 'submit');
      let firstBad = null;
      const seenRadios = new Set();
      fields.forEach((el) => {
        if (el.type === 'radio') { if (seenRadios.has(el.name)) return; seenRadios.add(el.name); }
        const msg = errorFor(el);
        showError(el, msg);
        if (msg && !firstBad) firstBad = el;
      });
      // "At least one of these" groups, e.g. an Rx number OR a medication name
      if (!firstBad && form.dataset.requireOne) {
        const names = form.dataset.requireOne.split(' ');
        const inputs = names.flatMap((n) => $$(`[name="${n}"]`, form));
        if (inputs.length && !inputs.some((el) => el.value.trim())) {
          showError(inputs[0], 'Enter at least one Rx number or medication name.');
          firstBad = inputs[0];
        }
      }
      if (firstBad) { firstBad.focus(); return; }

      // Honeypot
      if (form.elements.namedItem('company_website')?.value) return;

      const btn = $('button[type=submit]', form);
      const banner = $('[data-form-error]', form);
      banner && (banner.hidden = true);
      btn?.classList.add('is-loading');
      const ref = refCode(form.dataset.prefix || 'VSP');

      try {
        const key = S.forms?.web3formsKey;
        const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
        if (key) {
          const payload = collect(form);
          const title = form.dataset.title || 'Website message';
          const name = [payload['First name'], payload['Last name']].filter(Boolean).join(' ') || payload['Full name'] || 'Website visitor';
          const res = await fetch('https://api.web3forms.com/submit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
              access_key: key,
              subject: `${title}: ${name} (${ref})`,
              from_name: `${S.name} website`,
              ...(payload['Email'] ? { replyto: payload['Email'] } : {}),
              'Reference': ref,
              ...payload,
            }),
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok || json.success === false) throw new Error(json.message || `HTTP ${res.status}`);
        } else if (isLocal) {
          // Local preview without a key: pretend it sent, and show what would be emailed.
          console.info('[form preview] would email:', collect(form));
          await new Promise((r) => setTimeout(r, 600));
        } else {
          throw new Error('Form delivery is not configured (forms.web3formsKey in site.config.json).');
        }
        const success = form.parentElement.querySelector('[data-form-success]');
        const refEl = $('[data-ref]', success);
        if (refEl) refEl.textContent = ref;
        form.hidden = true;
        success?.classList.add('is-visible');
        success?.setAttribute('tabindex', '-1');
        success?.focus();
        success?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (err) {
        if (banner) banner.hidden = false;
        else alert(`Sorry, that didn't go through. Please call us at ${S.phone}.`);
      } finally {
        btn?.classList.remove('is-loading');
      }
    });
  });

  /* ---------- Phone formatting ---------- */
  $$('input[type=tel]').forEach((el) => {
    el.addEventListener('input', () => {
      const d = el.value.replace(/\D/g, '').replace(/^1/, '').slice(0, 10);
      if (!d) return;
      el.value = d.length < 4 ? `(${d}` : d.length < 7 ? `(${d.slice(0, 3)}) ${d.slice(3)}` : `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
    });
  });
})();
