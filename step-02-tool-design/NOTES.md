# Step 02: Designing Good Tools — Stockroom Account Notes (Workers KV)

**Live `/mcp` URL:** https://learn-mcp-step-02.a1techsolution-agency.workers.dev/mcp

## What I Built

Refactored the Step 01 remote MCP server into Stockroom's **account notes** toolset (`learn-mcp-step-02`), backed by a Cloudflare Workers KV namespace bound as `NOTES` (no auth yet; per-user and company scoping arrives in Steps 4 and 7):

- **`list_notes`** — Lists saved account notes with optional `category` (`call | follow_up | pricing | general`) and `account` filters plus cursor pagination (`limit` 1–50). Returns compact summaries (`id`, `account`, `title`, `category`, `snippet`, `updatedAt`) from KV metadata to avoid N+1 reads and keep model context lean.
- **`get_note`** — Fetches the full note record and body by its `note_...` ID. Returns a recoverable `isError: true` message pointing the model to `list_notes` if the note does not exist.
- **`create_note`** — Creates and saves a new account note in Workers KV with strict input validation and returns the full saved record including its generated `note_...` ID.
- **`delete_note`** — Verifies the note exists (returning a recoverable `isError: true` error if not), permanently deletes it from Workers KV, and returns confirmation details.

See [`TOOL-DESIGN-COMPARISON.md`](TOOL-DESIGN-COMPARISON.md) and the unregistered [`src/examples/bad-tool-example.ts`](src/examples/bad-tool-example.ts) for a side-by-side comparison of why this design works reliably while a vague catch-all tool fails.

## Key Design Choices

- **Workers KV instead of Worker memory:** Cloudflare runs multiple Worker isolates across edge locations and recycles idle isolates. Anything stored in a module-level `Map` or array can disappear between two consecutive tool calls. Workers KV gives every isolate shared storage (eventually consistent within ~60 seconds, which is fine for demo notes before moving business data to Neon Postgres in Step 5).
- **Stateless handler + per-request `McpServer`:** `createMcpHandler(createServer, { route: "/mcp" })` (from `agents/mcp/server` with `@modelcontextprotocol/server` v2) is created once at module level in `src/index.ts`. On every request, `createServer()` builds a fresh `McpServer` and reads `env.NOTES` via Cloudflare's request-scoped `import { env } from "cloudflare:workers"`.
- **Tool annotations for host safety:**
  - `list_notes` and `get_note` set `readOnlyHint: true` and `destructiveHint: false`, letting Claude and ChatGPT treat them as safe read operations (often auto-approved).
  - `create_note` sets `readOnlyHint: false`, `destructiveHint: false`, and `idempotentHint: false` so hosts know it creates new state.
  - `delete_note` sets `readOnlyHint: false` and `destructiveHint: true` so hosts can display a stronger confirmation prompt before permanently deleting a note.
- **Structured output + recoverable errors:** Every tool defines an explicit `outputSchema` and returns both `structuredContent` and a concise text summary. Missing records return `{ isError: true, content: [...] }` with clear next-step instructions instead of throwing opaque exceptions.

## How to Run, Test, and Deploy

Run all commands from inside `step-02-tool-design/`:

```bash
# Install dependencies
npm install

# Generate Cloudflare types (including NOTES: KVNamespace) and run TypeScript 7 typecheck
npm run typecheck

# Run Workers runtime tests against local Miniflare KV
npm test

# Start the local Worker at http://localhost:8787/mcp
npm run dev
```

### Inspect Locally with MCP Inspector

With `npm run dev` running, launch the Inspector in another terminal:

```bash
npx @modelcontextprotocol/inspector
```

Connect via **Streamable HTTP** to `http://localhost:8787/mcp`, list the four tools, verify their annotations, and test `create_note`, `list_notes`, `get_note`, and `delete_note`.

### Deploy to Cloudflare Workers

The `NOTES` KV namespace is bound in `wrangler.jsonc` (created via `npx wrangler kv namespace create NOTES`). Deploy with:

```bash
npm run deploy
```

Then replace the placeholder URL at the top of this file with your live `/mcp` URL.

## Five Prompts to Test Tool Selection in Claude and ChatGPT

1. **Create a pricing note (`create_note`):**  
   `Save a pricing note for Karachi Foods titled "Friday price list": Called Ali at Karachi Foods; he wants the updated Q4 wholesale price list sent on Friday.`
2. **List filtered notes (`list_notes`):**  
   `Show me all pricing notes we have saved for Karachi Foods.`
3. **Read full note details (`get_note`):**  
   `Open the full note for Karachi Foods about the Friday price list.`
4. **Recoverable missing-note handling (`get_note` → `isError`):**  
   `Fetch account note note_missing999999 and tell me what happened.`
5. **Destructive deletion with confirmation (`delete_note`):**  
   `Delete the Karachi Foods "Friday price list" note.`

- ChatGPT check: Live MCP tool invocation blocked on ChatGPT Free tier; verified all 4 tools, annotations, and KV persistence via Claude (claude.png) and live /mcp JSON-RPC probe.
