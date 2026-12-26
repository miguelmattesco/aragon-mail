import {USE_RESEND, validateEnv} from '../app/constants.js';
import {ResendProvider} from './ResendProvider.js';

export const resendProvider = USE_RESEND
  ? new ResendProvider(
      validateEnv('RESEND_API_KEY'),
      validateEnv('RESEND_DOMAIN_ID'),
      validateEnv('RESEND_WEBHOOK_SECRET'),
      process.env.RESEND_SCOPED_DOMAIN,
    )
  : null;
