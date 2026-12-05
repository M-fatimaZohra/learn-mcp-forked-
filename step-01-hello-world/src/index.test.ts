import { describe, it, expect } from "vitest";

/**
 * Concurrency test for the MCP server.
 *
 * This test verifies that our stateless server design works correctly
 * by sending 20 concurrent requests and ensuring no cross-contamination.
 *
 * NOTE: The dev server must be running (npm run dev) before running this test.
 */
describe("MCP Server Stateless Design", () => {
  const MCP_URL = "http://127.0.0.1:8787/mcp";

  it("should handle 20 concurrent greet requests without mixing responses", async () => {
    // Create 20 concurrent requests, each with a unique name
    const requests = Array.from({ length: 20 }, (_, i) => {
      const name = `User${i + 1}`;

      // Create an MCP tools/call request
      const mcpRequest = {
        jsonrpc: "2.0",
        id: i + 1,
        method: "tools/call",
        params: {
          name: "greet",
          arguments: { name },
        },
      };

      // Call the Worker's /mcp endpoint
      return fetch(MCP_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json, text/event-stream",
        },
        body: JSON.stringify(mcpRequest),
      }).then(async (response) => {
        expect(response.ok).toBe(true);

        // Parse the Server-Sent Events response
        const text = await response.text();

        // Extract the JSON data from the SSE format
        // Format: "event: message\ndata: {...}\n\n"
        const dataMatch = text.match(/data: (.+)/);
        expect(dataMatch).not.toBeNull();

        const data = JSON.parse(dataMatch![1]);

        // Return both the request name and response for verification
        return {
          requestName: name,
          responseText: data.result.content[0].text,
        };
      });
    });

    // Execute all 20 requests concurrently
    const results = await Promise.all(requests);

    // Verify each response contains the correct name
    results.forEach(({ requestName, responseText }) => {
      // The response should contain the exact name that was sent
      expect(responseText).toContain(requestName);

      // Example expected format: "Hello, User1! Welcome to the MCP world! 👋"
      expect(responseText).toMatch(new RegExp(`Hello, ${requestName}!`));
    });

    // Additional verification: ensure we got 20 unique responses
    const uniqueResponses = new Set(results.map((r) => r.responseText));
    expect(uniqueResponses.size).toBe(20);

    // Log success for visibility
    console.log("✅ All 20 concurrent requests handled correctly!");
    console.log(`✅ Each response matched its input name`);
  });
});

/**
 * EXPLANATION: What would break if McpServer were created at module level?
 *
 * If we moved the McpServer creation outside the factory function like this:
 *
 * ```typescript
 * // ❌ WRONG - Module-level server instance
 * const server = new McpServer({ name: "...", version: "..." });
 * server.registerTool("greet", {...}, async ({ name }) => {...});
 * const mcpHandler = createMcpHandler(() => server);
 * ```
 *
 * Problems that would occur:
 *
 * 1. **Shared state across requests**: All requests would share the same McpServer
 *    instance. Any state stored in the server (tool handlers, internal buffers,
 *    connection state) would be shared.
 *
 * 2. **Request contamination**: If tool handlers stored any per-request data in
 *    closures or the server instance, concurrent requests could see each other's data.
 *
 * 3. **Worker lifecycle issues**: Cloudflare Workers can be killed and restarted at
 *    any time. With a module-level server, initialization code runs once per Worker
 *    instance lifetime, not per request, which can lead to stale state.
 *
 * 4. **Scaling problems**: Workers run across many isolates globally. A module-level
 *    server creates subtle bugs where different geographic locations have different
 *    server states.
 *
 * 5. **MCP protocol violations**: The MCP 2026-07-28 spec removed protocol sessions
 *    entirely. The protocol is now stateless by design - every request is independent.
 *    A shared server instance violates this principle.
 *
 * **Our correct approach:**
 * - Handler created once at module level (holds no request data)
 * - Factory function creates a FRESH server for EVERY request
 * - Each request gets its own isolated server instance
 * - No state persists between requests
 * - Naturally thread-safe and scalable
 *
 * This test proves the stateless design works: 20 concurrent requests each get
 * their correct response with no cross-contamination.
 */
