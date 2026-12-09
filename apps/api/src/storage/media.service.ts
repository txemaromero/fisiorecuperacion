import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ApiErrorCode,
  type MediaAssetView,
  type MediaKind,
  type MediaUploadResponse,
} from '@e-rehab/shared';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { ApiException } from '../common/api-exception';
import type { RequestContext } from '../common/request-context';
import type { MediaAsset, MediaScope } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  detectMediaType,
  EXTENSIONS,
  isAllowedMediaType,
  isValidWebVtt,
  SNIFF_BYTES,
} from './media-type';
import { StorageService } from './storage.service';
import { UploadLimitsService } from './upload-limits.service';

const UPLOAD_WINDOW_MS = 30 * 60_000;
const MB = 1024 * 1024;

/** «200 MB», «512 kB». */
const sizeText = (bytes: number): string =>
  bytes >= MB ? `${Math.round(bytes / MB)} MB` : `${Math.round(bytes / 1024)} kB`;

const FOLDERS: Readonly<Record<MediaKind, string>> = {
  VIDEO: 'catalog/videos',
  IMAGE: 'catalog/images',
  SUBTITLE: 'catalog/subtitles',
};

export function toMediaView(asset: MediaAsset): MediaAssetView {
  return {
    id: asset.id,
    kind: asset.kind,
    mimeType: asset.mimeType,
    sizeBytes: asset.sizeBytes,
    status: asset.status,
  };
}

/** On es desa el fitxer: el catàleg o una conversa del xat (ADR-040). */
export interface UploadTarget {
  scope: MediaScope;
  /** Carpeta dins de l'emmagatzematge (p. ex., `chat/<conversa>`). */
  folder?: string;
}

/**
 * Pujada de fitxers en tres passos (ADR-027): demanar la pujada → pujar-lo directament a
 * l'emmagatzematge → confirmar. En confirmar es comprova el tipus real (primers bytes) i la mida; si no
 * quadren, el fitxer s'esborra i queda REJECTED. Els adjunts del xat tenen els seus propis límits.
 */
@Injectable()
export class MediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly limits: UploadLimitsService,
  ) {}

  /** Mida màxima (bytes): la de l'entorn o la que s'ha desat al backoffice (ADR-062). */
  limitFor(kind: MediaKind, scope: MediaScope = 'CATALOG'): Promise<number> {
    return this.limits.maxBytes(scope, kind);
  }

  async requestUpload(
    actor: AuthPrincipal,
    input: { kind: MediaKind; mimeType: string; sizeBytes: number },
    target: UploadTarget = { scope: 'CATALOG' },
  ): Promise<MediaUploadResponse> {
    // Els subtítols només són del catàleg (ADR-083): ni adjunts del xat o de la valoració, ni logotips.
    const subtitleOutsideCatalog = input.kind === 'SUBTITLE' && target.scope !== 'CATALOG';
    if (subtitleOutsideCatalog || !isAllowedMediaType(input.kind, input.mimeType)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.MEDIA_REJECTED, {
        ca: `Tipus de fitxer no admès: ${input.mimeType}`,
        es: `Tipo de archivo no admitido: ${input.mimeType}`,
        en: `File type not allowed: ${input.mimeType}`,
      });
    }
    const max = await this.limitFor(input.kind, target.scope);
    if (max === 0 || input.sizeBytes > max) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ApiErrorCode.MEDIA_REJECTED,
        {
          ca: `El fitxer supera la mida màxima (${sizeText(max)})`,
          es: `El archivo supera el tamaño máximo (${sizeText(max)})`,
          en: `The file exceeds the maximum size (${sizeText(max)})`,
        },
        { maxBytes: max },
      );
    }
    const folder =
      target.folder ?? (target.scope === 'BRANDING' ? 'branding' : FOLDERS[input.kind]);
    const key = `${folder}/${randomUUID()}.${EXTENSIONS[input.mimeType]}`;
    const asset = await this.prisma.mediaAsset.create({
      data: {
        key,
        scope: target.scope,
        kind: input.kind,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        uploadedById: actor.id,
      },
    });
    const upload = await this.storage.backend.createUpload(
      key,
      input.mimeType,
      max,
      new Date(Date.now() + UPLOAD_WINDOW_MS),
    );
    return { asset: toMediaView(asset), upload };
  }

  /** Confirma una pujada: tipus real i mida. */
  async complete(actor: AuthPrincipal, id: string, ctx: RequestContext): Promise<MediaAssetView> {
    const asset = await this.prisma.mediaAsset.findFirst({ where: { id } }).catch(() => null);
    if (!asset || (asset.uploadedById !== actor.id && actor.role !== 'ADMIN')) {
      throw new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
        ca: 'Fitxer no trobat',
        es: 'Archivo no encontrado',
        en: 'File not found',
      });
    }
    if (asset.status !== 'PENDING') return toMediaView(asset);

    const size = await this.storage.backend.size(asset.key);
    if (size === null) {
      throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONFLICT, {
        ca: 'El fitxer encara no s’ha pujat',
        es: 'El archivo todavía no se ha subido',
        en: 'The file has not been uploaded yet',
      });
    }
    const detected = detectMediaType(await this.storage.backend.readStart(asset.key, SNIFF_BYTES));
    let ok =
      detected === asset.mimeType &&
      size > 0 &&
      size <= (await this.limitFor(asset.kind, asset.scope));
    // Un fitxer de text no es reconeix pels primers bytes: els subtítols es comproven sencers.
    if (ok && asset.kind === 'SUBTITLE') ok = isValidWebVtt(await this.readWhole(asset.key));

    if (!ok) {
      await this.storage.backend.delete(asset.key);
      await this.prisma.mediaAsset.update({
        where: { id: asset.id },
        data: { status: 'REJECTED', sizeBytes: size },
      });
      await this.audit.recordSafely({
        actorId: actor.id,
        actorRole: actor.role,
        action: 'media.rejected',
        entity: 'MediaAsset',
        entityId: asset.id,
        ip: ctx.ip,
        metadata: { declared: asset.mimeType, detected, size },
      });
      throw new ApiException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        ApiErrorCode.MEDIA_REJECTED,
        {
          ca: 'El fitxer no és del tipus declarat o és massa gran',
          es: 'El archivo no es del tipo declarado o es demasiado grande',
          en: 'The file is not of the declared type or is too large',
        },
        { declared: asset.mimeType, detected },
      );
    }

    const ready = await this.prisma.mediaAsset.update({
      where: { id: asset.id },
      data: { status: 'READY', sizeBytes: size },
    });
    await this.audit.recordSafely({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'media.uploaded',
      entity: 'MediaAsset',
      entityId: asset.id,
      ip: ctx.ip,
    });
    return toMediaView(ready);
  }

  private async readWhole(key: string): Promise<Buffer> {
    const chunks = (await (await this.storage.backend.read(key)).toArray()) as Buffer[];
    return Buffer.concat(chunks);
  }

  /** Comprova que un fitxer estigui a punt i sigui de la mena esperada (en assignar-lo a un exercici). */
  async assertReady(id: string, kind: MediaKind): Promise<void> {
    const asset = await this.prisma.mediaAsset.findFirst({ where: { id } }).catch(() => null);
    if (!asset || asset.status !== 'READY' || asset.kind !== kind) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.VALIDATION_FAILED, {
        ca: `Cal un fitxer de tipus ${kind} ja pujat i confirmat`,
        es: `Hace falta un archivo de tipo ${kind} ya subido y confirmado`,
        en: `A ${kind} file that has already been uploaded and confirmed is required`,
      });
    }
  }
}
