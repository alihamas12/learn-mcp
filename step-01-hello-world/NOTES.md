# Step 01: Hello World — Remote MCP Server on Cloudflare Workers

**Live `/mcp` URL:** https://learn-mcp-step-01.a1techsolution-agency.workers.dev/mcp

## What I Built

A minimal, stateless remote MCP server (`learn-mcp-step-01`) written in TypeScript and deployed on Cloudflare Workers over Streamable HTTP at `/mcp` (no auth yet). It proves that Stockroom's clients (Claude and ChatGPT) can reach a remote server and invoke tools:

- **`greet`** — takes a required `name` (trimmed, 1–100 characters) and returns a friendly greeting in both text `content` and typed `structuredContent`.
- **`get_time`** — takes an optional IANA `timezone` (defaults to `"UTC"`), returns the formatted local time and UTC ISO timestamp, and returns a recoverable MCP tool error (`isError: true`) when given an invalid timezone name.

## Key Design Choices

- **Stateless handler + per-request `McpServer` factory:** `createMcpHandler(createServer, { route: "/mcp" })` (from `agents/mcp/server` with `@modelcontextprotocol/server` v2) is created once at module level in `src/index.ts`, while `createServer()` in `src/server.ts` builds a fresh `McpServer` and registers tools on every request. No request data is stored in module scope.
- **What would break with a module-level `McpServer`:** An `McpServer` binds to one active transport at a time. Under concurrent requests, sharing a single instance causes requests to collide (Cloudflare's `agents/mcp/server` explicitly rejects a server already serving another request, or transports overwrite each other and close mid-flight) and risks leaking request-scoped context across callers. The 20-concurrent-calls test in `test/mcp.test.ts` proves each request stays isolated.
- **Tool design & schema hygiene:** Both tools use strict Zod `inputSchema` and `outputSchema` definitions, return both human-readable text and `structuredContent`, and declare `title`, `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, and `openWorldHint: false`.
- **Tooling & runtime:** Uses TypeScript 7 (`noEmit: true`) for type-checking alongside `wrangler types`, `compatibility_date: "2026-11-29"` (Node.js compatibility is enabled by default from `2026-08-04`, so no `nodejs_compat` flag is needed), and `@cloudflare/vitest-plugin` (the non-deprecated successor to `@cloudflare/vitest-pool-workers`) to run tests inside `workerd`.

## How to Run, Test, and Deploy

Run all commands from inside `step-01-hello-world/`:

```bash
# Install dependencies
npm install

# Generate Cloudflare types and run TypeScript 7 type-checking
npm run typecheck

# Run tests inside the Cloudflare Workers runtime (includes 20 concurrent greet calls)
npm test

# Start the local Worker at http://localhost:8787/mcp
npm run dev
```

### Inspect Locally with MCP Inspector

With `npm run dev` running in one terminal, launch the MCP Inspector in another terminal:

```bash
npx @modelcontextprotocol/inspector
```

In the Inspector UI, choose **Streamable HTTP**, connect to `http://localhost:8787/mcp`, then run **List Tools** and call `greet` and `get_time`.

### Deploy to Cloudflare Workers

```bash
npx wrangler login
npm run deploy
```

After deploying, replace the placeholder URL at the top of this file with your live `https://learn-mcp-step-01.<your-subdomain>.workers.dev/mcp` URL.

- ChatGPT check: Custom MCP app created on ChatGPT Free tier; live tool execution blocked by free-tier restriction, verified via Claude (claude.png) and live /mcp JSON-RPC probe.
