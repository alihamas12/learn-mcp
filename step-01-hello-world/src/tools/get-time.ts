import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const getTimeInputSchema = z.object({
  timezone: z
    .string()
    .trim()
    .min(1, "Timezone must not be empty.")
    .max(64, "Timezone must be 64 characters or fewer.")
    .default("UTC")
    .describe(
      "Optional IANA timezone name (for example, 'UTC', 'Asia/Karachi', or 'America/New_York'). Defaults to 'UTC'.",
    ),
});

const getTimeOutputSchema = z.object({
  timezone: z.string(),
  isoUtc: z.string(),
  formatted: z.string(),
});

export function registerGetTimeTool(server: McpServer): void {
  server.registerTool(
    "get_time",
    {
      title: "Get Current Time",
      description:
        "Return the current date and time in UTC or a requested IANA timezone (for example, 'Asia/Karachi' or 'America/New_York'). Use this when the user asks for the current time or timestamp. Does not schedule events or convert historical dates.",
      inputSchema: getTimeInputSchema,
      outputSchema: getTimeOutputSchema,
      annotations: {
        title: "Get Current Time",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ timezone }) => {
      const now = new Date();
      let formatter: Intl.DateTimeFormat;

      try {
        // Validate the IANA timezone via Intl so invalid names return a recoverable tool error.
        formatter = new Intl.DateTimeFormat("en-US", {
          timeZone: timezone,
          year: "numeric",
          month: "short",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
          timeZoneName: "short",
        });
      } catch {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Invalid IANA timezone "${timezone}". Use a valid IANA timezone such as "UTC", "Asia/Karachi", or "America/New_York".`,
            },
          ],
        };
      }

      const formatted = formatter.format(now);
      const isoUtc = now.toISOString();

      return {
        content: [
          {
            type: "text",
            text: `Current time in ${timezone}: ${formatted} (${isoUtc})`,
          },
        ],
        structuredContent: {
          timezone,
          isoUtc,
          formatted,
        },
      };
    },
  );
}
