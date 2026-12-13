import {
  Entity,
  Check,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CustomerAccessMode } from '../enums/customer_access_mode.js';

@Entity('companies')
@Check('chk_companies_auto_close_hours', `"auto_close_hours" > 0`)
export class Company {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @Column({ name: 'customer_access_mode', type: 'enum', enum: CustomerAccessMode, default: CustomerAccessMode.RESTRICTED })
  customerAccessMode: CustomerAccessMode;

  @Column({ name: 'auto_close_hours', type: 'integer', default: 24 })
  autoCloseHours: number;

  @CreateDateColumn({name: 'created_at'})
  createdAt: Date;

  @UpdateDateColumn({name: 'updated_at'})
  updatedAt: Date;
}

