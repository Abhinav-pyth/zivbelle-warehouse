import { z } from 'zod';
import { gstinField, phoneField } from './validation';

export const invoiceItemSchema = z.object({
  description: z.string().trim().min(1).max(300),
  hsnCode: z.string().trim().max(20).nullable().optional(),
  quantity: z.coerce.number().positive(),
  unitPrice: z.coerce.number().min(0),
  gstRate: z.coerce.number().min(0).max(100).optional(),
});

export const invoiceBodySchema = z.object({
  customerId: z.string().trim().nullable().optional(),
  customerName: z.string().trim().max(150).optional(),
  customerPhone: phoneField,
  customerEmail: z.string().trim().max(200).nullable().optional(),
  customerGstin: gstinField,
  billingAddress: z.string().trim().max(1000).nullable().optional(),
  invoiceDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dueDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string().trim().max(2000).nullable().optional(),
  items: z.array(invoiceItemSchema).min(1).max(200),
});
