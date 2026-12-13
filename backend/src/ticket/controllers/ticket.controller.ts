import {
  BadRequestException,
  Body,
  Controller,
  Post,
  UploadedFiles,
  UseGuards,
} from '@nestjs/common';
import {
  GuestUploadGuard,
  GuestUploadToken,
} from '../attachments/guest-upload.guard.js';
import { AcceptsAttachments } from '../attachments/upload.js';
import { RateLimit, RateLimitGuard } from '../../common/rate-limit.js';
import type { RequesterContext } from '../../security/auth.types.js';
import {
  AllowAnonymous,
  CurrentAuth,
  Requesters,
} from '../../security/decorators/auth.decorators.js';
import { CreateTicketDto } from '../dto/create-ticket.dto.js';
import { TicketCreationService } from '../services/ticket-creation.service.js';

@Controller('tickets')
export class TicketController {
  constructor(private readonly creation: TicketCreationService) {}

  @Post()
  @Requesters()
  @AllowAnonymous()
  @UseGuards(RateLimitGuard, GuestUploadGuard)
  @RateLimit(20, 15 * 60)
  @AcceptsAttachments()
  create(
    @CurrentAuth() auth: RequesterContext | undefined,
    @Body() dto: CreateTicketDto,
    @UploadedFiles() files?: Express.Multer.File[],
    @GuestUploadToken() guestToken?: string,
  ) {
    // Multipart misafir token'ı başlıktan gelir ve guard'da doğrulanmıştır.
    if (guestToken) {
      if (dto.verificationToken) {
        throw new BadRequestException(
          'Multipart istekte token X-Verification-Token başlığında gönderilir.',
        );
      }
      dto.verificationToken = guestToken;
    }
    return this.creation.create(auth, dto, files);
  }
}
