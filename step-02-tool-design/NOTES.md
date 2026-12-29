# Step 02 notes: Designing Good Tools

Live server: https://learn-mcp-step-02.midhat-builds.workers.dev/mcp
Route: Semester edition
Hours: in class 0 · at home 3 · total 3

## What I built and how to run it

A notes server for sales reps, with four tools: `create_note`, `list_notes`, `get_note` and `delete_note`. The notes are kept in Workers KV, so they are still there when the server restarts.

I connected it to Claude and ChatGPT, and both found my saved notes (see `claude.png` and `chatgpt.png`).

Run these commands inside `step-02-tool-design/`:

| Command | What it does |
| --- | --- |
| `npm install` | Installs the packages |
| `npm run dev` | Runs the server on my computer |
| `npm run typecheck` | Checks the TypeScript types |
| `npm test` | Runs the 14 tests |
| `npm run deploy` | Deploys the server to my Cloudflare account |

## My decisions

- **What a note holds:** I chose the shop's name, the contact's name, an important date, the key points, and good or bad feedback, so that the product can be improved.
- **Required fields:** I accepted Claude's suggestion that only the shop's name and the text are required.
- **A missing shop name:** I decided that Claude should ask the user which shop it is, and not guess.
- **The bad tool:** I named it `tool2`, left its description empty and removed the rules from its fields (see `COMPARISON.md`).
- **No sign-in yet:** anyone with the URL can read, add and delete notes, so I saved only made-up ones. Sign-in comes in step 04.

## What I tested in Claude

| What I wrote | What happened |
| --- | --- |
| "Show all my customer notes" | It called `list_notes`, then `get_note` |
| "Note this: he wants a price list" | It saved nothing and asked who I meant |
| The full story, with "Friday" and "the biscuits were very good" | It saved all five fields, with the date 2027-01-01 and the feedback `good` |

I wrote these in Roman Urdu. I did not try reading one note or deleting one from a chat; the tests cover both.

## Practice

Not done yet.

## Reflection

- What I learned: how to make different tools, how to decide what a tool requires, and how to add fields to a tool.
- What was hard, and how I got past it: setting up the fields. Claude did a lot of the work itself, so that part did not feel hard, but it would have been hard if I had done it myself. I got past it by asking questions again and again, and by understanding it through examples.
- What I will learn next on my own: how to do the jobs that Claude did for me in this step.

I gave these answers in my own words, and Claude translated them into English and shortened them. Claude wrote `src/tools.ts`, `src/notes-store.ts`, the tests and the rest of these notes. By hand, I wrote or pasted in `src/note-schema.ts`, the hints, the KV binding, the annotations, the "not found" message, `src/bad-tool.ts` and `COMPARISON.md`, with the wording worked out together with Claude.
