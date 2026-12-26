import { useState } from 'react'
import type { Schema } from '../shared'
import { Modal } from '../shared/Modal'
import { Directory, type Editor } from './Directory'

type User = Schema['AdminUser']
const roles: Record<User['role'], string> = {
  buyer: 'Покупатель',
  seller: 'Продавец',
  moderator: 'Модератор',
  admin: 'Администратор',
}

function locked(user: User, account: string) {
  if (user.id === account) return 'Ваш аккаунт'
  if (user.seeded) return 'Демо-аккаунт'
  return undefined
}

export function accessChange(
  user: User,
  account: string,
  role: User['role'],
  disabled: boolean,
): Schema['AdminAccessChange'] | undefined {
  if (locked(user, account) || (role === user.role && disabled === user.disabled)) return
  return { role, disabled, previousRole: user.role, previousDisabled: user.disabled }
}

function access(disabled: boolean) {
  return disabled ? 'Вход заблокирован' : 'Вход разрешён'
}

function AccessEditor({
  user,
  account,
  controls: { close, save, busy, error },
}: {
  user: User
  account: string
  controls: Editor
}) {
  const [role, setRole] = useState(user.role)
  const [disabled, setDisabled] = useState(user.disabled)
  const [confirm, setConfirm] = useState(false)
  const change = accessChange(user, account, role, disabled)

  return (
    <Modal title="Изменить доступ" close={close}>
      <div className="mg-dir-editor">
        <h2>{confirm ? 'Проверьте изменения' : 'Изменить доступ'}</h2>
        <p>
          <strong>{user.name}</strong>
          <br />
          {user.email}
          <small>ID {user.id}</small>
        </p>
        {confirm && change ? (
          <>
            {role !== user.role && (
              <p>
                Роль: {roles[user.role]} → <strong>{roles[role]}</strong>
              </p>
            )}
            {disabled !== user.disabled && (
              <p>
                {access(user.disabled)} → <strong>{access(disabled)}</strong>
              </p>
            )}
            {role === 'admin' && !disabled && (
              <p>
                Проверьте владельца аккаунта по независимому каналу. Администратор сможет просматривать все
                заказы и менять права других людей.
              </p>
            )}
            <p className="muted">Все текущие сеансы пользователя завершатся.</p>
            {error && (
              <p role="alert" className="mg-error">
                {error}
              </p>
            )}
            <button
              type="button"
              className="primary mg-danger"
              disabled={busy}
              onClick={() => save(change, 'Доступ обновлён для ' + user.email + '.')}
            >
              {busy ? 'Сохраняем…' : 'Подтвердить изменения'}
            </button>
            <button type="button" className="secondary" disabled={busy} onClick={() => setConfirm(false)}>
              Назад
            </button>
          </>
        ) : (
          <>
            <label>
              Роль
              <select
                className="field"
                aria-label="Роль"
                value={role}
                onChange={(e) => setRole(e.target.value as User['role'])}
              >
                {Object.entries(roles).map(([key, name]) => (
                  <option value={key} key={key}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="mg-dir-block">
              <input type="checkbox" checked={disabled} onChange={(e) => setDisabled(e.target.checked)} />
              Заблокировать вход
            </label>
            <button type="button" className="primary" disabled={!change} onClick={() => setConfirm(true)}>
              Проверить изменения
            </button>
            <button type="button" className="secondary" onClick={close}>
              Отмена
            </button>
          </>
        )}
      </div>
    </Modal>
  )
}

export function Users({ account }: { account: string }) {
  return (
    <Directory<Schema['AdminUsers']>
      key={account}
      account={account}
      kind="users"
      searchLabel="Поиск пользователей"
      placeholder="Имя, почта или ID"
      options={roles}
      columns={[
        {
          label: 'Пользователь',
          cell: (user) => (
            <>
              <strong>{user.name}</strong>
              <span>{user.email}</span>
              <small className="muted">ID {user.id}</small>
            </>
          ),
        },
        { label: 'Роль', cell: (user) => roles[user.role] },
        {
          label: 'Доступ',
          cell: (user) => (
            <span className={user.disabled ? 'mg-dir-warning' : ''}>{access(user.disabled)}</span>
          ),
        },
        {
          label: 'Действие',
          cell: (user, select) =>
            locked(user, account) ?? (
              <button className="secondary" onClick={select}>
                Изменить доступ
              </button>
            ),
        },
      ]}
      editor={(user, controls) => <AccessEditor user={user} account={account} controls={controls} />}
    />
  )
}
