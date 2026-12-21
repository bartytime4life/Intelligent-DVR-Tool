# Contribute to Intelligent DVR

Start with [AGENTS.md](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/AGENTS.md), then follow the
[development and verification guide](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Development-and-checks) for environments,
build/test commands, browser suites and source/data-contract references.

Use an isolated branch or worktree and preserve unfinished work. Reproduce the
specific problem, make a reviewable change, and run the relevant checks. Keep
private recordings, model weights, credentials, face templates and service stores
out of Git. Respect the runtime and hosting files pinned in `AGENTS.md`.

## Before committing

Copy the feed examples and blank pilot or XProtect worksheets outside this
checkout before filling them in. Git tracks edits to the originals even when
copies are ignored. Keep operator data out of `public/`, `src/` and
`dist/client/`. The PC kit checks the five public configuration examples
against reviewed hashes and rejects unexpected types of client files. Build
it in a clean checkout. Review deliberate template changes before updating
the hashes in `scripts/build-pc-kit.py` or `tests/test_private_files.py`.

Use a [GitHub no-reply commit address](https://docs.github.com/en/account-and-profile/how-tos/email-preferences/setting-your-commit-email-address)
if you want to keep your email private. Check trailers as well as the author
and committer. Review screenshots, archives, metadata and staged changes
locally. Remove personal paths and real site details from test evidence.

Run these checks from the repository root with Python and Gitleaks 8.30.1.
The first command should list no files. The last command checks staged changes.

```sh
git ls-files -ci --exclude-per-directory=.gitignore
python3 -m unittest discover -s tests -p 'test_private_files.py'
gitleaks git --staged --redact=100 --max-archive-depth=4 --max-decode-depth=2
```

The Linux workflow scans the clean checkout after push. A passing scan
cannot establish that all private information is absent. If you find an
exposed credential, revoke or rotate it promptly. Report the location
privately without pasting the value into a public issue, log or pull request.

## Submitting changes

Update canonical guides with behavior changes, regenerate their
[Wiki companions](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Wiki-publication), and preserve historical receipts. Include
the tested revision, actual pass/skip counts and remaining limits in the review.
Public source, a passing test and an installed deployment are separate states.

Report security issues through [SECURITY.md](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Security-boundary). The repository has no
assigned software license; see [project terms](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Repository-overview#checks-and-project-terms)
and [third-party notices](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Third-party-notices) before reuse.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/CONTRIBUTING.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
