const REFRESH_MS = 5000;
const LATE_AFTER_MIN = 10;
const OVERDUE_AFTER_MIN = 20;
const STATUSES = ['pending', 'in_progress', 'done'];
const MAIN_ACTION = {
  pending: { label: 'Start cooking', next: 'in_progress' },
  in_progress: { label: 'Mark done', next: 'done' },
  done: { label: 'Clear' },
};

const $ = (selector) => document.querySelector(selector);
const template = $('#ticket-template');
const cards = new Map(); // order id -> { element, order, signature }

let clockOffset = 0; // server time minus browser time, so timers do not depend on the local clock
let latestRequest = 0;
let editingId = null;

async function api(method, path, body) {
  const response = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  const serverDate = Date.parse(response.headers.get('Date'));
  if (serverDate) clockOffset = serverDate - Date.now();

  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || `Request failed (HTTP ${response.status})`);
  return data;
}

function showAlert(message) {
  const alert = $('#alert');
  alert.textContent = message || '';
  alert.hidden = !message;
}

let loadFailed = false;

async function loadOrders() {
  const request = ++latestRequest;
  try {
    const orders = await api('GET', '/orders');
    if (request !== latestRequest) return; // a newer request has replaced this one
    render(orders);
    if (loadFailed) showAlert('');
    loadFailed = false;
  } catch (err) {
    if (request !== latestRequest) return;
    loadFailed = true;
    showAlert(`Cannot load orders: ${err.message}`);
  }
}

function createCard(order) {
  const element = template.content.firstElementChild.cloneNode(true);
  const action = MAIN_ACTION[order.status];
  const set = (selector, text) => { element.querySelector(selector).textContent = text; };

  element.dataset.id = order.id;
  element.dataset.status = order.status;
  set('.ticket-id', order.id);
  set('.ticket-customer', order.customer_name);
  set('.ticket-address', order.delivery_address);
  set('.qty', order.quantity);
  set('.pizza', order.pizza_name);
  set('.btn-main', action.label);
  element.querySelector('.btn-main').dataset.action = action.next ? 'advance' : 'delete';
  return element;
}

function render(orders) {
  const ids = new Set(orders.map((order) => order.id));
  for (const [id, card] of cards) {
    if (!ids.has(id)) {
      card.element.remove();
      cards.delete(id);
    }
  }

  // Only rebuild cards whose data changed, so refreshing does not steal focus
  for (const order of orders) {
    const signature = JSON.stringify(order);
    const existing = cards.get(order.id);
    if (existing?.signature === signature) continue;
    existing?.element.remove();
    cards.set(order.id, { element: createCard(order), order, signature });
  }

  // The API returns newest first. The kitchen works oldest first; done orders stay newest first.
  for (const status of STATUSES) {
    const list = orders.filter((order) => order.status === status);
    if (status !== 'done') list.reverse();
    const rail = $(`#rail-${status}`);
    list.forEach((order, index) => {
      const { element } = cards.get(order.id);
      if (rail.children[index] !== element) rail.insertBefore(element, rail.children[index] || null);
    });
    $(`#empty-${status}`).hidden = list.length > 0;
    const count = $(`#count-${status}`);
    if (count) count.textContent = list.length;
  }
  $('#count-active').textContent = orders.filter((order) => order.status !== 'done').length;
  tick();
}

function formatAge(totalSeconds) {
  const pad = (n) => String(n).padStart(2, '0');
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return hours ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

function formatTime(date) {
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

// Updates the clock, timers, progress bars and badges once per second
function tick() {
  const now = Date.now() + clockOffset;
  $('#clock').textContent = formatTime(new Date(now));

  for (const { element, order } of cards.values()) {
    const created = new Date(order.created_at);
    const age = Math.max(0, Math.floor((now - created) / 1000));
    let tone = 'done';
    let label = 'Done';
    if (order.status !== 'done') {
      if (age >= OVERDUE_AFTER_MIN * 60) [tone, label] = ['overdue', 'Overdue'];
      else if (age >= LATE_AFTER_MIN * 60) [tone, label] = ['late', 'Late'];
      else [tone, label] = ['ontime', 'On time'];
    }
    // There is no completion time in the data, so done orders show when they were placed
    const done = order.status === 'done';
    element.dataset.tone = tone;
    element.querySelector('.badge').textContent = label;
    element.querySelector('.ticket-timer').textContent = done ? formatTime(created) : formatAge(age);
    element.querySelector('.ticket-timer').title = done ? 'Ordered at' : 'Time since ordered';
    const percent = done ? 100 : Math.min(100, (age / (OVERDUE_AFTER_MIN * 60)) * 100);
    element.querySelector('.progress i').style.width = `${percent}%`;
  }
}

function showView() {
  const view = location.hash === '#done' ? 'done' : 'active';
  $('#view-active').hidden = view !== 'active';
  $('#view-done').hidden = view !== 'done';
  for (const link of document.querySelectorAll('.pill')) {
    if (link.dataset.view === view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

function openDialog(dialog) {
  dialog.querySelector('.form-error').hidden = true;
  dialog.showModal();
}

// Card buttons: move to the next status, edit, delete
$('main').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const id = Number(button.closest('.ticket').dataset.id);
  const { order } = cards.get(id);
  const { action } = button.dataset;

  if (action === 'edit') {
    editingId = id;
    const form = $('#edit-form');
    form.elements.quantity.value = order.quantity;
    form.elements.delivery_address.value = order.delivery_address;
    $('#edit-title').textContent = `Edit order #${id}`;
    openDialog($('#edit-dialog'));
    return;
  }
  if (action === 'delete' && !confirm(`Delete order #${id} (${order.customer_name})? This cannot be undone.`)) return;

  button.disabled = true;
  try {
    if (action === 'advance') await api('PUT', `/orders/${id}`, { status: MAIN_ACTION[order.status].next });
    else await api('DELETE', `/orders/${id}`);
    showAlert('');
  } catch (err) {
    showAlert(`Order #${id}: ${err.message}`);
  }
  await loadOrders();
  button.disabled = false;
});

function handleForm(form, send) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = form.querySelector('[type="submit"]');
    const error = form.querySelector('.form-error');
    submit.disabled = true;
    error.hidden = true;
    try {
      const data = Object.fromEntries(new FormData(form));
      data.quantity = Number(data.quantity);
      await send(data);
      form.closest('dialog').close();
      form.reset();
      await loadOrders();
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    }
    submit.disabled = false;
  });
}

handleForm($('#create-form'), async (data) => {
  await api('POST', '/orders', data);
  location.hash = '#active';
});
handleForm($('#edit-form'), (data) => api('PUT', `/orders/${editingId}`, data));

$('#new-order').addEventListener('click', () => openDialog($('#create-dialog')));
for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}
window.addEventListener('hashchange', showView);

async function refreshLoop() {
  await loadOrders();
  setTimeout(refreshLoop, REFRESH_MS);
}

showView();
tick();
setInterval(tick, 1000);
refreshLoop();
