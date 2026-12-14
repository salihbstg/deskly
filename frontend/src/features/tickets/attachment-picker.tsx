import { Paperclip, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

import { ACCEPT } from './attachments'

export function AttachmentPicker({
  files,
  onChange,
  error,
  hint,
}: {
  files: File[]
  onChange: (files: File[]) => void
  error?: string
  hint: string
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor="files">Dosyalar (isteğe bağlı)</Label>
      <Input
        id="files"
        aria-invalid={!!error}
        aria-describedby={error ? 'files-error' : undefined}
        type="file"
        multiple
        accept={ACCEPT}
        // Girdi her seçimde temizlendiği için tarayıcının "Dosya seçilmedi"
        // yazısı, liste doluyken gizlenir.
        className={files.length > 0 ? 'text-transparent' : undefined}
        onChange={(event) => {
          const picked = Array.from(event.target.files ?? [])
          // Aynı dosya yeniden seçilebilsin diye girdi temizlenir.
          event.target.value = ''
          onChange([...files, ...picked])
        }}
      />
      <p className="text-xs text-muted-foreground">{hint}</p>
      {files.length > 0 && (
        <ul aria-label="Seçilen dosyalar" className="space-y-1">
          {files.map((file, index) => (
            <li
              key={`${index}-${file.name}`}
              className="flex items-center gap-2 text-sm"
            >
              <Paperclip aria-hidden="true" className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{file.name}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`${file.name} dosyasını kaldır`}
                onClick={() => onChange(files.filter((_, i) => i !== index))}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p id="files-error" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
