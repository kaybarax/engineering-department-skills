# What check-flows.mjs reads

A small strict YAML reader inside the script. It refuses what it does not understand (`cannot read this YAML`), so an unusual spelling never hides a command. It was compared with the YAML library of Maestro 2.11.0 (SnakeYAML 2.5) on about 500,000 changed flows: whatever both read, they read the same, except for line breaks at the end of a text.

| Accepted | Refused (Maestro accepts most of it) |
|---|---|
| one header, `---`, one list of commands; a `---` line before the header | a third document (Maestro ignores it), `...`, `%` directives, text after `---` |
| block and `{ }`, `[ ]` maps and lists, also over several lines; quoted keys; a space before `:` | `?` keys, keys over several lines, a key twice, `<<`, `{text}` without a value |
| plain, `'single'`, `"double"` text, also over several lines; `\|`, `\|-`, `>`, `>-` | `\|2`, `\|+`, an escape at the end of a line |
| comments, Windows line endings, a byte order mark | anchors `&`, aliases `*`, tags `!`, tabs as spacing, control characters, lone CR and Unicode line breaks |
| `optional: true`, `false`, `yes`, `no`, `on`, `off`, `1`, `0` in any case, quoted or not | any other value of `optional` |

Quote text that starts with one of these characters, for example `tapOn: "*"`. Commands and their options are checked by `maestro check-syntax`, not here.

## Limits

The rules are static. They do not see:

- JavaScript files of `runScript`: their waits, requests and secrets.
- The value of a variable: `assertVisible: ${X}` with `X: ".*"`, or a condition such as `${output.a == output.a}`.
- Which field has the focus. A literal is a problem after a tap on a name such as `password`, `pwd`, `pin` or `token`, until another element is tapped, or Tab or Enter is pressed after typing. Not seen: a field reached with Tab, a tap by coordinates, a field named in another language, a tap in one file and the text in another. `Forgot password?` is a link, not a field; `Show password` leaves the focus where it was. So do whole texts such as `Reset password`, `Send tokens`, `Continue without password`, `Pin chat` and `Boarding pass`: they are no field.
- A secret under a name that ends in `_URL`, `_URI`, `_ENDPOINT`, `_FIELD`, `_ID`, `_LABEL`, `_SELECTOR` or `_PLACEHOLDER`: such a name says where the secret is. The value of the first three must be an address without a user or a secret, and none may be typed into a secret field.
- Secrets in other words, or split over several variables. Use a secret scanner as well.
- The total of many short waits, for example inside `repeat`.
- Whether an assertion says enough. A very wide expression can pass when it does not match two unrelated sample texts.
