import { useMutation } from '@tanstack/react-query'
import { Download, Loader2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api/api-error'

import { formatBytes } from './format'
import type { Attachment } from './types'

/** İndirme Authorization başlığı ister; düz bağlantı kullanılamaz. */
export function AttachmentDownload({
  attachment,
  fetchFile,
}: {
  attachment: Attachment
  fetchFile: (attachmentId: string) => Promise<{ blob: Blob }>
}) {
  const download = useMutation({
    mutationFn: () => fetchFile(attachment.id),
    onSuccess: ({ blob }) => {
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = attachment.fileName
      link.click()
      setTimeout(() => URL.revokeObjectURL(url))
    },
  })

  return (
    <div className="min-w-0 space-y-1">
      <Button
        variant="outline"
        size="sm"
        className="max-w-full"
        disabled={download.isPending}
        onClick={() => download.mutate()}
      >
        {download.isPending ? (
          <Loader2 aria-hidden="true" className="animate-spin" />
        ) : (
          <Download aria-hidden="true" />
        )}
        <span className="truncate">{attachment.fileName}</span>
        <span className="text-muted-foreground">
          {formatBytes(attachment.sizeBytes)}
        </span>
      </Button>
      {download.isError && (
        <p role="alert" className="text-sm text-destructive">
          {download.error instanceof ApiError
            ? download.error.message
            : 'Dosya indirilemedi.'}
        </p>
      )}
    </div>
  )
}
