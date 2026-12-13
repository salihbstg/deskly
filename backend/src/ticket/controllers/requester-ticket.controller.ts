import type { Response } from 'express';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UploadedFiles,
  UseGuards,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PaginationQueryDto } from '../../common/pagination.js';
import type { RequesterContext } from '../../security/auth.types.js';
import {
  CurrentAuth,
  Requesters,
} from '../../security/decorators/auth.decorators.js';
import { RequesterTicketGuard } from '../../security/guards/requester-ticket.guard.js';
import { requesterTicketWhere } from '../../security/requester-scope.js';
import { download } from '../attachments/attachment-download.js';
import { AttachmentService } from '../attachments/attachment.service.js';
import { AcceptsAttachments } from '../attachments/upload.js';
import { CreateMessageDto } from '../dto/create-message.dto.js';
import { MessageRateLimitGuard } from '../message-rate-limit.guard.js';
import { Ticket } from '../entities/ticket.entity.js';
import { TicketMessageService } from '../services/ticket-message.service.js';
import { TicketQueryService } from '../services/ticket-query.service.js';
import { ticketView } from '../services/ticket-view.js';

@Requesters()
@Controller('my/tickets')
export class RequesterTicketController {
  constructor(
    private readonly dataSource: DataSource,
    private readonly messages: TicketMessageService,
    private readonly attachments: AttachmentService,
    private readonly tickets: TicketQueryService,
  ) {}

  /** Misafirin listesi yoktur; erişimi token'daki ticket ile sınırlıdır. */
  @Get()
  findAll(
    @CurrentAuth() auth: RequesterContext,
    @Query() query: PaginationQueryDto,
  ) {
    if (auth.type !== 'customer') throw new ForbiddenException();
    return this.tickets.findMine(auth, query);
  }

  @Get(':ticketId')
  @UseGuards(RequesterTicketGuard)
  async findOne(
    @CurrentAuth() auth: RequesterContext,
    @Param('ticketId') ticketId: string,
  ) {
    const where = requesterTicketWhere(auth, ticketId.toLowerCase());
    const ticket =
      where && (await this.dataSource.getRepository(Ticket).findOneBy(where));
    if (!ticket) throw new NotFoundException('Ticket bulunamadı.');
    return ticketView(ticket);
  }

  @Get(':ticketId/messages')
  @UseGuards(RequesterTicketGuard)
  findMessages(
    @CurrentAuth() auth: RequesterContext,
    @Param('ticketId') ticketId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.messages.findRequester(auth, ticketId.toLowerCase(), query);
  }

  @Post(':ticketId/messages')
  @UseGuards(RequesterTicketGuard, MessageRateLimitGuard)
  @AcceptsAttachments()
  createMessage(
    @CurrentAuth() auth: RequesterContext,
    @Param('ticketId') ticketId: string,
    @Body() dto: CreateMessageDto,
    @UploadedFiles() files?: Express.Multer.File[],
  ) {
    return this.messages.createRequester(
      auth,
      ticketId.toLowerCase(),
      dto.content,
      files,
    );
  }

  @Get(':ticketId/attachments/:attachmentId')
  @UseGuards(RequesterTicketGuard)
  async download(
    @CurrentAuth() auth: RequesterContext,
    @Param('ticketId') ticketId: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const scope = requesterTicketWhere(auth, ticketId.toLowerCase());
    if (!scope) throw new NotFoundException('Ticket bulunamadı.');
    return download(response, await this.attachments.open(scope, attachmentId));
  }
}
