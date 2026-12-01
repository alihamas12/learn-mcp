import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server.js";

// Create the stateless handler once at module level; each request builds a fresh McpServer.
// Mutations notify subscribers via mcpHandler.notify.resourcesChanged() on this isolate's bus.
const mcpHandler = createMcpHandler(
  () =>
    createServer({
      onNotesChanged: () => mcpHandler.notify.resourcesChanged(),
    }),
  {
    route: "/mcp",
  },
);

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return mcpHandler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
