import { zodResolver } from '@hookform/resolvers/zod'
import { Badge, Button, Callout, Select, Table, TextField } from '@radix-ui/themes'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Controller, useForm } from 'react-hook-form'
import { ApiErrorMessage } from '../../components/ApiErrorMessage.tsx'
import { PageHeader } from '../../components/PageHeader.tsx'
import {
  inviteMember,
  listInvitations,
  listMembers,
  removeMember,
  revokeInvitation,
  updateMemberRole,
  type MembershipRole,
} from '../../features/team/api.ts'
import {
  canManageRoles,
  canManageTeam,
  inviteMemberSchema,
  type InviteMemberValues,
} from '../../features/team/schemas.ts'
import { listMyOrganizations } from '../../features/organizations/api.ts'
import { useOrganizationWriteAccess } from '../../features/organizations/use-organization-write-access.ts'
import { ApiError } from '../../lib/api.ts'
import { useAuthStore } from '../../stores/auth-store.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

export function TeamPage() {
  const queryClient = useQueryClient()
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)
  const currentUserId = useAuthStore((state) => state.user?.id)
  const { canWrite, writeDisabledReason } = useOrganizationWriteAccess()

  const { data: organizations } = useQuery({
    queryKey: ['organizations'],
    queryFn: listMyOrganizations,
  })
  const myRole = organizations?.find((org) => org.id === currentOrganizationId)?.role

  const { data: members, isLoading: membersLoading } = useQuery({
    queryKey: ['team', 'members', currentOrganizationId],
    queryFn: listMembers,
    enabled: currentOrganizationId !== null,
  })

  const { data: invitations } = useQuery({
    queryKey: ['team', 'invitations', currentOrganizationId],
    queryFn: listInvitations,
    enabled: currentOrganizationId !== null && canManageTeam(myRole),
  })

  const invalidateTeam = () => queryClient.invalidateQueries({ queryKey: ['team'] })

  const inviteMutation = useMutation({
    mutationFn: inviteMember,
    onSuccess: invalidateTeam,
  })
  const revokeMutation = useMutation({
    mutationFn: revokeInvitation,
    onSuccess: invalidateTeam,
  })
  const roleMutation = useMutation({
    mutationFn: ({ membershipId, role }: { membershipId: string; role: MembershipRole }) =>
      updateMemberRole(membershipId, role),
    onSuccess: invalidateTeam,
  })
  const removeMutation = useMutation({
    mutationFn: removeMember,
    onSuccess: invalidateTeam,
  })

  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<InviteMemberValues>({
    resolver: zodResolver(inviteMemberSchema),
    defaultValues: { email: '', role: 'member' },
  })

  if (currentOrganizationId === null) {
    return (
      <div className="bf-card p-6 text-sm text-[var(--bf-text-secondary)]">
        Create or select an organization first.
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workspace"
        title="Team"
        description="Manage organization members, role permissions, and pending invitations."
      />

      <section className="overflow-hidden bf-card">
        <div className="border-b border-[var(--bf-border)] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[var(--bf-text)]">Members</h2>
        </div>
        {membersLoading && (
          <p className="p-5 text-sm text-[var(--bf-text-muted)]">Loading...</p>
        )}
        {members && (
          <Table.Root>
            <Table.Header>
              <Table.Row className="bg-[var(--bf-bg)]/70">
                <Table.ColumnHeaderCell>Name</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell>Email</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell>Role</Table.ColumnHeaderCell>
                {canManageTeam(myRole) && <Table.ColumnHeaderCell />}
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {members.map((member) => (
                <Table.Row key={member.membershipId}>
                  <Table.Cell className="font-medium">{member.fullName}</Table.Cell>
                  <Table.Cell className="text-[var(--bf-text-secondary)]">
                    {member.email}
                  </Table.Cell>
                  <Table.Cell>
                    {canManageRoles(myRole) ? (
                      <Select.Root
                        value={member.role}
                        disabled={!canWrite || roleMutation.isPending}
                        onValueChange={(role) =>
                          roleMutation.mutate({
                            membershipId: member.membershipId,
                            role: role as MembershipRole,
                          })
                        }
                      >
                        <Select.Trigger title={writeDisabledReason} />
                        <Select.Content>
                          <Select.Item value="owner">Owner</Select.Item>
                          <Select.Item value="admin">Admin</Select.Item>
                          <Select.Item value="member">Member</Select.Item>
                        </Select.Content>
                      </Select.Root>
                    ) : (
                      <Badge color="gray">{member.role}</Badge>
                    )}
                  </Table.Cell>
                  {canManageTeam(myRole) && (
                    <Table.Cell>
                      {member.userId !== currentUserId &&
                        (member.role !== 'owner' || myRole === 'owner') && (
                          <Button
                            variant="soft"
                            color="red"
                            size="1"
                            disabled={!canWrite || removeMutation.isPending}
                            title={writeDisabledReason}
                            onClick={() => removeMutation.mutate(member.membershipId)}
                          >
                            Remove
                          </Button>
                        )}
                    </Table.Cell>
                  )}
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Root>
        )}
      </section>

      {(roleMutation.isError || removeMutation.isError) && (
        <Callout.Root color="red">
          <Callout.Text>
            {[roleMutation.error, removeMutation.error]
              .filter((error): error is ApiError => error instanceof ApiError)
              .map((error) => error.message)
              .join(' ')}
          </Callout.Text>
        </Callout.Root>
      )}

      {canManageTeam(myRole) && (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <section className="bf-card p-6">
            <h2 className="text-base font-semibold text-[var(--bf-text)]">
              Pending invitations
            </h2>
            {invitations && invitations.length === 0 && (
              <p className="mt-2 text-sm text-[var(--bf-text-muted)]">No pending invitations.</p>
            )}
            {invitations && invitations.length > 0 && (
              <ul className="mt-3 divide-y divide-[var(--bf-border)]">
                {invitations.map((invitation) => (
                  <li
                    key={invitation.id}
                    className="flex items-center justify-between gap-3 py-2.5 text-sm text-[var(--bf-text)]"
                  >
                    <span>
                      {invitation.email}{' '}
                      <span className="text-[var(--bf-text-muted)]">({invitation.role})</span>
                    </span>
                    {(invitation.role !== 'owner' || myRole === 'owner') && (
                      <Button
                        variant="soft"
                        color="gray"
                        size="1"
                        disabled={!canWrite || revokeMutation.isPending}
                        title={writeDisabledReason}
                        onClick={() => revokeMutation.mutate(invitation.id)}
                      >
                        Revoke
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="bf-card p-6">
            <h2 className="text-base font-semibold text-[var(--bf-text)]">Invite a teammate</h2>
            <form
              className="mt-4 flex flex-col gap-4"
              onSubmit={handleSubmit((values) => {
                inviteMutation.mutate(values, { onSuccess: () => reset() })
              })}
            >
              {inviteMutation.isError && (
                <Callout.Root color="red">
                  <Callout.Text>
                    <ApiErrorMessage error={inviteMutation.error} />
                  </Callout.Text>
                </Callout.Root>
              )}
              {inviteMutation.isSuccess && (
                <Callout.Root color="green">
                  <Callout.Text>Invitation sent.</Callout.Text>
                </Callout.Root>
              )}

              <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
                Email
                <TextField.Root type="email" disabled={!canWrite} {...register('email')} />
                {errors.email && (
                  <span className="text-xs font-normal text-red-600">{errors.email.message}</span>
                )}
              </label>

              <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
                Role
                <Controller
                  control={control}
                  name="role"
                  render={({ field }) => (
                    <Select.Root
                      value={field.value}
                      disabled={!canWrite}
                      onValueChange={field.onChange}
                    >
                      <Select.Trigger title={writeDisabledReason} />
                      <Select.Content>
                        {myRole === 'owner' && <Select.Item value="owner">Owner</Select.Item>}
                        <Select.Item value="admin">Admin</Select.Item>
                        <Select.Item value="member">Member</Select.Item>
                      </Select.Content>
                    </Select.Root>
                  )}
                />
                {errors.role && (
                  <span className="text-xs font-normal text-red-600">{errors.role.message}</span>
                )}
              </label>

              <Button
                type="submit"
                className="w-fit"
                disabled={inviteMutation.isPending || !canWrite}
                title={writeDisabledReason}
              >
                {inviteMutation.isPending ? 'Sending...' : 'Send invitation'}
              </Button>
              {writeDisabledReason && (
                <p className="text-xs text-[var(--bf-text-muted)]">{writeDisabledReason}</p>
              )}
            </form>
          </section>
        </div>
      )}
    </div>
  )
}
