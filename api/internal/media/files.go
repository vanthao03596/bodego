package media

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"path"
	"strings"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

// The places for files. The column store has them.
const (
	inDatabase = "database"
	onDisk     = "local"
	inS3       = "s3"
)

// Config says where the files of images are.
type Config struct {
	// Where new ones go, and those from elsewhere are moved to: database, local or s3.
	Store string
	// Set for a place that has files, also one that they are on their way out of.
	Dir string
	S3  S3
}

// S3 is a bucket at Amazon or at any service that works the same.
type S3 struct {
	Endpoint, Region, Bucket, AccessKeyID, SecretAccessKey string
}

// place keeps files outside of the database.
type place interface {
	put(ctx context.Context, name, kind string, data []byte) error
	// get returns fs.ErrNotExist for a file that isn't there.
	get(ctx context.Context, name string) ([]byte, error)
	// remove is fine with a file that isn't there.
	remove(ctx context.Context, name string) error
	String() string
}

// Files reads and writes the files of images, wherever they are.
type Files struct {
	pool   *pgxpool.Pool
	store  string
	places map[string]place // All but the database.
}

// Open checks the settings.
func Open(pool *pgxpool.Pool, cfg Config) (*Files, error) {
	f := &Files{pool: pool, store: cfg.Store, places: map[string]place{}}
	if cfg.Dir != "" {
		if err := os.MkdirAll(cfg.Dir, 0o750); err != nil {
			return nil, err
		}
		root, err := os.OpenRoot(cfg.Dir)
		if err != nil {
			return nil, err
		}
		f.places[onDisk] = folder{root}
	}
	if cfg.S3.Bucket != "" {
		b, err := openBucket(cfg.S3)
		if err != nil {
			return nil, err
		}
		f.places[inS3] = b
	}
	if f.store != inDatabase && f.places[f.store] == nil {
		return nil, fmt.Errorf("no settings for %q", f.store)
	}
	return f, nil
}

// known are the places that this server can get at.
func (f *Files) known() []string {
	all := []string{inDatabase}
	for name := range f.places {
		all = append(all, name)
	}
	return all
}

// Check writes a small file to the place for new ones, and takes it away again.
func (f *Files) Check(ctx context.Context) error {
	to := f.places[f.store]
	if to == nil {
		return nil
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	name := "check-" + uuid.New().String()
	if err := to.put(ctx, name, "text/plain", []byte("ok")); err != nil {
		return err
	}
	if _, err := to.get(ctx, name); err != nil {
		return err
	}
	return to.remove(ctx, name)
}

// fileOf is the name of the file with the copy that is this wide. The image itself is a file with its ID as the name, and
// has the width 0 here.
func fileOf(id uuid.UUID, width int16) string {
	if width == 0 {
		return id.String()
	}
	return fmt.Sprintf("%s-%d", id, width)
}

// errNoPlace is for files somewhere that the settings no longer say how to get at.
var errNoPlace = errors.New("no settings for the place this file is in")

func (f *Files) get(ctx context.Context, store, name string) ([]byte, error) {
	from := f.places[store]
	if from == nil {
		return nil, fmt.Errorf("%s: %w", store, errNoPlace)
	}
	return from.get(ctx, name)
}

// folder is one on the server's own disk. Its files are in 256 folders, by the first letters of their names: no folder
// gets so many that listing it takes long.
type folder struct{ root *os.Root }

func (f folder) String() string { return f.root.Name() }

func shelf(name string) string { return path.Join(name[:2], name) }

func (f folder) put(_ context.Context, name, _ string, data []byte) error {
	if err := f.root.Mkdir(name[:2], 0o750); err != nil && !errors.Is(err, fs.ErrExist) {
		return err
	}
	// Under another name first, so that nobody ever sees half of it.
	draft := shelf(name) + "." + uuid.New().String()
	file, err := f.root.OpenFile(draft, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	_, err = file.Write(data)
	if err == nil {
		err = file.Sync()
	}
	if err = errors.Join(err, file.Close()); err == nil {
		err = f.root.Rename(draft, shelf(name))
	}
	if err != nil {
		_ = f.root.Remove(draft)
	}
	return err
}

func (f folder) get(_ context.Context, name string) ([]byte, error) {
	return f.root.ReadFile(shelf(name))
}

func (f folder) remove(_ context.Context, name string) error {
	if err := f.root.Remove(shelf(name)); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return nil
}

type bucket struct {
	client *minio.Client
	name   string
}

func openBucket(cfg S3) (*bucket, error) {
	at, err := url.Parse(cfg.Endpoint)
	if err != nil {
		return nil, err
	}
	client, err := minio.New(at.Host, &minio.Options{
		Creds:  credentials.NewStaticV4(cfg.AccessKeyID, cfg.SecretAccessKey, ""),
		Secure: at.Scheme == "https", Region: cfg.Region, MaxRetries: 3,
	})
	if err != nil {
		return nil, err
	}
	return &bucket{client, cfg.Bucket}, nil
}

func (b *bucket) String() string {
	return b.name + ", " + strings.TrimSuffix(b.client.EndpointURL().Host, "/")
}

func (b *bucket) put(ctx context.Context, name, kind string, data []byte) error {
	_, err := b.client.PutObject(ctx, b.name, name, bytes.NewReader(data), int64(len(data)), minio.PutObjectOptions{
		ContentType: kind, DisableMultipart: true,
	})
	return err
}

func (b *bucket) get(ctx context.Context, name string) ([]byte, error) {
	object, err := b.client.GetObject(ctx, b.name, name, minio.GetObjectOptions{})
	if err != nil {
		return nil, err
	}
	defer func() { _ = object.Close() }()
	data, err := io.ReadAll(object)
	if minio.ToErrorResponse(err).StatusCode == http.StatusNotFound {
		return nil, fmt.Errorf("%w: %w", fs.ErrNotExist, err)
	}
	return data, err
}

func (b *bucket) remove(ctx context.Context, name string) error {
	return b.client.RemoveObject(ctx, b.name, name, minio.RemoveObjectOptions{})
}
