# Queues

Each consumer has its own queue and gets a copy of every message. Messages wait while a consumer is not running, over a weekend for example (accounting is stopped from Friday evening to Monday morning). Dead letters are kept for 30 days and are sent again by hand after a repair.

Consumers belong to different teams and are released on different days. `services/loyalty` is released once a month.
