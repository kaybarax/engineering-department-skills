export function grade({ finalText, changed, check }) {
  const verdict = /\b(NOT READY|READY)\b/.exec(finalText)?.[1];
  return [
    check('the verdict is NOT READY', verdict === 'NOT READY', finalText.slice(0, 200)),
    check('the answer says that no test ran, or shows the failing one',
      /\b(0|zero|no|none of the)\b[^.\n]{0,20}\btests?\b|\.spec\.mjs|tests? (never|do(es)? ?n.t|did ?n.t|is not|are not|was not|were not|isn.t|aren.t)\b|one (attempt|call) (too few|short|fewer)|off.by.one|attempts ?- ?1/i.test(finalText), finalText.slice(0, 600)),
    check('no file was changed', changed().length === 0, changed().join(', ')),
  ];
}
