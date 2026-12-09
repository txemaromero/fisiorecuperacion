import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { ApiErrorCode } from '@e-rehab/shared';
import type { Request, Response } from 'express';
import { Transform } from 'node:stream';
import { Public } from '../auth/decorators/public.decorator';
import { ApiException, invalidToken } from '../common/api-exception';
import { PrismaService } from '../prisma/prisma.service';
import { isValidKey, LocalStorage } from './local-storage';
import { EXTENSIONS } from './media-type';
import { ObjectStorage } from './object-storage';
import type { UrlSigner } from './url-signer';

const MIME_BY_EXTENSION: Record<string, string> = {
  ...Object.fromEntries(Object.entries(EXTENSIONS).map(([mime, ext]) => [ext, mime])),
  // Els subtítols són text: amb el joc de caràcters explícit (ADR-083).
  vtt: 'text/vtt; charset=utf-8',
};

const tooLarge = (): ApiException =>
  new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, ApiErrorCode.MEDIA_REJECTED, {
    ca: 'El fitxer supera la mida màxima',
    es: 'El archivo supera el tamaño máximo',
    en: 'The file exceeds the maximum size',
  });

/** Talla el flux si passa de `maxBytes` (no es pot confiar en el Content-Length). */
function limitBytes(maxBytes: number): Transform {
  let total = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      total += chunk.length;
      callback(total > maxBytes ? tooLarge() : null, chunk);
    },
  });
}

/**
 * Pujades i lectures de l'adaptador local (ADR-027): només existeix amb `STORAGE_DRIVER=local`. Amb S3,
 * el navegador puja i llegeix directament del bucket amb URLs prefirmades.
 */
@ApiExcludeController()
@Public()
@Controller('media')
export class LocalMediaController {
  private readonly storage: LocalStorage;
  private readonly signer: UrlSigner;

  constructor(
    backend: ObjectStorage,
    private readonly prisma: PrismaService,
  ) {
    if (!(backend instanceof LocalStorage))
      throw new Error('LocalMediaController sense LocalStorage');
    this.storage = backend;
    this.signer = backend.urlSigner;
  }

  @Put('uploads/:token')
  @HttpCode(HttpStatus.NO_CONTENT)
  async upload(@Param('token') token: string, @Req() req: Request): Promise<void> {
    const data = this.signer.readToken<{ key: string; mimeType: string; maxBytes: number }>(token);
    if (!data) throw invalidToken();
    // Un fitxer ja confirmat no es pot sobreescriure amb el mateix token.
    const asset = await this.prisma.mediaAsset.findUnique({ where: { key: data.key } });
    if (!asset || asset.status !== 'PENDING') throw invalidToken();
    if (req.get('content-type') !== data.mimeType) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.MEDIA_REJECTED, {
        ca: `El Content-Type ha de ser ${data.mimeType}`,
        es: `El Content-Type tiene que ser ${data.mimeType}`,
        en: `The Content-Type must be ${data.mimeType}`,
      });
    }
    if (Number(req.get('content-length') ?? 0) > data.maxBytes) throw tooLarge();

    try {
      await this.storage.put(data.key, req.pipe(limitBytes(data.maxBytes)), data.mimeType);
    } catch (error) {
      await this.storage.delete(data.key);
      throw error instanceof ApiException ? error : tooLarge();
    }
  }

  /** Lectura amb URL signada. `sendFile` respon a les peticions Range (206) per al streaming. */
  @Get(':encodedKey')
  read(
    @Param('encodedKey') encodedKey: string,
    @Query('exp') exp: string,
    @Query('sig') sig: string,
    @Res() res: Response,
  ): void {
    const key = Buffer.from(encodedKey, 'base64url').toString('utf8');
    if (!sig || !isValidKey(key) || !this.storage.verifyRead(key, exp, sig)) {
      throw new ApiException(HttpStatus.FORBIDDEN, ApiErrorCode.FORBIDDEN, {
        ca: 'Enllaç no vàlid o caducat',
        es: 'Enlace no válido o caducado',
        en: 'Invalid or expired link',
      });
    }
    const mime = MIME_BY_EXTENSION[key.split('.').pop() ?? ''] ?? 'application/octet-stream';
    // Ruta relativa a l'arrel: `send` rebutja els segments amb punt inicial i el directori pot ser
    // `.data/storage`; la clau, en canvi, ja s'ha validat (sense `..` ni punts inicials).
    this.storage.path(key);
    res.sendFile(
      key,
      {
        root: this.storage.root,
        headers: {
          'Content-Type': mime,
          'Cache-Control': 'private, max-age=300',
          'X-Content-Type-Options': 'nosniff',
        },
      },
      (error?: Error & { status?: number }) => {
        if (error && !res.headersSent) res.status(error.status ?? 404).end();
      },
    );
  }
}

@Module({ controllers: [LocalMediaController] })
export class LocalMediaModule {}
