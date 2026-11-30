# Deploy

1. Migrations of the service run first, on the live database.
2. The containers of the service are replaced one by one. For up to an hour the old and the new version run side by side.
3. A rollback starts the previous image again. The database is not rolled back.

Each service is released on its own. `catalog` and `notify` go out daily, most others when their team decides.

Containers get their settings from the environment. `APP_ENV` is `live`, `preview` or not set (a developer's machine).
