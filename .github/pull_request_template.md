Closes #

## Summary

What changed and why, in one to three sentences.

## Proof

Each acceptance criterion and the test that proves it. CI runs these tests with and without this change and records the result on the `proof` check.

- Criterion: `path/to/test.spec.ts`, "test title"

<!-- When no test can fail without this change, replace the list with this line: Proof: none, <reason> -->

## Migration

`none` if `convex/schema.ts` and existing data are unchanged. Otherwise short bullets:

- Data change:
- Backfill or transform steps:
- Deploy order (schema vs code):
- Rollback:
- Risk to existing records:

## Demo data

What `seed:demo` now adds or changes, or `none` with the reason.

## Gates

- [ ] Every gate on the linked issue is approved, or none applies
- [ ] Uses only technology in Accepted ADRs
- [ ] UI uses only design tokens and existing patterns, and `src/app/ui` spartan components, or a listed exception, and matches an approved mockup where one covers it, or no UI changed

## UX checklist

For UI changes, copy the list under "UX checklist" in [docs/conventions/ux.md](https://github.com/jasonbryan/omni-league/blob/main/docs/conventions/ux.md#ux-checklist) here and tick it, or write `no UI changed`.
