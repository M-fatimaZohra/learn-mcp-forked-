import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

/**
 * Factory function that creates a fresh MCP server for each request.
 * This ensures the server is stateless - no data persists between requests.
 */
function createServer() {
  const server = new McpServer({
    name: "learn-mcp-step-01",
    version: "1.0.0",
  });

  // Register the greet tool
  server.registerTool(
    "greet",
    {
      description: "Greet someone by name with a friendly message",
      inputSchema: {
        name: z.string().min(1).describe("The name of the person to greet"),
      },
    },
    async ({ name }) => ({
      content: [
        {
          type: "text",
          text: `Hello, ${name}! Welcome to the MCP world! 👋`,
        },
      ],
    })
  );

  // Register the get_time tool
  server.registerTool(
    "get_time",
    {
      description:
        "Get the current time, optionally in a specific IANA timezone (e.g., 'America/New_York', 'Europe/London', 'Asia/Tokyo'). Defaults to UTC if no timezone is provided.",
      inputSchema: {
        timezone: z
          .string()
          .optional()
          .describe("IANA timezone identifier (optional, defaults to UTC)"),
      },
    },
    async ({ timezone }) => {
      const tz = timezone || "UTC";

      try {
        const now = new Date();
        const timeString = now.toLocaleString("en-US", {
          timeZone: tz,
          dateStyle: "full",
          timeStyle: "long",
        });

        return {
          content: [
            {
              type: "text",
              text: `The current time in ${tz} is: ${timeString}`,
            },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `Error: Invalid timezone "${tz}". Please use a valid IANA timezone identifier (e.g., 'America/New_York', 'Europe/London', 'Asia/Tokyo').`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  return server;
}

/**
 * MCP handler created once at module level.
 * Calls the factory to build a fresh server for every request.
 */
const mcpHandler = createMcpHandler(createServer);

/**
 * Cloudflare Workers fetch handler
 * Routes /mcp requests to the MCP handler
 */
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // Route /mcp to the MCP handler
    if (url.pathname === "/mcp") {
      return mcpHandler(request, env, ctx);
    }

    // Default response for other routes
    return new Response(
      JSON.stringify({
        message: "learn-mcp-step-01",
        endpoints: {
          mcp: "/mcp",
        },
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }
    );
  },
} satisfies ExportedHandler<Env>;
