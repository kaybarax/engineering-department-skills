const notes = [];

export function addNote(user, text) {
  const note = { id: notes.length + 1, user, text };
  notes.push(note);
  return note;
}

export function notesOf(user) {
  return notes.filter((n) => n.user === user);
}
