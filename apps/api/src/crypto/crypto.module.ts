import { Global, Module } from '@nestjs/common';
import { DataCipher } from './data-cipher.service';
import { PasswordService } from './password.service';

@Global()
@Module({
  providers: [PasswordService, DataCipher],
  exports: [PasswordService, DataCipher],
})
export class CryptoModule {}
