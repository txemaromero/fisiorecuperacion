import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type {
  CatalogExercise,
  CatalogSearchResponse,
  CatalogTreatmentDetail,
  CatalogZone,
  ZoneTreatmentsResponse,
} from '@e-rehab/shared';
import type { Locale } from '@e-rehab/shared';
import { Public } from '../auth/decorators/public.decorator';
import { ReqLocale } from '../common/locale';
import { CatalogService } from './catalog.service';

/** Catàleg públic (la pestanya Exercicis no exigeix sessió). Només contingut PUBLISHED. */
@ApiTags('catalog')
@Public()
@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  /** Zones amb algun tractament publicat (RF-04). */
  @Get('zones')
  zones(@ReqLocale() locale: Locale): Promise<CatalogZone[]> {
    return this.catalog.zones(locale);
  }

  /** Tractaments publicats d'una zona, agrupats per patologia i fase (RF-06). */
  @Get('zones/:slug/treatments')
  zoneTreatments(
    @Param('slug') slug: string,
    @ReqLocale() locale: Locale,
  ): Promise<ZoneTreatmentsResponse> {
    return this.catalog.zoneTreatments(slug, locale);
  }

  /** Tractament amb els exercicis publicats en ordre i URLs signades dels vídeos (RF-07). */
  @Get('treatments/:id')
  treatment(@Param('id') id: string, @ReqLocale() locale: Locale): Promise<CatalogTreatmentDetail> {
    return this.catalog.treatment(id, locale);
  }

  /** Cerca tolerant a accents (mínim 2 caràcters). */
  @Get('exercises/:id')
  exercise(@Param('id') id: string, @ReqLocale() locale: Locale): Promise<CatalogExercise> {
    return this.catalog.exercise(id, locale);
  }

  @Get('search')
  search(@Query('q') q = '', @ReqLocale() locale: Locale): Promise<CatalogSearchResponse> {
    return this.catalog.search(q.slice(0, 100), locale);
  }
}
