import {
  type McpServer,
  ResourceNotFoundError,
  ResourceTemplate,
} from "@modelcontextprotocol/server";
import {
  getNote,
  listNoteSummariesForResources,
  type NoteRecord,
} from "../store/notes-kv.js";

function formatNoteResourceText(note: NoteRecord): string {
  return [
    `Account: ${note.account}`,
    `Title: ${note.title}`,
    `Category: ${note.category}`,
    `Note ID: ${note.id}`,
    `Created: ${note.createdAt}`,
    `Updated: ${note.updatedAt}`,
    "",
    note.body,
  ].join("\n");
}

export function registerNoteResources(
  server: McpServer,
  kv: KVNamespace,
): void {
  const template = new ResourceTemplate("note://{id}", {
    list: async () => {
      const summaries = await listNoteSummariesForResources(kv);
      return {
        resources: summaries.map((note) => ({
          uri: `note://${note.id}`,
          name: note.id,
          title: `${note.account} — ${note.title}`,
          description: `[${note.category}] ${note.snippet}`,
          mimeType: "text/plain",
        })),
      };
    },
    complete: {
      id: async (value) => {
        const summaries = await listNoteSummariesForResources(kv);
        const query = value.trim().toLowerCase();
        return summaries
          .map((note) => note.id)
          .filter((id) => id.toLowerCase().includes(query));
      },
    },
  });

  server.registerResource(
    "account_note",
    template,
    {
      title: "Stockroom Account Note",
      description:
        "Read-only Stockroom customer account note addressed by its note ID (note://{id}).",
      mimeType: "text/plain",
    },
    async (uri, variables) => {
      const rawId = variables.id;
      const id = Array.isArray(rawId) ? rawId[0] : rawId;

      if (!id) {
        throw new ResourceNotFoundError(
          uri.href,
          "Missing note ID in resource URI. Expected format: note://<note_id>.",
        );
      }

      const note = await getNote(kv, id);
      if (!note) {
        throw new ResourceNotFoundError(
          uri.href,
          `Account note "${id}" was not found.`,
        );
      }

      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "text/plain",
            text: formatNoteResourceText(note),
          },
        ],
      };
    },
  );
}
