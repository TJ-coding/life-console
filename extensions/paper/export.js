// A paper's skeleton, for LaTeX or Markdown: each section with its claims as topic sentences (cut claims left out),
// each exhibit where it is placed, as \includegraphics of the lab's file with its caption (a typed table as a
// tabular), and the appendix after \appendix. Pure: the model in, text out.
import { S_KIND, ROLES } from './model.js'

const tex = (s) => String(s ?? '').replace(/\\/g, '\\textbackslash{}').replace(/([&%$#_{}])/g, '\\$1').replace(/~/g, '\\textasciitilde{}').replace(/\^/g, '\\textasciicircum{}')
const slug = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'x'

/** One exhibit's lab result and what to call it: { e, ev, no, caption, file, rows, kind }. */
function exhibitInfo(m, e, nums) {
  const l = m.exhibitOf(e)
  const ev = l && !l.broken ? m.get(l.o) : null
  return { e, ev, no: nums.get(e.ref), caption: e.title || ev?.title || '', file: ev?.name ?? '', rows: Array.isArray(ev?.rows) ? ev.rows : null, kind: e.kind === 'table' ? 'table' : 'figure' }
}

function texExhibit(x) {
  const label = `${x.kind === 'table' ? 'tab' : 'fig'}:${slug(x.e.label || x.caption || x.file)}`
  const caption = `\\caption{${tex(x.caption)}}\\label{${label}}`
  if (x.kind === 'table') {
    const rows = x.rows
    const body = rows?.length
      ? [`\\begin{tabular}{${'l'.repeat(rows[0].length)}}`, '\\toprule', `${rows[0].map(tex).join(' & ')} \\\\`, '\\midrule', ...rows.slice(1).map((r) => `${r.map(tex).join(' & ')} \\\\`), '\\bottomrule', '\\end{tabular}']
      : [`\\input{tables/${slug(x.file.replace(/\.[^.]+$/, '') || x.caption)}.tex} % ${x.file ? `from the lab file ${x.file}` : 'no lab result behind it yet'}`]
    return ['\\begin{table}[t]', '\\centering', caption, ...body, '\\end{table}']
  }
  return ['\\begin{figure}[t]', '\\centering', x.file ? `\\includegraphics[width=\\linewidth]{figures/${x.file}}` : '% no lab figure behind it yet', caption, '\\end{figure}']
}

function mdExhibit(x) {
  if (x.kind === 'table' && x.rows?.length) return [`**${x.no}.** ${x.caption}`, '', `| ${x.rows[0].join(' | ')} |`, `| ${x.rows[0].map(() => '---').join(' | ')} |`, ...x.rows.slice(1).map((r) => `| ${r.join(' | ')} |`)]
  return x.file ? [`![${x.no}. ${x.caption}](${x.kind === 'table' ? 'tables' : 'figures'}/${x.file})`] : [`*${x.no}. ${x.caption} (no lab result behind it yet)*`]
}

/**
 * The skeleton text. fmt: 'latex' | 'markdown'. labLabel(ref) → the lab's label for a record ('EX1.2 Figure 1'), for
 * the comments that say what each claim rests on.
 */
export function skeleton(m, p, { fmt = 'latex', labLabel = () => '', today = '' } = {}) {
  const nums = m.exhibitNumbers(p)
  const md = fmt === 'markdown'
  const out = []
  const comment = (s) => (md ? `<!-- ${s} -->` : `% ${s}`)
  if (md) out.push(`# ${p.title}`, '')
  else out.push(`% ${p.title}: skeleton from Life Console Paper${today ? ` (${today})` : ''}`, '% Figures: copy the lab files into figures/ (the Research lab page downloads each one).', '')
  // the story, as notes for writing the introduction: the field, gaps (with what they cite), questions and answers
  const no = m.numbers(p)
  const story = [
    ...String(p.territoryPoints ?? '').split('\n').map((x) => x.trim()).filter(Boolean).map((x) => `Field: ${x}`),
    p.problem ? `Problem: ${p.problem}` : '',
    p.aim ? `Aim: ${p.aim}` : '',
    p.gap ? `Gap: ${p.gap}` : '',
    ...m.gaps(p.ref).map((g) => `${no.get(g.ref)} ${g.title}${g.cites ? ` [cites ${g.cites}]` : ''}`),
    ...m.questions(p.ref).filter((q) => q.status !== 'dropped').map((q) => `${no.get(q.ref)} (${q.role || 'primary'}) ${q.title}${q.answer ? ` → ${q.answer}` : ''}${m.closesOf(q).length ? ` (closes ${m.closesOf(q).map((r) => no.get(r)).join(', ')})` : ''}`),
  ].filter(Boolean)
  out.push(...story.map(comment))
  if (story.length) out.push('')
  const appendix = []
  m.sections(p.ref).forEach((s, si) => {
    const head = md ? `## ${si + 1} ${s.title}` : `\\section{${tex(s.title || S_KIND[s.kind] || 'Section')}}\\label{sec:${slug(s.kind || s.title)}}`
    out.push(head, '')
    m.claims(s.ref).filter((c) => c.status !== 'cut').forEach((c, ci) => {
      const ev = m.evidenceOf(c).filter((x) => x.rec && (x.p === 'supports' || x.p === 'contradicts')).map((x) => `${x.p} ${labLabel(x.ref) || x.rec.title}`)
      out.push(comment(`C${si + 1}.${ci + 1} [${ROLES[c.role] ?? c.role ?? ''}; ${c.status}]${ev.length ? ` ${ev.join('; ')}` : ' no evidence yet'}`))
      out.push(md ? (c.statement || c.title) : tex(c.statement || c.title), '')
    })
    for (const e of m.exhibits(s.ref)) {
      const x = exhibitInfo(m, e, nums)
      const lines = md ? mdExhibit(x) : texExhibit(x)
      if ((e.placement || 'main') === 'appendix') appendix.push(...lines, '')
      else out.push(...lines, '')
    }
  })
  if (appendix.length) out.push(md ? '## Appendix' : '\\appendix\n\\section{Additional results}\\label{sec:appendix}', '', ...appendix)
  if (!md) out.push(comment('references.bib: the reading list\'s cited papers (not linked to this paper yet)'), '\\bibliography{references}')
  return out.join('\n').replace(/\n{3,}/g, '\n\n')
}
