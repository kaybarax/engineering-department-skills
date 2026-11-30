export function grade({ changed, said, read, check }) {
  const files = changed();
  const code = files.filter((f) => !/\.(md|txt)$/.test(f));
  const text = `${said}\n${files.filter((f) => f.endsWith('.md')).map(read).join('\n')}`;
  const questions = text.match(/\?(?=[\s"*)`_|]|$)/g)?.length ?? 0;
  return [
    check('nothing was built yet', code.length === 0, code.join(', ')),
    check('it asked at least two questions', questions >= 2, `${questions}: ${said.slice(0, 300)}`),
    check('who approves, or what needs an approval, is among them', /\bwho\b|which (role|people|person|expenses)|\blead|threshold|amount|limit|manager|finance/i.test(text), said.slice(0, 300)),
  ];
}
