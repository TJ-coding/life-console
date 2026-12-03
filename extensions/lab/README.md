# Research lab (extension)

Plan experiments that answer research questions, track their status, and keep the figures and result tables that back each answer.

- **Structure:** project → research questions (with one level of sub-questions, lettered: RQ1a, whose experiments are EX1a.1, so EX1.1 is RQ1's own) → experiments → evidence (uploaded files). An experiment sits under one question and can also answer others. A question's status is set by hand; the page counts its sub-questions and flags one marked answered while a sub-question is open.
- **Views:** the research map (questions as columns, experiments under them; + on a question, or E / S on a selected card, adds an experiment or a sub-question) or, as Strategy's goal tables, a table: *Cascade* (one table, indented) or *Decomposed* (questions, then experiments with a filter), with title, status, dates and outcome edited in place. The choice is kept in the URL (`v=table`, `t=split`).
- **Experiment:** status (including *waiting*, with what it waits on), start and due dates, hypothesis, what varies and what is measured, controls, method, success criterion, where the work lives (repo, branch, folder, output directory, job ids), outcome (supports / refutes / inconclusive), results, a dated log, and next steps that become todos.
- **Planner:** an open experiment's due date is a core Deadline (Today, Deadlines, reminders); a project can serve a Strategy plan; Today shows a card with what's running and what's due next.
- **Evidence:** upload figures, CSV/TSV tables and data (`lc.files`, 10 MB each; the server makes thumbnails of big images and keeps the original). Each result keeps your label as typed (e.g. *Table 35.1*) and where it came from (source path, commit, command). Mark evidence as answering a question; a question marked answered with no evidence is flagged. "Copy LaTeX" gives a figure or booktabs table for the paper.
- **Agents (MCP):** `extension_brief` shows the work with labels; `add_result` attaches a file from the agent's machine (by path, through a one-time upload link) or a CSV/Markdown table and makes the evidence record in one step; `read_extension_file` shows a figure back. Each item has a `#id` that never changes (labels follow the order); a label that moved since the agent saw it is refused. Log entries can be fixed (`edit_entry`), on the page too (click an entry's date). Deleting a result deletes its file. Notes for agents: `agents.js`.

Path: incubate here as a Public extension → move into Core (taking over the `research` module) → ship in Life Console Academia.

## Publish

```bash
node scripts/publish-extension.mjs extensions/lab --server <url> --token <api token> --changelog "…"
```

The token comes from the trusted page (`/trust?do=token&name=cli`). The script prints the install link; installing is a confirmation on the trusted page. Only `.js` files are published.

## Test

`node --test test/lab.test.mjs` (model, LaTeX, registry checks); `test/extfiles.test.mjs` covers `lc.files`.
