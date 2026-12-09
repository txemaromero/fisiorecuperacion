import { Injectable } from '@nestjs/common';

/** Rellotge injectable: els tests el substitueixen per simular el pas dels dies. */
@Injectable()
export class Clock {
  now(): Date {
    return new Date();
  }
}
