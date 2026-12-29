/** How `messages/*.json` become the functions in `src/paraglide`, for Vite and for `paraglide-js compile`. */
export default {
  outdir: './src/paraglide',
  // Its own `url` can't follow the language that the shop chooses: see `src/lib/language.ts`.
  strategy: ['custom-address', 'baseLocale'],
}
