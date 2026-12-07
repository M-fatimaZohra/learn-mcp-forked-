import { describe, it, expect } from "vitest";

/**
 * Concurrency test for the MCP server with notes tools.
 *
 * This test verifies that our stateless server design works correctly
 * by sending 20 concurrent create_note requests and ensuring no cross-contamination.
 *
 * NOTE: The dev server must be running (npm run dev) before running this test.
 */
describe("MCP Server Stateless Design - Notes Tools", () => {
  const MCP_URL = "http://127.0.0.1:8787/mcp";

  it("should handle 20 concurrent create_note requests without mixing data", async () => {
    // Create 20 concurrent requests, each with a unique note
    const requests = Array.from({ length: 20 }, (_, i) => {
      const noteTitle = `Test Note ${i + 1}`;
      const noteContent = `This is test note number ${i + 1}`;

      // Create an MCP tools/call request for create_note
      const mcpRequest = {
        jsonrpc: "2.0",
        id: i + 1,
        method: "tools/call",
        params: {
          name: "create_note",
          arguments: {
            title: noteTitle,
            content: noteContent,
            tags: [`test`, `concurrent-${i + 1}`],
          },
        },
      };

      // Call the Worker's /mcp endpoint
      return fetch(MCP_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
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

        // Return both the request data and response for verification
        return {
          requestTitle: noteTitle,
          requestContent: noteContent,
          responseText: data.result.content[0].text,
          structuredContent: data.result.structuredContent,
        };
      });
    });

    // Execute all 20 requests concurrently
    const results = await Promise.all(requests);

    // Verify each response contains the correct data
    results.forEach(({ requestTitle, requestContent, responseText, structuredContent }) => {
      // The response text should mention the created note's title
      expect(responseText).toContain(requestTitle);

      // Structured content should match what was sent
      expect(structuredContent).toBeDefined();
      expect(structuredContent.title).toBe(requestTitle);
      expect(structuredContent.content).toBe(requestContent);
      expect(structuredContent.noteId).toMatch(/^note_[a-z0-9]{12}$/);
      expect(structuredContent.tags).toHaveLength(2);
    });

    // Additional verification: ensure we got 20 unique note IDs
    const noteIds = results.map((r) => r.structuredContent.noteId);
    const uniqueIds = new Set(noteIds);
    expect(uniqueIds.size).toBe(20);

    // Log success for visibility
    console.log("✅ All 20 concurrent create_note requests handled correctly!");
    console.log(`✅ Each note received a unique ID`);
    console.log(`✅ No cross-contamination between concurrent requests`);
  });

  it("should list all created notes", async () => {
    const mcpRequest = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "list_notes",
        arguments: {},
      },
    };

    const response = await fetch(MCP_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify(mcpRequest),
    });

    expect(response.ok).toBe(true);

    const text = await response.text();
    const dataMatch = text.match(/data: (.+)/);
    expect(dataMatch).not.toBeNull();

    const data = JSON.parse(dataMatch![1]);

    // Should have structured content with notes array
    expect(data.result.structuredContent).toBeDefined();
    expect(data.result.structuredContent.notes).toBeInstanceOf(Array);
    expect(data.result.structuredContent.count).toBeGreaterThan(0);

    console.log(`✅ list_notes returned ${data.result.structuredContent.count} notes`);
  });

  it("should handle note not found error gracefully", async () => {
    const mcpRequest = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "get_note",
        arguments: {
          noteId: "note_000000000000", // Valid format but doesn't exist
        },
      },
    };

    const response = await fetch(MCP_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify(mcpRequest),
    });

    expect(response.ok).toBe(true);

    const text = await response.text();
    const dataMatch = text.match(/data: (.+)/);
    expect(dataMatch).not.toBeNull();

    const data = JSON.parse(dataMatch![1]);

    // Should return an error with recovery guidance
    expect(data.result.isError).toBe(true);
    expect(data.result.content[0].text).toContain("not found");
    expect(data.result.content[0].text).toContain("list_notes");

    console.log("✅ Not found error includes recovery guidance");
  });
});

/**
 * Resources tests - Step 03
 * Tests that notes are exposed as note://{id} resources
 */
describe("MCP Resources - Notes as Resources", () => {
  const MCP_URL = "http://127.0.0.1:8787/mcp";
  let testNoteId: string;

  it("should create a note for resource testing", async () => {
    const mcpRequest = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "create_note",
        arguments: {
          title: "Resource Test Note",
          content: "This note will be tested as a resource",
          tags: ["test", "resource"],
        },
      },
    };

    const response = await fetch(MCP_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify(mcpRequest),
    });

    expect(response.ok).toBe(true);

    const text = await response.text();
    const dataMatch = text.match(/data: (.+)/);
    expect(dataMatch).not.toBeNull();

    const data = JSON.parse(dataMatch![1]);
    testNoteId = data.result.structuredContent.noteId;

    expect(testNoteId).toMatch(/^note_[a-z0-9]{12}$/);
    console.log(`✅ Created test note: ${testNoteId}`);
  });

  it("should list notes as resources", async () => {
    const mcpRequest = {
      jsonrpc: "2.0",
      id: 2,
      method: "resources/list",
      params: {},
    };

    const response = await fetch(MCP_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify(mcpRequest),
    });

    expect(response.ok).toBe(true);

    const text = await response.text();
    const dataMatch = text.match(/data: (.+)/);
    expect(dataMatch).not.toBeNull();

    const data = JSON.parse(dataMatch![1]);

    // Should have resources array
    expect(data.result.resources).toBeInstanceOf(Array);
    expect(data.result.resources.length).toBeGreaterThan(0);

    // Find our test note in the resources
    const testResource = data.result.resources.find((r: any) =>
      r.uri.includes(testNoteId)
    );

    expect(testResource).toBeDefined();
    expect(testResource.uri).toBe(`note://${testNoteId}`);
    expect(testResource.name).toBe("Resource Test Note");
    expect(testResource.mimeType).toBe("text/markdown");

    console.log(`✅ resources/list returned ${data.result.resources.length} resources`);
    console.log(`✅ Found test note as resource: ${testResource.uri}`);
  });

  it("should read a note by resource URI", async () => {
    const noteUri = `note://${testNoteId}`;

    const mcpRequest = {
      jsonrpc: "2.0",
      id: 3,
      method: "resources/read",
      params: {
        uri: noteUri,
      },
    };

    const response = await fetch(MCP_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify(mcpRequest),
    });

    expect(response.ok).toBe(true);

    const text = await response.text();
    const dataMatch = text.match(/data: (.+)/);
    expect(dataMatch).not.toBeNull();

    const data = JSON.parse(dataMatch![1]);

    // Should have contents array with the note
    expect(data.result.contents).toBeInstanceOf(Array);
    expect(data.result.contents.length).toBe(1);

    const content = data.result.contents[0];
    expect(content.uri).toBe(noteUri);
    expect(content.mimeType).toBe("text/markdown");
    expect(content.text).toContain("Resource Test Note");
    expect(content.text).toContain("This note will be tested as a resource");

    console.log(`✅ resources/read successfully read ${noteUri}`);
    console.log(`✅ Content includes title and body`);
  });

  it("should return error for non-existent resource URI", async () => {
    const mcpRequest = {
      jsonrpc: "2.0",
      id: 4,
      method: "resources/read",
      params: {
        uri: "note://note_000000000000", // Valid format but doesn't exist
      },
    };

    const response = await fetch(MCP_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify(mcpRequest),
    });

    expect(response.ok).toBe(true);

    const text = await response.text();
    const dataMatch = text.match(/data: (.+)/);
    expect(dataMatch).not.toBeNull();

    const data = JSON.parse(dataMatch![1]);

    // Should return an error
    expect(data.error).toBeDefined();
    expect(data.error.message).toContain("not found");

    console.log("✅ Non-existent resource returns proper error");
  });
});

/**
 * Prompts tests - Step 03
 * Tests that summarize_notes prompt is available
 */
describe("MCP Prompts - Summarize Notes", () => {
  const MCP_URL = "http://127.0.0.1:8787/mcp";

  it("should list available prompts", async () => {
    const mcpRequest = {
      jsonrpc: "2.0",
      id: 1,
      method: "prompts/list",
      params: {},
    };

    const response = await fetch(MCP_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify(mcpRequest),
    });

    expect(response.ok).toBe(true);

    const text = await response.text();
    const dataMatch = text.match(/data: (.+)/);
    expect(dataMatch).not.toBeNull();

    const data = JSON.parse(dataMatch![1]);

    // Should have prompts array
    expect(data.result.prompts).toBeInstanceOf(Array);
    expect(data.result.prompts.length).toBeGreaterThan(0);

    // Find summarize_notes prompt
    const summarizePrompt = data.result.prompts.find(
      (p: any) => p.name === "summarize_notes"
    );

    expect(summarizePrompt).toBeDefined();
    expect(summarizePrompt.name).toBe("summarize_notes");
    expect(summarizePrompt.description).toContain("summary");
    expect(summarizePrompt.arguments).toBeInstanceOf(Array);

    // Check for optional tag argument
    const tagArg = summarizePrompt.arguments.find((a: any) => a.name === "tag");
    expect(tagArg).toBeDefined();
    expect(tagArg.required).toBe(false);

    console.log(`✅ prompts/list returned ${data.result.prompts.length} prompt(s)`);
    console.log(`✅ Found summarize_notes with optional tag argument`);
  });

  it("should get the summarize_notes prompt", async () => {
    const mcpRequest = {
      jsonrpc: "2.0",
      id: 2,
      method: "prompts/get",
      params: {
        name: "summarize_notes",
        arguments: {},
      },
    };

    const response = await fetch(MCP_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify(mcpRequest),
    });

    expect(response.ok).toBe(true);

    const text = await response.text();
    const dataMatch = text.match(/data: (.+)/);
    expect(dataMatch).not.toBeNull();

    const data = JSON.parse(dataMatch![1]);

    // Should have messages array
    expect(data.result.messages).toBeInstanceOf(Array);
    expect(data.result.messages.length).toBeGreaterThan(0);

    // Check first message
    const message = data.result.messages[0];
    expect(message.role).toBe("user");
    expect(message.content.type).toBe("text");
    expect(message.content.text).toContain("summary");
    expect(message.content.text).toContain("list_notes");

    console.log("✅ prompts/get returned prompt messages");
    console.log("✅ Messages instruct model to use tools and resources");
  });

  it("should get prompt with tag argument", async () => {
    const mcpRequest = {
      jsonrpc: "2.0",
      id: 3,
      method: "prompts/get",
      params: {
        name: "summarize_notes",
        arguments: {
          tag: "important",
        },
      },
    };

    const response = await fetch(MCP_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify(mcpRequest),
    });

    expect(response.ok).toBe(true);

    const text = await response.text();
    const dataMatch = text.match(/data: (.+)/);
    expect(dataMatch).not.toBeNull();

    const data = JSON.parse(dataMatch![1]);

    // Check message includes the tag
    const message = data.result.messages[0];
    expect(message.content.text).toContain("important");
    expect(message.content.text).toContain("tagged with");

    console.log("✅ Prompt with tag argument customizes message");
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
 * server.registerTool("list_notes", {...}, async () => {...});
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
 * 3. **Data leakage in notes**: When creating 20 notes concurrently, one request's
 *    note data could leak into another request's response due to shared closures.
 *
 * 4. **Worker lifecycle issues**: Cloudflare Workers can be killed and restarted at
 *    any time. With a module-level server, initialization code runs once per Worker
 *    instance lifetime, not per request, which can lead to stale state.
 *
 * 5. **Scaling problems**: Workers run across many isolates globally. A module-level
 *    server creates subtle bugs where different geographic locations have different
 *    server states.
 *
 * 6. **MCP protocol violations**: The MCP 2026-07-28 spec removed protocol sessions
 *    entirely. The protocol is now stateless by design - every request is independent.
 *    A shared server instance violates this principle.
 *
 * 7. **KV storage helps but doesn't fix this**: While notes are stored in Workers KV
 *    (solving cross-Worker persistence), the server instance itself must still be
 *    fresh per request to avoid in-memory state contamination within a single Worker.
 *
 * **Our correct approach:**
 * - Handler created once at module level (holds no request data)
 * - Factory function creates a FRESH server for EVERY request
 * - Each request gets its own isolated server instance
 * - Notes persist in KV (shared across all Worker copies)
 * - No request-specific state persists in memory
 * - Naturally thread-safe and scalable
 *
 * This test proves the stateless design works: 20 concurrent create_note requests
 * each get their correct response with unique note IDs and no cross-contamination.
 */
