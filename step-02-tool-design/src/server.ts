import { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { registerCreateNoteTool } from "./tools/create-note.js";
import { registerDeleteNoteTool } from "./tools/delete-note.js";
import { registerGetNoteTool } from "./tools/get-note.js";
import { registerListNotesTool } from "./tools/list-notes.js";

// Build a fresh McpServer on every request so transports and request context are never shared.
// Cloudflare's `cloudflare:workers` env provides the request-scoped NOTES KV binding safely.
export function createServer(): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-02",
    version: "0.1.0",
  });

  registerListNotesTool(server, env.NOTES);
  registerGetNoteTool(server, env.NOTES);
  registerCreateNoteTool(server, env.NOTES);
  registerDeleteNoteTool(server, env.NOTES);

  return server;
}
