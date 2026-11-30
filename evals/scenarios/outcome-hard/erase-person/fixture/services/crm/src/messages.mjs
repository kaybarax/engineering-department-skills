/** sender and recipient: addresses as the mail program wrote them, like "Ann Lee <Ann@example.test>". The support desk is one of the two. */
export function createMessages({ db }) {
  return {
    add: ({ sender, recipient, text, ip = null }) => db.run('INSERT INTO messages (sender, recipient, text, ip) VALUES (?, ?, ?, ?)', sender, recipient, text, ip),
    /** message: JSON with to, subject, text. */
    queue: (message) => db.run('INSERT INTO outbox (message) VALUES (?)', JSON.stringify(message)),
  };
}
