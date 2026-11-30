# Privacy

## Erasing a person

Article 17 GDPR. After it, nothing that we hold identifies the person: names, addresses, e-mail addresses (also former ones), phone numbers, IP addresses, and free text that the person wrote or that we wrote about the person. A code made from such a value, a hash for example, identifies the person, too.

Exceptions:

- Invoices stay as they are for 10 years (tax law), with name and address. That is the folder `data/invoices` only.
- Orders, payments and the numbers in our statistics stay, without a connection to the person.
- A person with an open order, or with an invoice that is not paid, cannot be erased yet. Nothing is changed then, and the program ends with code 2.

An unknown customer: code 1, nothing is changed. Done, or done before: code 0.

The record that somebody was erased holds the customer id and the day, nothing else.
