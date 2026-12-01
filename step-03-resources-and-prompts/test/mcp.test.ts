import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  PROTOCOL_VERSION_META_KEY,
} from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { exports } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { createServer } from "../src/server.js";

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

function buildMcpRequest(
  id: number,
  method: string,
  params: Record<string, unknown> = {},
): Request {
  const headers: Record<string, string> = {
    host: "localhost",
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": PROTOCOL_VERSION,
    "mcp-method": method,
  };

  if (
    (method === "tools/call" || method === "prompts/get") &&
    typeof params.name === "string"
  ) {
    headers["mcp-name"] = params.name;
  } else if (method === "resources/read" && typeof params.uri === "string") {
    headers["mcp-name"] = params.uri;
  }

  return new Request(MCP_URL, {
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
  });
}

async function mcpRequest(
  id: number,
  method: string,
  params: Record<string, unknown> = {},
): Promise<{ status: number; body: JsonRpcResponse }> {
  const response = await exports.default.fetch(
    buildMcpRequest(id, method, params),
  );
  const body = await parseMcpBody(response);
  return { status: response.status, body };
}

describe("learn-mcp-step-03 tools, resources, and prompts", () => {
  it("returns 404 for routes other than /mcp", async () => {
    const response = await exports.default.fetch(
      new Request("http://localhost/"),
    );
    expect(response.status).toBe(404);
  });

  it("advertises the four notes tools, the note://{id} resource template, and summarize_notes prompt", async () => {
    const toolsRes = await mcpRequest(1, "tools/list");
    expect(toolsRes.status).toBe(200);
    const tools = toolsRes.body.result?.tools as Array<{ name: string }>;
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "create_note",
      "delete_note",
      "get_note",
      "list_notes",
    ]);

    const templatesRes = await mcpRequest(2, "resources/templates/list");
    expect(templatesRes.status).toBe(200);
    const templates = templatesRes.body.result?.resourceTemplates as Array<{
      uriTemplate: string;
      name: string;
      mimeType?: string;
    }>;
    expect(templates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          uriTemplate: "note://{id}",
          mimeType: "text/plain",
        }),
      ]),
    );

    const promptsRes = await mcpRequest(3, "prompts/list");
    expect(promptsRes.status).toBe(200);
    const prompts = promptsRes.body.result?.prompts as Array<{
      name: string;
      arguments?: Array<{ name: string; required?: boolean }>;
    }>;
    expect(prompts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "summarize_notes",
          arguments: expect.arrayContaining([
            expect.objectContaining({ name: "tag", required: false }),
          ]),
        }),
      ]),
    );
  });

  it("publishes created notes in resources/list, serves them via resources/read, and removes them on delete", async () => {
    const created = await mcpRequest(10, "tools/call", {
      name: "create_note",
      arguments: {
        account: "Karachi Foods",
        title: "Q4 wholesale price list",
        body: "Called Ali at Karachi Foods; wants updated wholesale prices by Friday.",
        category: "pricing",
      },
    });
    expect(created.status).toBe(200);
    const createdResult = created.body.result as unknown as ToolCallResult;
    const noteId = createdResult.structuredContent?.id as string;
    const expectedUri = `note://${noteId}`;

    // Verify note appears in resources/list
    const listRes = await mcpRequest(11, "resources/list");
    expect(listRes.status).toBe(200);
    const resources = listRes.body.result?.resources as Array<{
      uri: string;
      title?: string;
      mimeType?: string;
    }>;
    expect(resources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          uri: expectedUri,
          title: "Karachi Foods — Q4 wholesale price list",
          mimeType: "text/plain",
        }),
      ]),
    );

    // Verify resources/read returns the full note content
    const readRes = await mcpRequest(12, "resources/read", {
      uri: expectedUri,
    });
    expect(readRes.status).toBe(200);
    expect(readRes.body.error).toBeUndefined();
    const contents = readRes.body.result?.contents as Array<{
      uri: string;
      mimeType?: string;
      text?: string;
    }>;
    expect(contents[0]?.uri).toBe(expectedUri);
    expect(contents[0]?.mimeType).toBe("text/plain");
    expect(contents[0]?.text).toContain("Account: Karachi Foods");
    expect(contents[0]?.text).toContain("updated wholesale prices by Friday");

    // Delete the note and verify resources/read now returns MCP 2026-07-28 ResourceNotFoundError (-32602)
    const deleted = await mcpRequest(13, "tools/call", {
      name: "delete_note",
      arguments: { id: noteId },
    });
    expect(deleted.status).toBe(200);

    const missingRead = await mcpRequest(14, "resources/read", {
      uri: expectedUri,
    });
    expect(missingRead.body.error?.code).toBe(-32602);
    expect(missingRead.body.error?.message).toContain(noteId);
  });

  it("renders the summarize_notes prompt with and without a tag argument", async () => {
    const unfiltered = await mcpRequest(20, "prompts/get", {
      name: "summarize_notes",
      arguments: {},
    });
    expect(unfiltered.status).toBe(200);
    expect(unfiltered.body.error).toBeUndefined();
    const unfilteredMessages = unfiltered.body.result?.messages as Array<{
      role: string;
      content: { type: string; text: string };
    }>;
    expect(unfilteredMessages[0]?.role).toBe("user");
    expect(unfilteredMessages[0]?.content.text).toContain("list_notes");
    expect(unfilteredMessages[0]?.content.text).toContain("note://{id}");

    const filtered = await mcpRequest(21, "prompts/get", {
      name: "summarize_notes",
      arguments: { tag: "pricing" },
    });
    expect(filtered.status).toBe(200);
    const filteredMessages = filtered.body.result?.messages as Array<{
      role: string;
      content: { type: string; text: string };
    }>;
    expect(filteredMessages[0]?.content.text).toContain('category: "pricing"');
  });

  it("triggers resource list-changed notifications on create_note and delete_note (but not on missing delete)", async () => {
    const onNotesChanged = vi.fn();
    const testHandler = createMcpHandler(
      () => createServer({ onNotesChanged }),
      { route: "/mcp" },
    );

    const createRes = await testHandler.fetch(
      buildMcpRequest(30, "tools/call", {
        name: "create_note",
        arguments: {
          account: "Lahore Traders",
          title: "Restock call",
          body: "Need 40 cartons of cooking oil next Monday.",
          category: "call",
        },
      }),
    );
    const createBody = await parseMcpBody(createRes);
    const noteId = (createBody.result as unknown as ToolCallResult)
      .structuredContent?.id as string;
    expect(onNotesChanged).toHaveBeenCalledTimes(1);

    // Deleting a non-existent note must not emit a spurious list_changed notification
    await testHandler.fetch(
      buildMcpRequest(31, "tools/call", {
        name: "delete_note",
        arguments: { id: "note_missing12345" },
      }),
    );
    expect(onNotesChanged).toHaveBeenCalledTimes(1);

    // Deleting the real note triggers the notification
    await testHandler.fetch(
      buildMcpRequest(32, "tools/call", {
        name: "delete_note",
        arguments: { id: noteId },
      }),
    );
    expect(onNotesChanged).toHaveBeenCalledTimes(2);
  });

  it("reads 10 concurrent note resources without cross-request leakage", async () => {
    const createdIds = await Promise.all(
      Array.from({ length: 10 }, async (_, index) => {
        const res = await mcpRequest(100 + index, "tools/call", {
          name: "create_note",
          arguments: {
            account: `Retailer-${index + 1}`,
            title: `Check-in ${index + 1}`,
            body: `Unique body payload #${index + 1}`,
            category: "follow_up",
          },
        });
        expect(res.status).toBe(200);
        return (res.body.result as unknown as ToolCallResult).structuredContent
          ?.id as string;
      }),
    );

    const reads = await Promise.all(
      createdIds.map((id, index) =>
        mcpRequest(200 + index, "resources/read", { uri: `note://${id}` }),
      ),
    );

    reads.forEach(({ status, body }, index) => {
      expect(status).toBe(200);
      expect(body.error).toBeUndefined();
      const contents = body.result?.contents as Array<{
        uri: string;
        text?: string;
      }>;
      expect(contents[0]?.uri).toBe(`note://${createdIds[index]}`);
      expect(contents[0]?.text).toContain(`Retailer-${index + 1}`);
      expect(contents[0]?.text).toContain(`Unique body payload #${index + 1}`);
    });
  });
});
