# Research lab (extension)

Plan experiments that answer research questions, track their status, and keep the figures and result tables that back each answer.

- **Structure:** project → research questions → experiments → evidence (uploaded files).
- **Experiment:** status, start and due dates, hypothesis, what varies and what is measured, controls, method, success criterion, outcome (supports / refutes / inconclusive), results, a dated log, and next steps that become todos.
- **Planner:** an open experiment's due date is a core Deadline (Today, Deadlines, reminders); a project can serve a Strategy plan; Today shows a card with what's running and what's due next.
- **Evidence:** upload figures, CSV/TSV tables and data (`lc.files`, 10 MB each). Mark evidence as answering a question; a question marked answered with no evidence is flagged. "Copy LaTeX" gives a figure or booktabs table for the paper.

Path: incubate here as a Public extension → move into Core (taking over the `research` module) → ship in Life Console Academia.

## Publish

```bash
node scripts/publish-extension.mjs extensions/lab --server <url> --token <api token> --changelog "…"
```

The token comes from the trusted page (`/trust?do=token&name=cli`). The script prints the install link; installing is a confirmation on the trusted page. Only `.js` files are published.

## Test

`node --test test/lab.test.mjs` (model, LaTeX, registry checks); `test/extfiles.test.mjs` covers `lc.files`.
