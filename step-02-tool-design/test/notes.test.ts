import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  PROTOCOL_VERSION_META_KEY,
} from "@modelcontextprotocol/server";
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const MCP_URL = "http://localhost/mcp";
const PROTOCOL_VERSION = "2026-07-28";

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: number | string | null;
  result?: Record<string, unknown>;
  error?: { code: number; message: string; data?: unknown };
}

interface ToolCallResult {
  content: Array<{ type: string; text?: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

async function parseMcpBody(response: Response): Promise<JsonRpcResponse> {
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("text/event-stream")) {
    const raw = await response.text();
    const dataLine = raw
      .split(/\r?\n/)
      .find((line) => line.startsWith("data: "));
    if (!dataLine) {
      throw new Error(`Expected SSE data line, got: ${raw}`);
    }
    return JSON.parse(dataLine.slice("data: ".length)) as JsonRpcResponse;
  }
  return (await response.json()) as JsonRpcResponse;
}

async function mcpRequest(
  id: number,
  method: string,
  params: Record<string, unknown> = {},
): Promise<{ status: number; body: JsonRpcResponse }> {
  const headers: Record<string, string> = {
    host: "localhost",
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": PROTOCOL_VERSION,
    "mcp-method": method,
  };

  if (method === "tools/call" && typeof params.name === "string") {
    headers["mcp-name"] = params.name;
  }

  const response = await exports.default.fetch(
    new Request(MCP_URL, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id,
        method,
        params: {
          ...params,
          _meta: {
            [PROTOCOL_VERSION_META_KEY]: PROTOCOL_VERSION,
            [CLIENT_CAPABILITIES_META_KEY]: {},
            [CLIENT_INFO_META_KEY]: { name: "vitest-client", version: "1.0.0" },
          },
        },
      }),
    }),
  );

  const body = await parseMcpBody(response);
  return { status: response.status, body };
}

describe("learn-mcp-step-02 notes MCP server", () => {
  it("returns 404 for routes other than /mcp", async () => {
    const response = await exports.default.fetch(
      new Request("http://localhost/"),
    );
    expect(response.status).toBe(404);
  });

  it("exposes the four notes tools with descriptions, schemas, and safety annotations", async () => {
    const { status, body } = await mcpRequest(1, "tools/list");
    expect(status).toBe(200);
    expect(body.error).toBeUndefined();

    const tools = body.result?.tools as Array<{
      name: string;
      description?: string;
      inputSchema?: Record<string, unknown>;
      outputSchema?: Record<string, unknown>;
      annotations?: {
        title?: string;
        readOnlyHint?: boolean;
        destructiveHint?: boolean;
        idempotentHint?: boolean;
      };
    }>;

    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "create_note",
      "delete_note",
      "get_note",
      "list_notes",
    ]);

    const byName = new Map(tools.map((tool) => [tool.name, tool]));

    for (const tool of tools) {
      expect(tool.description?.length).toBeGreaterThan(40);
      expect(tool.inputSchema).toBeDefined();
      expect(tool.outputSchema).toBeDefined();
      expect(tool.annotations?.title).toBeTruthy();
    }

    expect(byName.get("list_notes")?.annotations?.readOnlyHint).toBe(true);
    expect(byName.get("list_notes")?.annotations?.destructiveHint).toBe(false);

    expect(byName.get("get_note")?.annotations?.readOnlyHint).toBe(true);
    expect(byName.get("get_note")?.annotations?.destructiveHint).toBe(false);

    expect(byName.get("create_note")?.annotations?.readOnlyHint).toBe(false);
    expect(byName.get("create_note")?.annotations?.destructiveHint).toBe(false);
    expect(byName.get("create_note")?.annotations?.idempotentHint).toBe(false);

    expect(byName.get("delete_note")?.annotations?.readOnlyHint).toBe(false);
    expect(byName.get("delete_note")?.annotations?.destructiveHint).toBe(true);
  });

  it("creates, reads, filters, and deletes notes in Workers KV across stateless requests", async () => {
    const created = await mcpRequest(10, "tools/call", {
      name: "create_note",
      arguments: {
        account: "Karachi Foods",
        title: "Q4 wholesale price list",
        body: "Called Ali at Karachi Foods; wants updated wholesale price list by Friday.",
        category: "pricing",
      },
    });
    expect(created.status).toBe(200);
    const createdResult = created.body.result as unknown as ToolCallResult;
    expect(createdResult.isError).toBeUndefined();

    const noteId = createdResult.structuredContent?.id as string;
    expect(noteId).toMatch(/^note_[a-f0-9]{12}$/);
    expect(createdResult.content[0]?.text).toContain(noteId);

    // Fetch full note in a separate request
    const fetched = await mcpRequest(11, "tools/call", {
      name: "get_note",
      arguments: { id: noteId },
    });
    expect(fetched.status).toBe(200);
    const fetchedResult = fetched.body.result as unknown as ToolCallResult;
    expect(fetchedResult.isError).toBeUndefined();
    expect(fetchedResult.structuredContent?.account).toBe("Karachi Foods");
    expect(fetchedResult.structuredContent?.body).toContain("price list by Friday");

    // List with category + account substring filter
    const listed = await mcpRequest(12, "tools/call", {
      name: "list_notes",
      arguments: { category: "pricing", account: "karachi" },
    });
    expect(listed.status).toBe(200);
    const listedResult = listed.body.result as unknown as ToolCallResult;
    expect(listedResult.isError).toBeUndefined();
    const notes = listedResult.structuredContent?.notes as Array<{ id: string }>;
    expect(notes.some((n) => n.id === noteId)).toBe(true);

    // Delete the note
    const deleted = await mcpRequest(13, "tools/call", {
      name: "delete_note",
      arguments: { id: noteId },
    });
    expect(deleted.status).toBe(200);
    const deletedResult = deleted.body.result as unknown as ToolCallResult;
    expect(deletedResult.isError).toBeUndefined();
    expect(deletedResult.structuredContent).toEqual({
      deletedId: noteId,
      account: "Karachi Foods",
      title: "Q4 wholesale price list",
    });

    // Confirm it is gone and returns a recoverable tool error
    const afterDelete = await mcpRequest(14, "tools/call", {
      name: "get_note",
      arguments: { id: noteId },
    });
    expect(afterDelete.status).toBe(200);
    const afterDeleteResult = afterDelete.body.result as unknown as ToolCallResult;
    expect(afterDeleteResult.isError).toBe(true);
    expect(afterDeleteResult.content[0]?.text).toContain("list_notes");
  });

  it("paginates notes with limit and cursor", async () => {
    const accounts = ["Alpha Mart", "Beta Mart", "Gamma Mart"];
    for (let i = 0; i < accounts.length; i += 1) {
      const res = await mcpRequest(20 + i, "tools/call", {
        name: "create_note",
        arguments: {
          account: accounts[i],
          title: `Follow-up ${i + 1}`,
          body: `Check delivery schedule for ${accounts[i]}.`,
          category: "follow_up",
        },
      });
      expect(res.status).toBe(200);
    }

    const page1 = await mcpRequest(30, "tools/call", {
      name: "list_notes",
      arguments: { limit: 2 },
    });
    const page1Result = page1.body.result as unknown as ToolCallResult;
    expect(page1Result.structuredContent?.returnedCount).toBe(2);
    expect(page1Result.structuredContent?.hasMore).toBe(true);
    const nextCursor = page1Result.structuredContent?.nextCursor as string;
    expect(nextCursor).toBeTruthy();

    const page2 = await mcpRequest(31, "tools/call", {
      name: "list_notes",
      arguments: { limit: 2, cursor: nextCursor },
    });
    const page2Result = page2.body.result as unknown as ToolCallResult;
    expect(page2Result.structuredContent?.returnedCount).toBe(1);
    expect(page2Result.structuredContent?.hasMore).toBe(false);
    expect(page2Result.structuredContent?.nextCursor).toBeNull();
  });

  it("returns recoverable errors for missing notes and rejects invalid input schemas", async () => {
    const missingGet = await mcpRequest(40, "tools/call", {
      name: "get_note",
      arguments: { id: "note_doesnotexist1" },
    });
    expect(missingGet.status).toBe(200);
    const missingGetResult = missingGet.body.result as unknown as ToolCallResult;
    expect(missingGetResult.isError).toBe(true);
    expect(missingGetResult.content[0]?.text).toContain("list_notes");

    const missingDelete = await mcpRequest(41, "tools/call", {
      name: "delete_note",
      arguments: { id: "note_doesnotexist1" },
    });
    expect(missingDelete.status).toBe(200);
    const missingDeleteResult = missingDelete.body.result as unknown as ToolCallResult;
    expect(missingDeleteResult.isError).toBe(true);
    expect(missingDeleteResult.content[0]?.text).toContain("list_notes");

    // Invalid category enum should be rejected cleanly by schema validation
    const invalidCategory = await mcpRequest(42, "tools/call", {
      name: "create_note",
      arguments: {
        account: "Lahore Traders",
        title: "Bad category test",
        body: "Testing enum guardrail.",
        category: "urgent_invalid",
      },
    });
    expect(invalidCategory.status).toBe(200);
    const invalidResult = invalidCategory.body.result as unknown as
      | ToolCallResult
      | undefined;
    const isRejected =
      Boolean(invalidCategory.body.error) || Boolean(invalidResult?.isError);
    expect(isRejected).toBe(true);
  });

  it("handles 10 concurrent create_note and get_note requests without state bleed", async () => {
    const accounts = Array.from(
      { length: 10 },
      (_, index) => `Distributor-${index + 1}`,
    );

    const createResponses = await Promise.all(
      accounts.map((account, index) =>
        mcpRequest(200 + index, "tools/call", {
          name: "create_note",
          arguments: {
            account,
            title: `Call with ${account}`,
            body: `Discussed monthly restock for ${account}.`,
            category: "call",
          },
        }),
      ),
    );

    const createdIds = createResponses.map(({ status, body }, index) => {
      expect(status).toBe(200);
      expect(body.error).toBeUndefined();
      const result = body.result as unknown as ToolCallResult;
      expect(result.isError).toBeUndefined();
      expect(result.structuredContent?.account).toBe(accounts[index]);
      return result.structuredContent?.id as string;
    });

    const getResponses = await Promise.all(
      createdIds.map((id, index) =>
        mcpRequest(300 + index, "tools/call", {
          name: "get_note",
          arguments: { id },
        }),
      ),
    );

    getResponses.forEach(({ status, body }, index) => {
      expect(status).toBe(200);
      expect(body.error).toBeUndefined();
      const result = body.result as unknown as ToolCallResult;
      expect(result.isError).toBeUndefined();
      expect(result.structuredContent?.id).toBe(createdIds[index]);
      expect(result.structuredContent?.account).toBe(accounts[index]);
      expect(result.structuredContent?.body).toBe(
        `Discussed monthly restock for ${accounts[index]}.`,
      );
    });
  });
});
