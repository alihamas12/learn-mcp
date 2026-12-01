import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  createNote,
  noteCategorySchema,
  noteRecordSchema,
} from "../store/notes-kv.js";

const createNoteInputSchema = z.object({
  account: z
    .string()
    .trim()
    .min(1, "Account name is required.")
    .max(100, "Account name must be 100 characters or fewer.")
    .describe(
      "The customer or distributor account name this note belongs to (for example, 'Karachi Foods').",
    ),
  title: z
    .string()
    .trim()
    .min(1, "Note title is required.")
    .max(120, "Note title must be 120 characters or fewer.")
    .describe("A short summary heading for the note (1 to 120 characters)."),
  body: z
    .string()
    .trim()
    .min(1, "Note body is required.")
    .max(4000, "Note body must be 4000 characters or fewer.")
    .describe(
      "The full note content (for example, call details, pricing requests, or follow-up dates). Plain text, up to 4000 characters.",
    ),
  category: noteCategorySchema
    .default("general")
    .describe(
      "Category for organizing the note: 'call', 'follow_up', 'pricing', or 'general'. Defaults to 'general'.",
    ),
});

export function registerCreateNoteTool(
  server: McpServer,
  kv: KVNamespace,
  onNotesChanged?: () => void,
): void {
  server.registerTool(
    "create_note",
    {
      title: "Create Account Note",
      description:
        "Save a new Stockroom sales account note in Workers KV (for example, logging a customer call, pricing request, or follow-up reminder). Returns the created note with its generated ID (and publishes it as resource note://{id}). Does not edit or delete existing notes.",
      inputSchema: createNoteInputSchema,
      outputSchema: noteRecordSchema,
      annotations: {
        title: "Create Account Note",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ account, title, body, category }) => {
      const note = await createNote(kv, { account, title, body, category });

      // Notify any client subscribed to resource list changes on this handler.
      onNotesChanged?.();

      return {
        content: [
          {
            type: "text",
            text: `Created note ${note.id} (resource note://${note.id}) for ${note.account}: "${note.title}" (${note.category}).`,
          },
        ],
        structuredContent: note,
      };
    },
  );
}
