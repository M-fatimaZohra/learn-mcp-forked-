# Tool Design Comparison: Bad vs Good

This document shows the before and after of tool design, comparing the demo tools (Step 01) with the production notes system (Step 02).

> 💡 **See also:** [bad-tool-example.ts](./bad-tool-example.ts) contains a runnable example of a deliberately poorly-designed tool that combines all the bad practices shown below into one "notes" tool. Compare it with the good implementation in [src/index.ts](./src/index.ts).

---

## 🎯 Tool Names

### ❌ Bad: Vague or Generic Names

```
greet          → What does it greet? A person? A system?
manage_notes   → What action? Create? Delete? List?
notes          → Is this a noun or a verb?
```

### ✅ Good: Clear Action Verbs

```
list_notes     → Clear: lists notes
get_note       → Clear: gets one note
create_note    → Clear: creates a note
delete_note    → Clear: deletes a note
```

**Why it matters:** The model searches for tools by name. A specific verb makes the tool discoverable when the user says "show me my notes" or "delete that note."

---

## 📝 Tool Descriptions

### ❌ Bad: Minimal Description (from Step 01)

```typescript
description: "Greet someone by name with a friendly message"
```

**Problems:**
- Doesn't say what it returns
- Doesn't disambiguate from similar tools
- No guidance on when to use it

### ✅ Good: Complete Contract (from Step 02)

```typescript
description: "List all notes with their IDs, titles, and timestamps. Returns up to 100 most recent notes sorted by creation date (newest first). Use get_note to read a specific note's full content."
```

**What makes it good:**
- Says what it does ("List all notes...")
- Says what it returns ("...IDs, titles, and timestamps")
- Says the limit ("up to 100 most recent")
- Disambiguates from get_note ("Use get_note to read...")

---

## 🔒 Input Schemas

### ❌ Bad: Loose Validation

```typescript
inputSchema: {
  name: z.string().describe("The name of the person to greet")
}
```

**Problems:**
- Any string accepted (empty strings, 10MB strings, SQL injection)
- No format constraints
- Minimal description

### ✅ Good: Tight Validation

```typescript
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
    .describe("Tags for organizing notes (optional, max 10 tags, each max 50 chars)")
})
```

**What makes it good:**
- Required vs optional clearly marked
- Min/max constraints prevent abuse
- Regex patterns for IDs (`/^note_[a-z0-9]{12}$/`)
- Every field has `.describe()` with limits stated
- Wrapped in `z.object(...)` (SDK v2 requirement)

---

## 📊 Output: Text Only vs Structured

### ❌ Bad: Text Only (from Step 01)

```typescript
return {
  content: [{
    type: "text",
    text: `Hello, ${name}! Welcome to the MCP world! 👋`
  }]
}
```

**Problems:**
- Only human-readable text
- No structured data for UIs
- No machine-parseable output

### ✅ Good: Text + Structured Content

```typescript
return {
  content: [{
    type: "text",
    text: `Created note "${title}" with ID: ${noteId}. Use get_note with this ID to view it, or list_notes to see all notes.`
  }],
  structuredContent: {
    noteId,
    title,
    content,
    tags,
    createdAt,
    updatedAt
  }
}
```

**What makes it good:**
- Text for Claude to read
- Structured data for UIs/widgets
- Both convey the same information
- Includes actionable next steps in text

---

## 🏷️ Tool Annotations

### ❌ Bad: No Annotations (from Step 01)

```typescript
server.registerTool("greet", {
  description: "...",
  inputSchema: { ... }
  // No annotations!
}, handler)
```

**Problems:**
- Host can't auto-approve safe tools
- No indication if destructive
- Claude Desktop/claude.ai always prompt for permission

### ✅ Good: Complete Annotations

```typescript
// Read-only tools
server.registerTool("list_notes", {
  description: "...",
  inputSchema: z.object({}),
  annotations: {
    readOnlyHint: true,      // May auto-approve
    idempotentHint: true     // Safe to retry
  }
}, handler)

// Destructive tools
server.registerTool("delete_note", {
  description: "...",
  inputSchema: z.object({ ... }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,   // ⚠️ Requires confirmation
    idempotentHint: true     // Safe to retry if it fails
  }
}, handler)
```

**What makes it good:**
- Hosts can auto-approve reads
- Destructive actions get confirmation dialogs
- Directory listing requires these annotations (pass/fail)

---

## ❌ Error Messages

### ❌ Bad: Dead-End Errors (from Step 01)

```typescript
return {
  content: [{
    type: "text",
    text: `Error: Invalid timezone "${tz}".`
  }],
  isError: true
}
```

**Problems:**
- Says what's wrong but not what to do
- No recovery guidance
- Claude has nowhere to go next

### ✅ Good: Recoverable Errors (from Step 02)

```typescript
return {
  content: [{
    type: "text",
    text: `Note "${noteId}" not found. It may have been deleted or the ID may be incorrect. Use list_notes to see all available notes and their IDs.`
  }],
  isError: true
}
```

**What makes it good:**
- Says what went wrong ("not found")
- Suggests possible causes ("deleted or incorrect ID")
- Tells Claude what to do next ("Use list_notes...")
- Specific error types (network, storage, validation) get specific guidance

---

## 🛡️ Comprehensive Error Handling

### ❌ Bad: Generic Catch-All

```typescript
try {
  // ... operation
} catch (error) {
  return {
    content: [{ type: "text", text: "Error occurred" }],
    isError: true
  }
}
```

**Problems:**
- No distinction between error types
- Same message for network, permission, quota issues
- No recovery guidance

### ✅ Good: Error-Specific Fallbacks (from Step 02)

```typescript
try {
  // ... operation
} catch (error) {
  const errorMessage = error instanceof Error ? error.message : "Unknown error";

  // Network errors
  if (errorMessage.includes("network") || errorMessage.includes("timeout")) {
    return {
      content: [{
        type: "text",
        text: `Network error: ${errorMessage}. This is usually temporary. Wait a moment and try again.`
      }],
      isError: true
    };
  }

  // Storage quota errors
  if (errorMessage.includes("quota") || errorMessage.includes("limit")) {
    return {
      content: [{
        type: "text",
        text: `Storage quota exceeded. Use list_notes to review existing notes, then delete_note to remove old ones.`
      }],
      isError: true
    };
  }

  // KV service errors
  if (errorMessage.includes("KV") || errorMessage.includes("storage")) {
    return {
      content: [{
        type: "text",
        text: `Storage error: ${errorMessage}. The notes database may be temporarily unavailable. Try again in a few seconds.`
      }],
      isError: true
    };
  }

  // Generic fallback with guidance
  return {
    content: [{
      type: "text",
      text: `Error: ${errorMessage}. Try again, or use list_notes to see available notes.`
    }],
    isError: true
  };
}
```

**What makes it good:**
- Different error types get different messages
- Each error includes recovery steps
- Generic fallback still provides guidance
- Never a dead end

---

## 🎓 Summary: The Checklist

| Aspect | Bad | Good |
|--------|-----|------|
| **Name** | Vague (`notes`) | Clear action verb (`list_notes`) |
| **Description** | Says what it does | Says what it does, returns, and doesn't do |
| **Schema** | `z.string()` | `.min()`, `.max()`, `.regex()`, `.describe()` |
| **Output** | Text only | Text + `structuredContent` |
| **Annotations** | Missing | `readOnlyHint`, `destructiveHint`, `idempotentHint` |
| **Errors** | "Error occurred" | Specific error type + recovery steps |
| **Empty results** | No special handling | Helpful message: "No notes found. Use create_note..." |

---

## 📚 Key Principles

1. **Tool names are search keys** → Use words the user would say
2. **Descriptions are contracts** → Say what it does, returns, and doesn't do
3. **Tight schemas prevent bad calls** → Every constraint is one fewer runtime error
4. **Structured output serves two audiences** → Text for Claude, JSON for UIs
5. **Annotations drive UX** → Hosts use these for auto-approval and warnings
6. **Errors should be recoverable** → Tell Claude what to do next, not just what failed

---

## 🔗 References

- [Tool Design Reference](./.claude/skills/build-mcp-server/references/tool-design.md)
- [MCP Specification: Tools](https://modelcontextprotocol.io/specification/2026-07-28/core/tools)
- [Anthropic Directory Review Criteria](https://claude.com/docs/connectors/building/review-criteria)
