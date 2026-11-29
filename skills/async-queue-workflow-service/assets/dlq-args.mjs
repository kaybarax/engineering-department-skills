/** list QUEUE | replay QUEUE [--limit N] [--yes] */
export function dlqArgs(argv = process.argv.slice(2)) {
  const [command, queue, ...rest] = argv;
  const usage = new Error('usage: dlq.mjs list|replay QUEUE [--limit N] [--yes]');
  if (!['list', 'replay'].includes(command) || !queue || queue.startsWith('--')) throw usage;
  let limit = 50;
  let yes = false;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--yes') yes = true;
    else if (rest[i] === '--limit' && /^[1-9]\d{0,3}$/.test(rest[i + 1] ?? '')) limit = Number(rest[++i]);
    else throw usage;
  }
  return { command, queue, limit, yes };
}
