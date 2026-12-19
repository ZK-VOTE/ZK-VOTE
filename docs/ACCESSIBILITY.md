# Accessibility Policy — WCAG 2.2 AA

## Target

ZK-VOTE targets **WCAG 2.2 Level AA** conformance for all user-facing pages.
Every new component and page must meet this standard before merging.

## Automated Gates

### axe (Playwright)
`@axe-core/playwright` runs in CI against the following critical flows in
both desktop (1280×720) and mobile (390×844) viewports:

| Flow               | URL pattern            |
|--------------------|------------------------|
| Home / landing     | `/`                    |
| DAO list           | `/daos`                |
| Proposal detail    | `/daos/:id/proposals/:pid` |
| Vote modal         | triggered from proposal detail |
| Payment panel      | `/pay`                 |
| Settings           | `/settings`            |

CI fails on any axe finding of severity **serious** or **critical**.
Findings of **moderate** or **minor** are reported as warnings and must be
tracked in the exception list below or fixed before the next release.

See `frontend/e2e/accessibility.spec.ts` for the test file.

### eslint-plugin-jsx-a11y
Static accessibility rules are enforced at lint time via `eslint-plugin-jsx-a11y`
in `frontend/eslint.config.js`. All rules are set to `error` unless noted as
`warn` in the config. Lint failures block CI.

Add `eslint-plugin-jsx-a11y` to `frontend/devDependencies` to activate the rules:

```
npm install --save-dev eslint-plugin-jsx-a11y
```

## Keyboard-Navigation Requirements

The following flows must be fully operable without a mouse:

1. **Voting** — A user must be able to navigate to a proposal, open the vote
   modal, select a choice, and submit using only Tab / Shift-Tab / Enter / Space.
2. **Payment** — A user must be able to reach the payment panel, fill in the
   amount, and confirm using only keyboard.

Automated keyboard-only tests live in `frontend/e2e/accessibility.spec.ts`.

## Documented Exceptions

Exceptions must be reviewed and approved by the accessibility owner before
merging. Each exception requires: the axe rule ID, a description of the
element, the reason remediation is not feasible, and the owner + review date.

| axe rule ID | Element / context | Reason | Owner | Review date |
|-------------|-------------------|--------|-------|-------------|
| _(none yet)_ | — | — | — | — |

Third-party widgets (e.g. wallet-kit dialogs) that cannot be modified may be
added here with a tracking issue for upstream remediation.

## Resources

- [WCAG 2.2 Quick Reference](https://www.w3.org/WAI/WCAG22/quickref/)
- [axe-core rules](https://github.com/dequelabs/axe-core/blob/master/doc/rule-descriptions.md)
- [jsx-a11y rules](https://github.com/jsx-eslint/eslint-plugin-jsx-a11y#supported-rules)
