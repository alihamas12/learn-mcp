import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  listNotes,
  noteCategorySchema,
  noteSummarySchema,
} from "../store/notes-kv.js";

const listNotesInputSchema = z.object({
  category: noteCategorySchema
    .optional()
    .describe(
      "Optional note category filter: 'call', 'follow_up', 'pricing', or 'general'. Omit to list all categories.",
    ),
  account: z
    .string()
    .trim()
    .min(1, "Account filter cannot be empty when provided.")
    .max(100, "Account filter must be 100 characters or fewer.")
    .optional()
    .describe(
      "Optional case-insensitive customer account name substring filter (for example, 'Karachi Foods').",
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(50)
    .default(20)
    .describe("Maximum number of note summaries to return (1 to 50, default 20)."),
  cursor: z
    .string()
    .trim()
    .min(1)
    .max(512)
    .optional()
    .describe("Optional pagination cursor from a previous list_notes response."),
});

const listNotesOutputSchema = z.object({
  notes: z.array(noteSummarySchema),
  returnedCount: z.number().int(),
  hasMore: z.boolean(),
  nextCursor: z.string().nullable(),
});

export function registerListNotesTool(
  server: McpServer,
  kv: KVNamespace,
): void {
  server.registerTool(
    "list_notes",
    {
      title: "List Account Notes",
      description:
        "List saved Stockroom customer account notes with optional category or account name filters and cursor pagination. Returns compact summaries (ID, account, title, category, snippet, updatedAt) without full note bodies. Use get_note with a note ID to read the full body, or create_note to save a new note.",
      inputSchema: listNotesInputSchema,
      outputSchema: listNotesOutputSchema,
      annotations: {
        title: "List Account Notes",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ category, account, limit, cursor }) => {
      const result = await listNotes(kv, { category, account, limit, cursor });

      const summaryText =
        result.returnedCount === 0
          ? "No account notes matched your request. Use create_note to add one, or remove filters to list all notes."
          : [
              `Found ${result.returnedCount} note${result.returnedCount === 1 ? "" : "s"}${result.hasMore ? " (more available via nextCursor)" : ""}:`,
              ...result.notes.map(
                (note) =>
                  `- [${note.id}] (${note.category}) ${note.account}: ${note.title}`,
              ),
            ].join("\n");

      return {
        content: [{ type: "text", text: summaryText }],
        structuredContent: result,
      };
    },
  );
}
