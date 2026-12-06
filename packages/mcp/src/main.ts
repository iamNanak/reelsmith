import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createContainer } from './container.js';
import { createServer } from './server.js';

const server = createServer(createContainer());
await server.connect(new StdioServerTransport());
