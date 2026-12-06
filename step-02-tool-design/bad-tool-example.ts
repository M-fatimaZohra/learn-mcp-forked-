/**
 * BAD TOOL DESIGN EXAMPLE
 *
 * This file demonstrates POOR tool design practices.
 * DO NOT use this code - it's here only to show what NOT to do.
 *
 * Compare this with the good implementation in src/index.ts
 */

import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { env } from "cloudflare:workers";

/**
 * ❌ BAD EXAMPLE: Vague name, loose schema, minimal description
 *
 * Problems with this tool:
 * 1. Name "notes" is vague - is it listing? getting? managing?
 * 2. No description of what it actually does
 * 3. Loose schema - accepts any string for action and id
 * 4. No validation on inputs
 * 5. No annotations (readOnlyHint, destructiveHint, etc.)
 * 6. Poor error messages with no recovery guidance
 * 7. No structured output
 */
function registerBadTool(server: McpServer) {
  server.registerTool(
    "notes", // ❌ Vague name - what action does this perform?
    {
      description: "Manage notes", // ❌ Too vague - manage how?
      inputSchema: z.object({
        action: z.string(), // ❌ No enum - accepts any string
        id: z.string().optional(), // ❌ No format validation
        title: z.string().optional(), // ❌ No min/max length
        content: z.string().optional(), // ❌ Could be 1GB of text
        tags: z.array(z.string()).optional(), // ❌ No array or item limits
      }),
      // ❌ No annotations at all!
    },
    async ({ action, id, title, content, tags }) => {
      try {
        // ❌ No input validation before processing

        if (action === "list") {
          const list = await env.NOTES.list({ prefix: "note:" });
          const notes = await Promise.all(
            list.keys.map(async (key: { name: string }) => {
              return await env.NOTES.get(key.name, "json");
            })
          );

          // ❌ Returns raw JSON dump, no formatting
          // ❌ No structured output
          // ❌ Could return megabytes of data
          return {
            content: [{
              type: "text",
              text: JSON.stringify(notes),
            }],
          };
        }

        if (action === "get") {
          if (!id) {
            // ❌ Error message doesn't say what to do next
            return {
              content: [{ type: "text", text: "No ID" }],
              isError: true,
            };
          }

          const note = await env.NOTES.get(`note:${id}`, "json");

          if (!note) {
            // ❌ Dead-end error with no guidance
            return {
              content: [{ type: "text", text: "Not found" }],
              isError: true,
            };
          }

          // ❌ No structured output
          return {
            content: [{ type: "text", text: JSON.stringify(note) }],
          };
        }

        if (action === "create") {
          // ❌ No validation of title/content length
          const noteId = `note_${Math.random().toString(36).substring(7)}`; // ❌ Inconsistent ID format

          const note = { noteId, title, content, tags };
          await env.NOTES.put(`note:${noteId}`, JSON.stringify(note));

          // ❌ Just returns ID with no context
          return {
            content: [{ type: "text", text: noteId }],
          };
        }

        if (action === "delete") {
          // ❌ No confirmation that note existed
          // ❌ No validation of ID format
          await env.NOTES.delete(`note:${id}`);

          // ❌ Generic success message
          return {
            content: [{ type: "text", text: "Deleted" }],
          };
        }

        // ❌ Falls through with no error for invalid action
        return {
          content: [{ type: "text", text: "Unknown action" }],
          isError: true,
        };

      } catch (error) {
        // ❌ Generic error with no specifics or recovery guidance
        return {
          content: [{ type: "text", text: "Error occurred" }],
          isError: true,
        };
      }
    }
  );
}

/**
 * WHY THIS DESIGN IS BAD:
 *
 * 1. MODEL CONFUSION
 *    - Vague name "notes" doesn't tell model what action it performs
 *    - Model has to guess whether to use this for listing, creating, or deleting
 *    - Multiple actions in one tool means different operations share same schema
 *
 * 2. UNSAFE PERMISSIONS
 *    - No annotations means host can't distinguish safe reads from dangerous deletes
 *    - User gets prompted for every call, even harmless list operations
 *    - Or worse: destructive deletes happen without confirmation
 *
 * 3. SCHEMA PROBLEMS
 *    - Accepts any string for "action" - typos become runtime errors
 *    - No validation of ID format, title length, content size, tag count
 *    - Could accept 1GB of content and crash the Worker
 *
 * 4. POOR ERROR MESSAGES
 *    - "Not found" - what wasn't found? What should user do?
 *    - "Error occurred" - what error? How to fix it?
 *    - Model has nowhere to go after these errors
 *
 * 5. BAD OUTPUT FORMAT
 *    - Raw JSON dumps are hard for model to parse
 *    - No structured output means UIs can't render nicely
 *    - Returns "Deleted" with no context about what was deleted
 *
 * 6. SCALABILITY ISSUES
 *    - Lists ALL notes with full content - could be megabytes
 *    - No pagination, no limits
 *    - Wastes tokens and may hit context limits
 *
 * COMPARE WITH GOOD DESIGN (src/index.ts):
 * - 4 separate tools: list_notes, get_note, create_note, delete_note
 * - Clear action verbs in names
 * - Tight schemas with validation
 * - Proper annotations for each tool's safety level
 * - Recoverable errors with next-step guidance
 * - Structured output + human-readable text
 * - Pagination and limits
 */

export { registerBadTool };
