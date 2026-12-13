import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TicketAssignmentModule } from '../ticket/ticket-assignment.module.js';
import { UserController } from './controllers/user.controller.js';
import { User } from './entities/user.entity.js';
import { UserService } from './services/user.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([User]), TicketAssignmentModule],
  controllers: [UserController],
  providers: [UserService],
})
export class UserModule {}
