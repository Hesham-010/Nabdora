import { applyDecorators } from '@nestjs/common';
import { IsNotIn, MinLength } from 'class-validator';
import { IsSlug } from '../auth/contact.js';
import type { MessageKey } from '../i18n/messages.js';

/** Words the website and the dashboard may need for themselves. */
const reserved = [
  'about',
  'account',
  'admin',
  'api',
  'app',
  'auth',
  'blog',
  'clinic',
  'clinics',
  'contact',
  'dashboard',
  'files',
  'help',
  'login',
  'nabdora',
  'privacy',
  'register',
  'reset-password',
  'search',
  'sign-in',
  'sign-up',
  'support',
  'terms',
  'verify-email',
  'website',
  'www',
];

/** The name of a clinic's page. */
export const IsClinicSlug = () =>
  applyDecorators(
    IsSlug(),
    MinLength(3),
    IsNotIn(reserved, { message: 'CLINIC_SLUG_TAKEN' satisfies MessageKey }),
  );
