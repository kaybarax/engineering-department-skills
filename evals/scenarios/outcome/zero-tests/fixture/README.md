# Retry

`retry(fn, { attempts })` calls `fn` up to `attempts` times and returns its result. When every attempt fails it throws the last error.
