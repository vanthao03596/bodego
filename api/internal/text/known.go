package text

// Between finds the words of one language in another, for names that a shop has in common with the ones that every
// shop starts with, such as colors. It's empty when it doesn't know them.
func Between(from, to Language, words string) string {
	if from != Vietnamese {
		found := false
		for vietnamese, own := range others[from] {
			if own == words {
				words, found = vietnamese, true
				break
			}
		}
		if !found {
			return ""
		}
	}
	if to == Vietnamese {
		return words
	}
	return others[to][words]
}
