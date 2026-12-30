import { z } from "zod";
import { PHONE_ERROR, parsePhone } from "../phone";

export const requiredPhone = z
  .string()
  .refine((v) => parsePhone(v) !== null, PHONE_ERROR)
  .transform((v) => parsePhone(v)!);

// Empty becomes null
export const optionalPhone = z
  .string()
  .refine((v) => v.trim() === "" || parsePhone(v) !== null, PHONE_ERROR)
  .transform(parsePhone);
