import { Reflector } from '@nestjs/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PERMISSION_METADATA_KEY } from '../common/decorators/require-permission.decorator.js';
import { Permission } from '../common/permissions/permission.enum.js';
import { LeadStatus } from './lead-status.enum.js';
import { LeadsController } from './leads.controller.js';
import { LeadsService } from './leads.service.js';

describe('LeadsService', () => {
  let leadsRepository: {
    create: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
    mergeAndSave: ReturnType<typeof vi.fn>;
    findByIdInCurrentOrganization: ReturnType<typeof vi.fn>;
    findByIdForUpdate: ReturnType<typeof vi.fn>;
    listForCurrentOrganization: ReturnType<typeof vi.fn>;
  };
  let customersRepository: { create: ReturnType<typeof vi.fn> };
  let auditService: { record: ReturnType<typeof vi.fn> };
  let service: LeadsService;

  beforeEach(() => {
    leadsRepository = {
      create: vi.fn((input) => Promise.resolve({ id: 'lead-1', status: LeadStatus.NEW, ...input })),
      save: vi.fn((entity) => Promise.resolve(entity)),
      mergeAndSave: vi.fn((entity, patch) => Promise.resolve({ ...entity, ...patch })),
      findByIdInCurrentOrganization: vi.fn(),
      findByIdForUpdate: vi.fn(),
      listForCurrentOrganization: vi.fn(),
    };
    customersRepository = {
      create: vi.fn((input) => Promise.resolve({ id: 'customer-1', ...input })),
    };
    auditService = { record: vi.fn() };

    service = new LeadsService(
      leadsRepository as never,
      customersRepository as never,
      auditService as never,
    );
  });

  it('throws NotFoundException when the lead does not exist', async () => {
    leadsRepository.findByIdInCurrentOrganization.mockResolvedValue(null);

    await expect(service.findById('missing')).rejects.toThrow('Lead not found');
  });

  describe('convert', () => {
    it('creates a customer linked back to the lead, and marks the lead converted', async () => {
      leadsRepository.findByIdForUpdate.mockResolvedValue({
        id: 'lead-1',
        fullName: 'Jane Prospect',
        companyName: 'Acme Co',
        email: 'jane@acme.com',
        phone: null,
        status: LeadStatus.NEW,
        convertedCustomerId: null,
      });

      const customer = await service.convert('lead-1');

      expect(leadsRepository.findByIdForUpdate).toHaveBeenCalledWith('lead-1');
      expect(customersRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Acme Co', convertedFromLeadId: 'lead-1' }),
      );
      expect(customer.convertedFromLeadId).toBe('lead-1');

      const [savedLead] = leadsRepository.save.mock.calls[0];
      expect(savedLead.status).toBe(LeadStatus.CONVERTED);
      expect(savedLead.convertedCustomerId).toBe('customer-1');
    });

    it('falls back to the full name when the lead has no company name', async () => {
      leadsRepository.findByIdForUpdate.mockResolvedValue({
        id: 'lead-1',
        fullName: 'Jane Prospect',
        companyName: null,
        email: null,
        phone: null,
        status: LeadStatus.NEW,
        convertedCustomerId: null,
      });

      await service.convert('lead-1');

      expect(customersRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Jane Prospect' }),
      );
    });

    it('refuses to convert an already-converted lead', async () => {
      leadsRepository.findByIdForUpdate.mockResolvedValue({
        id: 'lead-1',
        status: LeadStatus.CONVERTED,
        convertedCustomerId: 'customer-1',
      });

      await expect(service.convert('lead-1')).rejects.toThrow('already been converted');
      expect(customersRepository.create).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('updates editable fields and records a lead.updated audit log', async () => {
      leadsRepository.findByIdForUpdate.mockResolvedValue({
        id: 'lead-1',
        fullName: 'Jane Prospect',
        companyName: 'Acme Co',
        email: 'jane@acme.test',
        phone: '+1 555 0100',
        source: 'referral',
        status: LeadStatus.NEW,
        convertedCustomerId: null,
      });

      const updated = await service.update(
        'lead-1',
        { fullName: 'Jane Updated', companyName: null, email: null },
        'user-1',
      );

      expect(leadsRepository.findByIdForUpdate).toHaveBeenCalledWith('lead-1');

      expect(updated).toMatchObject({
        fullName: 'Jane Updated',
        companyName: null,
        email: null,
        phone: '+1 555 0100',
        source: 'referral',
      });
      expect(auditService.record).toHaveBeenCalledWith({
        actorUserId: 'user-1',
        action: 'lead.updated',
        entityType: 'lead',
        entityId: 'lead-1',
        oldValue: {
          fullName: 'Jane Prospect',
          companyName: 'Acme Co',
          email: 'jane@acme.test',
          phone: '+1 555 0100',
          source: 'referral',
        },
        newValue: {
          fullName: 'Jane Updated',
          companyName: null,
          email: null,
          phone: '+1 555 0100',
          source: 'referral',
        },
      });
    });

    it('refuses to edit a converted lead', async () => {
      leadsRepository.findByIdForUpdate.mockResolvedValue({
        id: 'lead-1',
        status: LeadStatus.CONVERTED,
        convertedCustomerId: 'customer-1',
      });

      await expect(service.update('lead-1', { fullName: 'Nope' }, 'user-1')).rejects.toThrow(
        'Converted leads cannot be edited',
      );
      expect(leadsRepository.mergeAndSave).not.toHaveBeenCalled();
      expect(auditService.record).not.toHaveBeenCalled();
    });

    it('guards PATCH /crm/leads/:id with CRM_LEADS_CREATE', () => {
      const reflector = new Reflector();
      expect(reflector.get(PERMISSION_METADATA_KEY, LeadsController.prototype.update)).toBe(
        Permission.CRM_LEADS_CREATE,
      );
    });
  });
});
