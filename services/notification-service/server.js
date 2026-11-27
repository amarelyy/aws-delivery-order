const http = require('node:http');

const PORT = 3002;

// TODO: POST /notify (log the status change)
// TODO: GET /notifications (last 50, in memory)

http
  .createServer((req, res) => {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  })
  .listen(PORT, () => console.log(`notification-service listening on ${PORT}`));
