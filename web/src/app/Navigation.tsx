import {
  CircleUserRound,
  Heart,
  LogOut,
  LibraryBig,
  ChevronDown,
  BookOpen,
  Files,
  UserRound,
  ReceiptText,
  Newspaper,
  MessageSquarePlus,
  BookOpenCheck,
  LayoutGrid,
  PanelsTopLeft,
} from 'lucide-react'
import type { User } from '../shared'
import { Modal } from '../shared/Modal'
import { staffLink, journalRoute } from './routes'

type Navigate = (path: string) => void
export function Header({
  path,
  likes,
  checking,
  user,
  go,
  login,
  account,
}: {
  path: string
  likes: number
  checking: boolean
  user: User | null
  go: Navigate
  login: () => void
  account: () => void
}) {
  return (
    <header>
      <div className="wrap top">
        <a
          className="brand"
          href="/"
          onClick={(e) => {
            e.preventDefault()
            go('/')
          }}
        >
          <span className="logomark" aria-hidden="true" />
          Pianoforma
        </a>
        <nav aria-label="Разделы">
          <button
            aria-current={path === '/' || path === '/composers' ? 'page' : undefined}
            onClick={() => go('/')}
          >
            <LayoutGrid className="nav-grid" /> Каталог
          </button>
          <button aria-current={path === '/favorites' ? 'page' : undefined} onClick={() => go('/favorites')}>
            <Heart /> Избранное{likes > 0 && <small>{likes}</small>}
          </button>
          <button aria-current={path === '/library' ? 'page' : undefined} onClick={() => go('/library')}>
            <LibraryBig /> Библиотека
          </button>
          <button aria-current={path === '/practice' ? 'page' : undefined} onClick={() => go('/practice')}>
            <BookOpenCheck /> Занятия
          </button>
          <button aria-current={journalRoute(path) ? 'page' : undefined} onClick={() => go('/journal')}>
            <Newspaper /> Журнал
          </button>
        </nav>
        {user ? (
          <button className="secondary account" onClick={account}>
            <CircleUserRound />
            <span>{user.name}</span>
            <ChevronDown />
          </button>
        ) : (
          <button className="primary signin" disabled={checking} onClick={login}>
            <UserRound />
            Войти
          </button>
        )}
      </div>
    </header>
  )
}

export function AccountMenu({
  close,
  user,
  go,
  logout,
}: {
  close: () => void
  user: User
  go: Navigate
  logout: () => void
}) {
  const staff = staffLink(user)
  return (
    <Modal title="Аккаунт" close={close}>
      <div className="accountMenu">
        <h2>{user.name}</h2>
        <div className="muted">
          <span>{user.email}</span>
          <br />
          <small>ID {user.id}</small>
        </div>
        {staff && (
          <button className="primary" onClick={() => go(staff.path)}>
            <Files />
            {staff.label}
          </button>
        )}
        {user.role === 'moderator' && (
          <button className="secondary" onClick={() => go('/admin')}>
            <PanelsTopLeft /> Редакция
          </button>
        )}
        <button className="secondary" onClick={() => go('/library')}>
          <BookOpen />
          Моя библиотека
        </button>
        <button className="secondary" onClick={() => go('/orders')}>
          <ReceiptText />
          Мои заказы
        </button>
        <button className="secondary" onClick={() => go('/requests')}>
          <MessageSquarePlus />
          Мои заявки
        </button>
        <button className="link" onClick={logout}>
          <LogOut /> Выйти
        </button>
      </div>
    </Modal>
  )
}
