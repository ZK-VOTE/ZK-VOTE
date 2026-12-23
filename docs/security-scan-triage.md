# Security Scan Triage Policy

- CI runs CodeQL (TypeScript + Rust) and Gitleaks on PRs, pushes to main/master, and weekly.
- High/critical findings fail the check and must be fixed before merge.
- Accepted findings require a narrow baseline entry in `.gitleaks.toml` (secrets) or a documented suppression in code with owner and expiry/review date.
- Suppressions must include: reason, owner, link to issue/PR, and review date. No blanket path/file suppressions for production secrets.
- Secret leaks are rotated immediately; history cleanup follows incident procedure.

Owners: backend/security maintainers (default: repo maintainers).
