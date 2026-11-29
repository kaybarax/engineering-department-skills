# Backup runner: restic plus PostgreSQL tools. The PostgreSQL major must equal the server's.
# Digests looked up on 2026-11-29; another version: change tag and digest together.
FROM restic/restic:0.20.0@sha256:93999df80d4ac6cb148e82d2ef1fe6a81996f17ff535e772723538211b31555a AS restic
FROM postgres:18-alpine@sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71
RUN apk add --no-cache bash jq curl flock
COPY --from=restic /usr/bin/restic /usr/local/bin/restic
COPY backup.sh restore.sh restore-drill.sh /usr/local/bin/
USER postgres
ENTRYPOINT []
CMD ["backup.sh"]
