import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import type { FormEvent } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useStaffPrincipal } from '@/features/auth/principal'

import { STATUS_VALUES, TICKET_STATUSES } from '../status'
import { categoriesQuery, employeesQuery } from './queries'

const ALL = 'all'
const TEXT_FIELDS = ['subject', 'email', 'from', 'to'] as const

function FilterSelect({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
}) {
  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select
        value={value || ALL}
        onValueChange={(next) => onChange(next === ALL ? '' : next)}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Tümü</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

/** Filtreler adres çubuğunda tutulur; boş değer filtreyi kaldırır. */
export function TicketFilterBar({
  params,
  onChange,
  onClear,
}: {
  params: URLSearchParams
  onChange: (values: Record<string, string>) => void
  onClear: () => void
}) {
  const { role } = useStaffPrincipal()
  const categories = useQuery(categoriesQuery())
  const employees = useQuery(employeesQuery(role))
  const value = (name: string) => params.get(name) ?? ''

  // Metin ve tarih alanları "Ara" ile uygulanır; her tuşta istek atılmaz.
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    onChange(
      Object.fromEntries(
        TEXT_FIELDS.map((name) => [name, String(data.get(name) ?? '').trim()]),
      ),
    )
  }

  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <FilterSelect
          id="filter-status"
          label="Durum"
          value={value('status')}
          options={STATUS_VALUES.map((status) => ({
            value: status,
            label: TICKET_STATUSES[status].label,
          }))}
          onChange={(status) => onChange({ status })}
        />
        <FilterSelect
          id="filter-category"
          label="Kategori"
          value={value('categoryId')}
          options={(categories.data ?? []).map((category) => ({
            value: category.id,
            label: category.isActive
              ? category.name
              : `${category.name} (pasif)`,
          }))}
          onChange={(categoryId) => onChange({ categoryId })}
        />
        <FilterSelect
          id="filter-assignee"
          label="Atanan"
          value={value('assigneeId')}
          options={[
            { value: 'none', label: 'Atanmamış' },
            ...(employees.data ?? []).map((employee) => ({
              value: employee.id,
              label: employee.fullName,
            })),
          ]}
          onChange={(assigneeId) => onChange({ assigneeId })}
        />
      </div>
      {(categories.isError || employees.isError) && (
        <p role="alert" className="text-sm text-destructive">
          Kategori veya çalışan listesi alınamadı.
        </p>
      )}
      {/* key: filtre adresten değişince alanlar yeni değeri gösterir. */}
      <form
        key={TEXT_FIELDS.map(value).join('\n')}
        onSubmit={submit}
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div className="space-y-2">
          <Label htmlFor="filter-subject">Konu</Label>
          <Input
            id="filter-subject"
            name="subject"
            maxLength={200}
            defaultValue={value('subject')}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="filter-email">E-posta</Label>
          <Input
            id="filter-email"
            name="email"
            maxLength={254}
            defaultValue={value('email')}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="filter-from">Başlangıç tarihi</Label>
          <Input
            id="filter-from"
            name="from"
            type="date"
            defaultValue={value('from')}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="filter-to">Bitiş tarihi</Label>
          <Input
            id="filter-to"
            name="to"
            type="date"
            defaultValue={value('to')}
          />
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-4">
          <Button type="submit">
            <Search aria-hidden="true" />
            Ara
          </Button>
          <Button type="button" variant="ghost" onClick={onClear}>
            Filtreleri temizle
          </Button>
        </div>
      </form>
    </div>
  )
}
