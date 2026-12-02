import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { testServer } from './harness.js';

let server;
let browser;

before(async () => {
  server = await testServer();
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
});
after(async () => { await browser?.close(); await server?.close(); });

test('UI-05 table QR and Maxim delivery work without URL.parse', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
  const deliveryUrl = 'https://taximaxim.com/ph/en/8348-cagayan%2Bde%2Boro/order-a-taxi-online';
  try {
    await page.addInitScript(() => { delete URL.parse; });
    await page.route('**/api/menu', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), deliveryUrl } });
    });
    await page.goto(server.origin + '/?table=T02#menu');
    assert.equal(await page.evaluate(() => typeof URL.parse), 'undefined');
    await page.getByText('Dine in at table T02', { exact: true }).waitFor();
    const delivery = page.getByRole('link', { name: 'Book Maxim delivery', exact: true });
    await delivery.waitFor();
    assert.equal(await delivery.getAttribute('href'), deliveryUrl);
    await page.getByRole('link', { name: 'Cápo Restobar home' }).click();
    await page.getByRole('link', { name: 'Order now' }).click();
    await delivery.waitFor();
    assert.equal(await delivery.getAttribute('href'), deliveryUrl);
    assert.equal(await delivery.getAttribute('target'), '_blank');
  } finally { await page.close(); }
});

test('UI-01 desktop dine-in, cart edit, checkout, staff queue, and live customer update', async () => {
  const customer = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const staff = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  customer.on('pageerror', error => errors.push(error.message));
  staff.on('pageerror', error => errors.push(error.message));
  try {
    await customer.goto(server.origin);
    await customer.getByRole('heading', { name: 'Cápo Restobar', exact: true }).waitFor();
    assert.equal(await customer.getByRole('link', { name: 'Follow on Facebook' }).getAttribute('href'),
      'https://www.facebook.com/profile.php?id=61592608112328');
    assert.equal(await customer.getByRole('link', { name: 'Call 0927 841 2346' }).getAttribute('href'),
      'tel:+639278412346');
    await customer.locator('.visit-mark').evaluate(image => image.decode());
    const landingTitle = await customer.getByRole('heading', { name: 'Cápo Restobar', exact: true }).boundingBox();
    assert.equal(Math.round(landingTitle.x + landingTitle.width / 2), 720);
    await customer.getByRole('link', { name: 'Order now' }).click();
    await customer.getByLabel('Your name').fill('Browser Test Customer');
    await customer.getByRole('button', { name: 'Continue' }).click();
    await customer.getByRole('radio', { name: /T01/ }).check();
    await customer.getByRole('button', { name: 'Continue' }).click();
    await customer.getByRole('searchbox').fill('buffalo');
    assert.equal(await customer.getByRole('heading', { name: 'Pork Tocino' }).count(), 0);
    await customer.getByRole('button', { name: 'Customize Buffalo Wings' }).click();
    await customer.getByLabel(/Extra Dip/).check();
    await customer.getByLabel('Quantity').fill('2');
    await customer.getByRole('button', { name: 'Add to cart' }).click();
    await customer.getByRole('link', { name: /Cart 2/ }).click();
    await customer.getByText('₱320.00', { exact: true }).first().waitFor();
    await customer.getByRole('button', { name: 'Edit', exact: true }).click();
    await customer.getByLabel('Quantity').fill('3');
    await customer.getByRole('button', { name: 'Update cart' }).click();
    await customer.getByText('₱480.00', { exact: true }).first().waitFor();
    await customer.getByRole('button', { name: 'Place order' }).click();
    await customer.getByRole('heading', { name: 'Order status' }).waitFor();
    const reference = await customer.locator('main .surface strong').first().textContent();
    await customer.getByRole('button', { name: 'Call staff' }).click();
    await customer.getByRole('heading', { name: 'Service requests' }).waitFor();
    await staff.goto(server.origin + '/staff.html');
    await staff.getByLabel('Email').fill(server.accounts.ADMIN.email);
    await staff.getByLabel('Password').fill(server.accounts.ADMIN.password);
    await staff.getByRole('button', { name: 'Sign in' }).click();
    const card = staff.locator('article').filter({ hasText: reference });
    const alert = staff.getByRole('region', { name: 'Service requests' }).locator('article').filter({ hasText: reference });
    await alert.getByRole('button', { name: 'Acknowledge' }).click();
    await card.getByRole('button', { name: 'Resolve' }).waitFor();
    await card.getByRole('button', { name: 'Update status' }).click();
    await customer.getByText('Confirmed', { exact: true }).waitFor({ timeout: 9000 });
    await card.getByRole('button', { name: 'Update status' }).click();
    await card.getByText('Preparing', { exact: true }).waitFor();
    await card.getByRole('button', { name: 'Update status' }).click();
    await card.getByText('Ready', { exact: true }).waitFor();
    await card.getByText(/Bill ·/).click();
    await card.getByRole('button', { name: 'Record demo payment' }).click();
    await card.getByText(/₱0.00 due/).waitFor();
    await customer.getByText('Invoice & receipts').click();
    await customer.getByText(/Balance ₱0.00/).waitFor({ timeout: 12000 });
    assert.deepEqual(errors, []);
  } finally { await customer.close(); await staff.close(); }
});

test('UI-02 mobile reservation form, persistent tracking and usable menu layout', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    await page.goto(server.origin);
    await page.getByRole('heading', { name: 'Cápo Restobar', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.getByRole('link', { name: 'Reserve' }).click();
    await page.getByLabel('Your name').fill('Mobile Test Customer');
    await page.getByLabel('Mobile number').fill('09123456789');
    const date = new Date(Date.now() + 8 * 86400000 + 8 * 3600000 + Math.floor(Math.random() * 100000000));
    await page.getByLabel('Date and time (PHT)').fill(date.toISOString().slice(0, 16));
    await page.getByLabel('Table', { exact: true }).selectOption({ label: 'T03 · 6 seats' });
    await page.getByRole('button', { name: 'Request reservation' }).click();
    await page.getByRole('heading', { name: 'Reservation status' }).waitFor();
    const code = await page.locator('main .surface strong').first().textContent();
    assert.match(code, /^RSV-/);
    await page.reload();
    await page.getByText(code, { exact: true }).waitFor();
    await page.getByRole('link', { name: 'Menu', exact: true }).click();
    await page.getByRole('button', { name: 'Drinks', exact: true }).click();
    await page.getByRole('heading', { name: 'Matcha Cloud Shake' }).waitFor();
    const matcha = page.locator('.menu-card').filter({ hasText: 'Matcha Cloud Shake' });
    await matcha.getByText('₱219.00', { exact: true }).waitFor();
    assert.equal(await page.locator('.menu-card img').count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.getByRole('button', { name: 'Customize Matcha Cloud Shake' }).click();
    await page.getByRole('button', { name: 'Add to cart' }).click();
    await page.getByRole('link', { name: /Cart 1/ }).click();
    await page.getByRole('button', { name: 'Remove' }).click();
    await page.getByText('Your cart is empty.').waitFor();
  } finally { await page.close(); }
});

test('UI-03 price, photos, and availability update an open mobile guest menu', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const guest = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
  try {
    await observeUpdates(guest, 'menu');
    await guest.goto(server.origin + '/#menu');
    await guest.waitForFunction(() => window.capoEvents.open);
    await page.goto(server.origin + '/staff.html');
    await page.getByLabel('Email').fill(server.accounts.ADMIN.email);
    await page.getByLabel('Password').fill(server.accounts.ADMIN.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('button', { name: 'Menu items', exact: true }).click();
    const foods = page.getByRole('region', { name: 'Foods', exact: true });
    const barbecue = foods.getByRole('region', { name: 'Barbecue', exact: true });
    const drinks = page.getByRole('region', { name: 'Drinks', exact: true });
    await drinks.getByRole('region', { name: 'Signature Series', exact: true }).getByText('Capo Signature Latte').waitFor();
    const categoryFilter = page.getByLabel('Filter by category');
    const barbecueId = await categoryFilter.selectOption({ label: 'Barbecue' });
    await drinks.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Add menu item' }).click();
    assert.equal(await page.getByLabel('Category', { exact: true }).inputValue(), barbecueId[0]);
    await page.getByLabel('SKU').fill('BROWSER-' + server.suffix.toUpperCase());
    await page.getByLabel('Name', { exact: true }).fill('Browser Test Snack');
    await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Barbecue' });
    await page.getByLabel('Price (PHP)').fill('74.50');
    await page.getByLabel('Description').fill('Text description for the browser test.');
    const upload = async (name, color) => {
      const png = new PNG({ width: 8, height: 8 });
      png.data.fill(Buffer.from(color));
      await page.getByLabel('Photo (optional)').setInputFiles({ name, mimeType: 'image/png', buffer: PNG.sync.write(png) });
    };
    await upload('snack.png', [30, 80, 140, 255]);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const row = barbecue.locator('article').filter({ hasText: 'Browser Test Snack' });
    await row.getByText(/₱74.50/).waitFor();
    const menuCard = guest.locator('.menu-card').filter({ hasText: 'Browser Test Snack' });
    await menuCard.getByText('₱74.50', { exact: true }).waitFor({ timeout: 4000 });
    const guestPhoto = menuCard.getByRole('img');
    await guestPhoto.evaluate(image => image.decode());
    const originalPhoto = await guestPhoto.getAttribute('src');
    assert.equal(await menuCard.getByText('Text description for the browser test.').count(), 0);
    await row.getByRole('button', { name: 'Edit', exact: true }).click();
    const adminPhoto = page.getByRole('img', { name: 'Current menu photo' });
    await adminPhoto.evaluate(image => image.decode());
    assert.equal((await guest.request.get(new URL(await adminPhoto.getAttribute('src'), server.origin).href)).status(), 401);
    await page.getByLabel('Price (PHP)').fill('81.00');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await menuCard.getByText('₱81.00', { exact: true }).waitFor({ timeout: 4000 });
    assert.equal(await guestPhoto.getAttribute('src'), originalPhoto);
    await row.getByRole('button', { name: 'Edit', exact: true }).click();
    await upload('replacement.png', [160, 90, 20, 255]);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await guest.waitForFunction(previous => {
      const photo = [...document.querySelectorAll('.menu-item-photo')].find(image => image.alt === 'Text description for the browser test.');
      return photo?.getAttribute('src') && photo.getAttribute('src') !== previous;
    }, originalPhoto, { timeout: 4000 });
    await guestPhoto.evaluate(image => image.decode());
    assert.equal((await guest.request.get(new URL(originalPhoto, server.origin).href)).status(), 404);
    await row.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByLabel('Remove current photo').check();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await menuCard.getByText('Text description for the browser test.').waitFor({ timeout: 4000 });
    assert.equal(await guestPhoto.count(), 0);
    await row.getByRole('button', { name: 'Disable' }).click();
    await row.getByText(/Inactive/).waitFor();
    await menuCard.waitFor({ state: 'hidden', timeout: 4000 });
    assert.equal(await categoryFilter.inputValue(), barbecueId[0]);
    await categoryFilter.selectOption({ label: 'All categories' });
    await drinks.waitFor();
    assert.ok((await guest.evaluate(() => window.capoEvents.events)).length >= 5);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('heading', { name: 'Staff sign in' }).waitFor();
  } finally { await page.close(); await guest.close(); }
});

async function observeUpdates(page, stream) {
  await page.addInitScript(resource => {
    const EventSource = window.EventSource;
    window.capoEvents = { open: false, events: [] };
    window.EventSource = class extends EventSource {
      constructor(url, options) {
        super(url, options);
        if (url !== '/api/live/' + resource) return;
        window.capoEvents.open = false;
        this.addEventListener('open', () => { window.capoEvents.open = true; });
        this.addEventListener('message', event => { window.capoEvents.events.push(event.data); });
      }
    };
  }, stream);
}

test('UI-04 table QR opens mobile ordering and pushes orders and staff calls to an open queue', async () => {
  const guest = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
  const staff = await browser.newPage();
  try {
    await observeUpdates(staff, 'operations');
    await staff.goto(server.origin + '/staff.html');
    await staff.getByLabel('Email').fill(server.accounts.ADMIN.email);
    await staff.getByLabel('Password').fill(server.accounts.ADMIN.password);
    await staff.getByRole('button', { name: 'Sign in' }).click();
    await staff.getByRole('button', { name: 'Tables', exact: true }).click();
    const table = staff.locator('article').filter({ hasText: 'T02' });
    const qrPath = await table.getByRole('link', { name: 'Table QR' }).getAttribute('href');
    const qr = await staff.request.get(new URL(qrPath, server.origin).href);
    assert.equal(qr.status(), 200);
    const image = PNG.sync.read(await qr.body());
    const decoded = jsQR(new Uint8ClampedArray(image.data), image.width, image.height);
    assert.equal(decoded?.data, 'http://capo.example.test/?table=T02#menu');

    await staff.getByRole('button', { name: 'Live queue' }).click();
    await staff.waitForFunction(() => window.capoEvents.open);
    await staff.getByRole('heading', { name: 'Order queue' }).waitFor();
    const url = new URL(decoded.data);
    await guest.goto(server.origin + url.pathname + url.search + url.hash);
    await guest.getByText('Dine in at table T02', { exact: true }).waitFor();
    await guest.getByRole('button', { name: 'Customize Buffalo Wings' }).click();
    await guest.getByLabel(/Extra Dip/).check();
    await guest.getByRole('button', { name: 'Add to cart' }).click();
    await guest.getByRole('link', { name: /Cart 1/ }).click();
    await guest.getByLabel('Your name').fill('QR Test Guest');
    await guest.getByRole('button', { name: 'Place order' }).click();
    await guest.getByRole('heading', { name: 'Order status' }).waitFor();
    const reference = await guest.locator('main .surface strong').first().textContent();
    const order = staff.locator('article').filter({ hasText: reference });
    await staff.waitForFunction(() => window.capoEvents.events.length >= 1, undefined, { timeout: 4000 });
    await order.waitFor({ timeout: 4000 });
    assert.match(await order.textContent(), /QR Test Guest[\s\S]*T02/);

    await guest.getByRole('button', { name: 'Call staff' }).click();
    const requests = staff.getByRole('region', { name: 'Service requests' });
    const alert = requests.locator('article').filter({ hasText: reference });
    await alert.getByText('Service call', { exact: true }).waitFor({ timeout: 4000 });
    await staff.waitForFunction(() => window.capoEvents.events.length >= 2, undefined, { timeout: 4000 });
    assert.ok((await staff.evaluate(() => window.capoEvents.events)).every(event => event === '{}'));
    await alert.getByRole('button', { name: 'Acknowledge' }).click();
    await alert.getByRole('button', { name: 'Resolve' }).click();
    await alert.waitFor({ state: 'hidden' });
    for (const next of ['Confirmed', 'Preparing', 'Ready', 'Served', 'Completed']) {
      const card = staff.locator('article').filter({ hasText: reference });
      await card.getByRole('combobox', { name: 'Next status' }).selectOption({ label: next });
      await card.getByRole('button', { name: 'Update status' }).click();
      await card.getByText(next, { exact: true }).waitFor();
    }
  } finally { await guest.close(); await staff.close(); }
});
