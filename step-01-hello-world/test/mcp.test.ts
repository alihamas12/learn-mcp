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

describe("learn-mcp-step-01 MCP server", () => {
  it("returns 404 for routes other than /mcp", async () => {
    const response = await exports.default.fetch(new Request("http://localhost/"));
    expect(response.status).toBe(404);
  });

  it("lists greet and get_time tools with descriptions and read-only annotations", async () => {
    const { status, body } = await mcpRequest(1, "tools/list");
    expect(status).toBe(200);
    expect(body.error).toBeUndefined();

    const tools = body.result?.tools as Array<{
      name: string;
      description?: string;
      annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
    }>;

    const names = tools.map((tool) => tool.name).sort();
    expect(names).toEqual(["get_time", "greet"]);

    for (const tool of tools) {
      expect(tool.description?.length).toBeGreaterThan(20);
      expect(tool.annotations?.readOnlyHint).toBe(true);
      expect(tool.annotations?.destructiveHint).toBe(false);
    }
  });

  it("greets a user and returns both text content and structuredContent", async () => {
    const { status, body } = await mcpRequest(2, "tools/call", {
      name: "greet",
      arguments: { name: "  Ayesha  " },
    });

    expect(status).toBe(200);
    expect(body.error).toBeUndefined();

    const result = body.result as unknown as ToolCallResult;
    expect(result.isError).toBeUndefined();
    expect(result.content[0]?.text).toContain("Hello, Ayesha!");
    expect(result.structuredContent).toEqual({
      name: "Ayesha",
      greeting: "Hello, Ayesha! Welcome to Stockroom's MCP server.",
    });
  });

  it("returns current time in UTC by default and supports IANA timezones", async () => {
    const utcResponse = await mcpRequest(3, "tools/call", {
      name: "get_time",
      arguments: {},
    });
    expect(utcResponse.status).toBe(200);
    const utcResult = utcResponse.body.result as unknown as ToolCallResult;
    expect(utcResult.isError).toBeUndefined();
    expect(utcResult.structuredContent?.timezone).toBe("UTC");
    expect(typeof utcResult.structuredContent?.isoUtc).toBe("string");

    const karachiResponse = await mcpRequest(4, "tools/call", {
      name: "get_time",
      arguments: { timezone: "Asia/Karachi" },
    });
    expect(karachiResponse.status).toBe(200);
    const karachiResult = karachiResponse.body.result as unknown as ToolCallResult;
    expect(karachiResult.isError).toBeUndefined();
    expect(karachiResult.structuredContent?.timezone).toBe("Asia/Karachi");
    expect(karachiResult.content[0]?.text).toContain("Asia/Karachi");
  });

  it("returns a recoverable tool error for an invalid IANA timezone", async () => {
    const { status, body } = await mcpRequest(5, "tools/call", {
      name: "get_time",
      arguments: { timezone: "Mars/Olympus_Mons" },
    });

    expect(status).toBe(200);
    expect(body.error).toBeUndefined();

    const result = body.result as unknown as ToolCallResult;
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain("Invalid IANA timezone");
  });

  it("keeps no state between 20 concurrent greet requests", async () => {
    const names = Array.from({ length: 20 }, (_, index) => `Merchant-${index + 1}`);

    const responses = await Promise.all(
      names.map((name, index) =>
        mcpRequest(100 + index, "tools/call", {
          name: "greet",
          arguments: { name },
        }),
      ),
    );

    responses.forEach(({ status, body }, index) => {
      const expectedName = names[index];
      expect(status).toBe(200);
      expect(body.error).toBeUndefined();
      expect(body.id).toBe(100 + index);

      const result = body.result as unknown as ToolCallResult;
      expect(result.isError).toBeUndefined();
      expect(result.structuredContent).toEqual({
        name: expectedName,
        greeting: `Hello, ${expectedName}! Welcome to Stockroom's MCP server.`,
      });
      expect(result.content[0]?.text).toBe(
        `Hello, ${expectedName}! Welcome to Stockroom's MCP server.`,
      );
    });
  });
});
