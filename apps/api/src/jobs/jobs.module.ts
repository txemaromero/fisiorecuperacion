import { Global, Module } from '@nestjs/common';
import { Clock } from './clock';
import { JobRunner } from './job-runner.service';

/** Rellotge injectable i execució única de les tasques programades, per a tots els mòduls. */
@Global()
@Module({
  providers: [Clock, JobRunner],
  exports: [Clock, JobRunner],
})
export class JobsModule {}
