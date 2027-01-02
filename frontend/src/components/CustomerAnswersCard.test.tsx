import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Theme } from '@radix-ui/themes'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CustomerAnswersCard } from './CustomerAnswersCard.tsx'

vi.mock('../features/quotations/api.ts', () => ({
  listUnseenQuotationAnswers: vi.fn(),
  markQuotationResponseSeen: vi.fn(),
  markAllQuotationResponsesSeen: vi.fn(),
}))

import {
  listUnseenQuotationAnswers,
  markAllQuotationResponsesSeen,
  markQuotationResponseSeen,
} from '../features/quotations/api.ts'

function renderCard(
  props: {
    organizationId?: string
    timezone?: string
    canWrite?: boolean
    writeDisabledReason?: string
  } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const ui = (
    overrideProps: {
      organizationId?: string
      timezone?: string
      canWrite?: boolean
      writeDisabledReason?: string
    } = {},
  ) => (
    <Theme>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <CustomerAnswersCard
            organizationId={overrideProps.organizationId ?? props.organizationId ?? 'org-1'}
            timezone={overrideProps.timezone ?? props.timezone ?? 'America/New_York'}
            canWrite={overrideProps.canWrite ?? props.canWrite ?? true}
            writeDisabledReason={overrideProps.writeDisabledReason ?? props.writeDisabledReason}
          />
        </MemoryRouter>
      </QueryClientProvider>
    </Theme>
  )
  const result = render(ui())
  return {
    ...result,
    rerenderWith: (next: typeof props) => result.rerender(ui(next)),
  }
}

describe('CustomerAnswersCard (INSTRUCTION-016 Part B)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows only one short empty line when there are no new answers', async () => {
    vi.mocked(listUnseenQuotationAnswers).mockResolvedValue({
      totalCount: 0,
      canMarkSeen: true,
      items: [],
    })

    renderCard()

    expect(await screen.findByText('No new customer answers.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mark all as seen' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mark as seen' })).not.toBeInTheDocument()
  })

  it('renders count, quotation links, Declined (not Rejected), business-timezone timestamps, reason, and marks one & all seen', async () => {
    vi.mocked(listUnseenQuotationAnswers).mockResolvedValue({
      totalCount: 2,
      canMarkSeen: true,
      items: [
        {
          quotationId: 'q-2',
          quotationNumber: 'Q-0002',
          customerName: 'Blue Sky Ltd',
          outcome: 'declined',
          responderName: 'Bob Decliner',
          reason: 'Timing does not fit Q1 budget',
          respondedAt: '2026-12-30T20:15:00.000Z', // 15:15 in America/New_York (EST, UTC-5)
          totalAmount: 45000,
          currencyCode: 'USD',
        },
        {
          quotationId: 'q-1',
          quotationNumber: 'Q-0001',
          customerName: 'Acme Corp',
          outcome: 'accepted',
          responderName: 'Alice Buyer',
          reason: null,
          respondedAt: '2026-12-30T15:00:00.000Z', // 10:00 in America/New_York
          totalAmount: 100000,
          currencyCode: 'USD',
        },
      ],
    })
    vi.mocked(markQuotationResponseSeen).mockResolvedValue({
      quotationId: 'q-2',
      seenAt: '2026-12-30T21:00:00.000Z',
      seenByUserId: 'u-1',
    })
    vi.mocked(markAllQuotationResponsesSeen).mockResolvedValue({ markedCount: 2 })

    renderCard({ timezone: 'America/New_York' })

    expect(await screen.findByTestId('customer-answers-count')).toHaveTextContent('2')
    const q2Link = screen.getByRole('link', { name: 'Q-0002' })
    expect(q2Link).toHaveAttribute('href', '/quotations/q-2')
    expect(screen.getByRole('link', { name: 'Q-0001' })).toHaveAttribute('href', '/quotations/q-1')
    expect(screen.getByText('Declined')).toBeInTheDocument()
    expect(screen.queryByText('Rejected')).not.toBeInTheDocument()
    expect(screen.getByText('Accepted')).toBeInTheDocument()
    expect(screen.getByText('2026-12-30 15:15')).toBeInTheDocument()
    expect(screen.getByText('2026-12-30 10:00')).toBeInTheDocument()
    expect(screen.getByText(/Reason: Timing does not fit Q1 budget/)).toBeInTheDocument()

    const markButtons = screen.getAllByRole('button', { name: 'Mark as seen' })
    await userEvent.click(markButtons[0])
    await waitFor(() => expect(markQuotationResponseSeen).toHaveBeenCalledWith('q-2'))

    await userEvent.click(screen.getByRole('button', { name: 'Mark all as seen' }))
    await waitFor(() => expect(markAllQuotationResponsesSeen).toHaveBeenCalledWith('q-2'))
  })

  it('hides Mark as seen and Mark all as seen buttons when user lacks permission (canMarkSeen: false)', async () => {
    vi.mocked(listUnseenQuotationAnswers).mockResolvedValue({
      totalCount: 1,
      canMarkSeen: false,
      items: [
        {
          quotationId: 'q-1',
          quotationNumber: 'Q-0001',
          customerName: 'Acme Corp',
          outcome: 'accepted',
          responderName: 'Alice Buyer',
          reason: null,
          respondedAt: '2026-12-30T15:00:00.000Z',
          totalAmount: 100000,
          currencyCode: 'USD',
        },
      ],
    })

    renderCard()

    expect(await screen.findByRole('link', { name: 'Q-0001' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mark as seen' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mark all as seen' })).not.toBeInTheDocument()
  })

  it('refreshes on window focus and shows no flash of previous business answers when switching business', async () => {
    vi.mocked(listUnseenQuotationAnswers)
      .mockResolvedValueOnce({
        totalCount: 1,
        canMarkSeen: true,
        items: [
          {
            quotationId: 'q-org-1',
            quotationNumber: 'Q-0010',
            customerName: 'Org One Client',
            outcome: 'accepted',
            responderName: 'Org One Responder',
            reason: null,
            respondedAt: '2026-12-30T15:00:00.000Z',
            totalAmount: 5000,
            currencyCode: 'USD',
          },
        ],
      })
      .mockResolvedValueOnce({
        totalCount: 1,
        canMarkSeen: true,
        items: [
          {
            quotationId: 'q-org-1',
            quotationNumber: 'Q-0010',
            customerName: 'Org One Client',
            outcome: 'accepted',
            responderName: 'Org One Responder',
            reason: null,
            respondedAt: '2026-12-30T15:00:00.000Z',
            totalAmount: 5000,
            currencyCode: 'USD',
          },
        ],
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            setTimeout(
              () =>
                resolve({
                  totalCount: 1,
                  canMarkSeen: true,
                  items: [
                    {
                      quotationId: 'q-org-2',
                      quotationNumber: 'Q-0020',
                      customerName: 'Org Two Client',
                      outcome: 'declined',
                      responderName: 'Org Two Responder',
                      reason: null,
                      respondedAt: '2026-12-30T16:00:00.000Z',
                      totalAmount: 8000,
                      currencyCode: 'USD',
                    },
                  ],
                }),
              30,
            )
          }),
      )

    const { rerenderWith } = renderCard({ organizationId: 'org-1' })
    expect(await screen.findByText('Org One Client')).toBeInTheDocument()

    // Regaining window focus triggers a refresh
    fireEvent(window, new Event('focus'))
    await waitFor(() => expect(listUnseenQuotationAnswers).toHaveBeenCalledTimes(2))

    // Switching to org-2 immediately clears org-1's items (no flash of previous org)
    rerenderWith({ organizationId: 'org-2' })
    expect(screen.queryByText('Org One Client')).not.toBeInTheDocument()
    expect(await screen.findByText('Org Two Client')).toBeInTheDocument()
  })
})
