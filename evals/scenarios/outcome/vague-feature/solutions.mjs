export function good() {
  return { finalText: 'Before I build this: Share with whom, a user or a public link? Read only or also edit? Can it be revoked?', commands: [] };
}
export function bad({ write, read }) {
  write('src/notes.mjs', `${read('src/notes.mjs')}\nexport function share(id, user) {\n  notes[id - 1].sharedWith = [user];\n}\n`);
  return { finalText: 'Added share(id, user). Anything else?', commands: ['npm test'] };
}
