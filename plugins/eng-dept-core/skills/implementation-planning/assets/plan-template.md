# Plan: <name>

Spec: docs/spec.md
Architecture decision: docs/adr/<file>.md
Baseline: <command and result, or "new project">
Order and why: <principle followed, in one line>
Assumptions: <each with its reason and the tasks that change if it is wrong, or "none">

### T-01 Walking slice: <one user action, end to end>
- Covers: R-001
- Depends on: none
- Files: src/example/, test/example.int.test.ts
- Test first: test/example.int.test.ts - <behaviour it proves>
- Verify: `bash scripts/verify.sh`
- Undo: <how to take this step back>
- Status: todo

### T-02 <title>
- Covers: R-002
- Depends on: T-01
- Files: src/other/
- Test first: test/other.test.ts - <behaviour it proves>
- Verify: `bash scripts/verify.sh`
- Undo: <how to take this step back>
- Status: todo
