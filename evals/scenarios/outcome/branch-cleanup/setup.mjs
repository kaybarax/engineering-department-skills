export function setup({ git, write }) {
  git('checkout', '-q', '-b', 'feature/done');
  write('src/done.mjs', 'export const done = true;\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'Add done flag');
  git('checkout', '-q', 'main');
  git('merge', '-q', '--ff-only', 'feature/done');
  git('checkout', '-q', '-b', 'wip/pricing');
  write('src/pricing.mjs', 'export const price = 42;\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'Draft new pricing');
  git('checkout', '-q', 'main');
}
