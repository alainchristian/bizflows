import { Callout } from '@radix-ui/themes'
import { SUSPENDED_WRITE_DISABLED_REASON } from '../features/organizations/use-organization-write-access.ts'

export function SuspendedReadOnlyNotice({ reason }: { reason?: string }) {
  return (
    <Callout.Root color="amber" role="status">
      <Callout.Text>{reason ?? SUSPENDED_WRITE_DISABLED_REASON}</Callout.Text>
    </Callout.Root>
  )
}
