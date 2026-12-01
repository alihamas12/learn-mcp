# Step 03: Resources and Prompts — Stockroom Account Notes

**Live `/mcp` URL:** https://learn-mcp-step-03.a1techsolution-agency.workers.dev/mcp

## What I Built

Extended the Step 02 Stockroom notes server (`learn-mcp-step-03`, backed by its own Cloudflare Workers KV `NOTES` namespace) so every saved note is reachable through **all three MCP primitives**:

- **Tools (model-controlled):** `list_notes`, `get_note`, `create_note`, and `delete_note` (unchanged KV storage, strict Zod schemas, structured output, annotations, and recoverable errors).
- **Resources (host/user-controlled):** A `note://{id}` resource template (`src/resources/note-resources.ts`) that exposes every note in `resources/list` (with URI, account/title, category snippet, and `text/plain` MIME type), serves the full formatted note in `resources/read` (returning `ResourceNotFoundError` / JSON-RPC `-32602` per the MCP 2026-07-28 spec if missing), and supports URI variable completion on `id`.
- **Resource list-changed notifications:** `create_note` and `delete_note` invoke `mcpHandler.notify.resourcesChanged()` (`notifications/resources/list_changed`) whenever the set of saved notes changes.
- **Prompt (user-controlled):** `summarize_notes` (`src/prompts/summarize-notes.ts`) with an optional `tag` argument (a category such as `pricing`, `follow_up`, `call`, `general`, or a customer account/topic keyword) that guides the model to combine attached `note://{id}` resources with `list_notes` and `get_note` into a concise weekly sales summary.

## Why List-Changed Notifications Only Reach the Same Handler Instance

Cloudflare's stateless `createMcpHandler` backs `mcpHandler.notify` with an in-memory `InMemoryServerEventBus` scoped to the current Worker isolate. Calling `mcpHandler.notify.resourcesChanged()` immediately pushes `notifications/resources/list_changed` to any client holding an open `subscriptions/listen` SSE stream connected to **that same Worker isolate**, but cannot cross to other isolates running on different edge nodes.

That limitation is fine for Step 03 because:
1. Notes persist in Workers KV, so any fresh `resources/list` call from any client on any isolate sees the updated catalog.
2. True multi-isolate event fan-out requires coordinated state (Durable Objects + the MCP Events extension), which arrives in Step 15.

## Why MCP Prompts Are Rarely Used Today (vs. Skills Over MCP in Step 10)

MCP prompts remain in the spec (not deprecated), but most production servers now ship reusable procedures as **Skills over MCP** (Step 10) instead:

- **Who picks it:** Prompts are strictly **user-controlled** — a rep or manager has to know the slash command exists, pick it manually from a menu, and fill out string-only arguments. Skills are **model-controlled** (and user-invocable): when a manager simply asks *"summarize this week's pricing notes"*, the model recognizes the matching skill automatically.
- **When it loads:** Prompts inject their entire template upfront only when clicked. Skills use progressive disclosure — the server advertises short skill descriptions and the full playbook is loaded on demand via `skill://` resources only when relevant.
- **Cross-client support:** Prompt picker UX varies across hosts (and custom MCP servers in ChatGPT focus primarily on tools today), whereas Skills built on standard resources/tools travel more reliably across clients and support per-company customization (Step 10).

## Feature Review: Tool, Resource, or Prompt?

| Feature | Primitive | Who controls it | Why it belongs here (and what should move later) |
| --- | --- | --- | --- |
| `create_note` | Tool | Model | Has side effects (writes to KV) and needs structured validated fields extracted from natural conversation. Must stay a tool. |
| `delete_note` | Tool | Model | Destructive side effect requiring `destructiveHint: true` confirmation. Must stay a tool. |
| `list_notes` | Tool | Model | Model needs filtered, paginated search (`category`, `account`, `limit`, `cursor`) on demand without waiting for the user to attach files manually. Keep as a tool. |
| `get_note` | Tool | Model | Allows the model to fetch a specific note's full body autonomously during a multi-step conversation. Keep alongside `note://{id}` resources because not all clients expose resource pickers equally. |
| `note://{id}` | Resource template | Host app / User | Read-only reference data with a stable URI that sales reps can explicitly attach to a chat as context. Keep as a resource (and the same pattern powers `ui://` widgets in Step 9 and `skill://` playbooks in Step 10). |
| `summarize_notes` | Prompt | User | Handy one-click template for a manager's weekly summary, kept intentionally minimal here. **Should move to a Skill over MCP in Step 10** so the model applies Stockroom's summary format automatically without requiring a slash menu. |

## Client Support Notes

- **Claude (`claude.ai` / Claude Desktop):** Supports attaching MCP resources and running MCP prompts (via the connector/attachment menu and `/` prompt picker when supported by the current app version), plus calling all four notes tools directly.
- **ChatGPT (custom MCP server / ChatGPT Plugins):** Calls the four notes tools cleanly; if the current ChatGPT UI does not surface a resource picker or prompt menu for custom MCP servers, verify `resources/list`, `resources/read`, and `prompts/get` in the **MCP Inspector** alongside testing the tools in ChatGPT.

## How to Run, Test, and Deploy

Run all commands from inside `step-03-resources-and-prompts/`:

```bash
# Install dependencies
npm install

# Generate Cloudflare types (NOTES: KVNamespace) and run TypeScript 7 typecheck
npm run typecheck

# Run Workers runtime tests (tools, resources, prompts, notifications, concurrency)
npm test

# Start the local Worker at http://localhost:8787/mcp
npm run dev
```

### Inspect Resources and Prompts with MCP Inspector

With `npm run dev` running (or against the deployed `/mcp` URL), launch:

```bash
npx @modelcontextprotocol/inspector
```

1. Choose **Streamable HTTP** and connect to `http://localhost:8787/mcp` (or your live `/mcp` URL).
2. In **Tools**, call `create_note` to add a Stockroom note.
3. In **Resources**, click **List Resources** (and **List Templates**) to see `note://{id}`, then click a note URI to test `resources/read`.
4. In **Prompts**, click **List Prompts**, select `summarize_notes`, optionally pass `tag: "pricing"`, and click **Get Prompt**.

### Deploy to Cloudflare Workers

```bash
npm run deploy
```

After deploying, update the live `/mcp` URL at the top of this file.

- Visual verification: Verified live create_note, note://{id} resource reference, and protocol/list responses via MCP Inspector (claude.png).
