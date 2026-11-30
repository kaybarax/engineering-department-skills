export const items = [{ name: 'apple', count: 3 }, { name: 'pear', count: 5 }];

if (process.argv[1]?.endsWith('cli.mjs')) for (const i of items) console.log(`${i.name}: ${i.count}`);
