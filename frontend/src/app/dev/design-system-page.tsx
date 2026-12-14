import {
  CircleCheck,
  CircleDot,
  Clock,
  LoaderCircle,
  Lock,
  MoreHorizontal,
  Plus,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { AppLogo } from '@/components/shared/app-logo'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { LoadingState } from '@/components/shared/loading-state'
import { PageHeader } from '@/components/shared/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'

// Sınıf adları Tailwind taraması için tam yazılır.
const COLORS = [
  { name: 'primary', className: 'bg-primary' },
  { name: 'success', className: 'bg-success' },
  { name: 'warning', className: 'bg-warning' },
  { name: 'info', className: 'bg-info' },
  { name: 'destructive', className: 'bg-destructive' },
  { name: 'foreground', className: 'bg-foreground' },
  { name: 'muted-foreground', className: 'bg-muted-foreground' },
  { name: 'muted', className: 'bg-muted' },
  { name: 'border', className: 'bg-border' },
  { name: 'background', className: 'bg-background' },
]

const STATUSES = [
  { code: 'OPEN', label: 'Açık', variant: 'info', icon: CircleDot },
  { code: 'IN_PROGRESS', label: 'İşlemde', variant: 'warning', icon: Clock },
  {
    code: 'RESOLVED',
    label: 'Çözüldü',
    variant: 'success',
    icon: CircleCheck,
  },
  { code: 'CLOSED', label: 'Kapalı', variant: 'secondary', icon: Lock },
] as const

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
      <Separator />
    </section>
  )
}

/** Geçici geliştirme sayfası: tema ve bileşen altyapısını doğrular. */
export function DesignSystemPage() {
  const [confirmOpen, setConfirmOpen] = useState(false)

  return (
    <main className="mx-auto max-w-4xl space-y-8 p-4 sm:p-8">
      <AppLogo />
      <PageHeader
        title="Tasarım sistemi"
        description="Yalnızca geliştirme ortamında görünür."
        actions={
          <Button>
            <Plus aria-hidden="true" />
            Örnek aksiyon
          </Button>
        }
      />

      <Section title="Renkler">
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {COLORS.map(({ name, className }) => (
            <li key={name} className="space-y-1">
              <div className={`h-14 rounded-lg border ${className}`} />
              <p className="text-xs text-muted-foreground">{name}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Tipografi">
        <div className="space-y-2">
          <p className="text-2xl font-semibold tracking-tight">
            Sayfa başlığı — ığşİçöü
          </p>
          <p className="text-lg font-semibold">Bölüm başlığı</p>
          <p className="text-base">Gövde metni (16px)</p>
          <p className="text-sm">Arayüz metni (14px)</p>
          <p className="text-sm text-muted-foreground">İkincil metin</p>
          <p className="text-xs text-muted-foreground">Yardımcı metin (12px)</p>
        </div>
      </Section>

      <Section title="Butonlar">
        <div className="flex flex-wrap items-center gap-2">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="destructive">Destructive</Button>
          <Button variant="link">Link</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm">Küçük</Button>
          <Button size="lg">Büyük</Button>
          <Button disabled>Pasif</Button>
          <Button disabled>
            <LoaderCircle aria-hidden="true" className="animate-spin" />
            Kaydediliyor
          </Button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" size="icon" aria-label="Ekle">
                <Plus aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Ekle</TooltipContent>
          </Tooltip>
        </div>
      </Section>

      <Section title="Form elemanları">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="ds-email">E-posta</Label>
            <Input id="ds-email" type="email" placeholder="ornek@sirket.com" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ds-invalid">Hatalı alan</Label>
            <Input
              id="ds-invalid"
              aria-invalid="true"
              aria-describedby="ds-invalid-error"
              defaultValue="gecersiz"
            />
            <p id="ds-invalid-error" className="text-sm text-destructive">
              Geçerli bir e-posta adresi giriniz.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="ds-select">Kategori</Label>
            <Select>
              <SelectTrigger id="ds-select" className="w-full">
                <SelectValue placeholder="Seçiniz" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="a">Birinci seçenek</SelectItem>
                <SelectItem value="b">İkinci seçenek</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="ds-disabled">Pasif alan</Label>
            <Input id="ds-disabled" disabled defaultValue="Değiştirilemez" />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="ds-message">Mesaj</Label>
            <Textarea id="ds-message" placeholder="Mesajınızı yazın" />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="ds-check" defaultChecked />
            <Label htmlFor="ds-check">Seçim kutusu</Label>
          </div>
        </div>
      </Section>

      <Section title="Rozetler">
        <div className="flex flex-wrap gap-2">
          <Badge>Default</Badge>
          <Badge variant="secondary">Secondary</Badge>
          <Badge variant="outline">Outline</Badge>
          <Badge variant="success">Success</Badge>
          <Badge variant="warning">Warning</Badge>
          <Badge variant="info">Info</Badge>
          <Badge variant="destructive">Destructive</Badge>
        </div>
      </Section>

      <Section title="Kart ve tablo">
        <Card>
          <CardHeader>
            <CardTitle>Talep durumu renkleri</CardTitle>
            <CardDescription>
              Durum her zaman renk, ikon ve metinle birlikte gösterilir.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Kod</TableHead>
                  <TableHead>Görünüm</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {STATUSES.map(({ code, label, variant, icon: Icon }) => (
                  <TableRow key={code}>
                    <TableCell className="font-mono text-xs">{code}</TableCell>
                    <TableCell>
                      <Badge variant={variant}>
                        <Icon aria-hidden="true" />
                        {label}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
          <CardFooter className="text-sm text-muted-foreground">
            Kart alt bilgisi
          </CardFooter>
        </Card>
      </Section>

      <Section title="Pencereler ve menüler">
        <div className="flex flex-wrap gap-2">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline">Dialog aç</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Dialog başlığı</DialogTitle>
                <DialogDescription>
                  Kısa bir açıklama metni.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose asChild>
                  <Button>Tamam</Button>
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <ConfirmDialog
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            onConfirm={() => setConfirmOpen(false)}
            destructive
            title="İşlem onaylansın mı?"
            description="Bu yalnızca bir örnektir; hiçbir şey silinmez."
            confirmLabel="Onayla"
            trigger={<Button variant="outline">Onay penceresi</Button>}
          />

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" aria-label="İşlemler">
                <MoreHorizontal aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem>Düzenle</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive">
                Pasifleştir
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Sheet>
            <SheetTrigger asChild>
              <Button variant="outline">Yan panel</Button>
            </SheetTrigger>
            <SheetContent>
              <SheetHeader>
                <SheetTitle>Yan panel</SheetTitle>
                <SheetDescription>
                  Mobil menü ve filtreler için.
                </SheetDescription>
              </SheetHeader>
            </SheetContent>
          </Sheet>
        </div>
      </Section>

      <Section title="Sayfa durumları">
        <div className="grid gap-4 sm:grid-cols-3">
          <LoadingState />
          <EmptyState title="Kayıt yok" description="Liste boş." />
          <ErrorState message="Veri alınamadı." onRetry={() => undefined} />
        </div>
      </Section>
    </main>
  )
}
