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
import { TicketMessageService } from '../services/ticket-message.service.js';
import { TicketQueryService } from '../services/ticket-query.service.js';
import { UpdateTicketStatusDto } from '../dto/update-ticket-status.dto.js';
import { UpdateTicketAssignmentDto } from '../dto/update-ticket-assignment.dto.js';
import { ManualAssignmentService } from '../services/manual-assignment.service.js';
import { TicketStatusService } from '../services/ticket-status.service.js';

/** Founder ticket operasyonlarına katılmaz. */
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
  findAll(
    @CurrentAuth() auth: AuthContext,
    @Query() query: ListTicketsQueryDto,
  ) {
    return this.tickets.findAll(auth.companyId, query);
  }

  @Get(':ticketId')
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
  findMessages(
    @CurrentAuth() auth: AuthContext,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.messages.findStaff(auth.companyId, ticketId, query);
  }

  @Post(':ticketId/messages')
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
