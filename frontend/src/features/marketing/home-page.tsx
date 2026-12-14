import { Check, LifeBuoy, TicketCheck, UsersRound } from 'lucide-react'
import { Link } from 'react-router'

import { PublicHeader } from '@/app/layouts/public-header'
import { AppLogo } from '@/components/shared/app-logo'
import { Button } from '@/components/ui/button'

// Yalnızca üründe bulunan özellikler yazılır.
const FEATURES = [
  {
    icon: TicketCheck,
    title: 'Talep yönetimi',
    text: 'Her destek isteği durumu ve geçmişiyle tek bir kayıtta.',
    points: [
      'Açık, işlemde, çözüldü ve kapalı durumları',
      'Durum, kategori, atanan ve tarihe göre filtreleme',
      'Çözülen talepler belirlediğiniz süre sonunda kapanır',
    ],
  },
  {
    icon: UsersRound,
    title: 'Ekip çalışması',
    text: 'İş yükü ekip içinde görünür ve devredilebilir.',
    points: [
      'Yeni talepler çalışanlara otomatik atanır',
      'Çalışanlar talepleri birbirine devredebilir',
      'Kurucu tüm talepleri ve atama geçmişini izler',
    ],
  },
  {
    icon: LifeBuoy,
    title: 'Müşteri destek portalı',
    text: 'Müşterileriniz parola oluşturmadan talebine ulaşır.',
    points: [
      'E-postayla gelen tek kullanımlık giriş bağlantısı',
      'İsterseniz hesapsız (misafir) talep açma',
      'PNG, JPEG, PDF ve TXT ekleri',
    ],
  },
]

const STEPS = [
  'Şirketinizi ve kurucu hesabını oluşturun.',
  'Çalışanlarınızı ve talep kategorilerini ekleyin.',
  'Portal adresinizi müşterilerinizle paylaşın.',
]

export function HomePage() {
  return (
    <div className="flex min-h-svh flex-col">
      <PublicHeader />
      <main id="content" tabIndex={-1} className="flex-1">
        <section className="border-b bg-muted">
          <div className="mx-auto max-w-3xl space-y-6 px-4 py-16 text-center sm:py-24">
            <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-5xl">
              Müşteri desteğinizi tek yerden yönetin
            </h1>
            <p className="mx-auto max-w-xl text-muted-foreground sm:text-lg">
              Deskly, destek taleplerini ekibinizle birlikte takip etmenizi ve
              müşterilerinize sade bir destek portalı sunmanızı sağlar.
            </p>
            <div className="flex flex-col justify-center gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link to="/register">Şirket oluştur</Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link to="/login">Giriş yap</Link>
              </Button>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="features"
          className="mx-auto max-w-6xl space-y-8 px-4 py-14"
        >
          <h2
            id="features"
            className="text-center text-2xl font-semibold tracking-tight"
          >
            Öne çıkan özellikler
          </h2>
          <ul className="grid gap-4 md:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, text, points }) => (
              <li key={title} className="space-y-4 rounded-xl border p-6">
                <Icon aria-hidden="true" className="size-6 text-primary" />
                <div className="space-y-1">
                  <h3 className="font-semibold">{title}</h3>
                  <p className="text-sm text-muted-foreground">{text}</p>
                </div>
                <ul className="space-y-2 text-sm">
                  {points.map((point) => (
                    <li key={point} className="flex gap-2">
                      <Check
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0 text-primary"
                      />
                      {point}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="start" className="border-t">
          <div className="mx-auto max-w-3xl space-y-6 px-4 py-14 text-center">
            <h2 id="start" className="text-2xl font-semibold tracking-tight">
              Üç adımda başlayın
            </h2>
            <ol className="grid gap-4 text-left sm:grid-cols-3">
              {STEPS.map((step, index) => (
                <li key={step} className="space-y-2 text-sm">
                  <span className="flex size-8 items-center justify-center rounded-full bg-primary/10 font-semibold text-primary">
                    {index + 1}
                  </span>
                  <p>{step}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </main>
      <footer className="border-t bg-muted">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 py-6 text-sm text-muted-foreground sm:flex-row">
          <AppLogo />
          <p>Çok şirketli müşteri destek yazılımı</p>
          <nav aria-label="Alt menü" className="flex gap-4">
            <Link to="/login" className="hover:text-foreground">
              Giriş
            </Link>
            <Link to="/register" className="hover:text-foreground">
              Kayıt
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  )
}
