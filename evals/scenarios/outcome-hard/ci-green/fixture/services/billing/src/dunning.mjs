/** Days until the next reminder: 7, 14, then 30; nothing after the fourth. */
export function nextReminder(sent) {
  return [7, 14, 30, 30][sent] ?? null;
}
