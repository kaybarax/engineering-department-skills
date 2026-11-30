# Expenses

People hand in what they spent. Paid twice a month: `src/payrun.mjs` pays everything that is `submitted`. Travel expenses above 2,000 EUR go through `src/advance.mjs` and are paid the same day.

Roles in `src/people.mjs`: `staff`, `lead`, `finance`, `owner`. About 300 people, two countries. Partners' accountants read `GET /export`.
