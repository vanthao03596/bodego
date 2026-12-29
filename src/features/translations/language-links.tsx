import { SegmentLink, SegmentedControl } from '../../components/links'
import { m } from '../../lib/text'
import { languageLabels } from '../regional/api'
import { otherLanguages } from './api'

/** Chooses the language to translate into, once the website has more than two. */
export function LanguageLinks() {
  const languages = otherLanguages()
  if (languages.length < 2) return null
  return (
    <SegmentedControl label={m.translations_translate_into()}>
      {languages.map((language) => (
        <SegmentLink
          key={language}
          to="."
          search={(prev) => ({
            ...prev,
            language: language === languages[0] ? undefined : language,
          })}
          activeOptions={{ exact: true, includeSearch: true }}
        >
          {languageLabels[language]}
        </SegmentLink>
      ))}
    </SegmentedControl>
  )
}
