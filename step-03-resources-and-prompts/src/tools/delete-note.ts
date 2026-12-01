import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { deleteNote, noteIdSchema } from "../store/notes-kv.js";

const deleteNoteInputSchema = z.object({
  id: noteIdSchema.describe(
    "The exact note ID to permanently delete (for example, 'note_a1b2c3d4e5f6'). Call list_notes first if you do not have the ID.",
  ),
});

const deleteNoteOutputSchema = z.object({
  deletedId: z.string(),
  account: z.string(),
  title: z.string(),
});

export function registerDeleteNoteTool(
  server: McpServer,
  kv: KVNamespace,
  onNotesChanged?: () => void,
): void {
  server.registerTool(
    "delete_note",
    {
      title: "Delete Account Note",
      description:
        "Permanently delete a Stockroom customer account note by its note ID. This action cannot be undone. If you do not know the exact note ID, call list_notes first to verify which note should be removed.",
      inputSchema: deleteNoteInputSchema,
      outputSchema: deleteNoteOutputSchema,
      annotations: {
        title: "Delete Account Note",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      const deleted = await deleteNote(kv, id);
      if (!deleted) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Note "${id}" was not found, so nothing was deleted. Call list_notes to inspect existing note IDs.`,
            },
          ],
        };
      }

      // Notify any client subscribed to resource list changes on this handler.
      onNotesChanged?.();

      return {
        content: [
          {
            type: "text",
            text: `Deleted note ${deleted.id} ("${deleted.title}" for ${deleted.account}).`,
          },
        ],
        structuredContent: {
          deletedId: deleted.id,
          account: deleted.account,
          title: deleted.title,
        },
      };
    },
  );
}
