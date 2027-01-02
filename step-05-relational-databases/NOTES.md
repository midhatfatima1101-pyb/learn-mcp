# Step 05 notes: Relational Databases and Normal Forms with Neon

Live server: https://learn-mcp-step-05.midhat-builds.workers.dev/mcp
Route: Semester edition
Hours: in class 0 · at home 2.5 to 3 · total 2.5 to 3

## What I built and how to run it

The step 04 server now answers questions about a company's sales. The sales are in Neon Postgres. Signing in still uses Google, Better Auth and D1. The notes tools are gone.

Three new tools, which only read:

- `describe_schema`: the tables, columns and keys.
- `answer_business_question`: ten named questions, each with its own fixed SQL. The AI picks a name and can never send SQL.
- `compare_designs`: asks the old spreadsheet and the new tables the same question, and shows why the answers differ.

`list_company_members` from step 04 is still here, for admins.

To run it:

```text
npm install
npm run db:migrate                   create the tables (on the Neon branch in .dev.vars)
npm run db:seed -- <company ID>      copy the demo sales into one company
npm run db:migrate:live              the same for the live server (the branch in .dev.vars.deploy)
npm run db:seed:live -- <company ID>
npm run dev                          run the server on this computer
npm test                             run the tests, on a Postgres made for the test run
```

## From one messy sheet to clean tables

The spreadsheet (`staging.flat_sales`) has 354 rows for 183 orders. All the data is made up.

### What was wrong with it

| Problem | Example in this data |
| --- | --- |
| **Update**: a change must be made in many places | Al-Noor Traders is on 96 rows. They moved from Lahore to Karachi in August 2026, and two later rows still say Lahore. Order 1159 has both cities. |
| **Insert**: a new fact has nowhere to go | A new product can't be added until somebody buys it, because every row needs an order number. |
| **Delete**: deleting one fact deletes others | Deleting order 1073 also deletes all we know about Gilgit Corner Shop and Dried Apricots. |

### 1NF: one value in each cell

- **Rule:** each cell holds one value.
- **Broke it:** `product_name`, `category`, `unit_price` and `quantity` in orders 1025, 1074, 1114 and 1144, such as "Black Tea 1kg, Potato Chips 24 pack" with "1350, 1200".
- **Repair** (`0002_first_normal_form.sql`): each product gets its own row. 354 rows became 361, and the price and quantity became real numbers.

### 2NF: every fact depends on the whole key

- **Rule:** the key is now an order plus a product, and every other column must need both.
- **Broke it:** `order_date`, `customer_name`, `customer_email` and `customer_city` need only the order. `category` needs only the product.
- **Repair** (`0003_second_normal_form.sql`): orders and products get their own tables. Only `quantity` and `unit_price` stay on the line.

### 3NF: no fact depends on a column that isn't the key

- **Rule:** each fact is written once, in the table that it describes.
- **Broke it:** in the orders table, `customer_name` and `customer_city` depend on the customer, not on the order.
- **Repair** (`0004_third_normal_form.sql`): customers get their own table, so a city is written once. Categories get one too. Where the sheet had two cities, the customer's newest order decides.

### The copy we keep on purpose

`order_items.unit_price` repeats a price that is also in `products.price`. It must: Basmati Rice went from 2,100 to 2,300 rupees in July, and an order from January must still cost what the customer paid then.

### Nothing was lost

The sheet and the clean tables have the same 361 order lines and the same total, 2,116,145 rupees. The total was also worked out without SQL.

## ER diagram

```mermaid
erDiagram
    customers ||--o{ orders : places
    orders ||--|{ order_items : contains
    products ||--o{ order_items : "is sold in"
    categories ||--o{ products : groups

    customers {
        text org_id PK
        int customer_id PK
        text name
        text email UK
        text city
    }
    categories {
        text org_id PK
        int category_id PK
        text name UK
    }
    products {
        text org_id PK
        int product_id PK
        int category_id FK
        text name UK
        numeric price "the price today"
    }
    orders {
        text org_id PK
        int order_id PK
        int customer_id FK
        date order_date
    }
    order_items {
        text org_id PK
        int order_id PK
        int product_id PK
        int quantity
        numeric unit_price "the price on the day of the sale"
    }
```

The company (`org_id`) is part of every key and every link, so a row can't point at another company's row.

## What I saw in Claude and ChatGPT

Both explained the tables (`claude.png`, `claude-links.png`, `chatgpt.png`) and gave the same top customers (`claude-sales.png`, `chatgpt-sales.png`): Karachi Foods 730,155, Al-Noor Traders 551,145 and Green Valley Store 198,390 rupees. These match the figures worked out from the spreadsheet without SQL.

## My decisions

- I asked Claude to finish the whole build first and explain it all together afterwards, because too many new ideas came at once.
- Claude wrote most of the code and chose the design. I made the Neon project, its branches and the Google address myself.
- When the explanation was not clear, I asked for it again from the beginning, as a story.

## Practice

Not done yet.

## Reflection

- What I learned: If something changes in the database, we don't go into every order and change it again and again. We change it once in its own table, and then it is changed everywhere.
- What was hard, and how I got past it: There were many things at once: 1NF, 2NF, 3NF, and connecting Neon. They were a little hard for me, but I did it.
- What I will learn next on my own: Right now our server can only read. It can't enter an order. I want to learn how to make it enter orders too.
