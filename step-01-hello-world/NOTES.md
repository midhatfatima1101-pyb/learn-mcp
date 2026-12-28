# Step 01 notes: Hello World: A Minimal Remote MCP Server on Cloudflare

Live server: https://learn-mcp-step-01.midhat-builds.workers.dev/mcp
Route: Semester edition
Hours: in class 1 · at home 0.5 to 1 · total 1.5 to 2

## What I built and how to run it

A small remote MCP server on Cloudflare Workers with two tools:

- `greet` takes a name and returns a greeting.
- `get_time` returns the current time in a timezone, or in UTC if none is given.

I connected it to Claude and ChatGPT, and `greet` worked in both (see `claude.png` and `chatgpt.png`).

Run these commands inside `step-01-hello-world/`:

| Command | What it does |
| --- | --- |
| `npm install` | Installs the packages |
| `npm run dev` | Runs the server on my computer at `http://localhost:5173/mcp` |
| `npm run typecheck` | Checks the TypeScript types |
| `npm test` | Runs the 6 tests |
| `npm run deploy` | Deploys the server to my Cloudflare account |

To call a tool on the local server with the MCP Inspector, keep `npm run dev` running and use a second terminal:

```bash
npx @modelcontextprotocol/inspector --cli http://localhost:5173/mcp --transport http --method tools/call --tool-name greet --tool-arg name=Ali
```

## My decisions

- **Default timezone:** I accepted Claude's suggestion to use UTC when no timezone is given.
- **No sign-in yet:** the URL is open to anyone who has it. The server holds no private data, and sign-in comes in step 04.
- **Subdomain:** Cloudflare had chosen a name that matched my email address, so I changed it to `midhat-builds` before deploying.
- **Plain Vite and Vitest:** the project that `cf init` creates uses Vite+, but Windows Smart App Control blocked one of its files. Claude replaced it with plain Vite and Vitest, and Windows security stayed on.

## Keeping requests separate

The handler is created once, but it builds a new `McpServer` for every request. One test sends 20 `greet` calls at the same time and checks that each answer has its own name. If all requests shared one `McpServer`, calls made at the same time could fail or get mixed up.

## Practice

Not done yet.

## Reflection

- What I learned: how to create a tool on an MCP server, connect the server to a chat app, and use the tool from a conversation.
- What was hard, and how I got past it: understanding the concepts, such as why some of the work was done in a browser rather than in the app, and why we were building a server at all. I got past it by asking questions at each step until the purpose was clear.
- What I will learn next on my own: how to do the work that Claude did for me in this step, starting with creating files and making small changes myself.

I gave these three answers in my own words, and Claude translated them into English and shortened them. Claude wrote the code and the rest of these notes.
