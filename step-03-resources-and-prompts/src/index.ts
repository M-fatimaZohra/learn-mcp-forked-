import { createMcpHandler } from "agents/mcp/server";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { z } from "zod";
import { env } from "cloudflare:workers";

/**
 * Note data structure
 */
interface Note {
  noteId: string;
  title: string;
  content: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

/**
 * Generate a random 12-character lowercase alphanumeric ID
 */
function generateId(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "";
  for (let i = 0; i < 12; i++) {
    id += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return id;
}

/**
 * HOW TOOL ANNOTATIONS WORK IN CLAUDE AND CHATGPT
 *
 * Annotations tell the host (Claude Desktop, claude.ai, ChatGPT) about tool behavior,
 * enabling smarter permission handling and better UX.
 *
 * readOnlyHint: true
 * - Indicates the tool has no side effects (reads data, doesn't change anything)
 * - Claude Desktop / claude.ai: May auto-approve these tools without asking
 * - ChatGPT: Can batch multiple read-only calls together
 * - Use for: list_notes, get_note (they only read from KV)
 *
 * destructiveHint: true
 * - Indicates the tool permanently changes or deletes data
 * - Claude Desktop / claude.ai: Shows warning dialog before calling
 * - ChatGPT: Requires explicit user confirmation
 * - Use for: delete_note (irreversible deletion)
 * - Required for Anthropic Directory submission
 *
 * idempotentHint: true
 * - Indicates calling the tool multiple times with same input produces same result
 * - Hosts may automatically retry on network errors
 * - Use for: list_notes (always returns same data), get_note (same note),
 *   delete_note (deleting twice = same result)
 * - Don't use for: create_note (generates new ID each time)
 *
 * openWorldHint: true (not used in this step)
 * - Indicates the tool makes external API calls or network requests
 * - Hosts may show network activity indicator
 *
 * Best Practice:
 * - Set annotations on EVERY tool (required for Directory listing)
 * - Be accurate - wrong hints break user trust
 * - Read-only tools should NEVER modify data, even indirectly
 */

/**
 * WHY WORKERS KV INSTEAD OF MEMORY?
 *
 * Cloudflare Workers are stateless and distributed:
 * - Multiple copies run simultaneously across the globe
 * - Load balancing means each request may hit a different copy
 * - No shared memory between copies
 * - Anything stored in a Worker's memory disappears when that copy is recycled
 *
 * Example failure scenario with memory storage:
 * 1. User creates a note → Request A hits Worker copy in Singapore
 * 2. Note stored in Singapore copy's memory
 * 3. User lists notes → Request B hits Worker copy in London
 * 4. London copy has no memory of the Singapore copy's data
 * 5. Result: Note appears to vanish!
 *
 * Workers KV solves this:
 * - All Worker copies read from the same KV namespace
 * - Data persists across requests and locations
 * - Eventually consistent (changes propagate globally within ~60 seconds)
 * - Perfect for notes and config data
 *
 * HOW TO SET UP KV NAMESPACE:
 * 1. Create namespace: npx wrangler kv namespace create NOTES
 * 2. Copy the ID from output
 * 3. Add to wrangler.toml:
 *    [[kv_namespaces]]
 *    binding = "NOTES"
 *    id = "your-namespace-id-here"
 * 4. Access in code: env.NOTES.get(), env.NOTES.put(), env.NOTES.delete()
 */

/**
 * Factory function that creates a fresh MCP server for each request.
 * This ensures the server is stateless - no data persists between requests.
 * Uses cloudflare:workers env to access bindings (KV, D1, etc.)
 */
function createServer() {
  const server = new McpServer({
    name: "learn-mcp-step-03",
    version: "1.0.0",
  });

  // ============================================================================
  // NOTES TOOLS - Production notes system with Workers KV storage
  // ============================================================================

  /**
   * list_notes - List all notes with metadata
   * Read-only tool that returns note IDs, titles, and timestamps
   */
  server.registerTool(
    "list_notes",
    {
      description:
        "List all notes with their IDs, titles, and timestamps. Returns up to 100 most recent notes sorted by creation date (newest first). Use get_note to read a specific note's full content.",
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async (_) => {
      try {
        // List all note keys from KV (prefix: "note:")
        const list = await env.NOTES.list({ prefix: "note:" });

        if (list.keys.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: "No notes found. Use create_note to create your first note.",
              },
            ],
            structuredContent: {
              notes: [],
              count: 0,
            },
          };
        }

        // Fetch metadata for all notes
        const notes = await Promise.all(
          list.keys.map(async (key: { name: string }) => {
            try {
              const noteData = await env.NOTES.get(key.name, "json");
              return noteData as Note | null;
            } catch (error) {
              // If individual note fetch fails, log and continue
              console.error(`Failed to fetch note ${key.name}:`, error);
              return null;
            }
          })
        );

        // Filter out any nulls and sort by creation date (newest first)
        const validNotes = notes
          .filter((note): note is Note => note !== null)
          .sort((a: Note, b: Note) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          )
          .slice(0, 100); // Limit to 100 most recent

        const notesList = validNotes.map((note: Note) => ({
          noteId: note.noteId,
          title: note.title,
          createdAt: note.createdAt,
          updatedAt: note.updatedAt,
        }));

        const skippedCount = notes.length - validNotes.length;
        const statusNote = skippedCount > 0
          ? ` (${skippedCount} corrupted note${skippedCount === 1 ? "" : "s"} skipped)`
          : "";

        return {
          content: [
            {
              type: "text",
              text: `Found ${notesList.length} note${notesList.length === 1 ? "" : "s"}${statusNote}:\n\n${notesList
                .map((n) => `- ${n.title} (ID: ${n.noteId})`)
                .join("\n")}`,
            },
          ],
          structuredContent: {
            notes: notesList,
            count: notesList.length,
            skippedCount,
          },
        };
      } catch (error) {
        // Comprehensive error handling with specific guidance
        const errorMessage = error instanceof Error ? error.message : "Unknown error";

        // Network/connectivity errors
        if (errorMessage.includes("network") || errorMessage.includes("timeout")) {
          return {
            content: [
              {
                type: "text",
                text: `Network error while listing notes: ${errorMessage}. This is usually temporary. Wait a moment and try list_notes again.`,
              },
            ],
            isError: true,
          };
        }

        // KV service errors
        if (errorMessage.includes("KV") || errorMessage.includes("namespace")) {
          return {
            content: [
              {
                type: "text",
                text: `KV storage error: ${errorMessage}. The notes database may be temporarily unavailable. Try again in a few seconds, or contact support if this persists.`,
              },
            ],
            isError: true,
          };
        }

        // Generic fallback
        return {
          content: [
            {
              type: "text",
              text: `Error listing notes: ${errorMessage}. Try again, or use create_note to add a new note if you need to continue working.`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  /**
   * get_note - Retrieve a specific note by ID
   * Read-only tool that returns full note content
   */
  server.registerTool(
    "get_note",
    {
      description:
        "Get a specific note's full content by its ID. Returns the note's title, content, tags, and timestamps. Use list_notes first to see available note IDs.",
      inputSchema: z.object({
        noteId: z
          .string()
          .regex(/^note_[a-z0-9]{12}$/)
          .describe("Note ID from list_notes (format: note_xxxxxxxxxxxx)"),
      }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async ({ noteId }) => {
      try {
        const noteData = await env.NOTES.get(`note:${noteId}`, "json");

        if (!noteData) {
          return {
            content: [
              {
                type: "text",
                text: `Note "${noteId}" not found. It may have been deleted or the ID may be incorrect. Use list_notes to see all available notes and their IDs.`,
              },
            ],
            isError: true,
          };
        }

        const note = noteData as Note;

        // Validate note structure
        if (!note.noteId || !note.title) {
          return {
            content: [
              {
                type: "text",
                text: `Note "${noteId}" exists but appears corrupted (missing required fields). The note may need to be recreated. Use delete_note to remove it, then create_note to recreate it.`,
              },
            ],
            isError: true,
          };
        }

        return {
          content: [
            {
              type: "text",
              text: `# ${note.title}\n\n${note.content || "(No content)"}\n\n---\nCreated: ${note.createdAt}\nUpdated: ${note.updatedAt}${note.tags?.length ? `\nTags: ${note.tags.join(", ")}` : ""}`,
            },
          ],
          structuredContent: note,
        };
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "Unknown error";

        // Invalid note ID format
        if (errorMessage.includes("validation") || errorMessage.includes("format")) {
          return {
            content: [
              {
                type: "text",
                text: `Invalid note ID format "${noteId}". Note IDs must be in format note_xxxxxxxxxxxx (12 lowercase letters/numbers). Use list_notes to find valid note IDs.`,
              },
            ],
            isError: true,
          };
        }

        // Network errors
        if (errorMessage.includes("network") || errorMessage.includes("timeout")) {
          return {
            content: [
              {
                type: "text",
                text: `Network error retrieving note "${noteId}": ${errorMessage}. This is usually temporary. Wait a moment and try get_note again with the same ID.`,
              },
            ],
            isError: true,
          };
        }

        // KV storage errors
        if (errorMessage.includes("KV") || errorMessage.includes("storage")) {
          return {
            content: [
              {
                type: "text",
                text: `Storage error retrieving note "${noteId}": ${errorMessage}. The notes database may be temporarily unavailable. Try again in a few seconds.`,
              },
            ],
            isError: true,
          };
        }

        // JSON parsing errors
        if (errorMessage.includes("JSON") || errorMessage.includes("parse")) {
          return {
            content: [
              {
                type: "text",
                text: `Note "${noteId}" exists but is corrupted (invalid data format). Use delete_note to remove it, then create_note to recreate it with valid data.`,
              },
            ],
            isError: true,
          };
        }

        // Generic fallback
        return {
          content: [
            {
              type: "text",
              text: `Error retrieving note "${noteId}": ${errorMessage}. Use list_notes to verify the note ID exists, or try again if this was a temporary issue.`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  /**
   * create_note - Create a new note
   * Write tool with validation and ID generation
   */
  server.registerTool(
    "create_note",
    {
      description:
        "Create a new note with a title and optional content and tags. Returns the created note's ID. The note is stored permanently until deleted with delete_note.",
      inputSchema: z.object({
        title: z
          .string()
          .min(1)
          .max(200)
          .describe("Note title (required, 1-200 characters)"),
        content: z
          .string()
          .max(10000)
          .optional()
          .describe("Note content (optional, max 10,000 characters)"),
        tags: z
          .array(z.string().min(1).max(50))
          .max(10)
          .optional()
          .describe("Tags for organizing notes (optional, max 10 tags, each max 50 chars)"),
      }),
      annotations: {
        readOnlyHint: false,
        idempotentHint: false,
      },
    },
    async ({ title, content, tags }) => {
      try {
        // Validate input before processing
        if (!title || title.trim().length === 0) {
          return {
            content: [
              {
                type: "text",
                text: "Note title cannot be empty. Provide a title between 1 and 200 characters and try create_note again.",
              },
            ],
            isError: true,
          };
        }

        if (title.length > 200) {
          return {
            content: [
              {
                type: "text",
                text: `Note title is too long (${title.length} characters). Maximum is 200 characters. Shorten the title and try create_note again.`,
              },
            ],
            isError: true,
          };
        }

        if (content && content.length > 10000) {
          return {
            content: [
              {
                type: "text",
                text: `Note content is too long (${content.length} characters). Maximum is 10,000 characters. Reduce the content length and try create_note again.`,
              },
            ],
            isError: true,
          };
        }

        if (tags && tags.length > 10) {
          return {
            content: [
              {
                type: "text",
                text: `Too many tags (${tags.length}). Maximum is 10 tags per note. Remove some tags and try create_note again.`,
              },
            ],
            isError: true,
          };
        }

        if (tags && tags.some(tag => tag.length > 50)) {
          const longTag = tags.find(tag => tag.length > 50);
          return {
            content: [
              {
                type: "text",
                text: `Tag "${longTag?.substring(0, 20)}..." is too long (${longTag?.length} characters). Maximum is 50 characters per tag. Shorten your tags and try create_note again.`,
              },
            ],
            isError: true,
          };
        }

        // Generate a unique note ID
        const noteId = `note_${generateId()}`;
        const now = new Date().toISOString();

        const note = {
          noteId,
          title,
          content: content || "",
          tags: tags || [],
          createdAt: now,
          updatedAt: now,
        };

        // Store in KV with error handling
        try {
          await env.NOTES.put(`note:${noteId}`, JSON.stringify(note));
        } catch (putError) {
          const putErrorMessage = putError instanceof Error ? putError.message : "Unknown error";

          // Storage quota errors
          if (putErrorMessage.includes("quota") || putErrorMessage.includes("limit")) {
            return {
              content: [
                {
                  type: "text",
                  text: `Storage quota exceeded: ${putErrorMessage}. You may have too many notes. Use list_notes to review existing notes, then delete_note to remove old ones before creating new notes.`,
                },
              ],
              isError: true,
            };
          }

          // Network errors during write
          if (putErrorMessage.includes("network") || putErrorMessage.includes("timeout")) {
            return {
              content: [
                {
                  type: "text",
                  text: `Network error while saving note: ${putErrorMessage}. The note was not created. Wait a moment and try create_note again with the same details.`,
                },
              ],
              isError: true,
            };
          }

          // Generic write error
          throw putError; // Re-throw to outer catch
        }

        // Notify clients that the resource list has changed
        mcpHandler.notify.resourcesChanged();

        return {
          content: [
            {
              type: "text",
              text: `Created note "${title}" with ID: ${noteId}. Use get_note with this ID to view it, or list_notes to see all notes.`,
            },
          ],
          structuredContent: note,
        };
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "Unknown error";

        // KV service errors
        if (errorMessage.includes("KV") || errorMessage.includes("namespace")) {
          return {
            content: [
              {
                type: "text",
                text: `KV storage error: ${errorMessage}. The notes database may be temporarily unavailable. Try create_note again in a few seconds with the same details.`,
              },
            ],
            isError: true,
          };
        }

        // JSON serialization errors
        if (errorMessage.includes("JSON") || errorMessage.includes("serialize")) {
          return {
            content: [
              {
                type: "text",
                text: `Data serialization error: ${errorMessage}. This may be due to invalid characters in the title, content, or tags. Try simplifying your input and create_note again.`,
              },
            ],
            isError: true,
          };
        }

        // Generic fallback
        return {
          content: [
            {
              type: "text",
              text: `Error creating note: ${errorMessage}. The note was not saved. Verify your input is valid and try create_note again. If this persists, try with simpler content first.`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  /**
   * delete_note - Delete a note permanently
   * Destructive tool requiring confirmation
   */
  server.registerTool(
    "delete_note",
    {
      description:
        "Permanently delete a note by its ID. This action cannot be undone. Use list_notes to find the note ID first.",
      inputSchema: z.object({
        noteId: z
          .string()
          .regex(/^note_[a-z0-9]{12}$/)
          .describe("Note ID to delete (format: note_xxxxxxxxxxxx)"),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
      },
    },
    async ({ noteId }) => {
      try {
        // Validate note ID format
        if (!noteId.match(/^note_[a-z0-9]{12}$/)) {
          return {
            content: [
              {
                type: "text",
                text: `Invalid note ID format "${noteId}". Note IDs must be in format note_xxxxxxxxxxxx (12 lowercase letters/numbers). Use list_notes to find valid note IDs.`,
              },
            ],
            isError: true,
          };
        }

        // Check if note exists first
        let noteData;
        try {
          noteData = await env.NOTES.get(`note:${noteId}`, "json");
        } catch (getError) {
          const getErrorMessage = getError instanceof Error ? getError.message : "Unknown error";

          if (getErrorMessage.includes("network") || getErrorMessage.includes("timeout")) {
            return {
              content: [
                {
                  type: "text",
                  text: `Network error while checking note "${noteId}": ${getErrorMessage}. Cannot verify if the note exists. Wait a moment and try delete_note again.`,
                },
              ],
              isError: true,
            };
          }

          throw getError; // Re-throw to outer catch
        }

        if (!noteData) {
          return {
            content: [
              {
                type: "text",
                text: `Note "${noteId}" not found - it may have already been deleted or never existed. Use list_notes to see existing notes that can be deleted.`,
              },
            ],
            isError: true,
          };
        }

        const note = noteData as Note;

        // Validate note structure before deletion
        if (!note.noteId || !note.title) {
          // Note is corrupted, but we should still try to delete it
          console.warn(`Deleting corrupted note ${noteId}`);
        }

        // Delete the note
        try {
          await env.NOTES.delete(`note:${noteId}`);
        } catch (deleteError) {
          const deleteErrorMessage = deleteError instanceof Error ? deleteError.message : "Unknown error";

          // Network errors during delete
          if (deleteErrorMessage.includes("network") || deleteErrorMessage.includes("timeout")) {
            return {
              content: [
                {
                  type: "text",
                  text: `Network error while deleting note "${noteId}": ${deleteErrorMessage}. The note may or may not have been deleted. Use list_notes to check if it still exists, then try delete_note again if needed.`,
                },
              ],
              isError: true,
            };
          }

          // KV service errors during delete
          if (deleteErrorMessage.includes("KV") || deleteErrorMessage.includes("storage")) {
            return {
              content: [
                {
                  type: "text",
                  text: `Storage error while deleting note "${noteId}": ${deleteErrorMessage}. The notes database may be temporarily unavailable. Try delete_note again in a few seconds.`,
                },
              ],
              isError: true,
            };
          }

          throw deleteError; // Re-throw to outer catch
        }

        // Notify clients that the resource list has changed
        mcpHandler.notify.resourcesChanged();

        return {
          content: [
            {
              type: "text",
              text: `Successfully deleted note "${note.title}" (${noteId}). Use list_notes to see remaining notes, or create_note to add a new note.`,
            },
          ],
          structuredContent: {
            noteId,
            title: note.title,
            deletedAt: new Date().toISOString(),
          },
        };
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "Unknown error";

        // Permission/authorization errors
        if (errorMessage.includes("permission") || errorMessage.includes("unauthorized")) {
          return {
            content: [
              {
                type: "text",
                text: `Permission error: ${errorMessage}. You may not have permission to delete notes. Contact your administrator if this persists.`,
              },
            ],
            isError: true,
          };
        }

        // KV service errors
        if (errorMessage.includes("KV") || errorMessage.includes("namespace")) {
          return {
            content: [
              {
                type: "text",
                text: `KV storage error: ${errorMessage}. The notes database may be temporarily unavailable. Try delete_note again in a few seconds with the same ID.`,
              },
            ],
            isError: true,
          };
        }

        // Network errors
        if (errorMessage.includes("network") || errorMessage.includes("timeout")) {
          return {
            content: [
              {
                type: "text",
                text: `Network error: ${errorMessage}. Cannot complete the deletion. Wait a moment and try delete_note again with ID "${noteId}".`,
              },
            ],
            isError: true,
          };
        }

        // Generic fallback
        return {
          content: [
            {
              type: "text",
              text: `Error deleting note "${noteId}": ${errorMessage}. The note may still exist. Use list_notes to check, then try delete_note again if needed. If this persists, the note may be corrupted - contact support.`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // ============================================================================
  // RESOURCES - Expose notes as note://{id} URIs
  // ============================================================================

  /**
   * RESOURCES IN MCP SDK v2 WITH CLOUDFLARE'S STATELESS HANDLER
   *
   * When you register a resource with ResourceTemplate, the SDK automatically handles:
   * - resources/list: Lists all resources matching the template
   * - resources/read: Reads a specific resource by URI
   *
   * The list callback (second parameter of ResourceTemplate) provides the list of resources.
   * The read callback (last parameter of registerResource) handles reading individual resources.
   */
  server.registerResource(
    "note",
    new ResourceTemplate(
      "note://{id}",
      {
        // List callback: returns all notes as resources
        list: async () => {
          try {
            const list = await env.NOTES.list({ prefix: "note:" });

            if (list.keys.length === 0) {
              return { resources: [] };
            }

            // Fetch all notes to build resource list
            const notes = await Promise.all(
              list.keys.map(async (key: { name: string }) => {
                try {
                  const noteData = await env.NOTES.get(key.name, "json");
                  return noteData as Note | null;
                } catch (error) {
                  console.error(`Failed to fetch note ${key.name}:`, error);
                  return null;
                }
              })
            );

            // Build resource references for the list
            const resources = notes
              .filter((note): note is Note => note !== null)
              .map((note: Note) => ({
                uri: `note://${note.noteId}`,
                name: note.title,
                description: `Created ${new Date(note.createdAt).toLocaleDateString()}${
                  note.tags?.length ? ` • Tags: ${note.tags.join(", ")}` : ""
                }`,
                mimeType: "text/markdown",
              }));

            return { resources };
          } catch (error) {
            console.error("Error listing note resources:", error);
            return { resources: [] };
          }
        },
      }
    ),
    {
      title: "Note",
      description: "A note by its ID",
      mimeType: "text/markdown",
    },
    // Read callback: returns the content of a specific note
    async (uri, variables) => {
      try {
        // Extract the {id} variable from the URI template
        const noteId = variables.id as string;

        // Validate note ID format
        if (!noteId.match(/^note_[a-z0-9]{12}$/)) {
          throw new Error(`Invalid note ID format: ${noteId}. Expected format: note_xxxxxxxxxxxx`);
        }

        // Fetch note from KV
        const noteData = await env.NOTES.get(`note:${noteId}`, "json");

        if (!noteData) {
          throw new Error(`Note not found: ${noteId}`);
        }

        const note = noteData as Note;

        // Return note as markdown resource
        const markdown = `# ${note.title}\n\n${note.content || "(No content)"}\n\n---\n**Created:** ${note.createdAt}\n**Updated:** ${note.updatedAt}${
          note.tags?.length ? `\n**Tags:** ${note.tags.join(", ")}` : ""
        }`;

        return {
          contents: [
            {
              uri: uri.href,
              mimeType: "text/markdown",
              text: markdown,
            },
          ],
        };
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "Unknown error";
        throw new Error(`Failed to read note resource: ${errorMessage}`);
      }
    }
  );

  // ============================================================================
  // PROMPTS - Ready-made message templates for common tasks
  // ============================================================================

  /**
   * summarize_notes - A prompt template for summarizing notes
   *
   * Prompts are user-controlled: a person picks them from a menu (often a slash menu),
   * optionally provides arguments, and the prompt's messages are injected into the conversation.
   *
   * Unlike tools (model-controlled) or resources (app-controlled), prompts let users
   * start common tasks with pre-written instructions.
   */
  server.registerPrompt(
    "summarize_notes",
    {
      description: "Generate a summary of your notes, optionally filtered by tag",
      argsSchema: z.object({
        tag: z
          .string()
          .optional()
          .describe("Optional: filter notes by this tag before summarizing"),
      }),
    },
    async ({ tag }) => {
      // Build the prompt messages that will be injected into the conversation
      const messages = [];

      if (tag) {
        messages.push({
          role: "user" as const,
          content: {
            type: "text" as const,
            text: `Please create a summary of all my notes tagged with "${tag}". Use the list_notes tool to find notes, then use get_note or the note:// resources to read their content. Group related topics together and highlight key points.`,
          },
        });
      } else {
        messages.push({
          role: "user" as const,
          content: {
            type: "text" as const,
            text: `Please create a summary of all my notes. Use the list_notes tool to get the list of notes, then use get_note or the note:// resources to read their content. Organize the summary by topic and highlight the most important information.`,
          },
        });
      }

      return {
        messages,
      };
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
        message: "learn-mcp-step-03",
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
