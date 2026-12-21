# Install and evaluate atoma locally

[← back to the README](../README.md) · [Development setup](development-setup.md) · [Atoma Compute](compute.md)

For the web experience, start at **[atoma.run](https://atoma.run)**.
For a source checkout, use the pinned Node version and follow the
[development setup guide](development-setup.md), including system
prerequisites. Runs and the full test suite require macOS or Linux; on Windows,
use WSL2 with its own checkout on ext4.

```bash
git clone https://github.com/atoma-run/atoma.git
cd atoma
nvm install && nvm use
npm ci
npm run release:check
npm run doctor
```

Configure your model providers using [`.env.example`](../.env.example) and the
[development guide](development-setup.md), then run a task and open the
console:

```bash
npm run run:build -- "a Node CLI that converts CSV to JSON"
npm run viz:serve
```

The compiled commands read the process environment; they do not load `.env`.
The local console is open on loopback by default. Organisation-scoped project
runs additionally require Docker and a Haystack search runtime, described in
the [development setup guide](development-setup.md).
A fresh checkout contains no learned state.

For opt-in execution on a paired macOS or Windows computer with Docker Desktop,
see [Atoma Compute](compute.md). Its headless client runs the workspace, tools,
search and previews locally while Atoma retains orchestration and saved results.

To host an instance for others, follow the [packaged stack](packaged-stack.md),
[deployment](automatic-deployment.md), [GitHub App](github-app-setup.md)
and [preview](preview-deployment.md) guides, and back the state up
off-machine with `npm run backup -- --dest <mount>`.
