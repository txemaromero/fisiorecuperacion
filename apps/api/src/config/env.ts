import { z } from 'zod';

const csv = z.string().transform((value) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean),
);

/**
 * Valors per defecte NOMÉS per a desenvolupament i tests. En producció es rebutgen (vegeu `superRefine`),
 * de manera que un desplegament sense secrets propis no arrenca.
 */
export const DEV_DEFAULTS = {
  JWT_ACCESS_SECRET: 'dev-only-jwt-secret-not-for-production-0000',
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
} as const;

const base64Key32 = z.string().refine((value) => Buffer.from(value, 'base64').length === 32, {
  message: 'Ha de ser una clau de 32 bytes en base64 (openssl rand -base64 32)',
});

/**
 * Variables d'entorn de l'API. Es validen en arrencar: si en falta alguna o és incorrecta,
 * l'API no arrenca.
 */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    APP_VERSION: z.string().default('0.0.0'),
    /** Orígens permesos per CORS, separats per comes. */
    CORS_ORIGINS: csv.default(['http://localhost:8100', 'http://localhost:4200']),

    DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'Ha de ser una URL postgresql://'),
    /**
     * Connexions de Prisma per instància (ADR-085). Amb N instàncies, la BD n'ha d'admetre
     * N × (DATABASE_POOL_SIZE + 3): les 3 són les del xat (adaptador de Socket.IO).
     */
    DATABASE_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),

    /** Secret de signatura dels access tokens (HS256). */
    JWT_ACCESS_SECRET: z.string().min(32).default(DEV_DEFAULTS.JWT_ACCESS_SECRET),
    JWT_ACCESS_TTL_SECONDS: z.coerce
      .number()
      .int()
      .positive()
      .default(15 * 60),
    REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(30),
    /** Els professionals tenen sessions més curtes (ADR-016). */
    REFRESH_TTL_HOURS_PROFESSIONAL: z.coerce.number().int().positive().default(12),
    /** Cookie del refresh token amb `Secure`. Per defecte, només en producció. */
    COOKIE_SECURE: z.stringbool().optional(),
    /**
     * Ruta de la cookie del refresh token tal com la veu el navegador: els frontends criden l'API
     * per `/api` (proxy del dev-server o nginx), així que és `/api/auth` (ADR-006, ADR-016).
     */
    REFRESH_COOKIE_PATH: z.string().startsWith('/').default('/api/auth'),
    /** Peticions per minut i IP als endpoints d'autenticació i a les rutes públiques sensibles. */
    AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(20),
    /** Peticions per minut i IP a la resta de l'API (ADR-067). */
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(600),
    /** Cada quant cada instància llegeix les revocacions dels tokens (ADR-066). 0 = només en arrencar. */
    REVOCATION_SYNC_SECONDS: z.coerce.number().int().min(0).default(5),
    /** Mida màxima dels cossos JSON (format de `body-parser`, p. ex. `1mb`). */
    JSON_BODY_LIMIT: z
      .string()
      .regex(/^\d+(kb|mb)$/, 'Ha de ser una mida com 512kb o 1mb')
      .default('1mb'),
    /** Documentació OpenAPI a `/api/docs`. Per defecte, activada fora de producció (ADR-067). */
    API_DOCS_ENABLED: z.stringbool().optional(),
    /**
     * Proxys davant de l'API, per llegir la IP del client de X-Forwarded-For (ADR-085): `false` o 0, cap;
     * `true`, un (nginx); un nombre, aquests salts (p. ex., 2 = balancejador + nginx).
     */
    TRUST_PROXY: z
      .union([
        z.literal('true').transform(() => 1),
        z.literal('false').transform(() => 0),
        z.coerce.number().int().min(0).max(10),
      ])
      .default(0),

    /** Clau AES-256-GCM per als camps sensibles (secret TOTP, notes clíniques). */
    DATA_ENCRYPTION_KEY: base64Key32.default(DEV_DEFAULTS.DATA_ENCRYPTION_KEY),
    TOTP_ISSUER: z.string().default('Fisiorecuperación'),

    /** URLs públiques per als enllaços dels correus. */
    APP_PUBLIC_URL: z.url().default('http://localhost:8100'),
    BACKOFFICE_PUBLIC_URL: z.url().default('http://localhost:4200'),
    /** URL pública de l'API tal com la veuen les apps de calendari (feed ICS, ADR-033). */
    API_PUBLIC_URL: z.url().default('http://localhost:8100/api'),
    /** Tasques programades nocturnes (ADR-031). Els tests les desactiven i les criden directament. */
    JOBS_ENABLED: z.stringbool().default(true),

    /** smtp: Mailpit o servidor real · console: es mostren al log · memory: tests (ADR-019). */
    MAIL_TRANSPORT: z.enum(['smtp', 'console', 'memory']).default('console'),
    SMTP_HOST: z.string().default('localhost'),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
    SMTP_SECURE: z.stringbool().default(false),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    SMTP_FROM: z.string().default('Fisiorecuperación <no-reply@example.test>'),

    /**
     * Avisos push (ADR-049, ADR-072): none (per defecte) · console: al log · memory: tests ·
     * fcm: Firebase Cloud Messaging (Android i iOS) amb FCM_PROJECT_ID i FCM_SERVICE_ACCOUNT.
     */
    PUSH_DRIVER: z.enum(['none', 'console', 'memory', 'fcm']).default('none'),
    FCM_PROJECT_ID: z.string().optional(),
    /** JSON de la compte de servei de Firebase, en base64 (`base64 -w0 service-account.json`). */
    FCM_SERVICE_ACCOUNT: z.string().optional(),

    /** Client IDs d'OAuth de Google acceptats (web, Android, iOS). Buit = Google desactivat. */
    GOOGLE_CLIENT_IDS: csv.default([]),

    /** Emmagatzematge d'objectes (ADR-027): `local` (disc, sense Docker) o `s3` (MinIO / S3). */
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    /** Directori de l'adaptador local (relatiu al directori de treball). */
    STORAGE_LOCAL_DIR: z.string().default('.data/storage'),
    S3_ENDPOINT: z.url().optional(),
    /** Endpoint que veu el navegador per a les URLs prefirmades (per defecte, S3_ENDPOINT). */
    S3_PUBLIC_ENDPOINT: z.url().optional(),
    S3_REGION: z.string().default('eu-south-2'),
    S3_BUCKET: z.string().default('e-rehab'),
    S3_ACCESS_KEY: z.string().optional(),
    S3_SECRET_KEY: z.string().optional(),
    /** MinIO necessita rutes de tipus `endpoint/bucket/clau`. */
    S3_FORCE_PATH_STYLE: z.stringbool().default(true),
    /** Xifratge al costat del servidor dels objectes (ADR-068): AES256 (SSE-S3) o aws:kms (SSE-KMS). */
    S3_SSE: z.enum(['none', 'AES256', 'aws:kms']).default('none'),
    S3_SSE_KMS_KEY_ID: z.string().optional(),
    /** Configura el CORS del bucket amb `CORS_ORIGINS` en arrencar (lectura i pujada des del navegador). */
    S3_CONFIGURE_CORS: z.stringbool().default(true),
    /** Base de les URLs dels fitxers amb l'adaptador local, tal com la veu el navegador. */
    MEDIA_PUBLIC_BASE_URL: z.string().default('/api'),
    /** Validesa de les URLs signades de lectura. */
    MEDIA_URL_TTL_SECONDS: z.coerce.number().int().positive().default(3600),
    MEDIA_MAX_VIDEO_MB: z.coerce.number().positive().default(200),
    MEDIA_MAX_IMAGE_MB: z.coerce.number().positive().default(5),
    // Adjunts del xat (ADR-040).
    CHAT_MAX_VIDEO_MB: z.coerce.number().positive().default(50),
    CHAT_MAX_IMAGE_MB: z.coerce.number().positive().default(10),

    /**
     * Dades del responsable del tractament per als textos legals (RF-14), iguals en tots els idiomes.
     * Sense valor, cada text mostra un marcador en el seu idioma (`LegalService`).
     */
    LEGAL_ENTITY: z
      .string()
      .trim()
      .optional()
      .transform((value) => value || undefined),
    LEGAL_ADDRESS: z
      .string()
      .trim()
      .optional()
      .transform((value) => value || undefined),
    LEGAL_DPO_EMAIL: z.string().default('dpd@example.test'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    const reject = (path: string, message: string): void => {
      ctx.addIssue({ code: 'custom', path: [path], message });
    };
    if (env.JWT_ACCESS_SECRET === DEV_DEFAULTS.JWT_ACCESS_SECRET) {
      reject('JWT_ACCESS_SECRET', 'En producció cal un secret propi');
    }
    if (env.DATA_ENCRYPTION_KEY === DEV_DEFAULTS.DATA_ENCRYPTION_KEY) {
      reject('DATA_ENCRYPTION_KEY', 'En producció cal una clau pròpia');
    }
    if (env.MAIL_TRANSPORT === 'memory') {
      reject('MAIL_TRANSPORT', 'El transport "memory" només és per a tests');
    }
  })
  .superRefine((env, ctx) => {
    if (env.PUSH_DRIVER !== 'fcm') return;
    if (!env.FCM_PROJECT_ID) {
      ctx.addIssue({
        code: 'custom',
        path: ['FCM_PROJECT_ID'],
        message: 'Cal amb PUSH_DRIVER=fcm',
      });
    }
    try {
      const account = JSON.parse(
        Buffer.from(env.FCM_SERVICE_ACCOUNT ?? '', 'base64').toString(),
      ) as {
        client_email?: unknown;
        private_key?: unknown;
      };
      if (typeof account.client_email !== 'string' || typeof account.private_key !== 'string') {
        throw new Error('incompleta');
      }
    } catch {
      ctx.addIssue({
        code: 'custom',
        path: ['FCM_SERVICE_ACCOUNT'],
        message: 'Cal el JSON de la compte de servei de Firebase en base64',
      });
    }
  })
  .superRefine((env, ctx) => {
    if (env.STORAGE_DRIVER !== 's3') return;
    for (const key of ['S3_ENDPOINT', 'S3_ACCESS_KEY', 'S3_SECRET_KEY'] as const) {
      if (!env[key])
        ctx.addIssue({ code: 'custom', path: [key], message: 'Cal amb STORAGE_DRIVER=s3' });
    }
    if (env.S3_SSE === 'aws:kms' && !env.S3_SSE_KMS_KEY_ID) {
      ctx.addIssue({
        code: 'custom',
        path: ['S3_SSE_KMS_KEY_ID'],
        message: 'Cal amb S3_SSE=aws:kms',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment variables:\n${issues}`);
  }
  return result.data;
}
