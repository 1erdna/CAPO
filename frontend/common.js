export const money = value => new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(value / 100);
export const localDate = value => new Intl.DateTimeFormat('en-PH', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila',
}).format(new Date(value));
export const title = value => value.toLowerCase().split('_').map(word => word[0].toUpperCase() + word.slice(1)).join(' ');
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const h = value => String(value ?? '').replace(/[&<>"']/g, char => entities[char]);
export const fields = form => Object.fromEntries(new FormData(form));
export const uuid = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
};

export async function api(path, { method = 'GET', body, headers = {} } = {}) {
  if (body !== undefined) headers = { ...headers, 'Content-Type': 'application/json' };
  const response = await fetch('/api' + path, { method, headers, body: JSON.stringify(body) });
  if (response.status === 204) return;
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || 'Request failed.');
    error.status = response.status;
    throw error;
  }
  return data;
}

export function readSaved(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
export function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage may be disabled. */ }
}

let noticeTimer;
export function notice(message, isError = false) {
  const element = document.querySelector('#notice');
  element.textContent = message;
  element.dataset.error = String(isError);
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { element.textContent = ''; }, 5000);
}

export async function busy(element, operation) {
  if (element.disabled) return;
  element.disabled = true;
  try { await operation(); } catch (error) { notice(error.message, true); }
  finally { element.disabled = false; }
}

export const status = value => `<span class="status" data-status="${h(value)}">${h(title(value))}</span>`;

export function subscribeUpdates(resource, refresh) {
  const stream = new EventSource('/api/live/' + resource);
  stream.addEventListener('open', refresh);
  stream.addEventListener('message', refresh);
  return stream;
}
