import { createServer } from 'node:http';
import { nodeHandler } from './lib/node-handler.js';

const server = createServer(nodeHandler);
server.requestTimeout = 15000;
server.headersTimeout = 10000;
server.listen(Number(process.env.PORT || 3002), '127.0.0.1', () => {
  const address = server.address();
  if (address && typeof address !== 'string') console.log(`GridWatch API: http://127.0.0.1:${address.port}`);
});
