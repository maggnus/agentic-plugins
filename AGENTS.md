# Repository rules

- Plugins target all agent platforms that can support them (Claude Code, Codex,
  Antigravity, and other compatible agent runtimes). Packaging valid manifests
  for both Claude Code and Codex is mandatory for every plugin, alongside
  portable skill/hook support for other compatible hosts.
- Local installation is strictly forbidden. Install and update plugins only from
  `maggnus/agentic-plugins` on GitHub pinned to a published immutable release tag.
- Never install from a local directory or clone, connect a local plugin directory,
  copy files into installation directories, or manually edit the plugin cache.
- Every change bumps one shared version across all plugins and publishes to GitHub.
  All Claude Code manifests use the tag version without `v`; all Codex manifests
  use the same version with a shared technical suffix `+codex.<timestamp>`.
- Version bumps, release commits, and tags are created by semantic-release in
  GitHub Actions after pushing to `main`. Never bump versions manually; wait for
  a successful release.
- Publishing workflow and installation commands are documented in `README.md`.
