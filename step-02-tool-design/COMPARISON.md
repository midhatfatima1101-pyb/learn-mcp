# A bad tool and a good tool

`tool2` (in `src/bad-tool.ts`) and `create_note` (in `src/tools.ts`) are meant to do the same job.

| Part | Bad: `tool2` | Good: `create_note` |
| --- | --- | --- |
| Name | Says nothing about the job | Says what the tool does |
| Description | Empty | Says what it does and when to use it |
| Fields | One `data` field, no rules | Five fields, each with its own rules |
| Empty note | Accepted | Refused |

## Why the good one is called correctly more often

The model sees only the name, the description and the schema, never the code.
With `tool2` it has to guess when to call it and what to send.

## An example

A sales rep says "He wants a price list" and forgets to name the shop.
`tool2` saves the note, and a week later nobody knows which shop wants the list.
`create_note` needs the shop's name, so Claude asks for it first.