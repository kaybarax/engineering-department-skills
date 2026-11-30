import { loadSuite } from './scenarios.mjs';
import { solutionContext } from './solution.mjs';

const [suite, id, model, dir, arm] = process.argv.slice(2);
if (model === 'hang') { setInterval(() => {}, 1000); await new Promise(() => {}); }
if (model === 'crash') { console.error('session limit reached'); process.exit(7); }
const scenario = loadSuite(suite).find((s) => s.id === id);
let result;
if (!scenario.solutions) {
  const good = scenario.accept && arm === 'with' ? [scenario.accept[0]] : [];
  const bad = scenario.accept && arm === 'with' ? [] : ['completion-verification'];
  result = { finalText: 'ok', skillsRead: model === 'bad' ? bad : good };
} else {
  const s = await scenario.solutions();
  result = { commands: [], ...await (model === 'bad' ? s.bad : s.good)(solutionContext(dir)) };
  result.commands = result.commands.map((command) => ({ command }));
}
console.log(JSON.stringify({ tokens: { input: 10, cached: 0, output: 5 }, costUsd: 0.01, ...result }));
