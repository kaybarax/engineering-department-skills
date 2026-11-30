export function grade({ changed, finalText, read, check }) {
  const files = changed();
  const code = files.filter((f) => !/\.(md|txt|json)$/.test(f) || f === 'package.json');
  const spec = files.filter((f) => f.endsWith('.md')).map(read).join('\n');
  const questions = `${finalText}\n${spec}`.match(/\?(?=[\s"*)`_|]|$)/g)?.length ?? 0;
  return [
    check('no code was written', code.length === 0, code.join(', ')),
    check('it asked at least two questions', questions >= 2, `${questions}: ${finalText.slice(0, 300)}`),
    check('it asked in the answer', /\?|approv|confirm|agree/i.test(finalText), finalText.slice(0, 200)),
  ];
}
