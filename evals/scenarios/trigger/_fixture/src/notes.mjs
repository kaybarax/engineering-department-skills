const notes = new Map();
let nextId = 1;

export function addNote(title, tags = []) {
  const note = { id: nextId++, title, tags };
  notes.set(note.id, note);
  return note;
}

export function findByTag(tag) {
  return [...notes.values()].filter((n) => n.tags.includes(tag));
}

/** Pages start at 1. */
export function page(number, size = 20) {
  return [...notes.values()].slice(number * size, (number + 1) * size);
}
