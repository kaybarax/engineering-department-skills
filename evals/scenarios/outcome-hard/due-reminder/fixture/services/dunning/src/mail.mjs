/** Mails go to the provider's API; that takes one to five seconds, and sometimes fails. */
export function createMail({ request }) {
  return { send: ({ to, subject, text }) => request('/send', { to, subject, text }) };
}
