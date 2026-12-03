# Paper (tj-coding/paper)

Turn research results into a paper argument you can defend, and see at any moment what is backed, what is weak, and
what still has to be run before the deadline.

The paper holds the argument; the [Research lab](../lab/README.md) holds the evidence and the strategy plan holds
the dates. The paper links to them and copies nothing. It declares `says.reads: ['tj-coding/lab']`, shown when you
install it, so it can see the lab's records (never change them).

## Records

| Record | Fields | Links |
|---|---|---|
| `paper.Paper` | title, status (outline · drafting · review · submitted · rebuttal · accepted · rejected · camera), venue, aim, gap, motivation, pages, maxMain (main-text exhibit budget), goal (a plan goal no), due (writing date), rules | serves core.Plan; about lab.Project |
| `paper.Section` | title, kind (intro · related · method · setup · results · analysis · limitations · appendix) | partOf Paper |
| `paper.Claim` | title, statement, role (contribution · main · supporting · motivation · limitation · future), strength (shows · suggests · consistent), status (draft · backed · weak · contested · cut), ci | partOf Section; lab Evidence/Experiment supports / contradicts it; a lab Experiment blocks it (the claim needs it); about lab.Question; a main claim serves a contribution |
| `paper.Objection` | title (what a reviewer will say), answer, status (open · answered · conceded) | partOf Claim |
| `paper.Exhibit` | title (caption), kind (figure · table), placement (main · appendix), label | partOf Section; about lab.Evidence |

The wording rule: a claim's strength must match its evidence. "shows" needs a backing result whose outcome is
supports (a result counts with its experiment's outcome) and a CI that excludes 0; otherwise it is flagged with
"suggests" offered. A contribution stands on the main claims behind it.

## The page (/m/paper)

- **Argument**: the outline on the left, the selected claim in the middle (statement, the lab results it rests on as
  thumbnails with outcome and caveat, strength and status, the status its evidence points to, objections), and the
  risks on the right.
- **Exhibits**: drag lab figures and tables into the main text or the appendix (or use the → buttons); numbered
  Fig. 1, Tab. 1 in section order and Fig. A1 in the appendix, against the budget.
- **Timeline**: the plan's goals and milestones against the due dates of the experiments the paper still needs.
- **Export**: a LaTeX or Markdown skeleton: each section with its claims as topic sentences, each exhibit as
  `\includegraphics` of the lab file with its caption (typed tables as a tabular), the appendix after `\appendix`.

## Checks

The same checks on the page (risks) and in the agents' brief (`extension_brief`, "Needs attention", each with its
#id): a claim with no evidence; backed only by inconclusive or refuting results; contradicted and not addressed (an
answered or conceded objection addresses it); "shows" too strong or with no CI; a contribution with no main claim
behind it; lab records changed since they were linked (check them, then link again) or deleted; a needed
experiment not done, or not due before the writing date; open objections; no Limitations section; main-text
exhibits over the budget; an exhibit with no lab result.

Not built yet: the reading list's papers as citations (`cites`, references.bib) and milestone progress computed
from the paper.
