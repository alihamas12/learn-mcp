import { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { registerSummarizeNotesPrompt } from "./prompts/summarize-notes.js";
import { registerNoteResources } from "./resources/note-resources.js";
import { registerCreateNoteTool } from "./tools/create-note.js";
import { registerDeleteNoteTool } from "./tools/delete-note.js";
import { registerGetNoteTool } from "./tools/get-note.js";
import { registerListNotesTool } from "./tools/list-notes.js";

export interface CreateServerOptions {
  onNotesChanged?: () => void;
}

// Build a fresh McpServer on every request so transports and request context are never shared.
export function createServer(options: CreateServerOptions = {}): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-03",
    version: "0.1.0",
  });

  // Tools (model-controlled)
  registerListNotesTool(server, env.NOTES);
  registerGetNoteTool(server, env.NOTES);
  registerCreateNoteTool(server, env.NOTES, options.onNotesChanged);
  registerDeleteNoteTool(server, env.NOTES, options.onNotesChanged);

  // Resources (host/user-controlled)
  registerNoteResources(server, env.NOTES);

  // Prompts (user-controlled)
  registerSummarizeNotesPrompt(server);

  return server;
}
