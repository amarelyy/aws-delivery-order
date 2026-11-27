const fs = require('node:fs');
const http = require('node:http');
const { join } = require('node:path');
const { Pool } = require('pg');

const PORT = 3000;
const MAX_BODY_BYTES = 10 * 1024;
const MAX_TEXT_LENGTH = 200;
const MAX_INT = 2147483647;

// Target status -> the only status it can be reached from
const PREVIOUS_STATUS = { in_progress: 'pending', done: 'in_progress' };

// Only these files are served, so a request path never reaches the file system
const STATIC_FILES = Object.fromEntries(
  [
    ['/', 'index.html', 'text/html'],
    ['/styles.css', 'styles.css', 'text/css'],
    ['/app.js', 'app.js', 'text/javascript'],
  ].map(([url, file, type]) => [
    url,
    { type: `${type}; charset=utf-8`, content: fs.readFileSync(join(__dirname, 'public', file)) },
  ]),
);

const { DATABASE_URL, NOTIFY_URL } = process.env;
if (!DATABASE_URL) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}

const pool = new Pool({ connectionString: DATABASE_URL });
pool.on('error', (err) => console.error('PostgreSQL connection error:', err.message));

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function initDb() {
  return pool.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id               SERIAL PRIMARY KEY,
      customer_name    TEXT NOT NULL,
      pizza_name       TEXT NOT NULL,
      quantity         INTEGER NOT NULL CHECK (quantity > 0),
      delivery_address TEXT NOT NULL,
      status           TEXT NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending', 'in_progress', 'done')),
      created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Request body too large');

  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON');
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
  return body;
}

function requireText(body, field) {
  const value = typeof body[field] === 'string' ? body[field].trim() : '';
  // Control characters are rejected so values are safe to store and log
  if (!value || value.length > MAX_TEXT_LENGTH || /[\x00-\x1f\x7f]/.test(value)) {
    throw new HttpError(400, `${field} is required (text, max ${MAX_TEXT_LENGTH} characters)`);
  }
  return value;
}

function requireQuantity(body) {
  const { quantity } = body;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_INT) {
    throw new HttpError(400, 'quantity must be an integer greater than 0');
  }
  return quantity;
}

async function notify(order, oldStatus) {
  try {
    const response = await fetch(NOTIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderId: order.id,
        customerName: order.customer_name,
        oldStatus,
        newStatus: order.status,
      }),
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  } catch (err) {
    // The status change is already saved, so a failed notification is only a warning
    console.warn(`Warning: notification for order #${order.id} failed: ${err.message}`);
  }
}

async function createOrder(req, res) {
  const body = await readJson(req);
  const values = [
    requireText(body, 'customer_name'),
    requireText(body, 'pizza_name'),
    requireQuantity(body),
    requireText(body, 'delivery_address'),
  ];
  const { rows } = await pool.query(
    `INSERT INTO orders (customer_name, pizza_name, quantity, delivery_address)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    values,
  );
  sendJson(res, 201, rows[0]);
}

async function listOrders(res) {
  const { rows } = await pool.query('SELECT * FROM orders ORDER BY created_at DESC, id DESC');
  sendJson(res, 200, rows);
}

async function updateOrder(req, res, id) {
  const body = await readJson(req);
  const allowed = ['status', 'quantity', 'delivery_address'];
  const fields = Object.keys(body);
  if (fields.length === 0 || !fields.every((field) => allowed.includes(field))) {
    throw new HttpError(400, `Send at least one of: ${allowed.join(', ')} (no other fields)`);
  }

  const status = 'status' in body ? body.status : null;
  if (status !== null || 'status' in body) {
    if (!Object.hasOwn(PREVIOUS_STATUS, status)) {
      throw new HttpError(400, 'status can only move forward: pending -> in_progress -> done');
    }
  }
  const quantity = 'quantity' in body ? requireQuantity(body) : null;
  const address = 'delivery_address' in body ? requireText(body, 'delivery_address') : null;
  const previous = status === null ? null : PREVIOUS_STATUS[status];

  // The status condition is part of the UPDATE, so two requests cannot both apply a transition
  const { rows } = await pool.query(
    `UPDATE orders
     SET status = COALESCE($2, status),
         quantity = COALESCE($3, quantity),
         delivery_address = COALESCE($4, delivery_address)
     WHERE id = $1 AND ($5::text IS NULL OR status = $5)
     RETURNING *`,
    [id, status, quantity, address, previous],
  );

  if (rows.length === 0) {
    const current = await pool.query('SELECT status FROM orders WHERE id = $1', [id]);
    if (current.rows.length === 0) throw new HttpError(404, 'Order not found');
    throw new HttpError(400, `Invalid status transition: ${current.rows[0].status} -> ${status}`);
  }

  if (previous !== null) await notify(rows[0], previous);
  sendJson(res, 200, rows[0]);
}

async function deleteOrder(res, id) {
  const { rowCount } = await pool.query('DELETE FROM orders WHERE id = $1', [id]);
  if (rowCount === 0) throw new HttpError(404, 'Order not found');
  res.writeHead(204);
  res.end();
}

async function handle(req, res) {
  const path = req.url.split('?')[0];

  if (req.method === 'GET' && path === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
  }
  if (path === '/orders') {
    if (req.method === 'POST') return createOrder(req, res);
    if (req.method === 'GET') return listOrders(res);
  }
  const match = path.match(/^\/orders\/(\d+)$/);
  if (match && (req.method === 'PUT' || req.method === 'DELETE')) {
    const id = Number(match[1]);
    if (id > MAX_INT) throw new HttpError(404, 'Order not found');
    return req.method === 'PUT' ? updateOrder(req, res, id) : deleteOrder(res, id);
  }

  if (req.method === 'GET' && Object.hasOwn(STATIC_FILES, path)) {
    const { type, content } = STATIC_FILES[path];
    res.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' });
    return res.end(content);
  }

  throw new HttpError(404, 'Not found');
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    if (err instanceof HttpError) return sendJson(res, err.status, { error: err.message });
    console.error(err);
    if (!res.headersSent) sendJson(res, 500, { error: 'Internal server error' });
  });
});

initDb()
  .then(() => server.listen(PORT, () => console.log(`orders-api listening on ${PORT}`)))
  .catch((err) => {
    console.error('Database setup failed:', err.message);
    process.exit(1); // Compose restarts the container
  });

process.on('SIGTERM', () => process.exit(0));
