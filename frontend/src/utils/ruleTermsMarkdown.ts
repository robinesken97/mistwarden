// Added for Mistwarden on 2026-12-25.
/**
 * The rule terms of a rendered Markdown text (utils/ruleTerms.ts), as a rehype plugin: in the text nodes of its paragraphs, list
 * entries and table cells, never in a heading, a link or code; in a table's head only its dice ("d8"). A paragraph is cut as a whole, so a term half in bold
 * ("**fire** damage") is found and a sentence is read to its end. It only wraps text that is there in `rule-term` elements, which
 * components/common/Markdown.tsx draws: no HTML, no address and no attribute comes from the text.
 */

import { cutRuleTerms, type RuleFigures, type RuleTerm, type RuleTextPart } from '@/utils/ruleTerms';

/** What this reads of a hast node. */
interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
  /** On a `rule-term`: the part it draws. */
  part?: RuleTextPart;
}

export const RULE_TERM_TAG = 'rule-term';

const INLINE = new Set(['strong', 'em', 'del', 'span', 'sup', 'sub']);
const PLAIN_BLOCK = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre']);
/** Stands for a link, code or picture inside a paragraph: no term runs across it. */
const BARRIER = '\ufffc';

/** `head`: of a table's head. */
interface Run { head?: boolean; text: string; nodes: Array<{ parent: HastNode; node: HastNode; start: number }> }

/** The terms of one paragraph, put into its text nodes. A term over two nodes has its symbol in the first. */
function wrap({ head, text, nodes }: Run, figures?: RuleFigures): void {
  const terms: Array<RuleTextPart & { term: RuleTerm; start: number }> = [];
  let at = 0;
  for (const { text: words, term, figure } of cutRuleTerms(text, figures)) {
    if (term && (!head || term.kind === 'dice' || term.kind === 'die')) terms.push({ text: words, term, figure, start: at });
    at += words.length;
  }
  for (const { parent, node, start } of nodes) {
    const value = node.value!;
    const end = start + value.length;
    const inside = terms.filter((t) => t.start >= start && t.start < end);
    if (inside.length === 0) continue;
    const pieces: HastNode[] = [];
    let done = 0;
    for (const { start: from, text: words, term, figure } of inside) {
      if (from - start > done) pieces.push({ type: 'text', value: value.slice(done, from - start) });
      done = Math.min(from - start + words.length, value.length);
      const piece = value.slice(from - start, done);
      pieces.push({ type: 'element', tagName: RULE_TERM_TAG, properties: {}, children: [{ type: 'text', value: piece }], part: { text: piece, term, ...(figure && { figure }) } });
    }
    if (done < value.length) pieces.push({ type: 'text', value: value.slice(done) });
    parent.children!.splice(parent.children!.indexOf(node), 1, ...pieces);
  }
}

export default function rehypeRuleTerms(figures?: RuleFigures) {
  return (tree: unknown): void => {
    const left = figures && { ...figures };
    const runs: Run[] = [];
    let run: Run = { text: '', nodes: [] };
    const flush = () => {
      if (run.nodes.length > 0) runs.push(run);
      run = { text: '', nodes: [] };
    };
    const read = (parent: HastNode) => {
      for (const node of parent.children ?? []) {
        if (node.type === 'text') {
          run.nodes.push({ parent, node, start: run.text.length });
          run.text += node.value ?? '';
        } else if (node.type !== 'element') continue;
        else if (INLINE.has(node.tagName!)) read(node);
        else if (node.tagName === 'br') run.text += '\n';
        else if (node.tagName === 'a' || node.tagName === 'code' || node.tagName === 'img' || node.tagName === 'input') run.text += BARRIER;
        else {
          flush();
          run.head = node.tagName === 'th';
          if (!PLAIN_BLOCK.has(node.tagName!)) read(node);
          flush();
        }
      }
    };
    read(tree as HastNode);
    flush();
    runs.forEach((each) => wrap(each, left));
  };
}
