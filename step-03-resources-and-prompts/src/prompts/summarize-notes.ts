import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { NOTE_CATEGORIES } from "../store/notes-kv.js";

const summarizeNotesArgsSchema = z.object({
  tag: z
    .string()
    .trim()
    .max(100, "Tag must be 100 characters or fewer.")
    .optional()
    .describe(
      `Optional filter tag: a note category (${NOTE_CATEGORIES.join(", ")}) or a customer account/topic keyword.`,
    ),
});

export function registerSummarizeNotesPrompt(server: McpServer): void {
  server.registerPrompt(
    "summarize_notes",
    {
      title: "Summarize Account Notes",
      description:
        "Prepare a concise weekly sales summary of Stockroom account notes, optionally focused on a specific tag (category or customer account).",
      argsSchema: summarizeNotesArgsSchema,
    },
    ({ tag }) => {
      const normalizedTag = tag?.trim() || undefined;
      const isKnownCategory =
        normalizedTag !== undefined &&
        (NOTE_CATEGORIES as readonly string[]).includes(normalizedTag);

      const filterInstruction = normalizedTag
        ? isKnownCategory
          ? `Focus on notes in the "${normalizedTag}" category (pass category: "${normalizedTag}" to list_notes).`
          : `Focus on notes related to "${normalizedTag}" (pass account: "${normalizedTag}" to list_notes, or inspect all notes if it is a topic tag).`
        : "Include all saved account notes across every category.";

      const promptText = [
        "Prepare a concise weekly Stockroom sales summary from our account notes.",
        filterInstruction,
        "",
        "Steps:",
        "1. Review any account note resources (`note://{id}`) already attached to this conversation.",
        "2. Call `list_notes` to make sure no matching notes are missed, and call `get_note` for any note whose full body is needed.",
        "3. Group the summary by customer account, highlighting:",
        "   - Key updates and customer requests (cite each note's ID or `note://{id}` URI)",
        "   - Open pricing questions or blockers",
        "   - Clear next actions with owners/deadlines mentioned in the notes",
        "4. Keep the summary concise and factual — do not invent details not present in the notes.",
      ].join("\n");

      return {
        description: normalizedTag
          ? `Summarize Stockroom account notes filtered by "${normalizedTag}".`
          : "Summarize all Stockroom account notes.",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: promptText,
            },
          },
        ],
      };
    },
  );
}
