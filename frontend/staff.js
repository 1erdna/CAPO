import { api, busy, fields, h, localDate, money, notice, status, subscribeUpdates, title } from './common.js';

const app = document.querySelector('#staff-app');
const editor = document.querySelector('#editor');
const logout = document.querySelector('#logout');
const sections = { items: 'Menu items', categories: 'Categories', tables: 'Tables', users: 'Staff accounts', settings: 'Delivery link' };
const labels = { items: 'menu item', categories: 'category', tables: 'table', users: 'staff account' };
const menuKinds = ['Foods', 'Drinks', 'Add-ons'];
const uncategorized = 'uncategorized';
let user;
let tab = 'operations';
let catalog;
let orderFilter = 'OPEN';
let menuCategoryFilter = '';
let snapshot = '';
let generation = 0;
let liveOperations;

const selected = (a, b) => a === b ? 'selected' : '';
const check = value => value ? 'checked' : '';
const option = (value, label, current) => `<option value="${h(value)}" ${selected(value, current)}>${h(label)}</option>`;
const statusOptions = values => values.map(value => option(value, title(value))).join('');
const canProcess = () => ['ADMIN', 'STAFF'].includes(user.role);
const canRecordPayment = () => ['ADMIN', 'CASHIER'].includes(user.role);
const shell = content => `<section class="shell">${content}</section>`;
const activeOrder = row => !['CANCELLED', 'COMPLETED'].includes(row.status) ||
  (row.status === 'COMPLETED' && row.bill.balanceCentavos > 0);
const photoTypes = ['image/jpeg', 'image/png', 'image/webp'];

async function prepareMenuPhoto(file) {
  if (!photoTypes.includes(file.type) || file.size > 12 * 1024 * 1024) {
    throw new Error('Choose a JPEG, PNG, or WebP photo up to 12 MB.');
  }
  const image = await createImageBitmap(file).catch(() => {
    throw new Error('This photo could not be opened. Choose another image.');
  });
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 960 / Math.max(image.width, image.height));
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext('2d', { alpha: false });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  for (const quality of [0.82, 0.65, 0.48]) {
    const encoded = canvas.toDataURL('image/jpeg', quality).split(',')[1];
    if (encoded && encoded.length <= 4 * Math.floor(256 * 1024 / 3)) return encoded;
  }
  throw new Error('This photo is too large after resizing. Choose a smaller image.');
}

function renderLogin() {
  liveOperations?.close();
  logout.hidden = true;
  app.innerHTML = `<section class="shell narrow"><div class="section-heading"><h1>Staff sign in</h1></div>
    <form id="login-form" class="surface stack">
      <label>Email<input name="email" required type="email" autocomplete="username"></label>
      <label>Password<input name="password" required type="password" autocomplete="current-password" maxlength="200"></label>
      <button type="submit" class="primary wide">Sign in</button>
    </form></section>`;
}

function renderShell() {
  liveOperations?.close();
  snapshot = '';
  logout.hidden = false;
  app.innerHTML = shell(`<div class="dashboard-heading"><h1>Kitchen &amp; Bar Display</h1>
    <p class="staff-profile">${h(user.fullName)} · ${title(user.role)}</p></div>
    <div class="row tab-row" aria-label="Operations sections">
      <button class="pill" data-tab="operations" aria-pressed="${tab === 'operations'}">Live queue</button>
      ${user.role === 'ADMIN' ? Object.entries(sections).map(([key, label]) =>
        `<button class="pill" data-tab="${key}" aria-pressed="${tab === key}">${label}</button>`).join('') : ''}
    </div>
    <p id="queue-status" class="sr-only" role="status"></p>
    <div id="staff-panel"><p role="status">Loading…</p></div>`);
  if (tab === 'operations') liveOperations = subscribeUpdates('operations', () => void refresh());
}

function transitionForm(kind, row) {
  if (!canProcess() || !row.next.length) return '';
  return `<form class="row" data-resource="${kind}" data-id="${h(row._id)}">
    <label>Next status<select name="status">${statusOptions(row.next)}</select></label>
    <button class="small subtle" type="submit">Update status</button></form>`;
}

function orderCard(row) {
  return `<article class="surface compact">
    <div class="split"><strong>${h(row.orderNumber)}</strong>${status(row.status)}</div>
    <p class="muted">${h(row.customer?.fullName ?? 'Guest')} · ${title(row.orderType)}
      ${row.table ? ' · ' + h(row.table.code) : ''} · ${h(localDate(row.createdAt))}</p>
    ${row.items.map(item => `<p>${item.quantity} × ${h(item.name)}
      ${item.selectedModifiers.length ? ' · ' + h(item.selectedModifiers.map(option => option.name).join(', ')) : ''}
      ${item.specialInstructions ? ' · ' + h(item.specialInstructions) : ''}</p>`).join('')}
    ${transitionForm('orders', row)}
    <details><summary>Bill · ${money(row.bill.totalCentavos)} · ${money(row.bill.balanceCentavos)} due</summary>
      <p>Invoice ${h(row.bill.invoiceNumber)}</p>
      ${row.bill.receipts.map(receipt => `<p>${h(receipt.transactionReference)} · ${money(receipt.amountCentavos)} · ${title(receipt.method)} ${receipt.mode === 'DEMO' ? '· Demo' : ''}</p>`).join('')}
      ${canRecordPayment() && ['READY', 'SERVED', 'COMPLETED'].includes(row.status) && row.bill.balanceCentavos > 0
        ? `<form class="row" data-resource="payments" data-id="${h(row._id)}">
          <label>Demo payment method<select name="method">${statusOptions(['CASH', 'CARD', 'E_WALLET'])}</select></label>
          <button type="submit" class="small subtle">Record demo payment</button></form>` : ''}
    </details>
  </article>`;
}

function serviceAlerts(orders) {
  return orders.flatMap(order => (order.requests ?? [])
    .filter(request => request.status !== 'RESOLVED')
    .map(request => ({ order, request })))
    .sort((a, b) => new Date(a.request.createdAt) - new Date(b.request.createdAt));
}

function serviceCard({ order, request }) {
  const action = request.status === 'PENDING' ? 'Acknowledge' : 'Resolve';
  const next = request.status === 'PENDING' ? 'ACKNOWLEDGED' : 'RESOLVED';
  return `<article class="surface compact">
    <div class="split"><strong>${request.type === 'BILL' ? 'Bill request' : 'Service call'}</strong>${status(request.status)}</div>
    <p>${order.table ? 'Table ' + h(order.table.code) + ' · ' : ''}${h(order.orderNumber)}</p>
    ${canProcess() ? `<div class="row"><button class="small subtle" data-resolve="${h(request.id)}"
      data-order="${h(order._id)}" data-next="${next}">${action}</button></div>` : ''}
  </article>`;
}

function renderOperations(data) {
  const orders = orderFilter === 'OPEN' ? data.orders.filter(activeOrder) : data.orders;
  const alerts = serviceAlerts(data.orders);
  document.querySelector('#queue-status').textContent = alerts.length + ' open service requests.';
  const before = document.querySelector('#staff-panel');
  const openBills = new Set([...before.querySelectorAll('details[open]')].map(detail => detail.closest('article')?.querySelector('strong')?.textContent));
  before.innerHTML = `<div class="operations-grid">
    <section class="stack"><div class="split"><h2>Order queue</h2><select aria-label="Orders to show" id="order-filter">
      ${option('OPEN', 'Open orders', orderFilter)}${option('ALL', 'Recent orders', orderFilter)}</select></div>
      ${orders.map(orderCard).join('') || '<p class="empty">No orders in this view.</p>'}</section>
    <div class="stack">
      <section class="stack" aria-label="Service requests"><h2>Service requests</h2>
        ${alerts.map(serviceCard).join('') || '<p class="empty">No open requests.</p>'}</section>
      <section class="stack"><h2>Reservations</h2>
      ${data.reservations.map(row => `<article class="surface compact"><div class="split"><strong>${h(row.reservationCode)}</strong>${status(row.status)}</div>
        <p>${h(row.customer?.fullName ?? 'Guest')} · ${h(row.table?.code ?? 'Table')} · ${row.guestCount} guests</p>
        <p class="muted">${h(localDate(row.startAt))} · ${h(row.customer?.phone ?? '')}</p>
        ${row.notes ? `<p class="muted">${h(row.notes)}</p>` : ''}${transitionForm('reservations', row)}</article>`).join('') ||
        '<p class="empty">No reservations recorded.</p>'}</section></div></div>`;
  for (const card of before.querySelectorAll('article')) {
    const bill = card.querySelector('details');
    if (bill && openBills.has(card.querySelector('strong')?.textContent)) bill.open = true;
  }
}

function catalogRow(row) {
  const available = row.isAvailable ?? row.isActive;
  return `<article class="surface split"><div><strong>${h(row.name ?? row.fullName ?? row.code)}</strong>
    <p class="muted">${tab === 'items' ? h(row.sku) + ' · ' + money(row.priceCentavos) :
      tab === 'tables' ? row.capacity + ' seats' : tab === 'users' ? h(row.email) + ' · ' + title(row.role) : h(row.code)}
      · ${available ? 'Active' : 'Inactive'}</p></div>
    <div class="row">${tab === 'users'
      ? (row.email !== user.email ? `<button class="small subtle" data-user="${h(row._id)}" data-active="${!available}">${available ? 'Deactivate' : 'Activate'}</button>` : '')
      : `<button class="small subtle" data-edit="${h(row._id)}">Edit</button>
        ${available ? `<button class="small subtle" data-disable="${h(row._id)}">Disable</button>` : ''}
        ${tab === 'tables' && available ? `<a class="button small subtle" target="_blank" rel="noopener noreferrer"
          href="/api/admin/tables/${h(row._id)}/qr">Table QR</a>` : ''}`}</div></article>`;
}

function menuItemGroups() {
  const categories = [...catalog.categories].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const groups = new Map(categories.map(category => [category._id, { ...category, items: [] }]));
  const other = { _id: uncategorized, name: 'Uncategorized', items: [] };
  for (const item of catalog.items) (groups.get(item.categoryId) ?? other).items.push(item);
  if (other.items.length) groups.set(uncategorized, other);
  return [...groups.values()];
}

function renderMenuGroups(groups) {
  const categoryMarkup = group => `<section class="stack staff-menu-group" aria-label="${h(group.name)}">
    <h4>${h(group.name)}</h4>${group.items.map(catalogRow).join('')}</section>`;
  const visible = groups.filter(group => group.items.length && (!menuCategoryFilter || group._id === menuCategoryFilter));
  if (!visible.length) return `<p class="empty">${menuCategoryFilter ? 'No menu items in this category.' : 'No menu items yet.'}</p>`;
  return menuKinds.map(kind => {
    const categories = visible.filter(group => group._id !== uncategorized && (group.kind ?? 'Foods') === kind);
    return categories.length ? `<section class="stack staff-menu-section" aria-label="${kind}">
      <h3>${kind}</h3>${categories.map(categoryMarkup).join('')}</section>` : '';
  }).join('') + visible.filter(group => group._id === uncategorized).map(categoryMarkup).join('');
}

function renderCatalog() {
  const panel = document.querySelector('#staff-panel');
  if (tab === 'settings') {
    panel.innerHTML = `<form id="delivery-form" class="surface stack narrow">
      <h2>Delivery partner</h2><label>Booking URL (HTTPS)<input type="url" name="deliveryUrl" maxlength="500"
        placeholder="https://…" value="${h(catalog.deliveryUrl)}"></label>
      <p class="muted">Leave blank to hide delivery from the customer menu and order setup.</p>
      <button class="primary" type="submit">Save delivery link</button></form>`;
    return;
  }
  const heading = `<div class="split"><h2>${sections[tab]}</h2>
    <button class="primary" data-create>Add ${labels[tab]}</button></div>`;
  if (tab === 'items') {
    const groups = menuItemGroups();
    if (!groups.some(group => group._id === menuCategoryFilter)) menuCategoryFilter = '';
    panel.innerHTML = `<div class="stack">${heading}
      <label class="staff-menu-filter">Filter by category<select id="menu-category-filter">
        ${option('', 'All categories', menuCategoryFilter)}
        ${groups.map(group => option(group._id, group.name, menuCategoryFilter)).join('')}
      </select></label>
      <div class="stack" id="staff-menu-results">${renderMenuGroups(groups)}</div></div>`;
    return;
  }
  panel.innerHTML = `<div class="stack">${heading}
    ${catalog[tab].map(catalogRow).join('') || '<p class="empty">No records yet.</p>'}</div>`;
}

async function refresh(force = false) {
  if (!user) return;
  const turn = ++generation;
  const current = tab;
  try {
    if (current === 'operations') {
      const data = await api('/operations');
      if (turn !== generation) return;
      const signature = JSON.stringify(data);
      // Keep form controls in place when a background refresh would interrupt a selection.
      if (!force && (snapshot === signature || document.activeElement?.matches('#staff-panel select'))) return;
      snapshot = signature;
      renderOperations(data);
    } else if (force) {
      const data = await api('/admin/catalog');
      if (turn !== generation) return;
      catalog = data;
      renderCatalog();
    }
  } catch (error) {
    if (turn !== generation) return;
    if (error.status === 401) { user = null; renderLogin(); }
    else notice(error.message, true);
  }
}

function editRecord(row = {}) {
  const input = (label, name, type = 'text', extra = '') => `<label>${label}<input name="${name}" type="${type}"
    value="${h(row[name])}" ${extra}></label>`;
  const enabled = (label, name) => `<label class="choice span"><input type="checkbox" name="${name}"
    ${check(row[name] ?? true)}> ${label}</label>`;
  const active = enabled('Active', 'isActive');
  const common = input('Code', 'code', 'text', 'required maxlength="40"');
  const example = [{ code: 'SAUCE', name: 'Extra sauce', minSelect: 0, maxSelect: 1,
    options: [{ code: 'DIP', name: 'Extra dip', priceDeltaCentavos: 2000, isAvailable: true }] }];
  const controls = {
    categories: common + input('Name', 'name', 'text', 'required maxlength="120"') +
      input('Sort order', 'sortOrder', 'number', 'min="0" max="1000" placeholder="0"') +
      `<label>Section<select name="kind">${menuKinds.map(kind => option(kind, kind, row.kind)).join('')}</select></label>` + active,
    tables: common + input('Capacity', 'capacity', 'number', 'required min="1" max="30"') + active,
    items: input('SKU', 'sku', 'text', 'required maxlength="40"') + input('Name', 'name', 'text', 'required maxlength="120"') +
      `<label><span id="item-category-label">Category</span><select aria-labelledby="item-category-label" name="categoryId" required><option value="">Choose a category</option>${catalog.categories.map(cat =>
        option(cat._id, cat.name, row.categoryId)).join('')}</select></label>` +
      `<label>Price (PHP)<input required name="price" type="number" min="0.01" max="10000" step="0.01"
        value="${row.priceCentavos ? row.priceCentavos / 100 : ''}"></label>
        <label class="span">Description<textarea name="description" maxlength="350">${h(row.description)}</textarea></label>
        <div class="span stack">
          ${row.photoUrl ? `<img class="editor-photo" src="${h(row.photoUrl)}" alt="Current menu photo">
            <label class="choice"><input type="checkbox" name="removePhoto"> Remove current photo</label>` : ''}
          <label>Photo (optional)<input type="file" name="photoFile" accept="${photoTypes.join(',')}"
            aria-describedby="menu-photo-help"></label>
          <small id="menu-photo-help">JPEG, PNG, or WebP up to 12 MB. A photo takes the place of the description on the guest menu.</small>
        </div>
        <details class="span"><summary>Modifier groups</summary><label>Modifier groups (JSON)
          <textarea name="modifierGroups" rows="7" spellcheck="false" placeholder="${h(JSON.stringify(example, null, 2))}">${h(JSON.stringify(row.modifierGroups ?? [], null, 2))}</textarea></label>
          <p class="muted">Use integer centavos for option prices. The existing wings item provides an example.</p></details>` +
      enabled('Available on the menu', 'isAvailable'),
    users: input('Full name', 'fullName', 'text', 'required maxlength="120"') +
      input('Email', 'email', 'email', 'required autocomplete="off"') +
      input('Password', 'password', 'password', 'required minlength="12" maxlength="200" autocomplete="new-password"') +
      `<label>Role<select name="role">${statusOptions(['STAFF', 'CASHIER', 'ADMIN'])}</select></label>`,
  };
  editor.innerHTML = `<form id="editor-form" class="stack" data-id="${h(row._id)}" data-resource="${tab}">
    <div class="split"><h2>${row._id ? 'Edit' : 'Add'} ${labels[tab]}</h2>
      <button type="button" class="small subtle" data-close aria-label="Close editor">×</button></div>
    <div class="editor-grid">${controls[tab]}</div><button class="primary wide" type="submit">Save</button></form>`;
  editor.showModal();
}

document.addEventListener('submit', event => {
  event.preventDefault();
  if (!event.submitter) return;
  const form = event.target;
  void busy(event.submitter, async () => {
    const data = fields(form);
    const { resource, id } = form.dataset;
    if (form.id === 'login-form') {
      user = await api('/auth/login', { method: 'POST', body: data });
      tab = 'operations';
      renderShell();
    } else if (form.id === 'delivery-form') {
      await api('/admin/delivery', { method: 'PUT', body: data });
      notice('Delivery link saved.');
    } else if (form.id === 'editor-form') {
      if ('price' in data) {
        data.priceCentavos = Math.round(Number(data.price) * 100);
        try { data.modifierGroups = JSON.parse(data.modifierGroups); }
        catch { throw new Error('Modifier groups need valid JSON.'); }
        data.isAvailable = data.isAvailable === 'on';
        const { photoFile, removePhoto } = data;
        delete data.photoFile;
        delete data.removePhoto;
        if (photoFile?.name) data.photo = await prepareMenuPhoto(photoFile);
        else if (removePhoto === 'on') data.photo = null;
      }
      if (resource === 'categories') data.sortOrder = Number(data.sortOrder);
      if (resource === 'tables') data.capacity = Number(data.capacity);
      if (['categories', 'tables'].includes(resource)) data.isActive = data.isActive === 'on';
      await api('/admin/' + resource + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: data });
      editor.close();
      notice('Changes saved.');
    } else if (resource === 'payments') {
      await api('/operations/orders/' + id + '/payments', { method: 'POST', body: data });
      notice('Demo payment recorded.');
    } else {
      await api('/operations/' + resource + '/' + id + '/status', { method: 'PATCH', body: data });
      notice('Status updated.');
    }
    await refresh(true);
  });
});

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const data = button.dataset;
  if (button === logout) void busy(button, async () => {
    await api('/auth/logout', { method: 'POST' });
    user = null;
    generation++;
    renderLogin();
  });
  if (data.tab) { tab = data.tab; renderShell(); void refresh(true); }
  if (data.close !== undefined) editor.close();
  if (data.create !== undefined) {
    const categoryId = menuCategoryFilter !== uncategorized ? menuCategoryFilter : '';
    editRecord(tab === 'items' ? { categoryId } : undefined);
  }
  if (data.edit) editRecord(catalog[tab].find(row => row._id === data.edit));
  if (data.resolve) void busy(button, async () => {
    await api('/operations/orders/' + data.order + '/requests/' + data.resolve, { method: 'PATCH', body: { status: data.next } });
    await refresh(true);
  });
  if (data.disable) void busy(button, async () => {
    await api('/admin/' + tab + '/' + data.disable, { method: 'DELETE' });
    await refresh(true);
    notice('Record disabled.');
  });
  if (data.user) void busy(button, async () => {
    await api('/admin/users/' + data.user, { method: 'PATCH', body: { isActive: data.active === 'true' } });
    await refresh(true);
    notice('Account updated.');
  });
});

document.addEventListener('change', event => {
  if (event.target.id === 'menu-category-filter') {
    menuCategoryFilter = event.target.value;
    document.querySelector('#staff-menu-results').innerHTML = renderMenuGroups(menuItemGroups());
    return;
  }
  if (event.target.id !== 'order-filter') return;
  orderFilter = event.target.value;
  void refresh(true);
});

try {
  user = await api('/auth/me');
  renderShell();
  await refresh(true);
} catch { renderLogin(); }
setInterval(() => { if (tab === 'operations') void refresh(); }, 5000);
