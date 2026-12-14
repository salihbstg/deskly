import { TextField } from '@/components/shared/text-field'

/** Müşterilerin ve personelin giriş yaptığı şirket adresi. */
export function PortalAddress({ companyId }: { companyId: string }) {
  return (
    <TextField
      id="portal-address"
      label="Şirket portal adresi"
      readOnly
      value={`${window.location.origin}/c/${companyId}`}
      onFocus={(event) => event.target.select()}
    />
  )
}
