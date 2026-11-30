import { McpServer } from "@modelcontextprotocol/server";
import { registerGetTimeTool } from "./tools/get-time.js";
import { registerGreetTool } from "./tools/greet.js";

// Build a fresh McpServer per request so transports and request state are never shared across callers.
export function createServer(): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-01",
    version: "0.1.0",
  });

  registerGreetTool(server);
  registerGetTimeTool(server);

  return server;
}
