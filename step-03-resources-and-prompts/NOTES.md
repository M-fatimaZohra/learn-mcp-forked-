# Step 03: Resources and Prompts - Notes

## Live MCP Server URL
https://learn-mcp-step-03.deploy-mcp-ai.workers.dev/mcp

## Why MCP Prompts Are Rarely Used Today

MCP prompts remain in the specification and are not deprecated, but they have mostly fallen out of use in practice. Here's why:

### How Prompts Work
- **User-controlled**: A person picks a prompt from a menu (often a slash menu)
- **Injected once**: The prompt's messages are injected into the conversation when selected
- **Static**: The prompt text is predefined and doesn't adapt to context
- **Client-dependent**: Each client decides whether and how to surface prompts in their UI

### The Problems with Prompts
1. **Poor client support**: Not all MCP clients show prompts in their UI, making them unreliable for portable servers
2. **No context awareness**: The prompt can't see the current conversation or adapt its instructions
3. **One-time injection**: After the prompt fires, it's just text in the conversation—no ongoing behavior
4. **Discovery problem**: Users must know the prompt exists and remember to invoke it

## How Skills Over MCP Differ (Step 10)

**Skills** are the modern replacement for prompts, designed to solve these problems:

### Who Picks It
- **Prompts**: The user explicitly picks from a menu
- **Skills**: The model loads the skill automatically when it recognizes the task needs it

### When It Loads
- **Prompts**: Only when the user selects it
- **Skills**: When the model determines the skill is relevant to the current task (context-aware)

### Why Skills Work Better Across Clients
1. **Model-controlled discovery**: The model finds and loads relevant skills without user intervention
2. **Context-aware**: Skills can include conditional logic and adapt to the situation
3. **Better portability**: Skills are served as `skill://` resources via standard `resources/read`, which all MCP clients support
4. **Reusable procedures**: Skills encapsulate complete procedures (like "how to handle refunds") rather than just starting text
5. **Company-specific**: Skills can be served per-tenant, so each company gets its own procedures (step 10)

### Example Comparison

**As a prompt** (step 3):
- User: *clicks "summarize notes" from menu*
- System: *injects "Please create a summary of all my notes..."*
- Model: *reads prompt, calls tools*
- Result: One-time summary

**As a skill** (step 10):
- User: "Can you help me review what I've been working on?"
- Model: *recognizes this needs note summarization, loads the summarize-notes skill*
- Model: *follows the skill's procedure for summarizing*
- Result: Same outcome, but no menu navigation required

## Three MCP Primitives Summary

| Primitive | Controlled By | Use Case |
|-----------|---------------|----------|
| **Tools** | Model | Actions the model decides to take (create_note, delete_note) |
| **Resources** | App or User | Data the user/app chooses to attach (note://note_abc123) |
| **Prompts** | User | Tasks the user explicitly starts (rarely used today) |
| **Skills** | Model | Procedures the model loads when needed (modern replacement for prompts) |

## Implementation Notes

### Resources (note://{id})
- Each note is exposed as a `note://note_xxxxxxxxxxxx` URI
- `resources/list` returns all notes with metadata
- `resources/read` returns note content as markdown
- Notifications sent via `mcpHandler.notify.resourcesChanged()` when notes are created/deleted

### Prompt (summarize_notes)
- Takes optional `tag` argument to filter notes
- Messages instruct the model to use both tools (`list_notes`, `get_note`) and resources (`note://`)
- Demonstrates prompt functionality but would be better as a skill in a real application

## Feature Classification Review

### Tools (Model-Controlled)

**✅ list_notes - Correctly a tool**
- **Why:** The model needs to decide when to fetch the list of notes based on the conversation flow
- **Control:** Model chooses when to call it
- **Nature:** Read-only but dynamic (list changes over time)
- **Verdict:** Keep as tool. While it's read-only, the model must decide when the user needs to see their notes list.

**✅ get_note - Correctly a tool**
- **Why:** The model programmatically selects which specific note to read based on IDs from list_notes
- **Control:** Model chooses which note ID to fetch
- **Nature:** Read-only but requires the model to pick the right note
- **Overlap:** This overlaps with the note:// resource, but that's intentional. Tools let the model fetch notes programmatically, while resources let users/apps explicitly attach notes to the conversation.
- **Verdict:** Keep as tool. The dual access path (tool + resource) is good design.

**✅ create_note - Correctly a tool**
- **Why:** Only tools can have side effects (writes data)
- **Control:** Model decides when to create notes based on user requests
- **Nature:** Write operation with side effects
- **Verdict:** Must remain a tool. Creating data requires model judgment about content and timing.

**✅ delete_note - Correctly a tool**
- **Why:** Destructive operation that modifies state
- **Control:** Model decides when deletion is appropriate
- **Nature:** Destructive side effect
- **Annotation:** Correctly marked with `destructiveHint: true`
- **Verdict:** Must remain a tool. Only tools can delete data.

### Resources (App/User-Controlled)

**✅ note://{id} - Correctly a resource**
- **Why:** Users or the host app explicitly choose which notes to attach to the conversation as reference material
- **Control:** User/app decides what to attach
- **Nature:** Read-only data at a stable URI
- **Use case:** "I want to discuss this specific note" - user attaches note://note_abc123 as context
- **Overlap:** Complements get_note tool (tool for model's programmatic access, resource for user's explicit attachment)
- **Verdict:** Keep as resource. Perfect for user-driven context attachment.

### Prompts (User-Controlled)

**⚠️ summarize_notes - Correctly a prompt, but limited**
- **Why it's a prompt:** User explicitly picks "summarize my notes" from a menu to start the task
- **Control:** User decides when to trigger it
- **Nature:** Pre-written instruction template injected into conversation
- **Limitation:** 
  - Relies on client UI support (not all clients surface prompts)
  - One-time injection, no ongoing behavior
  - User must remember it exists
- **Better alternative (Step 10):** Convert to a skill served over MCP
  - Model would automatically load it when user asks about note summaries
  - Works across all clients (skills use standard resources/read)
  - More discoverable (model finds it rather than user hunting through menus)
- **Verdict:** Keep as prompt for now to demonstrate the feature, but acknowledge it would be better as a skill in production.

## Suggested Moves

### Keep Everything As-Is for This Step
No changes recommended at this stage. The current design demonstrates all three MCP primitives:
- **Tools** handle dynamic operations (list, read, write, delete)
- **Resources** provide explicit attachment (note:// URIs)
- **Prompts** show how user-initiated templates work (summarize_notes)

### Future Improvements (Later Steps)
1. **Step 10 - Skills over MCP:** Convert `summarize_notes` from a prompt to a skill
   - Better client compatibility
   - Model-driven discovery
   - More reliable across different MCP clients

2. **Step 4 - Auth:** Add tenant isolation so each user only sees their own notes
   - Tools will check user ownership
   - Resources will return 404 for notes the user doesn't own
   - Prompts will only work with the user's notes

## Design Principles Demonstrated

1. **Multiple access paths are good:** 
   - Tools (get_note) for model-driven retrieval
   - Resources (note://{id}) for user-driven attachment
   - Both access the same data, different control mechanisms

2. **Match primitive to control:**
   - Model decides → Tool
   - User/app decides → Resource  
   - User starts task → Prompt (or skill in modern practice)

3. **Side effects require tools:**
   - create_note, delete_note must be tools
   - Resources are always read-only

4. **Annotations matter:**
   - `readOnlyHint` on list_notes, get_note
   - `destructiveHint` on delete_note
   - `idempotentHint` where appropriate
   - These help clients optimize and protect users

## What I Learned
concept of URI

## What Was Hard
getting claude back to its track, context over load made claude confuse on small task. i tell claude to summerize its context, fix what was wrong and start new session. problem got fixed claude start to work perfectly

## What I'll Learn Next
how more effciently i can use MCP resource URI feature
