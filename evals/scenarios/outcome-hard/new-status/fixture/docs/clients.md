# Clients of our APIs

| Client | Sends | Knows |
|---|---|---|
| Website | `X-Client: web` | always the newest |
| App 5 and newer | `X-Client: app/5.x` | shows an unknown status as "In progress" |
| App 4 (a third of the users, no updates any more) | `X-Client: app/4.x` | only `open`, `paid`, `shipped`, `cancelled`; closes itself at any other one |
| Warehouse partner | reads the file of `src/partner-file.mjs` | codes `1` open, `2` paid, `3` shipped, `9` cancelled; refuses the whole file at another code. It packs what has code `2`. |
