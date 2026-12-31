# Step 04 notes: Authorization with Better Auth and D1

Live server: https://learn-mcp-step-04.midhat-builds.workers.dev/mcp
Route: Semester edition
Hours: in class 0 · at home 3 to 4 · total 3 to 4
Defence video:

## What I built and how to run it

The notes server from step 03, now with a lock. A person signs in with Google, and then sees only their own notes.

1. An app calls `/mcp` without a token and gets `401`, with the address where it can sign in.
2. The person signs in with Google, chooses a company if they are in several, and presses Allow.
3. The app gets a token. It holds the user's ID and the company's ID, and the server signed it.
4. On every request the server checks the token, and then looks up the person's role in D1.

There is one new tool, `list_company_members`, which only a company admin can use.

Run these commands inside `step-04-auth/`:

| Command | What it does |
| --- | --- |
| `npm install` | Installs the packages |
| `npx cf d1 migrations apply <database-id> --local` | Makes the sign-in tables on my computer |
| `npm run dev` | Runs the server on my computer |
| `npm run typecheck` | Checks the TypeScript types |
| `npm test` | Runs the 49 tests |
| `npm run deploy` | Deploys the server to my Cloudflare account |

The server needs three secrets. `.dev.vars.example` lists their names, and the real values are not in Git. The first deploy sent them from a file that Git ignores: `npx cf deploy --secrets-file .dev.vars.deploy`.

## My decisions

- **Google is the only way to sign in.** I chose it. The server never stores a password.
- **A new user gets a personal company** and is its admin, as the step asks.
- **The company comes only from the token.** No tool asks for a company or a user.
- **The role is looked up on every request**, not kept in the token, so a removed person is stopped at once.
- **Only Claude and ChatGPT can use a client document.** The server doesn't read documents from other hosts.
- **The list-changed message from step 03 was taken out.** It went to every listening app, so other companies would have learned that something changed.
- **No company single sign-on yet.** It is optional in this step.

Claude proposed most of these, and explained them to me.

## How the notes stay apart

Every note is saved under this key:

`org:<company>:user:<user>:note:<note>`

Both IDs come from the token. `test/tenants.test.ts` checks that nobody can list, read or delete another person's note, in another company or in the same one. When the company and user were taken out of the key on purpose, three of those tests failed.

## Client documents or registration?

Claude and ChatGPT both introduced themselves with a Client ID Metadata Document. Dynamic Client Registration is still on, but only as a fallback for other apps.

## Security review

| Attack | Result |
| --- | --- |
| No token, a made-up token, an expired one, or one for another server | `401` |
| A signed token that names a company the person is not in | `403` |
| Sending the sign-in back to another address | Refused |
| Sending our sign-in form from another site | `403` |
| A client document that redirects | Refused |
| Looking for my secrets in the files that Git shares | None found |

**Found and fixed:** Better Auth's limit on sign-in tries did not work on Cloudflare, because every copy of the Worker counts for itself. 45 of 45 fast tries passed. `src/rate-limit.ts` now uses Cloudflare's counter, and on the live server 60 of 120 fast tries passed and 60 got `429`.

**Still open:** `/mcp` has no limit for each user yet. Step 11 adds that.

## What I saw in Claude and ChatGPT

I made a note in Claude (`claude.png`) and saw the same note in ChatGPT (`chatgpt.png`), because I had signed in to both as the same person.

At first ChatGPT showed two old notes. It had not finished signing in, and it read my step 02 server, which has no lock. After I signed in, it showed the right note.

## Practice

Not done yet.

## Reflection

- What I learned: how to make an MCP server secure, how to let people sign in so that each person from each company comes in separately and keeps their own data, and how to keep my secrets safe.
- What was hard, and how I got past it: the theory was the hardest part, meaning what we are doing and why. I did understand it in the end.
- What I will learn next on my own: I want to clear up my confusions about why we do this kind of work and what it is for. I understand it now, but it will become clearer when I practise more.

I gave these three answers in my own words, and Claude translated them into English and shortened them. Claude wrote most of the code and these notes at my request. I created the KV namespace, the D1 database and the Google keys, applied the first migration on my computer, deployed the server, and connected and tested it in Claude and ChatGPT myself.
