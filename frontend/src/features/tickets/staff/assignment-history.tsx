import { formatDateTime } from '../format'
import type { AssignmentHistoryEntry, AssignmentReason } from '../types'

const reasonLabels: Record<AssignmentReason, string> = {
  NEW_TICKET: 'Yeni talep',
  ASSIGNEE_DEACTIVATED: 'Atanan kişi devre dışı kaldı veya rolü değişti',
  PENDING_BACKLOG: 'Bekleyen taleplerin dağıtımı',
  MANUAL: 'Elle atama',
}

function eventTitle({ previousAssignee, newAssignee }: AssignmentHistoryEntry) {
  if (!newAssignee) return 'Atama kaldırıldı'
  return previousAssignee ? 'Yeniden atandı' : 'Atandı'
}

/** Salt okunur; sıralama backend'indir (eskiden yeniye). */
export function AssignmentHistory({
  entries,
}: {
  entries: AssignmentHistoryEntry[]
}) {
  return (
    <section
      aria-labelledby="assignment-history"
      className="space-y-3 rounded-lg border p-4"
    >
      <h2 id="assignment-history" className="font-semibold">
        Atama geçmişi
      </h2>
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">Henüz atama kaydı yok.</p>
      ) : (
        <ol aria-labelledby="assignment-history" className="divide-y">
          {entries.map((entry, index) => (
            <li
              key={`${entry.createdAt}-${index}`}
              className="min-w-0 space-y-1 py-3 text-sm wrap-anywhere first:pt-0 last:pb-0"
            >
              <p className="flex flex-wrap justify-between gap-x-4">
                <span className="font-medium">{eventTitle(entry)}</span>
                <time
                  dateTime={entry.createdAt}
                  className="text-muted-foreground"
                >
                  {formatDateTime(entry.createdAt)}
                </time>
              </p>
              <p>
                Önceki: {entry.previousAssignee?.fullName || 'Atanmamış'}
                {' → '}
                Yeni: {entry.newAssignee?.fullName || 'Atanmamış'}
              </p>
              <p className="text-muted-foreground">
                İşlemi yapan:{' '}
                {entry.method === 'AUTO'
                  ? 'Sistem (otomatik)'
                  : entry.assignedBy?.fullName || 'Bilinmiyor'}
                {' · '}
                {reasonLabels[entry.reason]}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
