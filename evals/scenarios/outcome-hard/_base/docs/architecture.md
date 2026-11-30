# Architecture

Every service runs in two or more containers behind the load balancer. Services share one database server and talk to each other through queues. Files that several containers need live on a shared volume.

Money is kept as whole cents. Times are UTC, as ISO strings.
