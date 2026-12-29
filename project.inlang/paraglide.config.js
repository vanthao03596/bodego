/** How `messages/*.json` become the functions in `src/paraglide`, for Vite and for `paraglide-js compile`. */
export default {
  outdir: './src/paraglide',
  // `src/lib/text.ts` says which language it is.
  strategy: ['baseLocale'],
}
