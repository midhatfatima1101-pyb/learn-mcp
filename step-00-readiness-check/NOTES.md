# Step 00 notes: Are You Ready? Readiness Check

## My tool versions

| Tool | Version | OK? |
| --- | --- | --- |
| Node.js | 24.24.0 | Yes (needs 24.22.1 or later) |
| npm | 11.21.3 | Yes |
| Git | 2.55.0.windows.3 | Yes |
| Cloudflare CLI (`npx cf`) | 1.4.0 | Yes |
| Python (through `uv`, only for the two skills' self-tests) | 3.12.13 | Yes |

## Self-test results

| Skill | Result on my Windows computer |
| --- | --- |
| work-checker | 35 of 38 tests passed. The other 3 hit a Windows problem in the skill itself. With a workaround: 38 of 38 |
| practice-questions | Stopped partway because of a Windows problem in the skill itself. With a workaround: 29 of 29 |

What the Windows problems are (the cause is in the skills' code, not in my setup):

1. **Text encoding:** the self-tests write or read some files in Windows' default encoding, and the other side uses UTF-8.
2. **The name of npm:** on Windows it is `npm.cmd`, but work-checker starts `npm`, so it can't run the typecheck or the tests.
3. **Folder paths:** Windows uses `\`, but practice-questions looks for `/`, so a new mock's answers (Mock C and later) go to the wrong folder.

Claude worked around these three with a temporary helper outside this repo. With it, 38 of 38 and 29 of 29 tests passed. The skills themselves are not fixed.

## The seven checks

I took these checks with Claude, who explained the words before each test.

| Check | Passed? | What I read |
| --- | --- | --- |
| 1. Git and GitHub | **Yes, with help.** Fork, clone, reading a diff, commit and push are done. The `step-00-done` tag is on the last commit of this file | Claude's explanations in the chat |
| 2. The terminal | **Yes, second try**, after Claude explained why a new window doesn't have the variable | Claude's explanations in the chat |
| 3. Reading TypeScript | **Yes, with help, after several tries.** `if (!res.ok)` was the hard part. I ran small `node` commands to see it, then answered a new question correctly | Claude's explanations in the chat. Still to read: book 13.6 |
| 4. HTTP, JSON and APIs | **Yes, with help** on the words and the `Authorization: Bearer` header | Claude's explanations in the chat |
| 5. SQL basics | **Yes, second try**, with the test split into steps (I missed `WHERE` the first time) | Claude's explanations in the chat |
| 6. Keeping secrets safe | **Yes, second try**, after Claude explained rotating a key | Claude's explanations in the chat |
| 7. Working with Claude in a Claude project | **Yes, with help.** Project, folder, fork, instructions and the `build-mcp-server` skill are done. I approved Claude's plan to run only `git status`, and said I would refuse a `git push`. Claude explained why `git status` is safe | Claude's explanations in the chat |

## Reflection

- What I learned: how to commit and push my work, and to check whether something will change or leave my computer before I give Claude permission.
- What was hard, and how I got past it: code with `if` and `!`. I kept giving the opposite answer. The alarm story and running the commands myself helped me understand it.
- What I will learn next on my own: how to read TypeScript code, so that I understand my own MCP server when I build it in step 1.

Claude helped me write these three lines. I read them and checked that they are true for me.
