import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server.js";

// Create the stateless handler once at module level; it invokes createServer() on each request.
const mcpHandler = createMcpHandler(createServer, {
  route: "/mcp",
});

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return mcpHandler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
