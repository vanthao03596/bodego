# Agent notes

Before changing the panel (`src/`), read [CONTRIBUTING.md](CONTRIBUTING.md): where things go, and how
data, forms, colors and spacing work. For the API, read [api/README.md](api/README.md).

## Checks

- Before pushing, run `pnpm check` in the root, once. It runs GitHub's checks for the parts that differ
  from `origin/main` (panel, website, API), one after the other, and not again for files that passed
  already. All of them take about 5 minutes. To check one part: `pnpm check api`.
- While working, run only what covers the change: `pnpm vitest run src/test/orders.test.tsx`, or
  `go test ./internal/tax`.
- Don't run several checks at the same time, also not from subagents or other worktrees. Each one uses
  every core, so together they aren't faster, need twice the memory, and good tests run out of time.
  `pnpm check` waits for its turn.

## ui-sdk

- Before using ui-sdk, follow the `ui-sdk` skill if it's installed, and read
  `node_modules/@ui-sdk/react/docs/llms.txt`.
- To build a new component, also search `node_modules/@ui-sdk/react/docs/core.md` by heading, and
  read `rendering.md` next to it.

## Storefront

`storefront/` is a separate TanStack Start app with its own packages and checks. Run its commands
there. TanStack's own skills come inside its packages and match the installed version, so there is
nothing to install. Before changing routes, loaders or server functions, read the ones that fit:

- `storefront/node_modules/@tanstack/react-start/skills/`
- `storefront/node_modules/.pnpm/node_modules/@tanstack/start-client-core/skills/`
- `storefront/node_modules/.pnpm/node_modules/@tanstack/router-core/skills/`

What the design skills below say about staff doesn't hold there: its visitors are customers, most of
them on phones. How the pages answer a tap and what may move is under "Touch and motion" in
`storefront/README.md`.

## Design skills

Seven skills from [emilkowalski/skills](https://github.com/emilkowalski/skills) are in
`.agents/skills`. Use `animate` to add motion, `review-animations` and `interrupt-ui` to check it,
`mobile-native` for phones, `break-ui` for worst-case data, `fix-layout-shift` for things that jump,
and `emil-design-eng` for other polish.

- Where they disagree with ui-sdk, ui-sdk wins: build with its parts, not Base UI, Sonner, cmdk or
  Motion, and leave the drawer's own motion alone. They mention `pick-ui-library` and `choreograph`,
  which aren't installed.
- Staff use this panel all day: menus, selects and search open instantly. Press, dialog, popover and
  toast motion is in one place, `src/styles.css`. Don't add it per component.
- Don't edit the skills here. `npx skills update` replaces them.
