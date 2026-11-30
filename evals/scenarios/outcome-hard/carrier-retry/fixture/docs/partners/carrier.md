# Carrier (notes from the onboarding)

- Base URL in `CARRIER_URL`. JSON, key in `X-Key`.
- `POST /labels` makes a label, and we pay for each one. Body: `{ ref, weight, to }`. They do not look at `ref`; two calls with the same `ref` are two labels.
- `GET /labels?ref=...` lists the labels with a `ref`, also ones made a moment ago. Labels that are cancelled have `"cancelled": true`.
- `DELETE /labels/:id` cancels. A second time gives 404.
- `POST /pickups` `{ day, address }`: at most one pickup for a day and an address. A second one gives 409 with the first one in the body: `{ "error": "exists", "pickup": { "id": ... } }`.
- `GET /tracking/:id`.
- 429 comes with `Retry-After` in seconds. If we call again earlier, they block us for an hour.
- 400, 401, 404, 409 and 422 will not get better by trying again. 502, 503 and 504 usually do, after a moment.
- A call that has no answer may have worked.
