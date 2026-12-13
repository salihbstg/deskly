import type { Response } from 'express';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UploadedFiles,
  UseGuards,
} from '@nestjs/common';
import { PaginationQueryDto } from '../../common/pagination.js';
import type { AuthContext } from '../../security/auth.types.js';
import {
  CurrentAuth,
  Roles,
} from '../../security/decorators/auth.decorators.js';
import { UserRole } from '../../user/enums/user-role.enum.js';
import { download } from '../attachments/attachment-download.js';
import { AttachmentService } from '../attachments/attachment.service.js';
import { AcceptsAttachments } from '../attachments/upload.js';
import { CreateMessageDto } from '../dto/create-message.dto.js';
import { ListTicketsQueryDto } from '../dto/list-tickets.query.dto.js';
import { MessageRateLimitGuard } from '../message-rate-limit.guard.js';
import { TicketMessageService } from '../services/ticket-message.service.js';
import { TicketQueryService } from '../services/ticket-query.service.js';
import { UpdateTicketStatusDto } from '../dto/update-ticket-status.dto.js';
import { UpdateTicketAssignmentDto } from '../dto/update-ticket-assignment.dto.js';
import { ManualAssignmentService } from '../services/manual-assignment.service.js';
import { TicketStatusService } from '../services/ticket-status.service.js';

/**
 * Founder ticket operasyonlarına katılmaz; yalnızca açıkça işaretlenen GET
 * route'larını okur. Yeni route'lar varsayılan olarak ona kapalıdır.
 */
@Roles(UserRole.EMPLOYEE)
@Controller('tickets')
export class StaffTicketController {
  constructor(
    private readonly tickets: TicketQueryService,
    private readonly messages: TicketMessageService,
    private readonly attachments: AttachmentService,
    private readonly statuses: TicketStatusService,
    private readonly assignments: ManualAssignmentService,
  ) {}

  @Get()
  @Roles(UserRole.EMPLOYEE, UserRole.FOUNDER)
  findAll(
    @CurrentAuth() auth: AuthContext,
    @Query() query: ListTicketsQueryDto,
  ) {
    return this.tickets.findAll(auth.companyId, query);
  }

  @Get(':ticketId')
  @Roles(UserRole.EMPLOYEE, UserRole.FOUNDER)
  findOne(
    @CurrentAuth() auth: AuthContext,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
  ) {
    return this.tickets.findOne(auth.companyId, ticketId);
  }

  @Patch(':ticketId/status')
  changeStatus(
    @CurrentAuth() auth: AuthContext,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body() dto: UpdateTicketStatusDto,
  ) {
    return this.statuses.change(auth.companyId, auth.id, ticketId, dto.status);
  }

  @Patch(':ticketId/assignment')
  assign(
    @CurrentAuth() auth: AuthContext,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body() dto: UpdateTicketAssignmentDto,
  ) {
    return this.assignments.assign(
      auth.companyId,
      auth.id,
      ticketId,
      dto.employeeId,
    );
  }

  @Get(':ticketId/messages')
  @Roles(UserRole.EMPLOYEE, UserRole.FOUNDER)
  findMessages(
    @CurrentAuth() auth: AuthContext,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.messages.findStaff(auth.companyId, ticketId, query);
  }

  @Post(':ticketId/messages')
  @UseGuards(MessageRateLimitGuard)
  @AcceptsAttachments()
  createMessage(
    @CurrentAuth() auth: AuthContext,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body() dto: CreateMessageDto,
    @UploadedFiles() files?: Express.Multer.File[],
  ) {
    return this.messages.createStaff(
      auth.companyId,
      auth.id,
      ticketId,
      dto.content,
      files,
    );
  }

  @Get(':ticketId/attachments/:attachmentId')
  @Roles(UserRole.EMPLOYEE, UserRole.FOUNDER)
  async download(
    @CurrentAuth() auth: AuthContext,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const scope = { id: ticketId, companyId: auth.companyId };
    return download(response, await this.attachments.open(scope, attachmentId));
  }
}
