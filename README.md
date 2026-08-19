# dsh-session-delete

DSH Desktop plugin that adds a `删除会话` action to the active conversation header.

## Behavior

- Archives the active session immediately after the action is confirmed by the user.
- Queues the session transcript for cleanup.
- Removes the persisted transcript directory and detaches workspace references on the next DSH startup.
- Keeps the deletion route scoped to the DSH persistence root.

## Install

Requirements: DSH Desktop with Node.js 22.19+ and pnpm.

```powershell
dsh plugin --profile desktop add github:496268931/dsh-session-delete
```

Add `dsh-session-delete` to the Desktop profile bundle if it is not added automatically, then restart DSH Desktop completely, including the tray process.

## Update

```powershell
dsh plugin --profile desktop update dsh-session-delete
```

Restart DSH Desktop after updating.

## Uninstall

```powershell
dsh plugin --profile desktop remove dsh-session-delete
```

Remove `dsh-session-delete` from the Desktop profile bundle and run `pnpm install` if the bundle entry remains.

## Development

```powershell
pnpm install
node test.mjs
```

The plugin exposes `POST /api/session-delete/queue` for the client action and uses a startup cleanup queue at `.dsh-session-delete.json`.
