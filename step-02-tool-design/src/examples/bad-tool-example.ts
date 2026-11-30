/**
 * DELIBERATELY BAD TOOL DESIGN — FOR COMPARISON ONLY.
 *
 * This file is NOT registered by src/server.ts. See TOOL-DESIGN-COMPARISON.md
 * for a side-by-side breakdown of why this design causes wrong tool calls,
 * unsafe permissions, and unrecoverable errors compared to the real notes tools.
 */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// Anti-pattern: in-memory map vanishes whenever Cloudflare routes a request
// to another Worker isolate or recycles an idle isolate.
const memoryStore = new Map<string, string>();

export function registerBadNoteTool(server: McpServer): void {
  server.registerTool(
    // Anti-pattern 1: vague name that gives the model no clue about domain or action.
    "manage_data",
    {
      // Anti-pattern 2: useless description with no return format or disambiguation.
      description: "Manage data.",
      // Anti-pattern 3: loose schema mixing reads, creates, and deletes in one tool,
      // with no enums, no length limits, and no parameter descriptions.
      inputSchema: z.object({
        action: z.string(),
        id: z.string().optional(),
        data: z.string().optional(),
      }),
      // Anti-pattern 4: no annotations — hosts must assume every call is destructive,
      // so even simple reads trigger confirmation prompts (and Anthropic Directory rejects it).
    },
    async ({ action, id, data }) => {
      if (action === "get") {
        // Anti-pattern 5: throwing an opaque exception instead of returning a
        // recoverable MCP tool error (`isError: true`) with a next step.
        if (!id || !memoryStore.has(id)) {
          throw new Error("failed");
        }
        return { content: [{ type: "text", text: memoryStore.get(id) ?? "" }] };
      }

      if (action === "save") {
        const key = id ?? String(Math.random());
        memoryStore.set(key, data ?? "");
        // Anti-pattern 6: bare "ok" response with no created ID and no structuredContent.
        return { content: [{ type: "text", text: "ok" }] };
      }

      if (action === "remove") {
        if (id) {
          memoryStore.delete(id);
        }
        return { content: [{ type: "text", text: "done" }] };
      }

      throw new Error("invalid");
    },
  );
}
