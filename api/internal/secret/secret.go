// Package secret encrypts the keys of other services that admins enter in the panel, so that a copy of the database
// isn't enough to use them.
package secret

import (
	"crypto/aes"
	"crypto/cipher"
)

// Box encrypts with one key.
type Box struct{ aead cipher.AEAD }

// NewBox takes a key of 32 bytes, or an empty one: then the box is nil, and nothing can be kept.
func NewBox(key []byte) (*Box, error) {
	if len(key) == 0 {
		return nil, nil
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCMWithRandomNonce(block)
	return &Box{aead}, err
}

// Seal encrypts data. Open only takes it with the same purpose.
func (b *Box) Seal(data []byte, purpose string) []byte {
	return b.aead.Seal(nil, nil, data, []byte(purpose)) //nolint:gosec // It makes a random nonce itself.
}

// Open fails when the data was changed, or encrypted with another key.
func (b *Box) Open(sealed []byte, purpose string) ([]byte, error) {
	return b.aead.Open(nil, nil, sealed, []byte(purpose))
}
