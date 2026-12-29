import { useId, useRef } from 'react'
import { ChevronRight, PanelTopClose, PanelTopOpen, Settings2, Sun, SunDim, X } from 'lucide-react'
import { useScreenWake } from './screenWake'
import './reading-options.css'

const messages = {
  off: 'Действует до выхода из этого режима. Расход заряда увеличится.',
  pending: 'Ждём разрешения браузера…',
  on: 'Браузер принял запрос. При низком заряде устройство может отключить эту функцию.',
  hidden: 'Вкладка скрыта. При возвращении попробуем включить снова.',
  unsupported: 'Браузер не поддерживает эту функцию на данной странице.',
  denied: 'Браузер не разрешил оставить экран включённым. Проверьте режим энергосбережения.',
  lost: 'Устройство отменило настройку. Экран может погаснуть.',
}

export function ReadingOptions({ compact, change }: { compact: boolean; change: (value: boolean) => void }) {
  const modal = useRef<HTMLDialogElement>(null)
  const { status, toggle } = useScreenWake()
  const description = useId()
  const active = status === 'on'
  const failed = status === 'lost' || status === 'denied'
  const label = compact ? 'Вернуть панель' : 'Настройки чтения'
  return (
    <>
      <button
        className="icon reader-options"
        type="button"
        title={label}
        aria-label={label}
        aria-haspopup={compact ? undefined : 'dialog'}
        aria-keyshortcuts={compact ? 'Escape' : undefined}
        aria-description={active || failed ? messages[status] : undefined}
        onClick={() => {
          if (compact) change(false)
          else modal.current?.showModal()
        }}
      >
        {compact ? (
          <>
            <PanelTopOpen />
            <span>Панель</span>
          </>
        ) : (
          <Settings2 />
        )}
        {active && <Sun className="wake-on" aria-hidden="true" />}
        {failed && <SunDim className="wake-off" aria-hidden="true" />}
      </button>
      <dialog
        className="reader-settings"
        ref={modal}
        aria-label="Настройки чтения"
        onCancel={(event) => event.stopPropagation()}
        onClick={(event) => {
          if (event.target === modal.current) modal.current.close()
        }}
      >
        <div className="reading-preferences">
          <div className="reading-title">
            <h2>Настройки чтения</h2>
            <button type="button" aria-label="Закрыть настройки" onClick={() => modal.current?.close()}>
              <X size={19} />
            </button>
          </div>
          <button
            type="button"
            className="reading-option"
            onClick={() => {
              modal.current?.close()
              change(true)
            }}
          >
            <PanelTopClose size={19} />
            Только ноты
            <ChevronRight size={17} />
          </button>
          <p>Скрыть дополнительные кнопки. Вернуть их можно кнопкой «Панель» или клавишей Esc.</p>
          <button
            type="button"
            className="reading-option"
            role="switch"
            aria-checked={active}
            aria-describedby={description}
            disabled={status === 'unsupported'}
            onClick={toggle}
          >
            <Sun size={19} />
            Не гасить экран
            <i aria-hidden="true" />
          </button>
          <p role="status" id={description}>
            {messages[status]}
          </p>
        </div>
      </dialog>
    </>
  )
}
