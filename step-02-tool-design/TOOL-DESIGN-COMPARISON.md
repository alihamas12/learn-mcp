# Tool Design Comparison: Bad vs. Good

This note compares the deliberately poorly designed `manage_data` tool in [`src/examples/bad-tool-example.ts`](src/examples/bad-tool-example.ts) against the four focused Stockroom notes tools registered in [`src/server.ts`](src/server.ts): `list_notes`, `get_note`, `create_note`, and `delete_note`.

## Side-by-Side Comparison

| Dimension | Bad (`manage_data`) | Good (`list_notes`, `get_note`, `create_note`, `delete_note`) |
| --- | --- | --- |
| **Tool name & granularity** | One vague catch-all tool (`manage_data`) combining reads, writes, and deletes. | Four focused verbs, one per action, with reads and mutations strictly separated. |
| **Description** | `"Manage data."` — tells the model neither what it does nor when to pick another tool. | States what the tool does, what it returns, what it does *not* do, and which sibling tool to call first (for example, `list_notes` before `get_note` or `delete_note`). |
| **Input schema** | Loose `z.string()` for `action`, optional untyped `id` and `data`, no limits, no `.describe()`. | Required fields, `z.enum(["call", "follow_up", "pricing", "general"])`, ID regex (`^note_[a-zA-Z0-9_-]+$`), max string lengths, bounded `limit` (1–50), and `.describe()` on every field. |
| **Annotations** | None — the host assumes every call could be destructive, even a read. | `list_notes` and `get_note` declare `readOnlyHint: true`; `delete_note` declares `destructiveHint: true`; every tool sets `title` and explicit safety hints. |
| **Output shape** | Bare `"ok"` or `"done"` text with no created ID and no `structuredContent`. | Typed `outputSchema` + `structuredContent` alongside a concise human-readable text summary that always includes note IDs for follow-up calls. |
| **Error handling** | Throws opaque `Error("failed")` / `Error("invalid")` exceptions. | Returns `{ isError: true, content: [...] }` explaining what went wrong and what to do next (for example, *"Note ... was not found. Call list_notes to see existing notes and their valid IDs."*). |
| **State & persistence** | Keeps notes in a module-level `Map`, which disappears across isolates or cold starts. | Persists notes in Cloudflare Workers KV (`env.NOTES`), readable by every Worker isolate across requests. |

## Why the Good Version Gets Called Correctly More Often

1. **The model only sees tool names, descriptions, and schemas — never your source code.** With `manage_data`, the model has to guess whether `action` should be `"create"`, `"add"`, `"save"`, or `"post"`, and whether `data` is plain text or JSON. With `create_note`, the model immediately sees `account`, `title`, `body`, and the exact `category` enum.
2. **Read/write separation lets hosts apply the right safety UX.** Marking `list_notes` and `get_note` with `readOnlyHint: true` allows Claude and ChatGPT to look up account notes without unnecessary friction, while marking `delete_note` with `destructiveHint: true` signals that the host should ask the user before deleting a record.
3. **Structured summaries keep context lean and prevent follow-up errors.** `list_notes` returns paginated summaries (with short snippets and IDs) instead of dumping every full note body, and `create_note` returns the generated `note_...` ID so the model can fetch or reference the exact note in the next turn.
4. **Recoverable errors turn dead ends into self-correction.** When a note ID does not exist, returning `isError: true` with a clear recovery hint lets the model call `list_notes` and recover automatically instead of crashing the turn with an opaque error.
