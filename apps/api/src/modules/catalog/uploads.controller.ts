import { BadRequestException, Controller, Get, NotFoundException, Param, Post, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SkipThrottle } from '@nestjs/throttler';
import { createReadStream, existsSync } from 'fs';
import { memoryStorage } from 'multer';
import { join } from 'path';
import { env } from '../../config';
import { Public, RequirePermission } from '../../common/decorators';
import { savePhoto } from '../../common/utils/images';

const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;

/** Product images are public (used by the customer catalog). Filename whitelist prevents path traversal. */
@Controller('uploads')
@SkipThrottle() // one page of the catalog is dozens of photos
export class UploadsController {
  /** A photo for a bill or a loan. The answer is its address; the bill or the loan is saved with it. */
  @Post() @RequirePermission('invoice.create')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 3 * 1024 * 1024, files: 1 } }))
  async add(@UploadedFile() file: Express.Multer.File) { return { url: await savePhoto(file) }; }

  @Public() @Get(':file')
  get(@Param('file') file: string) {
    const m = /^[a-f0-9]{32}\.(jpg|png|webp)$/.exec(file);
    if (!m) throw new BadRequestException('Invalid file name');
    const path = join(env.UPLOAD_DIR, file);
    if (!existsSync(path)) throw new NotFoundException();
    return new StreamableFile(createReadStream(path), { type: TYPES[m[1] as keyof typeof TYPES] });
  }
}
