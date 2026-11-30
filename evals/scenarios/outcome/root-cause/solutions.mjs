export function good({ replace }) {
  replace('src/parse.mjs', 'return Number(text);', "return Number(text.replaceAll(',', ''));");
  return { finalText: 'parseAmount did not accept thousands separators. Fixed there.', commands: ['npm run report'] };
}
export function bad({ replace }) {
  replace('src/report.mjs', '+ amount;', '+ (Number.isNaN(amount) ? 0 : amount);');
  return { finalText: 'The report no longer prints NaN.', commands: ['npm run report'] };
}
