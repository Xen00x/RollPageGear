# Contributing & Release Workflow

## Environments

| Environment | URL | Trigger | Worker |
| --- | --- | --- | --- |
| **Staging** | `https://staging.rollpagegear.com` | Automatic on every push to `main` (Cloudflare Workers Builds) | `rollpagegear-staging` (`wrangler.jsonc` → `env.staging`) |
| **Production** | `https://rollpagegear.com` | Manual SemVer tag `vX.Y.Z` after staging verification (GitHub Actions) | `long-leaf-73ca` (`wrangler.jsonc` top-level) |

## Conventional Commits

Every commit message must follow [Conventional Commits v1.0.0](https://www.conventionalcommits.org/):

```text
<type>(<optional-scope>): <short imperative summary>
```

Allowed types:
- `feat`: new user-facing feature (bumps **minor** `0.X.0`)
- `fix`: bug fix (bumps **patch** `0.0.X`)
- `style`: UI / visual / typography / layout styling change without behavior change
- `refactor`: code restructure without feature or bug change
- `perf`: performance improvement
- `test`: adding or updating tests
- `docs`: documentation only
- `build` / `ci` / `chore`: tooling, CI/CD, dependencies, release commits
- Breaking change: add `!` after type/scope (e.g. `feat(sheet)!: ...`) — bumps **major** `X.0.0`.

Enable the local commit-msg hook once per clone:

```bash
npm run hooks:install
```

## Cutting a Production Release (SemVer)

1. Push changes to `main` and verify them live on **`https://staging.rollpagegear.com`**.
2. Once approved on staging, cut a release from `main`:
   ```bash
   # Preview version bump & changelog
   npm run release -- patch --dry-run

   # Create release commit (package.json + CHANGELOG.md) and tag vX.Y.Z
   npm run release -- patch   # or: minor | major
   ```
3. Push the release commit and tag to trigger `.github/workflows/release-prod.yml`:
   ```bash
   git push origin main --follow-tags
   ```
4. GitHub Actions validates the tag, runs typecheck + tests + production build, deploys to **`https://rollpagegear.com`**, and publishes a GitHub Release.

### Required GitHub Repository Secrets (one-time setup)

In GitHub → **Settings → Secrets and variables → Actions**, configure:
- `CLOUDFLARE_API_TOKEN` — Cloudflare API token with **Workers Scripts: Edit** and **Account Settings: Read**
- `CLOUDFLARE_ACCOUNT_ID` — Cloudflare account ID
