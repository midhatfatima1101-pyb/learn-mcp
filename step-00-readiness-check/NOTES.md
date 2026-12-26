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
| work-checker | **Failed**: 35 of 38 tests passed |
| practice-questions | **Failed**: the self-test crashed before the end |

Why they failed on Windows (the cause is in the skills' code, not in my setup):

1. **Text encoding:** the self-tests write or read some files in Windows' default encoding, and the other side uses UTF-8.
2. **The name of npm:** on Windows it is `npm.cmd`, but work-checker starts `npm`, so it can't run the typecheck or the tests.
3. **Folder paths:** Windows uses `\`, but practice-questions looks for `/`, so a new mock's answers (Mock C and later) go to the wrong folder.

Claude worked around these three with a temporary helper outside this repo. With it, 38 of 38 and 29 of 29 tests passed. The skills themselves are not fixed.

## The seven checks

I took these checks with Claude, who explained the words before each test.

| Check | Passed? | What I read |
| --- | --- | --- |
| 1. Git and GitHub | **Not yet.** Fork, clone and reading a diff are done. Still to do: commit, tag and push this file myself | Claude's explanations in the chat |
| 2. The terminal | **Yes, second try**, after Claude explained why a new window doesn't have the variable | Claude's explanations in the chat |
| 3. Reading TypeScript | **Not yet.** I got the schema and `await` questions on a second try, but `if (!...)` is not clear yet | Claude's explanations in the chat. To read: book 13.6, then take the test again |
| 4. HTTP, JSON and APIs | **Yes, with help** on the words and the `Authorization: Bearer` header | Claude's explanations in the chat |
| 5. SQL basics | **Yes, second try**, with the test split into steps (I missed `WHERE` the first time) | Claude's explanations in the chat |
| 6. Keeping secrets safe | **Yes, second try**, after Claude explained rotating a key | Claude's explanations in the chat |
| 7. Working with Claude in a Claude project | **Yes, with help.** Project, folder, fork, instructions and the `build-mcp-server` skill are done. I approved Claude's plan to run only `git status`, and said I would refuse a `git push`. Claude explained why `git status` is safe | Claude's explanations in the chat |

## Reflection

- What I learned:
- What was hard, and how I got past it:
- What I will learn next on my own:
