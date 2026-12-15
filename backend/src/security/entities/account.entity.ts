import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Kişinin sistem genelindeki kimliği. Satır yalnızca adres doğrulanıp parola
 * belirlenince oluşur. `users` ve `customers` şirket üyeliğidir; hesaba
 * yalnızca kişinin onayıyla bağlanır.
 */
@Entity('accounts')
@Unique('uq_accounts_email', ['email'])
// Üyeliklerin (account_id, email) bileşik FK'sinin hedefi.
@Unique('uq_accounts_id_email', ['id', 'email'])
@Check('chk_accounts_email', `"email" = lower(btrim("email"))`)
export class Account {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 254 })
  email: string;

  @Column({ name: 'password_hash', type: 'varchar', length: 255 })
  passwordHash: string;

  @Column({ name: 'email_verified_at', type: 'timestamptz' })
  emailVerifiedAt: Date;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
