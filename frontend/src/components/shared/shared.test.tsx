import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { AppLogo } from './app-logo'
import { ConfirmDialog } from './confirm-dialog'
import { EmptyState } from './empty-state'
import { ErrorState } from './error-state'
import { LoadingState } from './loading-state'
import { PageHeader } from './page-header'

describe('ortak bileşenler', () => {
  it('AppLogo uygulama adını gösterir', () => {
    render(<AppLogo />)
    expect(screen.getByText('Deskly')).toBeInTheDocument()
  })

  it('PageHeader başlığı h1 olarak, açıklama ve aksiyonla gösterir', () => {
    render(
      <PageHeader
        title="Talepler"
        description="Tüm talepler"
        actions={<button>Yeni</button>}
      />,
    )
    expect(
      screen.getByRole('heading', { level: 1, name: 'Talepler' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Tüm talepler')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Yeni' })).toBeInTheDocument()
  })

  it('LoadingState durumunu ekran okuyucuya bildirir', () => {
    render(<LoadingState />)
    expect(screen.getByRole('status')).toHaveTextContent('Yükleniyor…')
  })

  it('ErrorState mesaj, istek kimliği ve tekrar deneme sunar', async () => {
    const onRetry = vi.fn()
    render(
      <ErrorState message="Liste alınamadı." requestId="r-1" onRetry={onRetry} />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Liste alınamadı.')
    expect(screen.getByRole('alert')).toHaveTextContent('İstek kimliği: r-1')
    await userEvent.click(screen.getByRole('button', { name: 'Tekrar dene' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('EmptyState başlık ve açıklama gösterir', () => {
    render(<EmptyState title="Kayıt yok" description="Henüz talep açılmadı." />)
    expect(
      screen.getByRole('heading', { name: 'Kayıt yok' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Henüz talep açılmadı.')).toBeInTheDocument()
  })
})

describe('ConfirmDialog', () => {
  const setup = (pending = false) => {
    const onConfirm = vi.fn()
    const onOpenChange = vi.fn()
    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        onConfirm={onConfirm}
        pending={pending}
        destructive
        title="Kategori pasifleştirilsin mi?"
        description="Yeni taleplerde kullanılamaz."
        confirmLabel="Pasifleştir"
      />,
    )
    return { onConfirm, onOpenChange }
  }

  it('onayda pencereyi kapatmaz; kapatmayı çağırana bırakır', async () => {
    const { onConfirm, onOpenChange } = setup()
    expect(screen.getByRole('alertdialog')).toHaveAccessibleName(
      'Kategori pasifleştirilsin mi?',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Pasifleştir' }))
    expect(onConfirm).toHaveBeenCalledOnce()
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('vazgeçince kapanış ister', async () => {
    const { onConfirm, onOpenChange } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Vazgeç' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('işlem sürerken butonlar kilitlidir ve Escape kapatmaz', async () => {
    const { onOpenChange } = setup(true)
    expect(screen.getByRole('button', { name: 'Vazgeç' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Pasifleştir' })).toBeDisabled()
    await userEvent.keyboard('{Escape}')
    expect(onOpenChange).not.toHaveBeenCalled()
  })
})
