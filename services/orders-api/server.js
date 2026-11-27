const http = require('node:http');

const PORT = 3000;

// TODO: POST /orders, GET /orders, PUT /orders/{id}, DELETE /orders/{id}
// TODO: PostgreSQL connection, status flow pending -> in_progress -> done
// TODO: call notification-service after a status change
// TODO: serve public/index.html at GET /

http
  .createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('ok');
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  })
  .listen(PORT, () => console.log(`orders-api listening on ${PORT}`));
