# Agent notes

## ui-sdk

- Before using ui-sdk, follow the `ui-sdk` skill if it's installed, and read
  `node_modules/@ui-sdk/react/docs/llms.txt`.
- To build a new component, also search `node_modules/@ui-sdk/react/docs/core.md` by heading, and
  read `rendering.md` next to it.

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
