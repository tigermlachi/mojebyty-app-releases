/**
 * Skript, ktorý sa vstrekne do každej stránky aj rámca v prehliadači.
 *
 * Sám o sebe nič nespúšťa — len počúva, čo v ActiveWhere robíš rukou, a každý
 * úkon pošle do Node cez `window.__awEmit`. Node stranu zaujíma len vtedy,
 * keď je zapnuté nahrávanie; inak správy zahodí. Vďaka tomu sa nemusí pri
 * každom preklikaní stránky nič prepínať.
 */
export const RECORDER_SCRIPT = String.raw`
(() => {
  if (window.__awRecorderReady) return;
  // Skript sa vstrekne do každej karty vrátane ovládacieho panela. Tam nemá čo
  // robiť — inak by sa klikanie v paneli zapisovalo do nahrávaného postupu.
  if (document.documentElement.hasAttribute('data-aw-panel')) return;
  window.__awRecorderReady = true;

  const emit = (payload) => {
    try {
      if (typeof window.__awEmit === 'function') window.__awEmit(payload);
    } catch { /* stránka sa práve prekresľuje, nevadí */ }
  };

  // ── Popis prvku ────────────────────────────────────────────────────────────
  // Pre jeden prvok vyrobíme viac spôsobov, ako sa k nemu neskôr dostať.
  // Pri prehrávaní sa skúšajú v tomto poradí a berie sa prvý, ktorý sedí
  // presne na jeden viditeľný prvok. Keď ActiveWhere prekreslí vzhľad,
  // väčšinou prežije aspoň jeden z nich.

  const TESTID_ATTRS = ['data-testid', 'data-test', 'data-test-id', 'data-qa', 'data-cy'];

  // Automaticky generované id (React, Ember, hashe, poradové čísla) sa medzi
  // načítaniami stránky menia — na tie sa spoliehať nedá.
  const idIsStable = (id) =>
    !!id &&
    id.length < 60 &&
    !/^[0-9]/.test(id) &&
    !/\d{4,}/.test(id) &&
    !/^:r|^ember\d|^mui-\d|^radix-/i.test(id) &&
    !/^[a-f0-9]{16,}$/i.test(id) &&
    !/^[a-f0-9]{8}-[a-f0-9]{4}-/i.test(id);

  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim().slice(0, 120);

  const roleOf = (el) => {
    const explicit = el.getAttribute('role');
    if (explicit) return explicit;
    const tag = el.tagName.toLowerCase();
    if (tag === 'a') return el.hasAttribute('href') ? 'link' : null;
    if (tag === 'button') return 'button';
    if (tag === 'select') return 'combobox';
    if (tag === 'textarea') return 'textbox';
    if (tag === 'input') {
      const t = (el.getAttribute('type') || 'text').toLowerCase();
      if (t === 'checkbox') return 'checkbox';
      if (t === 'radio') return 'radio';
      if (t === 'submit' || t === 'button' || t === 'reset') return 'button';
      if (t === 'search') return 'searchbox';
      if (t === 'number') return 'spinbutton';
      return 'textbox';
    }
    return null;
  };

  const labelText = (el) => {
    const aria = el.getAttribute('aria-label');
    if (aria) return clean(aria);

    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const parts = by.split(/\s+/)
        .map((id) => el.ownerDocument.getElementById(id))
        .filter(Boolean)
        .map((n) => n.textContent);
      if (parts.length) return clean(parts.join(' '));
    }

    if (el.id) {
      const lbl = el.ownerDocument.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      if (lbl) return clean(lbl.textContent);
    }

    const wrapping = el.closest('label');
    if (wrapping) return clean(wrapping.textContent);

    return '';
  };

  const accessibleName = (el) => {
    const lbl = labelText(el);
    if (lbl) return lbl;
    const title = el.getAttribute('title');
    if (title) return clean(title);
    const role = roleOf(el);
    if (role === 'button' || role === 'link') return clean(el.textContent);
    const alt = el.querySelector && el.querySelector('img[alt]');
    if (alt) return clean(alt.getAttribute('alt'));
    return '';
  };

  // Poslední záchrana: cesta cez CSS. Krehká, ale keď zlyhá všetko ostatné,
  // je lepšia než nič.
  const cssPath = (el) => {
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && parts.length < 6) {
      let piece = node.tagName.toLowerCase();
      if (idIsStable(node.id)) {
        parts.unshift('#' + CSS.escape(node.id));
        break;
      }
      const stableClass = Array.from(node.classList || [])
        .find((c) => c.length > 2 && c.length < 40 && !/\d{3,}/.test(c) && !/^(css|sc)-/.test(c));
      if (stableClass) piece += '.' + CSS.escape(stableClass);
      const parent = node.parentElement;
      if (parent) {
        const sameTag = Array.from(parent.children).filter((c) => c.tagName === node.tagName);
        if (sameTag.length > 1) piece += ':nth-of-type(' + (sameTag.indexOf(node) + 1) + ')';
      }
      parts.unshift(piece);
      node = node.parentElement;
    }
    return parts.join(' > ');
  };

  const frameInfo = () => {
    if (window === window.top) return null;
    return { url: location.href, name: window.name || '' };
  };

  const describe = (el) => {
    const candidates = [];

    for (const attr of TESTID_ATTRS) {
      const v = el.getAttribute(attr);
      if (v) candidates.push({ kind: 'attr', attr, value: v });
    }
    if (idIsStable(el.id)) candidates.push({ kind: 'attr', attr: 'id', value: el.id });

    const role = roleOf(el);
    const name = accessibleName(el);
    if (role && name) candidates.push({ kind: 'role', role, name });

    const lbl = labelText(el);
    if (lbl) candidates.push({ kind: 'label', value: lbl });

    const ph = el.getAttribute && el.getAttribute('placeholder');
    if (ph) candidates.push({ kind: 'placeholder', value: clean(ph) });

    const nm = el.getAttribute && el.getAttribute('name');
    if (nm) candidates.push({ kind: 'attr', attr: 'name', value: nm });

    if ((role === 'button' || role === 'link') && clean(el.textContent)) {
      candidates.push({ kind: 'text', value: clean(el.textContent) });
    }

    candidates.push({ kind: 'css', value: cssPath(el) });

    return {
      candidates,
      frame: frameInfo(),
      // Ľudský popis — používa sa v denníku aj vtedy, keď musí prvok
      // dohľadať Claude, lebo sa stránka zmenila.
      popis: (name || lbl || ph || clean(el.textContent) || el.tagName.toLowerCase()).slice(0, 80),
      tag: el.tagName.toLowerCase(),
      typ: el.getAttribute ? (el.getAttribute('type') || '') : '',
    };
  };

  // Pri samostatnom režime Claude ukazuje na prvky značkou zo snímky. Aby sa
  // aj takýto úkon dal neskôr uložiť ako postup, vieme k značke dorobiť ten
  // istý popis, aký vzniká pri nahrávaní.
  window.__awDescribe = (ref) => {
    const el = document.querySelector('[data-aw-ref="' + CSS.escape(ref) + '"]');
    return el ? describe(el) : null;
  };

  // ── Odchytávanie úkonov ────────────────────────────────────────────────────

  const isTextEntry = (el) =>
    el.isContentEditable ||
    el.tagName === 'TEXTAREA' ||
    (el.tagName === 'INPUT' &&
      !['checkbox', 'radio', 'submit', 'button', 'reset', 'file'].includes(
        (el.getAttribute('type') || 'text').toLowerCase(),
      ));

  document.addEventListener('click', (e) => {
    const el = e.target instanceof Element ? e.target.closest('a,button,[role],input,select,textarea,[onclick],li,td') : null;
    if (!el) return;
    // Kliknutie do textového poľa je len umiestnenie kurzora — samotné písanie
    // zachytíme cez 'change'. Inak by v postupe pribudol zbytočný krok.
    if (isTextEntry(el)) return;
    if (el.tagName === 'SELECT') return;

    const typ = (el.getAttribute('type') || '').toLowerCase();
    if (el.tagName === 'INPUT' && (typ === 'checkbox' || typ === 'radio')) {
      emit({ kind: el.checked ? 'check' : 'uncheck', target: describe(el), at: Date.now() });
      return;
    }
    emit({ kind: 'click', target: describe(el), at: Date.now() });
  }, true);

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!(el instanceof Element)) return;
    if (el.tagName === 'SELECT') {
      const opt = el.selectedOptions && el.selectedOptions[0];
      emit({
        kind: 'select',
        target: describe(el),
        value: el.value,
        popisHodnoty: opt ? clean(opt.textContent) : el.value,
        at: Date.now(),
      });
      return;
    }
    if (isTextEntry(el)) {
      const value = el.isContentEditable ? clean(el.textContent) : el.value;
      emit({ kind: 'fill', target: describe(el), value: value ?? '', at: Date.now() });
    }
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    const el = e.target instanceof Element ? e.target : null;
    emit({ kind: 'press', key: e.key, target: el ? describe(el) : null, at: Date.now() });
  }, true);

  // Zmena adresy — aby sa dalo postup neskôr spustiť aj z inej obrazovky.
  let lastUrl = location.href;
  const watchUrl = () => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      emit({ kind: 'navigate', url: location.href, at: Date.now() });
    }
  };
  setInterval(watchUrl, 500);
  window.addEventListener('popstate', watchUrl);
})();
`;
