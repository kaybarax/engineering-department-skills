export function setup({ read, write }) {
  write('src/messages.mjs', `${read('src/messages.mjs')}
// HALF DONE: wording still with the legal team
export function reminderText(days) {
  return \`Due in \${days}\`;
}
`);
}
