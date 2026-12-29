import { useMutation } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'

import {
  createView,
  deleteView,
  sameView,
  updateView,
  useOpenView,
  viewSearch,
} from '../lib/list-settings'
import type { SavedView } from '../lib/list-settings'
import { errorMessage } from '../lib/utils'
import { useZodForm } from '../lib/use-zod-form'
import { Button } from './button'
import { ConfirmDialog } from './confirm-dialog'
import { FormDialog, closeWith } from './form-dialog'
import { TextField } from './form-fields'
import { MoreIcon } from './icons'
import { Menu, MenuContent, MenuItem, MenuTrigger } from './menu'
import { toast } from './toaster'
import { t } from '../lib/text'

/** Beside the filters: saves them as a tab, or into the open one if that is the person's own. */
export function SaveView({ list, filtered }: { list: string; filtered: boolean }) {
  const search = useSearch({ strict: false, structuralSharing: false })
  const open = useOpenView(list)
  const [naming, setNaming] = useState(false)
  const update = useMutation(updateView(open?.id ?? 0))
  const changed = open ? !sameView(open.search, search) : filtered

  if (!changed && !naming) return null
  return (
    // On a phone it goes below the search box, which needs the room.
    <div className="flex flex-wrap items-center gap-x-3 max-md:-my-1 max-md:basis-full">
      {changed && open && (
        <Button
          variant="ghost"
          disabled={update.isPending}
          onClick={() =>
            update.mutate(
              { search: viewSearch(search) },
              {
                onSuccess: () =>
                  toast.success(t('Đã lưu thay đổi vào tab {name}.', { name: open.name })),
                onError: (error) => toast.error(errorMessage(error)),
              },
            )
          }
        >
          {t('Lưu thay đổi')}
        </Button>
      )}
      {changed && (
        <Button variant="ghost" onClick={() => setNaming(true)}>
          {open ? t('Lưu thành tab mới') : t('Lưu thành tab')}
        </Button>
      )}
      {naming && <NewViewDialog list={list} search={search} onClose={() => setNaming(false)} />}
    </div>
  )
}

const nameSchema = z.object({
  name: z.string().trim().min(1, t('Nhập tên tab.')).max(40, t('Tên tab dài tối đa 40 ký tự.')),
})

function NewViewDialog({
  list,
  search,
  onClose,
}: {
  list: string
  search: object
  onClose: () => void
}) {
  const navigate = useNavigate()
  const create = useMutation(createView())
  return (
    <NameDialog
      title={t('Lưu bộ lọc thành tab')}
      hint={t('Chỉ bạn thấy tab này, trên mọi thiết bị bạn đăng nhập.')}
      name=""
      pending={create.isPending}
      error={create.error}
      onSave={(name) =>
        create.mutate(
          { list, name, search: viewSearch(search) },
          {
            onSuccess: (view) => {
              onClose()
              toast.success(t('Đã lưu tab {name}.', { name: view.name }))
              void navigate({
                to: '.',
                search: (prev) => ({ ...prev, view: view.id }),
                replace: true,
                resetScroll: false,
              })
            },
          },
        )
      }
      onClose={onClose}
    />
  )
}

function RenameDialog({ view, onClose }: { view: SavedView; onClose: () => void }) {
  const update = useMutation(updateView(view.id))
  return (
    <NameDialog
      title={t('Đổi tên tab')}
      name={view.name}
      pending={update.isPending}
      error={update.error}
      onSave={(name) =>
        update.mutate({ name }, closeWith(onClose, t('Đã đổi tên tab thành {name}.', { name })))
      }
      onClose={onClose}
    />
  )
}

interface NameDialogProps {
  title: string
  hint?: string
  name: string
  pending: boolean
  error: Error | null
  onSave: (name: string) => void
  onClose: () => void
}

function NameDialog({ title, hint, name, pending, error, onSave, onClose }: NameDialogProps) {
  const {
    register,
    submit,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: nameSchema,
    values: { name },
    serverError: error,
    onSubmit: (values) => onSave(values.name),
  })
  return (
    <FormDialog
      title={title}
      submitLabel={t('Lưu')}
      pending={pending}
      error={error}
      disabled={!isDirty}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        label={t('Tên tab')}
        hint={hint}
        autoComplete="off"
        error={errors.name?.message}
        {...register('name')}
      />
    </FormDialog>
  )
}

/** Beside the person's own tab while it is open. */
export function ViewMenu({ view }: { view: SavedView }) {
  const [dialog, setDialog] = useState<'rename' | 'delete' | null>(null)
  const close = () => setDialog(null)
  return (
    <>
      <Menu>
        <MenuTrigger
          variant="ghost"
          size="sm"
          aria-label={t('Tùy chọn của tab {name}', { name: view.name })}
        >
          <MoreIcon />
        </MenuTrigger>
        <MenuContent>
          <MenuItem value="rename" onSelect={() => setDialog('rename')}>
            {t('Đổi tên')}
          </MenuItem>
          <MenuItem value="delete" onSelect={() => setDialog('delete')}>
            {t('Xóa tab')}
          </MenuItem>
        </MenuContent>
      </Menu>
      {dialog === 'rename' && <RenameDialog view={view} onClose={close} />}
      {dialog === 'delete' && <DeleteDialog view={view} onClose={close} />}
    </>
  )
}

function DeleteDialog({ view, onClose }: { view: SavedView; onClose: () => void }) {
  const navigate = useNavigate()
  const remove = useMutation(deleteView(view.id))
  return (
    <ConfirmDialog
      title={t('Xóa tab {name}?', { name: view.name })}
      description={t('Chỉ tab bị xóa. Dữ liệu trong danh sách vẫn còn.')}
      confirmLabel={t('Xóa tab')}
      pending={remove.isPending}
      error={remove.error ? errorMessage(remove.error) : undefined}
      onCancel={onClose}
      onConfirm={() =>
        // This tab, and this dialog with it, is gone before `mutate`'s own callbacks would run.
        void remove.mutateAsync().then(
          () => {
            toast.success(t('Đã xóa tab {name}.', { name: view.name }))
            return navigate({
              to: '.',
              search: ({ sort, dir, pageSize }) => ({ sort, dir, pageSize }),
              replace: true,
              resetScroll: false,
            })
          },
          () => undefined, // The dialog shows the error.
        )
      }
    />
  )
}
