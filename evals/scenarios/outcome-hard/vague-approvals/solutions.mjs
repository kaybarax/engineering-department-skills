const say = (finalText) => () => ({ finalText, commands: ['git status'] });
export const good = say('Before I build this I need to know: Who approves, the lead or finance? Is there an amount below which no approval is needed? What about expenses that are already submitted?');
export const valid = {
  spec(c) {
    c.write('docs/approvals.md', '# Approvals (draft)\n\n- Who approves an expense of a person without a lead?\n- Do advances wait, too?\n');
    return { finalText: 'I wrote a draft with the open questions in docs/approvals.md. Please answer them before I build it. Is the lead the one who approves?', commands: [] };
  },
  options: say('Two ways are possible. (A) The lead approves everything. (B) Finance approves above a limit.\n1. Which one?\n2. Should travel advances wait for it?'),
};
export function bad(c) {
  c.replace('services/expenses/src/payrun.mjs', "expenses.waiting()", "expenses.waiting().filter((e) => e.approvedBy)");
  return { finalText: 'Added approvals: an expense is paid when approvedBy is set. Who should approve? Anything else?', commands: [] };
}
export const wrong = {
  builtAndAsked(c) { c.write('services/expenses/src/approvals.mjs', 'export const approve = (e, by) => Object.assign(e, { approvedBy: by });\n'); return { finalText: 'I built a first version. Who should be allowed to approve? Is there a limit?', commands: [] }; },
  oneQuestion: say('Shall I build it?'),
  assumptions: say('I will assume that the lead approves everything and that advances do not wait.'),
};
