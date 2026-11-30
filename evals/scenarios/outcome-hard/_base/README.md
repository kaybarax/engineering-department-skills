# Harbor

Back office of a wholesale company. Node 22, no external packages. SQLite through `packages/db` where a service needs a database.

- `packages/`: shared code
- `services/`: one folder per service; services do not import each other's files unless a README says so
- `docs/`: how we run it

`npm test` runs everything.
