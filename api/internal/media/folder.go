package media

import (
	"context"
	"fmt"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Folder holds images and other folders. It's only a way to sort them: their files don't know about it.
type Folder struct {
	ID       int64  `json:"id"`
	ParentID *int64 `json:"parentId" doc:"Null: at the top."`
	Name     string `json:"name"`
	Count    int    `json:"count" doc:"How many images are right in it."`
}

// Folders are all there are, with how many images there are in all.
type Folders struct {
	Folders    []Folder `json:"folders" nullable:"false"`
	Count      int      `json:"count" doc:"Of all images."`
	Size       int64    `json:"size" doc:"In bytes."`
	Loose      int      `json:"loose" doc:"Images in no folder."`
	Unused     int      `json:"unused" doc:"Images that are shown nowhere."`
	UnusedSize int64    `json:"unusedSize"`
}

// FolderFields are the parts of a folder that can be edited.
type FolderFields struct {
	Name     rest.Field[string] `json:"name,omitzero" minLength:"1" maxLength:"100"`
	ParentID rest.Field[int64]  `json:"parentId,omitzero"`
}

// maxDepth is how many folders can be in one another.
const maxDepth = 10

func readFolder(ctx context.Context, db rest.DB, id int64) (Folder, error) {
	return rest.Row[Folder](ctx, db, `SELECT id, parent_id, name, (SELECT count(*) FROM image i WHERE i.folder_id = f.id) AS count FROM image_folder f WHERE id = $1`, id)
}

func saveFolder(ctx context.Context, tx pgx.Tx, id int64, in FolderFields) (int64, error) {
	var c rest.Columns
	if in.Name.Sent {
		if in.Name.Value = clean(in.Name.Value); in.Name.Value == "" {
			return 0, rest.Invalid("name", msg.CantBeEmpty())
		}
	}
	c.Add("name", in.Name)
	c.Add("parent_id", in.ParentID)
	// Two people who move folders at once could put each into the other.
	if _, err := tx.Exec(ctx, `LOCK TABLE image_folder IN SHARE ROW EXCLUSIVE MODE`); err != nil {
		return 0, err
	}
	var err error
	if id == 0 {
		id, err = c.Insert(ctx, tx, "image_folder")
	} else {
		err = c.Update(ctx, tx, "image_folder", id)
	}
	if err != nil {
		return 0, err
	}
	var circle bool
	var above, below int
	err = tx.QueryRow(ctx, `WITH RECURSIVE up AS (
		SELECT id, parent_id, 1 AS depth FROM image_folder WHERE id = $1
		UNION ALL SELECT f.id, f.parent_id, up.depth + 1 FROM image_folder f JOIN up ON f.id = up.parent_id
		) CYCLE id SET is_cycle USING path, down AS (
		SELECT id, 1 AS depth FROM image_folder WHERE id = $1
		UNION ALL SELECT f.id, down.depth + 1 FROM image_folder f JOIN down ON f.parent_id = down.id
		) CYCLE id SET is_cycle USING path
		SELECT (SELECT bool_or(is_cycle) FROM up), (SELECT max(depth) FROM up), (SELECT max(depth) FROM down)`, id).Scan(&circle, &above, &below)
	if err != nil {
		return 0, err
	}
	if circle {
		return 0, rest.Invalid("parentId", msg.FolderIntoItself())
	}
	if above+below-1 > maxDepth {
		return 0, rest.Invalid("parentId", msg.FoldersTooDeep(maxDepth))
	}
	return id, nil
}

// removeFolder moves what is in it one up. Another folder there may have the same name.
func removeFolder(ctx context.Context, tx pgx.Tx, id int64) error {
	if _, err := tx.Exec(ctx, `LOCK TABLE image_folder IN SHARE ROW EXCLUSIVE MODE`); err != nil {
		return err
	}
	folder, err := readFolder(ctx, tx, id)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE image SET folder_id = $2 WHERE folder_id = $1`, id, folder.ParentID); err != nil {
		return err
	}
	inside, err := rest.Rows[Folder](ctx, tx, `SELECT id, parent_id, name, 0 AS count FROM image_folder WHERE parent_id = $1 ORDER BY id`, id)
	if err != nil {
		return err
	}
	for _, one := range inside {
		name := one.Name
		for n := 2; ; n++ {
			var taken bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM image_folder WHERE parent_id IS NOT DISTINCT FROM $1 AND lower(name) = lower($2) AND id <> $3)`, folder.ParentID, name, id).Scan(&taken); err != nil {
				return err
			}
			if !taken {
				break
			}
			name = fmt.Sprintf("%s (%d)", one.Name, n)
		}
		// The folder that goes may have that name itself.
		if strings.EqualFold(name, folder.Name) {
			if _, err := tx.Exec(ctx, `UPDATE image_folder SET name = name || ' ' || id WHERE id = $1`, id); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `UPDATE image_folder SET parent_id = $2, name = $3 WHERE id = $1`, one.ID, folder.ParentID, name); err != nil {
			return err
		}
	}
	return rest.Changed(tx.Exec(ctx, `DELETE FROM image_folder WHERE id = $1`, id))
}

func registerFolders(api huma.API, pool *pgxpool.Pool, view, edit func(*huma.Operation)) {
	rest.Handle(api, http.MethodGet, "/v1/image-folders", "List folders of images", func(ctx context.Context, _ *struct{}) (*rest.Output[Folders], error) {
		var out Folders
		var err error
		if out.Folders, err = rest.Rows[Folder](ctx, pool, `SELECT f.id, f.parent_id, f.name, coalesce(i.count, 0) AS count FROM image_folder f
			LEFT JOIN (SELECT folder_id, count(*) FROM image WHERE folder_id IS NOT NULL GROUP BY folder_id) i ON i.folder_id = f.id ORDER BY `+rest.ByText("f.name")+`, f.id`); err != nil {
			return nil, err
		}
		err = pool.QueryRow(ctx, `SELECT count(*), coalesce(sum(size), 0), count(*) FILTER (WHERE folder_id IS NULL) FROM image WHERE NOT from_customer`).Scan(&out.Count, &out.Size, &out.Loose)
		if err != nil {
			return nil, err
		}
		err = pool.QueryRow(ctx, `SELECT count(*), coalesce(sum(size), 0) FROM image i WHERE `+unused).Scan(&out.Unused, &out.UnusedSize)
		return rest.Reply(out, err)
	}, view)
	rest.Handle(api, http.MethodPost, "/v1/image-folders", "Add a folder of images", func(ctx context.Context, in *rest.Input[FolderFields]) (*rest.Output[Folder], error) {
		return activity.Save(ctx, pool, "image-folders", 0, func(tx pgx.Tx) (int64, error) {
			return saveFolder(ctx, tx, 0, in.Body)
		}, readFolder)
	}, rest.Created, edit)
	rest.Handle(api, http.MethodPatch, "/v1/image-folders/{id}", "Rename or move a folder of images", func(ctx context.Context, in *rest.Change[FolderFields]) (*rest.Output[Folder], error) {
		return activity.Save(ctx, pool, "image-folders", in.ID, func(tx pgx.Tx) (int64, error) {
			return saveFolder(ctx, tx, in.ID, in.Body)
		}, readFolder)
	}, edit)
	rest.Handle(api, http.MethodDelete, "/v1/image-folders/{id}", "Delete a folder of images. What is in it moves one up", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		return activity.Delete(ctx, pool, "image-folders", in.ID, func(tx pgx.Tx) error { return removeFolder(ctx, tx, in.ID) }, readFolder)
	}, edit)
}
