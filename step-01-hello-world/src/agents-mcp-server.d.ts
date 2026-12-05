/**
 * Type declarations for Cloudflare's agents/mcp/server runtime module
 */
declare module "agents/mcp/server" {
  import { McpServer } from "@modelcontextprotocol/server";

  /**
   * Creates a stateless MCP handler for Cloudflare Workers.
   * The factory function is called for each request to create a fresh server instance.
   */
  export function createMcpHandler(
    factory: () => McpServer
  ): (request: Request, env: any, ctx: ExecutionContext) => Promise<Response>;
}
