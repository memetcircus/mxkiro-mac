/**
 * MCP Server entry point — runs as a standalone stdio MCP server.
 * Kiro connects to this via mcp.json configuration.
 * 
 * This server forwards tool calls to the Bridge Service via HTTP.
 * 
 * Usage in .kiro/settings/mcp.json:
 * {
 *   "mcpServers": {
 *     "mx-console": {
 *       "command": "node",
 *       "args": ["./node_modules/@mxkiro/bridge/dist/mcp-entry.js"]
 *     }
 *   }
 * }
 */

import { readFileSync } from 'node:fs';
import { McpServer } from './mcp-server.js';
import { BRIDGE_HTTP_PORT } from '@mxkiro/shared';
import { TOKEN_FILE_PATH } from './auth.js';

const BRIDGE_HTTP_URL = `http://127.0.0.1:${BRIDGE_HTTP_PORT}`;

// Bridge notifier — sends commands to Bridge via the token-guarded control
// port. The token rotates per Bridge launch, so it is read on every call.
async function notifyBridge(msg: any): Promise<void> {
  try {
    const state = msg.state || msg.animation || 'notification';
    const token = readFileSync(TOKEN_FILE_PATH, 'utf8').trim();
    await fetch(`${BRIDGE_HTTP_URL}/state/${state}`, {
      method: 'POST',
      headers: { 'X-Kirocan-Token': token },
    });
  } catch {
    // Bridge might not be running — that's ok for MCP startup
  }
}

const server = new McpServer(notifyBridge);
server.startStdio();

// Keep process alive
process.stdin.resume();
