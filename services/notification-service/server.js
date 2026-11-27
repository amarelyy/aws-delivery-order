const http = require('node:http');

const PORT = 3002;
const MAX_NOTIFICATIONS = 50;
const MAX_BODY_BYTES = 10 * 1024;

// Kept in memory only: lost when the container restarts.
const notifications = [];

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
  if (size > MAX_BODY_BYTES) return null;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}

function isValid(body) {
  return (
    Number.isInteger(body?.orderId) &&
    ['customerName', 'oldStatus', 'newStatus'].every((key) => typeof body[key] === 'string' && body[key] !== '')
  );
}

async function handle(req, res) {
  const path = req.url.split('?')[0];

  if (req.method === 'POST' && path === '/notify') {
    const body = await readJson(req);
    if (!isValid(body)) {
      return sendJson(res, 400, { error: 'Expected {orderId, customerName, oldStatus, newStatus}' });
    }
    const { orderId, customerName, oldStatus, newStatus } = body;
    const message = `Order #${orderId} (${customerName}): ${oldStatus} -> ${newStatus}`.replace(/[\r\n]+/g, ' ');
    console.log(message);

    const notification = { orderId, customerName, oldStatus, newStatus, message, receivedAt: new Date().toISOString() };
    notifications.push(notification);
    if (notifications.length > MAX_NOTIFICATIONS) notifications.shift();
    return sendJson(res, 201, notification);
  }

  // Oldest first, newest last
  if (req.method === 'GET' && path === '/notifications') {
    return sendJson(res, 200, notifications);
  }

  sendJson(res, 404, { error: 'Not found' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(err);
    if (!res.headersSent) sendJson(res, 500, { error: 'Internal server error' });
  });
});

server.listen(PORT, () => console.log(`notification-service listening on ${PORT}`));

process.on('SIGTERM', () => process.exit(0));
