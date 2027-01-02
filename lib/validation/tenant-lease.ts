import { z } from "zod";
import { optionalPhone } from "./phone";

const number = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(1, "Required")
    .transform(Number)
    .pipe(z.number().min(min).max(max));

// "2026-11-01" from a date input becomes midnight UTC
const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date")
  .transform((s) => new Date(`${s}T00:00:00Z`))
  .pipe(z.date());

export const tenantSchema = z.object({
  name: z.string().trim().min(2, "At least 2 characters").max(100),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Enter a valid email address")),
  phone: optionalPhone,
});

// Someone who is invited can fill in their name themselves
export const invitedTenantSchema = tenantSchema.extend({
  name: z.string().trim().max(100).refine((v) => v === "" || v.length >= 2, "At least 2 characters"),
});

export const managerSchema = tenantSchema.pick({ name: true, email: true });

export const leaseSchema = z
  .object({
    tenantId: z.string().min(1, "Choose a tenant"),
    unitId: z.string().min(1, "Choose a unit"),
    startDate: dateString,
    endDate: dateString,
    rentAmount: number(1, 100000),
    securityDeposit: number(0, 200000),
    dueDay: number(1, 28).pipe(z.number().int("Whole number")),
  })
  .refine((d) => d.endDate > d.startDate, {
    message: "End date must be after the start date",
    path: ["endDate"],
  });

// A due date can't be in the past. Yesterday is let through, because it can
// already be tomorrow in UTC while it is still today for the manager.
export const chargeSchema = z.object({
  description: z.string().transform((s) => s.replace(/\s+/g, " ").trim()).pipe(z.string().min(3, "At least 3 characters").max(100, "At most 100 characters")),
  amount: z.string().trim().regex(/^\d+(\.\d{1,2})?$/, "Enter an amount like 75 or 75.50").pipe(number(1, 100000)),
  dueDate: dateString
    .refine((d) => d.getTime() > Date.now() - 2 * 86_400_000, "The due date can't be in the past")
    .refine((d) => d.getTime() < Date.now() + 366 * 86_400_000, "Choose a date within a year"),
});

export const PAYMENT_METHODS = ["cash", "check", "bank transfer", "other"] as const;
