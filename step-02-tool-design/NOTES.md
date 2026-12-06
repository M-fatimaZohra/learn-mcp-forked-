# Step 02: Designing Good Tools - Notes

**Live MCP Server URL:**
```
https://learn-mcp-step-02.deploy-mcp-ai.workers.dev/mcp
```

---

## What I Built

A production-quality notes system using Workers KV storage with 4 well-designed MCP tools:

- **list_notes** - Lists all notes with IDs, titles, and timestamps (read-only)
- **get_note** - Retrieves a specific note's full content by ID (read-only)
- **create_note** - Creates a new note with title, content, and tags
- **delete_note** - Permanently deletes a note (destructive, requires confirmation)

Each tool follows MCP best practices:
- Clear action verb names (not vague like "notes")
- Complete descriptions that say what they do, return, and don't do
- Tight input schemas with min/max limits, regex patterns, and `.describe()` on every field
- Both text content AND structured output for UIs
- Proper annotations (readOnlyHint, destructiveHint, idempotentHint)
- Comprehensive error handling with specific recovery guidance for every error type

---

## Why Workers KV Instead of Memory

Cloudflare Workers are stateless and distributed:
- Multiple Worker copies run simultaneously across the globe
- Each request may hit a different copy
- No shared memory between copies
- Data stored in memory would vanish when the next request hits a different Worker

Workers KV solves this by providing a shared key-value store that all Worker copies can access. Notes persist across requests and locations.

---

## Key Design Decisions

### 1. Four Separate Tools (Not One)
Instead of a single "manage_notes" tool with an action parameter, I split operations into separate tools. This allows:
- Different annotations for reads vs. destructive operations
- Better tool selection by Claude (clear action verbs)
- Host can auto-approve safe reads, warn on deletes

### 2. Structured Output Everywhere
Every tool returns both:
- **Text content** - Human-readable for Claude to read
- **structuredContent** - JSON data for UIs/widgets to render

### 3. Error-Specific Fallbacks
Each error type (network, storage, validation, quota) gets its own error message with specific recovery guidance. No dead-end errors.

### 4. Stateless Server Pattern
Using `createMcpHandler` with a factory function ensures a fresh server instance per request, preventing any cross-request state contamination.

---

## Tools Created

### Comparison Files
- **bad-tool-example.ts** - Demonstrates poor tool design (vague name, loose schema, minimal description)
- **TOOL-DESIGN-COMPARISON.md** - Side-by-side comparison explaining why good design works better

### Tests
- **src/index.test.ts** - Concurrency tests for 20 simultaneous create_note requests, verifying stateless design

---

## Testing Results

✅ **Thunder Client**: All 7 tests passed
✅ **Claude**: All tools work correctly, destructive warning shown for delete
✅ **ChatGPT**: All tools work correctly

---

## Reflection

### What I Learned

something amazing about benefits of MCP, before i merely use it to provide context to AI like apps with their opensource documentation and context 7. but now i experience i can use MCP to edit my data with CURD style operation without needing to write commands or press buttons. only write prompt in most normal way and AI can use MCP like assisstant. helpful for not just stockroom for CRMs of any business 
### What Was Hard and How I Got Past It

nothing was particully hard in this round. i just get panaroid about wrangler if it should be a secret or not. and claude explain me it is not a secret but a storage notes which can be public to github without any issue 

### What I Will Learn Next On My Own

how to set isolated accounts for each user so two users cannot see each other information
---

## Practice Questions Results

Practice: 1 B, 2 A, 3 C, 4 D, 5 A, 6 B, 7 D, 8 A, 9 C, 10 D
