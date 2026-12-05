# Step 01: Hello World - MCP Server Notes

**Live MCP Server URL:** `https://learn-mcp-step-01.deploy-mcp-ai.workers.dev/mcp`

---

## What I Built

A minimal remote MCP server with two tools:
- **`greet`** - Takes a name and returns a personalized greeting
- **`get_time`** - Returns current time in any IANA timezone (defaults to UTC)

The server is deployed on Cloudflare Workers and works in both Claude and ChatGPT.

**Architecture:**
- Stateless design using `createMcpHandler` from Cloudflare's agents package
- MCP SDK v2 (`@modelcontextprotocol/server`)
- Factory function creates a fresh server instance for each request
- No session state - follows MCP 2026-07-28 specification

---

## Quick Start

### Prerequisites
- Node.js 24+
- Cloudflare account (free tier works)
- Wrangler CLI

### Installation

```bash
cd step-01-hello-world
npm install
```

---

## Running Locally

Start the development server:

```bash
npm run dev
```

The server runs at: `http://127.0.0.1:8787/mcp`

**Test the root endpoint:**
```bash
curl http://127.0.0.1:8787
```

**List available tools:**
```bash
curl -X POST http://127.0.0.1:8787/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

**Call the greet tool:**
```bash
curl -X POST http://127.0.0.1:8787/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"greet","arguments":{"name":"Fatima"}}}'
```

---

## Testing

### Type Check
```bash
npm run typecheck
```

### Run Concurrency Test

The test verifies stateless design by sending 20 concurrent requests:

```bash
# Start dev server first (in separate terminal)
npm run dev

# Then run tests
npm test
```

**What the test proves:**
- Each request gets its own isolated server instance
- No cross-contamination between concurrent requests
- Stateless architecture works correctly

---

## Deploying

### First Time Setup

**1. Login to Cloudflare:**
```bash
npx wrangler login
```
- Opens browser for authentication
- Authorizes Wrangler to deploy Workers

**2. Register workers.dev subdomain:**
- Go to Cloudflare Dashboard → Workers & Pages
- Register your unique subdomain (e.g., `deploy-mcp-ai.workers.dev`)
- One-time setup per Cloudflare account

### Deploy

```bash
npm run deploy
```

**Result:**
- Worker name: `learn-mcp-step-01`
- Live URL: `https://learn-mcp-step-01.deploy-mcp-ai.workers.dev/mcp`
- Cloudflare Version ID shown in output

**Verify deployment:**
```bash
curl https://learn-mcp-step-01.deploy-mcp-ai.workers.dev
```

Should return:
```json
{"message":"learn-mcp-step-01","endpoints":{"mcp":"/mcp"}}
```

---

## Connecting to AI Clients

### Claude

**Add custom connector (one-time setup):**
1. Go to claude.ai → Settings (or profile icon)
2. Navigate to **Connectors** (or Customize → Connectors)
3. Click **Add custom connector**
4. Enter:
   - Name: `Stockroom MCP Step 01`
   - URL: `https://learn-mcp-step-01.deploy-mcp-ai.workers.dev/mcp`
5. Save

**Test in a new chat:**
```
Please greet me using your available tools. My name is Fatima.
```

Claude will call the `greet` tool and return: "Hello, Fatima! Welcome to the MCP world! 👋"

**Note:** Free plan allows only 1 custom connector. Remove old connectors before adding new ones.

### ChatGPT

**Add custom MCP server:**
1. Go to chat.openai.com → Settings
2. Find **Plugins** or **Extensions** (or Beta features → Developer mode)
3. Click **Add custom MCP server**
4. Enter URL: `https://learn-mcp-step-01.deploy-mcp-ai.workers.dev/mcp`
5. Enable/Save

**Test with @ mention:**
```
@learn-mcp-step-01 Please use the greet tool to greet me. My name is Fatima.
```

Or without @:
```
Use your custom tools to greet me by name. My name is Fatima.
```

**Note:** ChatGPT may take 3-4 attempts on first connection (cold start is normal).

---

## Troubleshooting

### "Method not allowed" error in browser
- **Cause:** Browsers send GET requests; MCP requires POST
- **Solution:** This is expected! Use Claude/ChatGPT clients or curl with POST

### Connection fails in Claude/ChatGPT
- **Check:** URL ends with `/mcp`
- **Verify:** Server is deployed: `curl https://your-url.workers.dev`
- **Test:** Use curl to list tools (see "Running Locally" section)

### Subdomain setup issues
- **Free plan limit:** Cloudflare free tier has 10 D1 databases, unlimited Workers
- **Register subdomain:** Dashboard → Workers & Pages → Set up subdomain

### Tools not appearing
- Ask explicitly: "What custom tools do you have access to?"
- Check Cloudflare logs: Dashboard → Workers → learn-mcp-step-01 → Logs

---

## Project Structure

```
step-01-hello-world/
├── src/
│   ├── index.ts              # Main server + tool definitions
│   ├── index.test.ts         # Concurrency tests
│   └── agents-mcp-server.d.ts # Type definitions
├── package.json              # Dependencies & scripts
├── tsconfig.json             # TypeScript config (type-check only)
├── wrangler.toml             # Cloudflare Worker config
├── vitest.config.ts          # Test configuration
├── .dev.vars.example         # Example for local secrets
├── claude.png                # Claude test screenshot
├── chatgpt.png               # ChatGPT test screenshot
└── NOTES.md                  # This file
```

---

## Key Learnings

### Stateless Architecture
The MCP 2026-07-28 spec removed sessions entirely. Every request is independent:
- Handler created once at module level (no request data)
- Factory function creates fresh server per request
- No state persists between requests
- Naturally thread-safe and globally scalable

### Why This Matters
If McpServer were created at module level instead of inside the factory:
- Shared state across requests → cross-contamination
- Worker lifecycle issues → stale state after restart
- Geographic scaling problems → different states per region
- Violates MCP protocol's stateless design

The concurrency test proves our design: 20 parallel requests each get the correct response.

---

## Reflection

**What I learned:**
I learned:
MCP can also allows to build connection between user and Sever via their favorite AI chat. this can help in build authenticity on your server so costumer can trust your product before using it.
**What was hard and how I got past it:**

understand cloudflare and connecting subdomain was dificult but i get past it with help of augmentation with AI before deploying my mcp

**What I will learn next on my own:**
authintication and adding different types of mcp intrest me more to understand now to add security on MCP. i will do authentication on mcp for first time so i am exited about it