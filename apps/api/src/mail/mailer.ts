import { Injectable, Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

/** Adaptador de correu (ADR-019). La implementació depèn de `MAIL_TRANSPORT`. */
export abstract class Mailer {
  abstract send(message: MailMessage): Promise<void>;
}

export interface SmtpOptions {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  password?: string;
  from: string;
}

export class SmtpMailer extends Mailer {
  private readonly transporter: Transporter;

  constructor(private readonly options: SmtpOptions) {
    super();
    this.transporter = createTransport({
      host: options.host,
      port: options.port,
      secure: options.secure,
      ...(options.user && { auth: { user: options.user, pass: options.password } }),
    });
  }

  async send(message: MailMessage): Promise<void> {
    await this.transporter.sendMail({ from: this.options.from, ...message });
  }
}

/** Desenvolupament sense Docker: el correu (amb els enllaços) surt al log de l'API. */
export class ConsoleMailer extends Mailer {
  private readonly logger = new Logger('Mail');

  async send({ to, subject, text }: MailMessage): Promise<void> {
    this.logger.log(`Per a: ${to}\nAssumpte: ${subject}\n\n${text}`);
  }
}

/** Tests: els correus es guarden en memòria i es poden consultar. */
@Injectable()
export class MemoryMailer extends Mailer {
  readonly outbox: (MailMessage & { sentAt: Date })[] = [];

  async send(message: MailMessage): Promise<void> {
    this.outbox.push({ ...message, sentAt: new Date() });
  }

  /** Correus enviats a una adreça, del més recent al més antic. */
  to(address: string): (MailMessage & { sentAt: Date })[] {
    return this.outbox.filter((mail) => mail.to === address.toLowerCase()).reverse();
  }

  clear(): void {
    this.outbox.length = 0;
  }
}
