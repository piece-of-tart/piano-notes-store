import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Schema } from '../shared'
import * as resources from '../shared/useResource'
import { accessChange, Users } from './Users'
import { cancellation, Orders } from './Orders'
import { orderPeriod } from './period'

const user: Schema['AdminUser'] = {
  id: 'alice',
  name: 'Алиса',
  email: 'alice@example.test',
  role: 'buyer',
  disabled: false,
  seeded: false,
}
const order: Schema['AdminOrder'] = {
  id: 'one',
  scoreId: 'piece',
  title: 'Вальс',
  composer: 'Автор',
  buyerEmail: user.email,
  sellerEmail: 'seller@example.test',
  amount: 19999,
  currency: 'RUB',
  status: 'pending',
  createdAt: '2026-03-29T23:59:59Z',
}

function show(data: Schema['AdminUsers'] | Schema['AdminOrders']) {
  vi.spyOn(resources, 'useResource').mockReturnValue({ data, error: undefined, refresh: vi.fn() })
}

describe('Доступ к аккаунтам', () => {
  it('исключает собственный аккаунт и демо-аккаунты из редактирования', () => {
    const current = { ...user, id: 'self', role: 'admin' as const }
    const demo = { ...user, id: 'demo', seeded: true }
    show({ items: [current, demo, user], total: 3, page: 1 })
    const html = renderToStaticMarkup(<Users account="self" />)
    expect(html).toContain('Ваш аккаунт')
    expect(html).toContain('Демо-аккаунт')
    expect(html.match(/Изменить доступ/g)).toHaveLength(1)
    for (const item of [current, demo]) {
      expect(accessChange(item, 'self', 'seller', true)).toBeUndefined()
    }
  })

  it('не отправляет прежние значения без изменений, сохраняет снимок для проверки конфликтов', () => {
    expect(accessChange(user, 'self', user.role, user.disabled)).toBeUndefined()
    expect(accessChange(user, 'self', 'moderator', false)).toEqual({
      role: 'moderator',
      disabled: false,
      previousRole: 'buyer',
      previousDisabled: false,
    })
    expect(accessChange({ ...user, disabled: true }, 'self', user.role, false)).toEqual({
      role: 'buyer',
      disabled: false,
      previousRole: 'buyer',
      previousDisabled: true,
    })
  })
})

describe('Заказы магазина', () => {
  it('показывает отмену только для ожидающих оплаты заказов в режиме симуляции', () => {
    const completed = (['paid', 'cancelled', 'failed'] as const).map((status) => ({
      ...order,
      id: status,
      status,
    }))
    show({ items: [order, ...completed], total: 4, page: 1 })
    const html = renderToStaticMarkup(<Orders account="self" simulationEnabled />)
    expect(html.match(/Отменить заказ/g)).toHaveLength(1)
    expect(html).toContain('23:59 UTC')
    expect(html).toContain('199,99')
    expect(renderToStaticMarkup(<Orders account="self" simulationEnabled={false} />)).not.toContain(
      'Отменить заказ',
    )
    expect(cancellation(order, false, 'Ошибка')).toBeUndefined()
    for (const item of completed) expect(cancellation(item, true, 'Ошибка')).toBeUndefined()
  })

  it('проверяет непустую причину и лимит в 300 символов Unicode после обрезки пробелов', () => {
    const text = '𝄞'.repeat(300)
    expect(cancellation(order, true, '  ' + text + '  ')).toEqual({ reason: text })
    for (const invalid of [' ', 'нет\0', text + 'а']) {
      expect(cancellation(order, true, invalid)).toBeUndefined()
    }
  })

  it('отсчитывает страницы по 20 строк, без пустой страницы при точном делении', () => {
    show({ items: [order], total: 40, page: 1 })
    const html = renderToStaticMarkup(<Orders account="self" simulationEnabled />)
    expect(html).toContain('1 из 2')
  })
})

describe('Календарные границы UTC', () => {
  it('включает весь последний день и поддерживает високосный год', () => {
    expect(orderPeriod('', '')).toEqual({})
    expect(orderPeriod('2024-02-29', '2024-02-29')).toEqual({
      from: '2024-02-29T00:00:00Z',
      until: '2024-03-01T00:00:00.000Z',
    })
    expect(orderPeriod('2024-01-01', '2024-12-31').until).toBe('2025-01-01T00:00:00.000Z')
  })

  it.each([
    ['', '2024-01-01'],
    ['2024-01-01', ''],
    ['2024-02-01', '2024-01-31'],
    ['2023-02-29', '2023-03-01'],
    ['2024-01-01', '2025-01-01'],
    ['1969-12-31', '1970-01-01'],
    ['9999-12-31', '9999-12-31'],
  ])('отклоняет недопустимый диапазон %s — %s до отправки', (start, end) => {
    expect(orderPeriod(start, end)).toEqual({ error: expect.any(String) })
  })
})
