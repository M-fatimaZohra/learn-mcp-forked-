/**
 * Type declarations for Cloudflare's agents/mcp/server runtime module
 */
declare module "agents/mcp/server" {
  import { McpServer } from "@modelcontextprotocol/server";

  /**
   * Notification controls for the MCP handler
   */
  export interface ServerNotifier {
    resourcesChanged(): void;
    promptsChanged(): void;
    toolsChanged(): void;
  }

  /**
   * MCP handler with notification support
   */
  export interface McpHandler {
    (request: Request, env: any, ctx: ExecutionContext): Promise<Response>;
    notify: ServerNotifier;
  }

  /**
   * Creates a stateless MCP handler for Cloudflare Workers.
   * The factory function is called for each request to create a fresh server instance.
   */
  export function createMcpHandler(
    factory: () => McpServer
  ): McpHandler;
}
