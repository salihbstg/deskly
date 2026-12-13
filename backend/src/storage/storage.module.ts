import { Module } from '@nestjs/common';
import { CloudinaryStorage } from './cloudinary-storage.js';
import { FileStorage } from './file-storage.js';

@Module({
  providers: [{ provide: FileStorage, useClass: CloudinaryStorage }],
  exports: [FileStorage],
})
export class StorageModule {}
