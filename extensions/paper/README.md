# Paper (tj-coding/paper)

Turn research results into a paper argument you can defend, and see at any moment what is backed, what is weak, and
what still has to be run before the deadline.

The paper holds the argument; the [Research lab](../lab/README.md) holds the evidence and the strategy plan holds
the dates. The paper links to them and copies nothing. It declares `says.reads: ['tj-coding/lab']`, shown when you
install it, so it can see the lab's records (never change them).

## The story, top-down

A paper is written problem → gaps → questions → answers → evidence, so the story is the spine and sections are
where each piece is told:

```
P-01 Paper        problem: what's wrong in the world
 ├─ G1, G2 Gap    what prior work doesn't do            cites: the prior work that leaves it
 ├─ Q1, Q2 Question  the paper's own questions          closes → G1; about → lab RQ1, RQ1a …
 │    answer      one sentence: the paper's answer
 │    └─ C1.1 contribution  answers → Q1
 │         └─ C4.1 main claims  serve the contribution  ← lab evidence
 └─ S1…S5 Sections
```

The paper's questions are the final research questions; each points at the lab questions it draws on, and the lab
questions no paper question uses show as "not in this paper". A claim under a question still open is *planned*: no
evidence yet isn't flagged, so an early outline isn't a wall of warnings.

## Records

| Record | Fields | Links |
|---|---|---|
| `paper.Paper` | title, status (outline · drafting · review · submitted · rebuttal · accepted · rejected · camera), venue, problem, aim, gap and motivation (older free text: prefer Gap records), pages, maxMain (main-text exhibit budget), goal (a plan goal no), due (writing date), rules | serves core.Plan; about lab.Project |
| `paper.Gap` | label (≤ 7 words, shown on the overview), title (the gap, one sentence, as in the paper), kind (method · evaluation · confounded · setting), cites (citation keys) | partOf Paper |
| `paper.Question` | label (≤ 7 words, shown on the overview), title (the question in full), role (primary · secondary), verdict (Yes · Partly · Mixed · No), answer (one sentence), status (open · partial · answered · dropped) | partOf Paper; closes Gap; about lab.Question; a contribution (or a main claim) answers it |
| `paper.Section` | title, kind (intro · related · method · setup · results · analysis · discussion · limitations · conclusion · appendix; the IMRaD part follows from it) | partOf Paper |
| `paper.Claim` | title, statement, role (contribution · main · supporting · motivation · limitation · future), strength (shows · suggests · consistent), status (draft · backed · weak · contested · cut), ci | partOf Section; lab Evidence/Experiment supports / contradicts it; a lab Experiment blocks it (the claim needs it); about lab.Question; a main claim serves a contribution; answers Question |
| `paper.Objection` | title (what a reviewer will say), answer, status (open · answered · conceded) | partOf Claim |
| `paper.Exhibit` | title (caption), kind (figure · table), placement (main · appendix), label | partOf Section; about lab.Evidence |

The wording rule: a claim's strength must match its evidence. "shows" needs a backing result whose outcome is
supports (a result counts with its experiment's outcome) and a CI that excludes 0; otherwise it is flagged with
"suggests" offered. A contribution stands on the main claims behind it.

Its own links, declared in the manifest as kinds of the standard ones: `paper.closes` (Question → Gap, a kind of
serves), `paper.answers` (Claim → Question, serves), `paper.cites` (Gap → prior work, relatedTo). Agents may write
them short (`link: 'closes'`).

## The page (/m/paper)

- **Overview** (the default): one page, the argument on top and the structure below.
  - **The abstract**, built on Swales' CARS model: (1) establish the territory (why it matters, the problem), (2)
    establish a niche (the gaps, one line each), (3) occupy the niche (the questions, each with its answer). A check
    is a coloured edge and a "!" (the sentence in the tooltip). **▸ Full story** unfolds it into cards: the gaps'
    kinds and the claims that answer each question.
  - **Structure, by IMRaD**: **Outline** (the default) or **Graph**, a top-down knowledge graph (paper → Introduction, Methods, Results,
    Discussion → sections → claims and figures → objections; dashed arcs where a main claim serves a contribution),
    the Outline being the same tree folded into a list that reads like the paper (▾ folds a branch). A section's IMRaD
    part comes from its kind (one with no kind sits with the section before it); a part with no section yet shows
    faint, and clicking it adds one of that kind in the right place.
  - Clicking any line or node opens it in the side panel, with every field and link.
- **Argument**: the outline on the left, the selected claim in the middle (statement, the lab results it rests on as
  thumbnails with outcome and caveat, strength and status, the status its evidence points to, objections), and the
  risks on the right.
- **Exhibits**: drag lab figures and tables into the main text or the appendix (or use the → buttons); numbered
  Fig. 1, Tab. 1 in section order and Fig. A1 in the appendix, against the budget.
- **Timeline**: the plan's goals and milestones against the due dates of the experiments the paper still needs.
- **Export**: a LaTeX or Markdown skeleton: each section with its claims as topic sentences, each exhibit as
  `\includegraphics` of the lab file with its caption (typed tables as a tabular), the appendix after `\appendix`.

## Checks

The story, one link down: a gap no question closes, or with no citation; a question nothing answers, whose answer
has no main claim behind it, marked partial or answered with no answer sentence, or answered with no backed main
claim; a primary question with contested claims (the headline is at risk); a main claim or contribution that answers
no question (once the paper has questions); questions answered in another order than they are asked; no questions
at all. The brief starts with the story (problem, gaps, questions, each with its warnings or ✔).

The same checks on the page (risks) and in the agents' brief (`extension_brief`, "Needs attention", each with its
#id): a claim with no evidence; backed only by inconclusive or refuting results; contradicted and not addressed (an
answered or conceded objection addresses it); "shows" too strong or with no CI; a contribution with no main claim
behind it; lab records changed since they were linked (check them, then link again) or deleted; a needed
experiment not done, or not due before the writing date; open objections; no Limitations section; main-text
exhibits over the budget; an exhibit with no lab result.

Not built yet: the reading list's papers as citation records (`paper.cites` links, references.bib; for now a gap's
`cites` field holds citation keys) and milestone progress computed
from the paper.
