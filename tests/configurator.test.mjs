import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

// Offline behavior tests against the real form markup and script. Requests,
// navigation and consent services are local doubles; no real lead is submitted.
const source = await readFile(new URL('../assets/configurator.js', import.meta.url), 'utf8');
const pages = Object.fromEntries(await Promise.all(['index.html', 'mobil.html'].map(async name =>
  [name, await readFile(new URL('../' + name, import.meta.url), 'utf8')])));
const decode = text => text.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
function attributes(tag) {
  return Object.fromEntries([...tag.matchAll(/\s([\w-]+)(?:="([^"]*)")?/g)].map(([, key, value]) => [key, decode(value ?? '')]));
}

function harness(page = 'index.html', response = async () => ({ ok: true, status: 200 })) {
  const html = pages[page];
  const formMarkup = html.match(/<form\b[^>]*id="konfForm"[^>]*>[\s\S]*?<\/form>/)[0];
  const elements = new Map(), controls = [], requests = [], redirects = [], hooks = [], scrolls = [], focuses = [];
  let focused;
  function element(attrs = {}) {
    const handlers = new Map(), classes = new Set((attrs.class || '').split(/\s+/).filter(Boolean));
    const node = {
      id: attrs.id || '', name: attrs.name || '', type: attrs.type || '', value: attrs.value ?? '',
      checked: 'checked' in attrs, disabled: 'disabled' in attrs, hidden: 'hidden' in attrs,
      required: 'required' in attrs, textContent: '', innerHTML: '', dataset: {},
      classList: {
        add: value => classes.add(value), remove: value => classes.delete(value), contains: value => classes.has(value),
        toggle(value, force) { const enabled = force ?? !classes.has(value); if (enabled) classes.add(value); else classes.delete(value); return enabled; },
      },
      get className() { return [...classes].join(' '); },
      set className(value) { classes.clear(); value.split(/\s+/).filter(Boolean).forEach(name => classes.add(name)); },
      getAttribute: key => attrs[key] ?? null,
      setAttribute(key, value) { attrs[key] = String(value); },
      removeAttribute(key) { delete attrs[key]; },
      hasAttribute: key => key in attrs,
      addEventListener(type, callback) { if (!handlers.has(type)) handlers.set(type, []); handlers.get(type).push(callback); },
      async dispatch(type, event = {}) { for (const handler of handlers.get(type) || []) await handler({ target: node, preventDefault() {}, ...event }); },
      focus(options) { focused = node; focuses.push({ node, options }); },
      closest(selector) { return selector === '.field' ? node.field : selector === '.tile' ? node.tile : null; },
    };
    for (const [key, value] of Object.entries(attrs)) if (key.startsWith('data-')) node.dataset[key.slice(5)] = value;
    if (node.id) elements.set(node.id, node);
    return node;
  }
  for (const match of formMarkup.matchAll(/<[\w-]+\b[^>]*\bid="[^"]+"[^>]*>/g)) element(attributes(match[0]));
  for (const match of formMarkup.matchAll(/<input\b[^>]*>|<select\b[^>]*>[\s\S]*?<\/select>/g)) {
    const tag = match[0], opening = tag.match(/^<[^>]+>/)[0], attrs = attributes(opening);
    const control = element(attrs);
    control.field = element({ class: 'field' });
    if (control.type === 'radio') control.tile = element({ class: 'tile' });
    if (tag.startsWith('<select')) {
      const options = [...tag.matchAll(/<option\b[^>]*>/g)].map(match => attributes(match[0]));
      control.value = (options.find(option => 'selected' in option) || options[0])?.value ?? '';
    }
    control.initial = { value: control.value, checked: control.checked, disabled: control.disabled };
    controls.push(control);
  }
  const steps = [...formMarkup.matchAll(/<section\b[^>]*class="konf-step[^>]*>/g)].map(match => element(attributes(match[0])));
  const barMarkup = html.match(/<div class="konf-bar"[^>]*>([\s\S]*?)<\/div>/)[1];
  const bars = [...barMarkup.matchAll(/<i\b[^>]*>/g)].map(match => element(attributes(match[0])));
  const submitButton = element({ type: 'submit' });
  submitButton.textContent = 'Sparangebot kostenlos anfordern';
  const radios = controls.filter(control => control.type === 'radio');
  for (const input of radios) {
    let selected = input.checked;
    Object.defineProperty(input, 'checked', {
      get: () => selected,
      set(value) {
        selected = !!value;
        if (selected) radios.filter(other => other !== input && other.name === input.name).forEach(other => { other.checked = false; });
      },
    });
  }
  const named = name => controls.find(control => control.name === name);
  const form = element(attributes(formMarkup.match(/^<[^>]+>/)[0]));
  form.querySelectorAll = selector => {
    if (selector === '.konf-step') return steps;
    if (selector === '.tile input') return radios;
    if (selector === '.field.bad') return controls.map(control => control.field).filter(field => field.classList.contains('bad'));
    throw new Error('Unsupported form selector: ' + selector);
  };
  form.querySelector = selector => {
    if (selector === 'button[type="submit"]') return submitButton;
    const radio = selector.match(/^input\[name="([^"]+)"\]\[value="([^"]+)"\]$/);
    if (radio) return radios.find(input => input.name === radio[1] && input.value === radio[2]) || null;
    const name = selector.match(/^\[name="([^"]+)"\]$/)?.[1];
    if (name) return named(name) || null;
    if (selector.startsWith('#')) return elements.get(selector.slice(1)) || null;
    throw new Error('Unsupported form selector: ' + selector);
  };
  for (const name of ['sparte']) Object.defineProperty(form, name, { get: () => ({ value: radios.find(input => input.name === name && input.checked)?.value || '' }) });
  form.reset = () => controls.forEach(control => Object.assign(control, control.initial));
  const card = element();
  card.querySelectorAll = selector => { assert.equal(selector, '.konf-bar i'); return bars; };
  card.getBoundingClientRect = () => ({ top: 100 });
  card.scrollIntoView = () => {};
  const document = Object.assign(element(), {
    getElementById: id => id === 'konfForm' ? form : elements.get(id) || null,
    querySelector: selector => selector === '.konf' ? card : null,
  });
  const location = new URL(page === 'mobil.html' ? 'https://paschenenergie.de/mobil.html' : 'https://paschenenergie.de/');
  location.assign = path => redirects.push(path);
  let reducedMotion = false;
  const window = {
    location,
    scrollTo: options => scrolls.push({ ...options }),
    matchMedia: query => ({ matches: query === '(prefers-reduced-motion: reduce)' && reducedMotion }),
    history: {
      replaceState(data, title, href) { location.href = new URL(href, location.href).href; },
      pushState(data, title, href) { location.href = new URL(href, location.href).href; },
    },
    PaschenCookieConsent: {
      syncLeadFields(target) { assert.equal(target, form); hooks.push('sync'); named('cookie_einwilligung').value = 'OFFLINE_CONSENT'; },
      ensureRequestId(target) { assert.equal(target, form); hooks.push('id'); named('vorgangs_id').value = 'OFFLINE_REQUEST_ID'; },
      recordSuccessfulSubmission() { hooks.push('confirmed'); },
    },
  };
  class LocalFormData {
    constructor(target) { assert.equal(target, form); }
    *[Symbol.iterator]() {
      for (const control of controls) {
        if (!control.name || control.disabled || (['checkbox', 'radio'].includes(control.type) && !control.checked)) continue;
        yield [control.name, control.value];
      }
    }
  }
  vm.runInNewContext(source, {
    window, document, Intl, URL, URLSearchParams, location, history: window.history, matchMedia: window.matchMedia, FormData: LocalFormData,
    fetch: async (url, options) => { requests.push({ url, ...options, data: new URLSearchParams(options.body) }); return response(requests.length); },
  }, { timeout: 1000 });
  const h = {
    form, elements, controls, steps, bars, submitButton, requests, redirects, hooks, scrolls, focuses, window,
    get: id => { assert.ok(elements.has(id), 'Missing real form element: ' + id); return elements.get(id); },
    value(id, value) { h.get(id).value = value; },
    async change(id, checked) { const input = h.get(id); input.checked = checked; await input.dispatch('change'); },
    async choose(name, value) {
      const input = radios.find(input => input.name === name && input.value === value);
      assert.ok(input); radios.filter(input => input.name === name).forEach(input => { input.checked = input.value === value; });
      await input.dispatch('change');
    },
    click: action => form.dispatch('click', { target: { closest: selector => selector === `[data-${action}]` ? {} : null } }),
    async cta(href = '#analyse', modifiers = {}, attributes = {}) {
      const link = element({ href, ...attributes });
      link.href = new URL(href, location.href).href;
      link.target = attributes.target || '';
      let prevented = false;
      await document.dispatch('click', {
        button: 0, defaultPrevented: false,
        target: { closest: selector => selector.startsWith('a') ? link : null },
        preventDefault() { prevented = true; },
        ...modifiers,
      });
      return prevented;
    },
    reducedMotion(value) { reducedMotion = value; },
    submit: () => form.dispatch('submit'),
    active: () => steps.filter(step => !step.hidden).map(step => step.dataset.step),
    focused: () => focused,
    contact(channel = 'phone') {
      h.value(channel === 'phone' ? 'k-telefon' : 'k-email', channel === 'phone' ? '+49 30 1234567' : 'offline@example.invalid');
      h.get('k-consent').checked = true;
    },
  };
  return h;
}

const removedFields = ['name', 'objekt', 'plz', 'kwh', 'personen', 'verbrauch_berechnet', 'sparpotenzial'];

for (const page of Object.keys(pages)) {
  test(`${page}: one input step with tariff choice, optional combined tariff, phone, optional email and required privacy acknowledgement`, async () => {
    const h = harness(page);
    assert.equal(h.steps.length, 2, 'One input step plus success confirmation');
    assert.equal(h.bars.length, 1);
    assert.deepEqual(h.active(), ['1']);
    assert.equal(h.form.getAttribute('data-netlify'), 'true');
    assert.equal(h.form.getAttribute('netlify-honeypot'), 'bot-field');
    assert.equal(h.form.getAttribute('action'), '/danke');
    assert.equal(h.get('k-telefon').required, true);
    assert.equal(h.get('k-email').required, false);
    assert.equal(h.get('k-consent').required, true);
    assert.deepEqual(h.controls.filter(input => input.type === 'radio').map(input => [input.name, input.value]), [
      ['sparte', 'Strom'], ['sparte', 'Gas'], ['sparte', 'Heizstrom'],
    ]);
    assert.deepEqual(h.controls.filter(input => input.type === 'checkbox').map(input => input.name), ['beide_sparten', 'datenschutzhinweis']);
    assert.equal(h.get('k-beide').required, false);
    assert.equal(h.get('k-beide').checked, false);
    for (const id of ['k-plz', 'k-kwh', 'k-verbrauch-hint', 'k-name', 'k-unbekannt', 'k-pers-field']) {
      assert.equal(h.elements.has(id), false, id + ' is no longer shown');
    }
    for (const name of [...removedFields, 'situation', 'anbieter', 'erhoehung', 'rueckruf']) {
      const control = h.controls.find(control => control.name === name);
      assert.equal(control.type, 'hidden'); assert.equal(control.value, '');
      assert.equal(control.required, false);
    }
    assert.doesNotMatch(pages[page], /data-next|data-back|Schritt 1 von 2|Schritt 2 von 2/);
    const grid = pages[page].match(/<div class="konf-row">([\s\S]*?)<\/div>\s*<p class="hint" id="k-kontakt-hint"/);
    assert.ok(grid);
    assert.deepEqual([...grid[1].matchAll(/<input id="([^"]+)"/g)].map(match => match[1]), ['k-telefon', 'k-email']);
    h.contact(); await h.submit();
    assert.equal(h.requests.length, 1); assert.deepEqual(h.active(), ['success']);
    for (const name of removedFields) assert.equal(h.requests[0].data.get(name), '');
    assert.deepEqual(h.redirects, ['/danke']);
  });
}

for (const page of Object.keys(pages)) {
  test(`${page}: offer links return to the hero and single step without deleting entered data or validating`, async () => {
    const h = harness(page);
    await h.choose('sparte', 'Gas');
    h.value('k-telefon', '+49 30 1234567'); h.value('k-email', 'unfinished@example');
    await h.submit();
    assert.equal(h.get('err4').classList.contains('on'), true);
    assert.equal(await h.cta(), true, 'Normal offer-link clicks are handled on the current page');
    assert.deepEqual(h.active(), ['1']);
    assert.equal(h.form.sparte.value, 'Gas');
    assert.equal(h.get('k-telefon').value, '+49 30 1234567'); assert.equal(h.get('k-email').value, 'unfinished@example');
    assert.equal(h.get('err4').classList.contains('on'), false);
    assert.equal(h.controls.some(input => input.field.classList.contains('bad')), false);
    assert.equal(h.scrolls.at(-1).top, 0, 'Keep the heading above the form in view');
    assert.equal(h.requests.length, 0);
    h.value('k-telefon', ''); await h.submit();
    assert.equal(h.get('err4').classList.contains('on'), true);
    assert.equal(await h.cta(), true, 'Repeated entry also clears old validation');
    assert.equal(h.get('k-telefon').value, '');
    assert.equal(h.get('err4').classList.contains('on'), false);
    assert.equal(h.requests.length, 0);
  });
}

test('modified clicks and links to other destinations retain normal browser behavior', async () => {
  const cases = [
    ['#analyse', { ctrlKey: true }], ['#analyse', { metaKey: true }],
    ['#analyse', { shiftKey: true }], ['#analyse', { altKey: true }],
    ['#analyse', { button: 1 }], ['#analyse', {}, { target: '_blank' }],
    ['#analyse', {}, { download: 'offer.html' }],
    ['https://example.invalid/#analyse', {}], ['tel:+4917616818944', {}],
    ['#kontakt', {}], ['/news#analyse', {}],
  ];
  for (const [href, modifiers, attributes] of cases) {
    const h = harness();
    const scrollCount = h.scrolls.length;
    assert.equal(await h.cta(href, modifiers, attributes), false, href + ' keeps browser behavior');
    assert.deepEqual(h.active(), ['1']); assert.equal(h.scrolls.length, scrollCount);
    assert.equal(h.requests.length, 0);
  }
});

test('invalid fields get focus and user can scroll to the lower fields on the single-step form', async () => {
  const h = harness();
  await h.submit();
  assert.deepEqual(h.active(), ['1']); assert.equal(h.focused(), h.get('k-telefon'));
  assert.notEqual(h.focuses.at(-1).options?.preventScroll, true);
  h.contact(); h.get('k-consent').checked = false; await h.submit();
  assert.equal(h.focused(), h.get('k-consent'));
  assert.equal(h.requests.length, 0);
  h.reducedMotion(true); await h.cta();
  assert.notEqual(h.scrolls.at(-1).behavior, 'smooth', 'Reduced-motion preference prevents animated scrolling');
});

for (const page of Object.keys(pages)) {
  test(`${page}: every tariff submits independently with no fabricated object, ZIP, annual consumption or savings estimate`, async () => {
    for (const tariff of ['Strom', 'Gas', 'Heizstrom']) {
      const h = harness(page);
      await h.choose('sparte', tariff);
      h.contact(); await h.submit();
      assert.equal(h.requests.length, 1);
      assert.equal(h.requests[0].data.get('sparte'), tariff);
      assert.equal(h.requests[0].data.has('beide_sparten'), false);
      for (const field of removedFields) assert.equal(h.requests[0].data.get(field), '');
      assert.match(h.get('k-sum').innerHTML, new RegExp(tariff));
      assert.doesNotMatch(h.get('k-sum').innerHTML, /Objekt|Postleitzahl|Jahresverbrauch|Personen im Haushalt/);
      assert.deepEqual(h.redirects, ['/danke']);
    }
  });
}

for (const page of Object.keys(pages)) {
  test(`${page}: combined Strom and Gas request is transmitted and summarised correctly`, async () => {
    for (const tariff of ['Strom', 'Gas']) {
      const h = harness(page);
      await h.choose('sparte', tariff);
      await h.change('k-beide', true);
      h.contact(); await h.submit();
      assert.equal(h.requests.length, 1);
      assert.equal(h.requests[0].data.get('sparte'), tariff);
      assert.deepEqual(h.requests[0].data.getAll('beide_sparten'), ['Strom und Gas gemeinsam prüfen']);
      assert.match(h.get('k-sum').innerHTML, /Strom und Gas/);
      assert.deepEqual(h.redirects, ['/danke']);
    }
  });

  test(`${page}: Heizstrom and combined Strom/Gas remain mutually exclusive`, async () => {
    const h = harness(page);
    await h.change('k-beide', true);
    await h.click('restart');
    assert.equal(h.get('k-beide').checked, false);
    await h.choose('sparte', 'Heizstrom');
    await h.change('k-beide', true);
    assert.equal(h.form.sparte.value, 'Strom');
    assert.equal(h.get('k-beide').checked, true);
    await h.choose('sparte', 'Heizstrom');
    assert.equal(h.get('k-beide').checked, false);
    h.contact(); await h.submit();
    assert.equal(h.requests[0].data.get('sparte'), 'Heizstrom');
    assert.equal(h.requests[0].data.has('beide_sparten'), false);
    assert.match(h.get('k-sum').innerHTML, /Heizstrom \(Wärmepumpe\)/);
  });
}

for (const page of Object.keys(pages)) {
  for (const email of ['', 'offline@example.invalid']) {
    test(`${page}: phone submission with ${email ? 'optional' : 'no'} email preserves contact, consent metadata and server route`, async () => {
      const h = harness(page); h.contact(); h.value('k-email', email); await h.submit();
      assert.equal(h.requests.length, 1);
      const request = h.requests[0];
      assert.equal(request.url, '/'); assert.equal(request.method, 'POST');
      assert.equal(request.headers['Content-Type'], 'application/x-www-form-urlencoded');
      assert.equal(request.data.get('form-name'), 'tarifanfrage');
      assert.equal(request.data.get('pe_integration_source'), 'tarifanfrage');
      for (const field of removedFields) assert.equal(request.data.get(field), '');
      assert.equal(request.data.get('datenschutzhinweis'), 'zur Kenntnis genommen');
      assert.equal(request.data.get('name'), '');
      assert.equal(request.data.get('telefon'), '+49 30 1234567');
      assert.equal(request.data.get('kontakt'), ['+49 30 1234567', email].filter(Boolean).join(' / '));
      assert.equal(request.data.get('email'), email);
      assert.equal(request.data.get('cookie_einwilligung'), 'OFFLINE_CONSENT');
      assert.equal(request.data.get('vorgangs_id'), 'OFFLINE_REQUEST_ID');
      assert.deepEqual(h.hooks, ['sync', 'id', 'confirmed']); assert.deepEqual(h.redirects, ['/danke']);
      assert.deepEqual(h.active(), ['success']);
    });
  }

  test(`${page}: email cannot replace a missing, blank or invalid phone number`, async () => {
    const h = harness(page); h.contact('email');
    for (const phone of ['', '   ', 'abc', '012', '+-------', '0 ( ) / . -']) {
      h.value('k-telefon', phone); await h.submit();
      assert.equal(h.requests.length, 0); assert.deepEqual(h.redirects, []);
      assert.deepEqual(h.active(), ['1']); assert.equal(h.focused(), h.get('k-telefon'));
      assert.match(h.get('err4').textContent, /Telefonnummer/);
      assert.equal(h.get('k-telefon').field.classList.contains('bad'), true);
      assert.equal(h.get('k-email').field.classList.contains('bad'), false);
      assert.equal(h.submitButton.disabled, false);
    }
    h.value('k-telefon', '030 1234567'); await h.submit();
    assert.equal(h.requests.length, 1); assert.deepEqual(h.redirects, ['/danke']);
  });
}

test('missing contact, invalid contact and missing acknowledgement cannot submit', async () => {
  const h = harness(); h.get('k-consent').checked = true;
  await h.submit(); assert.equal(h.requests.length, 0);
  h.contact(); h.value('k-email', 'invalid'); await h.submit(); assert.equal(h.requests.length, 0);
  assert.equal(h.focused(), h.get('k-email'));
  h.value('k-email', ''); h.value('k-telefon', 'abc'); await h.submit(); assert.equal(h.requests.length, 0);
  h.contact(); h.get('k-consent').checked = false; await h.submit(); assert.equal(h.requests.length, 0);
  assert.deepEqual(h.redirects, []);
});

test('final submission validates the tariff choice as well as contact and privacy', async () => {
  const h = harness(); h.contact();
  h.controls.filter(input => input.type === 'radio').forEach(input => { input.checked = false; });
  await h.submit();
  assert.equal(h.requests.length, 0); assert.deepEqual(h.redirects, []);
  assert.deepEqual(h.active(), ['1']); assert.match(h.get('err4').textContent, /Tarif/);
  await h.choose('sparte', 'Gas'); await h.submit();
  assert.equal(h.requests.length, 1); assert.deepEqual(h.redirects, ['/danke']);
});

test('pending delivery cannot submit twice and success appears only after the response', async () => {
  let resolveResponse;
  const h = harness('index.html', () => new Promise(resolve => { resolveResponse = resolve; }));
  h.contact();
  const pending = h.submit();
  assert.equal(h.requests.length, 1); assert.equal(h.submitButton.disabled, true);
  assert.deepEqual(h.active(), ['1']); assert.deepEqual(h.redirects, []);
  assert.equal(h.hooks.includes('confirmed'), false, 'Pending POST is not a conversion');
  await h.submit(); assert.equal(h.requests.length, 1);
  await h.click('restart'); assert.deepEqual(h.active(), ['1'], 'Reset stays locked during delivery');
  const scrollCount = h.scrolls.length;
  assert.equal(await h.cta(), true, 'Offer entry is intercepted while delivery is pending');
  assert.deepEqual(h.active(), ['1']); assert.equal(h.scrolls.length, scrollCount);
  resolveResponse({ ok: true, status: 200 }); await pending;
  assert.equal(h.hooks.filter(hook => hook === 'confirmed').length, 1);
  assert.deepEqual(h.active(), ['success']); assert.deepEqual(h.redirects, ['/danke']);
});

for (const failure of ['server', 'network']) {
  test(`${failure} failure preserves inputs, shows an error and permits a successful retry`, async () => {
    const h = harness('mobil.html', async count => {
      if (count > 1) return { ok: true, status: 200 };
      if (failure === 'network') throw new TypeError('Offline network failure');
      return { ok: false, status: 503 };
    });
    h.contact(); await h.submit();
    assert.deepEqual(h.active(), ['1']); assert.deepEqual(h.redirects, []);
    assert.equal(h.submitButton.disabled, false); assert.equal(h.get('err4').classList.contains('on'), true);
    assert.equal(h.get('k-telefon').value, '+49 30 1234567');
    assert.equal(h.hooks.includes('confirmed'), false, 'Failed delivery never produces a conversion receipt');
    await h.submit(); assert.equal(h.requests.length, 2); assert.deepEqual(h.redirects, ['/danke']);
  });
}


test('an unavailable measurement hook cannot turn a confirmed delivery into an error', async () => {
  const h = harness(); h.contact();
  h.window.PaschenCookieConsent.recordSuccessfulSubmission = () => { throw new Error('Optional tracking unavailable'); };
  await h.submit();
  assert.equal(h.requests.length, 1);
  assert.deepEqual(h.active(), ['success']);
  assert.deepEqual(h.redirects, ['/danke']);
  assert.equal(h.get('err4').textContent, '');
});
