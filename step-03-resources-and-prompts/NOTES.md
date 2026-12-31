# Step 03 notes: Resources and Prompts: The Other Two MCP Primitives

Live server: https://learn-mcp-step-03.midhat-builds.workers.dev/mcp
Route: Semester edition
Hours: in class 0 · at home 3.5 to 4 · total 3.5 to 4

## What I built and how to run it

The step 02 notes server, with two new ways to use the same notes:

- **Resource:** each note has an address, `note://{id}`. A sales rep picks a note from a menu and attaches it to the chat.
- **Prompt:** `summarize_notes` prepares a message that asks for a summary of the last 7 days, for all shops or for one.

The four tools from step 02 are still there. When a note is created or deleted, the server also tells apps that are listening that the list has changed.

Run these commands inside `step-03-resources-and-prompts/`:

| Command | What it does |
| --- | --- |
| `npm install` | Installs the packages |
| `npm run dev` | Runs the server on my computer |
| `npm run typecheck` | Checks the TypeScript types |
| `npm test` | Runs the 19 tests |
| `npm run deploy` | Deploys the server to my Cloudflare account |

## My decisions

- **The name in the menu:** the shop and the date, for example `Ali Store Karachi - 2026-12-31`, so that two shops called Ali Store can be told apart. Claude suggested adding the date.
- **The prompt's blank field:** the step asks for a tag, but our notes have no tags. I went with Claude's suggestion, the shop's name.
- **Only the 50 newest notes in the menu:** Claude chose this, because a very long menu is hard to use. Older notes can still be found with the tools.
- **Its own KV:** I created a new KV namespace for this step, so step 02 keeps its notes.
- **No sign-in yet:** anyone with the URL can read, add and delete notes, so I saved only made-up ones. Sign-in comes in step 04.

## Tool, resource or prompt?

| Feature | What it is | Who decides to use it | Why |
| --- | --- | --- | --- |
| `create_note`, `delete_note` | Tool | The model | They change data, and a resource only reads |
| `list_notes`, `get_note` | Tool | The model | The user asks in their own words, and Claude finds the note |
| `note://{id}` | Resource | A person | The rep already knows which note they want |
| `summarize_notes` | Prompt | A person | A manager asks for the same summary again and again |

Nothing needs to move. Reading a note is both a tool and a resource on purpose: ChatGPT showed me only the tools.

## What I saw in Claude and ChatGPT

| | Claude (claude.ai) | ChatGPT |
| --- | --- | --- |
| Tools | Worked | Worked (`chatgpt.png`) |
| Notes as resources | Found under **+ > Plugins > Files**. I attached one and asked about it (`claude.png`) | Not found in the **+** menu (`chatgpt-menu.png`) |
| The prompt | Found by searching "summarize" under **+ > Plugins** (`claude-prompt.png`) | Not found in the **+** menu |

ChatGPT showed 4 notes, because it read my step 02 and step 03 servers together. The note and the prompt also opened in the MCP Inspector.

## Watching the list-changed notification

Keep `npm run dev` running, and use two Git Bash windows. The first one listens and stays open:

```bash
curl -N http://localhost:5173/mcp -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" -H "MCP-Protocol-Version: 2026-07-28" -H "Mcp-Method: subscriptions/listen" -d '{"jsonrpc":"2.0","id":1,"method":"subscriptions/listen","params":{"notifications":{"resourcesListChanged":true},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{"name":"curl","version":"1.0.0"},"io.modelcontextprotocol/clientCapabilities":{}}}}'
```

The second one creates a note:

```bash
curl http://localhost:5173/mcp -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" -H "MCP-Protocol-Version: 2026-07-28" -H "Mcp-Method: tools/call" -H "Mcp-Name: create_note" -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"create_note","arguments":{"customer":"Test Shop","text":"Wants a price list"},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{"name":"curl","version":"1.0.0"},"io.modelcontextprotocol/clientCapabilities":{}}}}'
```

The first window then shows `notifications/resources/list_changed`.

Only an app with an open `subscriptions/listen` stream on the same running copy of the server gets this message. That is fine here: any other app gets the new list the next time it asks, because the server lets nobody keep a saved copy (`ttlMs` is 0).

## Why MCP prompts are rarely used today

Few servers offer prompts, and some apps don't show them. A person must also know that the prompt is there and pick it. A skill served over MCP (step 10) does the same job in another way:

| | Prompt | Skill |
| --- | --- | --- |
| Who picks it | A person, from a menu | The model, from the skill's description |
| When it loads | When the person picks it | When the task needs it |
| Across apps | Only where the app shows prompts | In apps that load skills, without the user opening a menu |

## Practice

Not done yet.

## Reflection

- What I learned: a tool is chosen by Claude or another chatbot, while a resource and a prompt are chosen by a person. I also learned how to use the summarize notes prompt, how to connect the server to a chat app with a connector, and how a server is deployed.
- What was hard, and how I got past it: nothing in this step felt hard to me. It was all easy.
- What I will learn next on my own: to understand what we are doing in each step, and why we are doing it.

I gave these three answers in my own words, and Claude translated them into English and shortened them. Claude wrote most of the code and these notes at my request. I copied the step 02 files, changed the names, created the KV namespace, and connected and tested the server in Claude and ChatGPT myself.
