import { api, busy, fields, h, localDate, money, notice, readSaved, save, status, subscribeUpdates, title, uuid } from './common.js';

const app = document.querySelector('#app');
const home = document.querySelector('#home');
const itemDialog = document.querySelector('#item-dialog');
let cart = readSaved('capo-cart', []);
let history = readSaved('capo-tracking', []);
const orderSetup = { orderType: 'DINE_IN', fullName: '', phone: '', tableId: '' };
const scannedTable = new URLSearchParams(location.search).get('table');
let catalog;
let tables;
let selectedCategory = '';
let search = '';
let menuType = '';
let orderSubmissionKey = uuid();
let bookingSubmissionKey = uuid();
let activeTrack = null;
let trackVersion = '';
let routeVersion = 0;
let trackingTimer;
let liveMenu;
let menuVersion = 0;
let editIndex = -1;

const go = path => { location.hash = path; };
const rowValue = ({ priceCentavos, extras, quantity }) => (priceCentavos + extras) * quantity;
const cartValue = () => cart.reduce((sum, line) => sum + rowValue(line), 0);
const checked = condition => condition ? 'checked' : '';
const updateCart = () => {
  document.querySelector('#cart-count').textContent = cart.reduce((sum, line) => sum + line.quantity, 0);
  save('capo-cart', cart);
};
const heading = (name, note = '') => `<div class="section-heading"><h1>${name}</h1>${note ? `<p>${note}</p>` : ''}</div>`;
const panel = content => `<section class="shell narrow">${content}</section>`;
const formButton = label => `<button class="primary wide" type="submit">${label}</button>`;
const option = (value, label, selected = false) => `<option value="${h(value)}" ${selected ? 'selected' : ''}>${h(label)}</option>`;
const tableOptions = (selected = '') => option('', 'Choose a table') + (tables ?? [])
  .map(table => option(table._id, table.code + ' · ' + table.capacity + ' seats', selected === table._id)).join('');
const categoryType = category => category.kind ?? 'Foods';
const dineInTable = () => orderSetup.orderType === 'DINE_IN'
  ? tables?.find(table => table._id === orderSetup.tableId) : undefined;
const trackUrl = entry => '#track/' + entry.type + '/' + entry.code + '/' + entry.trackingKey;
const trackingHeaders = entry => ({ 'X-Tracking-Key': entry.trackingKey });

function deliveryLink(url) {
  if (!url) return '';
  let host;
  try { host = new URL(url).hostname; }
  catch { return ''; }
  const label = host === 'taximaxim.com' || host?.endsWith('.taximaxim.com') ? 'Book Maxim delivery' : 'Book delivery';
  return `<a class="button subtle" href="${h(url)}" target="_blank" rel="noopener noreferrer">${label} <span aria-hidden="true">↗</span></a>`;
}

function addTracking(type, result) {
  const entry = { type, code: result.orderNumber ?? result.reservationCode, trackingKey: result.trackingKey };
  history = [entry, ...history.filter(old => old.code !== entry.code)].slice(0, 15);
  save('capo-tracking', history);
  go(trackUrl(entry));
}

async function getTables() {
  tables = await api('/tables');
  if (!tables.some(table => table._id === orderSetup.tableId)) orderSetup.tableId = '';
  if (scannedTable && !orderSetup.tableId) {
    const match = tables.find(table => table.code === scannedTable);
    if (match) orderSetup.tableId = match._id;
  }
}

function renderSetup() {
  app.innerHTML = panel(`
    <div class="step"><a href="#home" aria-label="Back to home">←</a><span>HOW</span><span>1 / 3</span></div>
    <progress max="3" value="1" aria-label="Order setup"></progress>
    ${heading('How are you ordering?')}
    <form id="setup-form" class="stack">
      <label class="choice"><input type="radio" name="orderType" value="DINE_IN" ${checked(orderSetup.orderType === 'DINE_IN')}> <span>Dine in</span></label>
      <label class="choice"><input type="radio" name="orderType" value="TAKEOUT" ${checked(orderSetup.orderType === 'TAKEOUT')}> <span>Pickup</span></label>
      ${deliveryLink(catalog.deliveryUrl)}
      <label>Your name<input name="fullName" autocomplete="name" required maxlength="120" value="${h(orderSetup.fullName)}" placeholder="Enter your full name"></label>
      <label>Mobile number (optional)<input name="phone" autocomplete="tel" type="tel" maxlength="40" value="${h(orderSetup.phone)}" placeholder="09XX XXX XXXX"></label>
      ${formButton('Continue →')}
    </form>`);
}

function renderTable() {
  app.innerHTML = panel(`
    <div class="step"><a href="#order" aria-label="Back to order setup">←</a><span>TABLE</span><span>2 / 3</span></div>
    <progress max="3" value="2" aria-label="Order setup"></progress>
    ${heading('Choose your table', 'Select the table you are seated at.')}
    <form id="table-form" class="stack">
      <div class="table-picker">${tables.map(table => `
        <label class="tile"><input required type="radio" name="tableId" value="${h(table._id)}" ${checked(orderSetup.tableId === table._id)}>
          <span><strong>${h(table.code)}</strong><small>${table.capacity} seats</small></span></label>`).join('')}</div>
      ${tables.length ? formButton('Continue →') : '<p>No dine-in tables are available.</p>'}
    </form>`);
}

function renderMenu() {
  const table = dineInTable();
  app.innerHTML = `<section class="shell menu-shell">
    <div class="section-heading split"><div><p class="eyebrow">CÁPO RESTOBAR</p><h1>The menu</h1><p>${table ? 'Dine in at table ' + h(table.code) : 'Classroom demo catalog'}</p></div>
      ${orderSetup.fullName ? `<a class="button subtle" href="#order">Edit ${orderSetup.orderType === 'DINE_IN' ? 'dine-in' : 'pickup'} details</a>`
        : '<a class="button subtle" href="#order">Set up order</a>'}
    </div>
    <label class="search"><span class="sr-only">Search the menu</span><input id="menu-search" type="search" placeholder="Search the menu…" value="${h(search)}"></label>
    <div id="types" class="filters" aria-label="Menu sections"></div>
    <div id="categories" class="filters" aria-label="Menu categories"></div>
    <div id="menu-delivery"></div>
    <div id="menu-results"></div>
  </section>`;
  updateMenu();
}

function updateMenu() {
  const types = [...new Set(catalog.categories.map(categoryType))];
  if (!types.includes(menuType)) menuType = '';
  const categories = catalog.categories.filter(category => !menuType || categoryType(category) === menuType);
  if (!categories.some(category => category._id === selectedCategory)) selectedCategory = '';
  document.querySelector('#menu-delivery').innerHTML = deliveryLink(catalog.deliveryUrl);
  const filter = (key, label, current, value) => `<button type="button" class="pill" data-${key}="${h(value)}"
    aria-pressed="${current === value}">${h(label)}</button>`;
  document.querySelector('#types').innerHTML = [filter('menutype', 'All', menuType, ''),
    ...types.map(type => filter('menutype', type, menuType, type))].join('');
  document.querySelector('#categories').innerHTML = [filter('category', 'All categories', selectedCategory, ''),
    ...categories.map(category => filter('category', category.name, selectedCategory, category._id))].join('');
  const matches = search.trim().toLowerCase();
  const sections = categories.filter(category => !selectedCategory || category._id === selectedCategory).map(category => {
    const items = catalog.items.filter(item => item.categoryId === category._id &&
      `${item.name} ${item.description ?? ''}`.toLowerCase().includes(matches));
    if (!items.length) return '';
    return `<section class="menu-section"><div class="category-heading"><h2>${h(category.name)}</h2><span>${items.length} ${items.length === 1 ? 'item' : 'items'}</span></div>
      <div class="menu-grid">${items.map(item => `
        <article class="menu-card">
          <h3>${h(item.name)}</h3>
          ${item.photoUrl ? `<img class="menu-item-photo" src="${h(item.photoUrl)}" alt="${h(item.description || item.name)}" loading="lazy">`
            : item.description ? `<p>${h(item.description)}</p>` : ''}
          <div class="menu-card-actions">
            <strong>${money(item.priceCentavos)}</strong>
            <button type="button" data-item="${h(item._id)}" aria-label="Customize ${h(item.name)}" class="round">+</button>
          </div>
        </article>`).join('')}</div></section>`;
  }).join('');
  document.querySelector('#menu-results').innerHTML = sections || '<p class="empty">No menu items match your search.</p>';
}

async function refreshMenu(version) {
  const request = ++menuVersion;
  try {
    const next = await api('/menu');
    if (version !== routeVersion || request !== menuVersion) return;
    const activeItem = itemDialog.open ? itemDialog.querySelector('#item-form')?.dataset.itemId : undefined;
    if (activeItem) {
      const findItem = data => data.items.find(item => item._id === activeItem);
      if (JSON.stringify(findItem(catalog)) !== JSON.stringify(findItem(next))) {
        itemDialog.close();
        notice('This item changed. Please check the updated menu.');
      }
    }
    catalog = next;
    updateMenu();
  } catch { /* Keep the visible menu until the next refresh. */ }
}

function openItem(id, index = -1) {
  const item = catalog.items.find(item => item._id === id);
  if (!item) return notice('This item is no longer on the menu.', true);
  editIndex = index;
  const line = cart[index];
  itemDialog.innerHTML = `<form id="item-form" class="stack" data-item-id="${h(id)}">
    <div class="split"><h2>${h(item.name)}</h2><button type="button" class="subtle small" data-close aria-label="Close customization">×</button></div>
    ${item.photoUrl ? `<img class="menu-item-photo" src="${h(item.photoUrl)}" alt="${h(item.description || item.name)}">` : ''}
    <p class="muted">${!item.photoUrl && item.description ? h(item.description) + ' · ' : ''}${money(item.priceCentavos)}</p>
    ${item.modifierGroups.map(group => `<fieldset><legend>${h(group.name)}</legend>
      <small class="muted">${group.minSelect ? 'Choose at least ' + group.minSelect + ' · ' : 'Optional · '}Up to ${group.maxSelect}</small>
      ${group.options.filter(option => option.isAvailable).map(option => `
        <label class="choice"><input type="checkbox" name="modifier" value="${h(group.code + ':' + option.code)}"
          ${checked(line?.modifiers.some(choice => choice.groupCode === group.code && choice.optionCode === option.code))}>
          <span>${h(option.name)} <span class="muted">+ ${money(option.priceDeltaCentavos)}</span></span></label>`).join('')}</fieldset>`).join('')}
    <label>Quantity<input type="number" min="1" max="20" name="quantity" value="${line?.quantity ?? 1}" required></label>
    <label>Special instructions<textarea name="specialInstructions" maxlength="250" rows="2" placeholder="Optional">${h(line?.specialInstructions)}</textarea></label>
    <button class="primary wide" type="submit">${line ? 'Update cart' : 'Add to cart'}</button>
  </form>`;
  itemDialog.showModal();
}

function saveItem(form) {
  const item = catalog.items.find(entry => entry._id === form.dataset.itemId);
  const data = new FormData(form);
  const selected = data.getAll('modifier');
  const modifiers = [];
  const modifierNames = [];
  let extras = 0;
  for (const group of item.modifierGroups) {
    const choices = group.options.filter(entry => selected.includes(group.code + ':' + entry.code));
    if (choices.length < group.minSelect || choices.length > group.maxSelect) {
      throw new Error('Check the selection limits for ' + group.name + '.');
    }
    for (const choice of choices) {
      modifiers.push({ groupCode: group.code, optionCode: choice.code });
      modifierNames.push(choice.name);
      extras += choice.priceDeltaCentavos;
    }
  }
  if (editIndex < 0 && cart.length >= 25) throw new Error('Your order can contain up to 25 cart entries.');
  const line = { menuItemId: item._id, name: item.name, priceCentavos: item.priceCentavos,
    quantity: Number(data.get('quantity')), specialInstructions: data.get('specialInstructions'),
    modifiers, modifierNames, extras };
  if (editIndex >= 0) cart[editIndex] = line;
  else cart.push(line);
  orderSubmissionKey = uuid();
  updateCart();
  itemDialog.close();
  if (location.hash === '#checkout') renderCheckout();
  notice(editIndex >= 0 ? 'Cart updated.' : 'Added to your cart.');
}

function renderCheckout() {
  const table = dineInTable();
  const fromTableQr = Boolean(table && table.code === scannedTable);
  const needsName = fromTableQr && !orderSetup.fullName;
  const canSubmit = fromTableQr || (orderSetup.fullName && (orderSetup.orderType === 'TAKEOUT' || table));
  app.innerHTML = panel(heading('Your cart') + (!cart.length
    ? '<p class="empty">Your cart is empty.</p><a class="button primary" href="#menu">Browse menu</a>'
    : `<div class="stack">
      ${cart.map((line, index) => `<article class="surface cart-row"><div>
        <strong>${line.quantity} × ${h(line.name)}</strong><p class="muted">${h(line.modifierNames.join(', '))}</p>
        ${line.specialInstructions ? `<p class="muted">${h(line.specialInstructions)}</p>` : ''}
        <div class="row"><button class="small subtle" data-edit="${index}">Edit</button>
          <button class="small subtle" data-remove="${index}">Remove</button></div>
      </div><strong>${money(rowValue(line))}</strong></article>`).join('')}
      <div class="total split"><span>Estimated total</span><strong>${money(cartValue())}</strong></div>
      ${canSubmit ? `<div class="surface split"><span>${orderSetup.fullName ? h(orderSetup.fullName) + ' · ' : ''}${table ? 'Dine in at ' + h(table.code) : 'Pickup'}</span>
        <div class="row"><a href="#order">Edit details</a>${orderSetup.orderType === 'DINE_IN' ? '<a href="#table">Change table</a>' : ''}</div></div>
        <form id="checkout-form" class="stack">
          ${needsName ? '<label>Your name<input name="fullName" autocomplete="name" required maxlength="120"></label>' : ''}
          ${formButton('Place order →')}
        </form>`
        : '<a class="button primary wide" href="#order">Set up your order →</a>'}
      <a class="button subtle wide" href="#menu">Add more items</a>
    </div>`));
}

function renderReserve() {
  app.innerHTML = panel(heading('Reserve a table', 'Each reservation is for 90 minutes. Use Philippine time.') + `
    <form id="reserve-form" class="surface stack">
      <label>Your name<input required name="fullName" autocomplete="name" maxlength="120"></label>
      <label>Mobile number<input required name="phone" type="tel" autocomplete="tel" minlength="7" maxlength="40"></label>
      <label>Date and time (PHT)<input required name="startAt" type="datetime-local"></label>
      <label>Guests<input required name="guestCount" type="number" value="2" min="1" max="30"></label>
      <label><span id="reserve-table-label">Table</span><select aria-labelledby="reserve-table-label" required name="tableId">${tableOptions()}</select></label>
      <label>Notes (optional)<textarea name="notes" maxlength="250" rows="2"></textarea></label>
      ${formButton('Request reservation →')}
    </form>`);
}

function renderTrackHome() {
  app.innerHTML = panel(heading('Track your visit', 'Choose a recent order or reservation on this device, or enter your tracking details.') + `
    <div class="stack">${history.map(entry => `<a class="surface split" href="${h(trackUrl(entry))}">
      <span>${entry.type === 'orders' ? 'Order' : 'Reservation'}</span><strong>${h(entry.code)} →</strong></a>`).join('')}
      <form id="track-form" class="surface stack">
        <label>Reference type<select name="type">${option('orders', 'Order')}${option('reservations', 'Reservation')}</select></label>
        <label>Reference code<input name="code" required maxlength="32" placeholder="ORD-… or RSV-…"></label>
        <label>Tracking key<input name="trackingKey" required minlength="48" maxlength="48" pattern="[a-fA-F0-9]{48}"></label>
        ${formButton('Track')}
      </form>
    </div>`);
}

async function refreshTrack(entry, version) {
  try {
    const data = await api('/' + entry.type + '/' + encodeURIComponent(entry.code), { headers: trackingHeaders(entry) });
    if (routeVersion !== version || entry !== activeTrack) return;
    const signature = JSON.stringify(data);
    if (signature === trackVersion) return;
    const openDetails = new Set([...app.querySelectorAll('details[open]')].map(node => node.dataset.detail));
    trackVersion = signature;
    const isOrder = entry.type === 'orders';
    app.innerHTML = panel(heading(isOrder ? 'Order status' : 'Reservation status') + `
      <div class="stack">
        <section class="surface split"><strong>${h(entry.code)}</strong>${status(data.status)}</section>
        ${isOrder ? orderTrackingContent(data) : `<section class="surface"><p>${h(localDate(data.startAt))} to ${h(localDate(data.endAt))} · ${data.guestCount} guests</p></section>`}
        <details class="surface" data-detail="tracking"><summary>Tracking details</summary><p>Keep this key if you want to track from another device.</p><code>${h(entry.trackingKey)}</code></details>
        <a class="button subtle" href="#track">Track another visit</a>
      </div>`);
    for (const detail of app.querySelectorAll('details')) detail.open = openDetails.has(detail.dataset.detail);
  } catch (error) {
    if (routeVersion === version && !trackVersion) {
      app.innerHTML = panel(heading('Tracking unavailable') + `<p class="empty">${h(error.message)}</p><a href="#track">Try another reference</a>`);
    }
  }
}

function orderTrackingContent(data) {
  const open = !['CANCELLED', 'COMPLETED'].includes(data.status);
  const dineIn = open && data.orderType === 'DINE_IN';
  const requests = data.requests ?? [];
  return `<section class="surface stack"><h2>Order summary</h2>
    ${data.items.map(item => `<div class="split"><span>${item.quantity} × ${h(item.name)}</span><strong>${money(item.lineTotalCentavos)}</strong></div>`).join('')}
    <div class="total split"><span>Total</span><strong>${money(data.bill.totalCentavos)}</strong></div>
  </section>
  <details class="surface" data-detail="invoice"><summary>Invoice &amp; receipts</summary>
    <p>Invoice ${h(data.bill.invoiceNumber)} · Balance ${money(data.bill.balanceCentavos)}</p>
    ${data.bill.receipts.map(row => `<p>${h(row.transactionReference)} · ${title(row.method)} · ${money(row.amountCentavos)} ${row.mode === 'DEMO' ? '· Demo' : ''}</p>`).join('')}
    <p class="muted">For classroom demonstration.</p><button class="subtle small" data-print>Print invoice</button>
  </details>
  ${dineIn ? `<div class="row"><button class="subtle" data-request="ASSISTANCE">Call staff</button><button class="subtle" data-request="BILL">Request bill</button></div>` : ''}
  ${requests.length ? `<section class="surface stack"><h2>Service requests</h2>${requests.map(request =>
    `<div class="split"><span>${request.type === 'BILL' ? 'Bill' : 'Assistance'}</span>${status(request.status)}</div>`).join('')}</section>` : ''}
  ${data.status === 'PENDING' ? '<button class="subtle" data-cancel>Cancel order</button>' : ''}`;
}

async function render() {
  const current = ++routeVersion;
  clearInterval(trackingTimer);
  liveMenu?.close();
  activeTrack = null;
  trackVersion = '';
  const [page, type, code, secret] = location.hash.slice(1).split('/');
  const showHome = !page || page === 'home' || page === 'content';
  home.hidden = !showHome;
  app.hidden = showHome;
  for (const link of document.querySelectorAll('.site-header nav a')) {
    if (link.hash === '#' + page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (showHome) return;
  app.innerHTML = panel('<p class="muted" role="status">Loading…</p>');
  try {
    if (['menu', 'order', 'checkout'].includes(page)) catalog = await api('/menu');
    if (['table', 'checkout', 'reserve'].includes(page) || (scannedTable && ['order', 'menu'].includes(page))) await getTables();
    if (current !== routeVersion) return;
    switch (page) {
      case 'order': renderSetup(); break;
      case 'table': renderTable(); break;
      case 'menu':
        renderMenu();
        liveMenu = subscribeUpdates('menu', () => void refreshMenu(current));
        trackingTimer = setInterval(() => void refreshMenu(current), 15_000);
        break;
      case 'checkout': renderCheckout(); break;
      case 'reserve': renderReserve(); break;
      case 'track':
        if (['orders', 'reservations'].includes(type) && /^[A-Z0-9-]{4,32}$/.test(code ?? '') && /^[a-f0-9]{48}$/.test(secret ?? '')) {
          activeTrack = { type, code, trackingKey: secret };
          const entry = activeTrack;
          void refreshTrack(entry, current);
          trackingTimer = setInterval(() => refreshTrack(entry, current), 3000);
        } else renderTrackHome();
        break;
      default: go('home');
    }
  } catch (error) {
    if (current === routeVersion) app.innerHTML = panel(heading('Unable to load this page') + `<p>${h(error.message)}</p>
      <button class="subtle" data-retry>Try again</button>`);
  }
}

document.addEventListener('input', event => {
  if (event.target.id === 'menu-search') { search = event.target.value; updateMenu(); }
  if (event.target.closest('#reserve-form')) bookingSubmissionKey = uuid();
});

document.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  if (!event.submitter) return;
  void busy(event.submitter, async () => {
    const data = fields(form);
    switch (form.id) {
      case 'setup-form':
        Object.assign(orderSetup, data);
        orderSubmissionKey = uuid();
        go(data.orderType === 'DINE_IN' && !orderSetup.tableId ? 'table' : (cart.length ? 'checkout' : 'menu'));
        break;
      case 'table-form':
        orderSetup.tableId = data.tableId;
        orderSubmissionKey = uuid();
        go(cart.length ? 'checkout' : 'menu');
        break;
      case 'item-form': saveItem(form); break;
      case 'checkout-form': {
        const result = await api('/orders', { method: 'POST', headers: { 'Idempotency-Key': orderSubmissionKey },
          body: { customer: { fullName: data.fullName ?? orderSetup.fullName, phone: orderSetup.phone },
            orderType: orderSetup.orderType,
            tableId: orderSetup.orderType === 'DINE_IN' ? orderSetup.tableId : undefined,
            items: cart.map(({ menuItemId, quantity, modifiers, specialInstructions }) =>
              ({ menuItemId, quantity, modifiers, specialInstructions })) } });
        if (data.fullName) orderSetup.fullName = data.fullName;
        cart = [];
        orderSubmissionKey = uuid();
        updateCart();
        addTracking('orders', result);
        break;
      }
      case 'reserve-form': {
        const result = await api('/reservations', { method: 'POST', headers: { 'Idempotency-Key': bookingSubmissionKey },
          body: { tableId: data.tableId, guestCount: Number(data.guestCount), startAt: data.startAt + ':00+08:00',
            customer: { fullName: data.fullName, phone: data.phone }, notes: data.notes } });
        bookingSubmissionKey = uuid();
        addTracking('reservations', result);
        break;
      }
      case 'track-form':
        go(trackUrl({ ...data, code: data.code.trim().toUpperCase(), trackingKey: data.trackingKey.trim().toLowerCase() }));
        break;
    }
  });
});

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const data = button.dataset;
  if (data.item) openItem(data.item);
  if (data.close !== undefined) itemDialog.close();
  if (data.edit !== undefined) openItem(cart[data.edit].menuItemId, Number(data.edit));
  if (data.remove !== undefined) {
    cart.splice(Number(data.remove), 1);
    orderSubmissionKey = uuid();
    updateCart();
    renderCheckout();
  }
  if (data.category !== undefined) { selectedCategory = data.category; updateMenu(); }
  if (data.menutype !== undefined) { menuType = data.menutype; selectedCategory = ''; updateMenu(); }
  if (data.retry !== undefined) void render();
  if (data.print !== undefined) window.print();
  if (activeTrack && (data.request || data.cancel !== undefined)) {
    const entry = activeTrack;
    const version = routeVersion;
    if (data.cancel !== undefined && !window.confirm('Cancel this pending order?')) return;
    void busy(button, async () => {
      const suffix = data.request ? 'requests' : 'cancel';
      await api('/orders/' + encodeURIComponent(entry.code) + '/' + suffix, {
        method: 'POST', headers: trackingHeaders(entry), body: data.request ? { type: data.request } : {},
      });
      await refreshTrack(entry, version);
      notice(data.request ? 'Request sent.' : 'Order cancelled.');
    });
  }
});

updateCart();
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); void render(); });
void render();
