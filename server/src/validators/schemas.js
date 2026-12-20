import { z } from 'zod';

// Reusable HTTP/HTTPS URL validator (allows localhost too, rejects ftp:// or typos like http:/site)
const httpUrlSchema = z
  .string({ error: 'URL is required' })
  .trim()
  .pipe(
    z.url({
      protocol: /^https?$/,
      error: 'URL must be a valid http:// or https:// address',
    })
  )
  .refine((val) => /^https?:\/\//i.test(val), {
    error: 'URL must start with http:// or https://',
  });

// Shared fields WITHOUT defaults so PATCH updates never overwrite omitted fields
const endpointBaseFields = {
  name: z
    .string({ error: 'Name is required' })
    .trim()
    .min(1, { error: 'Name cannot be empty' })
    .max(100, { error: 'Name must be 100 characters or fewer' }),
  url: httpUrlSchema,
  method: z.enum(['GET', 'HEAD'], {
    error: 'Method must be GET or HEAD',
  }),
  intervalSeconds: z
    .number({ error: 'Interval must be a number' })
    .int({ error: 'Interval must be a whole number' })
    .refine((val) => [30, 60, 300].includes(val), {
      error: 'Interval must be 30, 60, or 300 seconds',
    }),
  timeoutMs: z
    .number({ error: 'Timeout must be a number' })
    .int({ error: 'Timeout must be a whole number' })
    .min(1000, { error: 'Timeout must be at least 1000 ms' })
    .max(15000, { error: 'Timeout cannot exceed 15000 ms' }),
  expectedStatus: z
    .number({ error: 'Expected status must be a number' })
    .int({ error: 'Expected status must be a whole number' })
    .min(100, { error: 'Status code must be between 100 and 599' })
    .max(599, { error: 'Status code must be between 100 and 599' }),
};

export const createEndpointSchema = z.object({
  ...endpointBaseFields,
  method: endpointBaseFields.method.default('GET'),
  intervalSeconds: endpointBaseFields.intervalSeconds.default(60),
  timeoutMs: endpointBaseFields.timeoutMs.default(5000),
  expectedStatus: endpointBaseFields.expectedStatus.default(200),
  isActive: z.boolean().default(true),
});

export const updateEndpointSchema = z
  .object({
    ...endpointBaseFields,
    isActive: z.boolean({ error: 'isActive must be true or false' }),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    error: 'Provide at least one field to update',
  });

export const updateIncidentSchema = z
  .object({
    status: z.enum(['open', 'investigating', 'resolved'], {
      error: 'Status must be open, investigating, or resolved',
    }),
    rootCauseNotes: z
      .string({ error: 'Root cause notes must be text' })
      .trim()
      .max(2000, { error: 'Root cause notes must be 2000 characters or fewer' }),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    error: 'Provide status or rootCauseNotes to update',
  });
