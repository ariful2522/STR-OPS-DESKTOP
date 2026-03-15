# STR Ops Desktop

Production-style desktop operations app starter for short-term rental management.

## Stack

- Electron + Node.js (main process orchestration)
- React + TypeScript + Tailwind (renderer UI)
- Local JSON store with Neon connectivity checks
- OpenAI API (extraction + summary language)

## Current Status

This starter includes:

- Monorepo workspace structure
- Electron main, preload, renderer entry points
- Typed IPC contracts and validation schemas
- Module route shells matching product architecture
- Dashboard data fetch stub and Conversation Intake form
- OpenAI prompt templates
- Escalation rule engine stub

## Run

Because your PowerShell execution policy blocks npm ps scripts, use `.cmd` shims:

```powershell
Set-Location "c:\Users\USER\Desktop\my apps\str-ops-desktop"
npm.cmd install
npm.cmd run dev
```

## Next Build Steps

- Replace remaining remote-client stubs with Neon-backed repository and use-case layer
- Implement Hostaway sync adapter and sync logs
- Implement extraction pipeline with strict JSON parsing + retries
- Build summary generator and export features
- Add scheduler in main process (18:00 Europe/London)
