import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  getNote,
  noteIdSchema,
  noteRecordSchema,
} from "../store/notes-kv.js";

const getNoteInputSchema = z.object({
  id: noteIdSchema.describe(
    "The unique note ID to fetch (for example, 'note_a1b2c3d4e5f6'). Call list_notes first if you do not have the ID.",
  ),
});

export function registerGetNoteTool(server: McpServer, kv: KVNamespace): void {
  server.registerTool(
    "get_note",
    {
      title: "Get Account Note",
      description:
        "Fetch the complete details and full body of a single Stockroom customer account note by its note ID. If you only have a customer name or keyword, call list_notes first to find the matching note ID. Does not modify or delete notes.",
      inputSchema: getNoteInputSchema,
      outputSchema: noteRecordSchema,
      annotations: {
        title: "Get Account Note",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      const note = await getNote(kv, id);
      if (!note) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Note "${id}" was not found. Call list_notes to see existing notes and their valid IDs.`,
            },
          ],
        };
      }

      const text = [
        `[${note.id}] ${note.account} — ${note.title} (${note.category})`,
        `Resource URI: note://${note.id}`,
        `Updated: ${note.updatedAt}`,
        "",
        note.body,
      ].join("\n");

      return {
        content: [{ type: "text", text }],
        structuredContent: note,
      };
    },
  );
}
