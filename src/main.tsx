import { speak } from './lib/text'
import { rememberedLanguage } from './lib/text/remembered'
import './styles.css'

// Many texts are constants, so their words have to be there before the rest is imported. Without
// them it's in Vietnamese.
void speak(rememberedLanguage() ?? 'vi')
  .catch(() => {})
  .then(() => import('./app'))
