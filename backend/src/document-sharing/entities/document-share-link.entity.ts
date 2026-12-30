import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { DocumentShareType } from '../document-share-type.enum.js';

@Entity('document_share_links')
@Index(['tokenHash'], { unique: true })
export class DocumentShareLink {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid', name: 'organization_id' })
  organizationId!: string;

  @Column({
    type: 'enum',
    enum: DocumentShareType,
    enumName: 'document_share_type_enum',
    name: 'document_type',
  })
  documentType!: DocumentShareType;

  @Column({ type: 'uuid', name: 'document_id' })
  documentId!: string;

  @Column({ type: 'char', length: 64, name: 'token_hash' })
  tokenHash!: string;

  /**
   * Raw URL-safe random token, stored ONLY in this strictly RLS-protected
   * table while the link is active so the business can re-copy it. Cleared
   * to NULL when the link is switched off.
   */
  @Column({ type: 'text', nullable: true })
  token!: string | null;

  @Column({ type: 'uuid', name: 'created_by_user_id' })
  createdByUserId!: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @Column({ type: 'timestamptz', name: 'revoked_at', nullable: true })
  revokedAt!: Date | null;
}
