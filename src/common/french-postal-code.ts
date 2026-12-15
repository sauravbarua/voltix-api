import { z } from 'zod';

// Departments 01 to 95: metropolitan France and Corsica (20xxx). 00xxx and 96xxx to 99xxx are
// not metropolitan: the overseas territories are not delivered, and 98000 is Monaco.
const METROPOLITAN_POSTAL_CODE = /^(?:0[1-9]|[1-8]\d|9[0-5])\d{3}$/;

export const frenchPostalCodeSchema = z
  .string()
  .trim()
  .regex(METROPOLITAN_POSTAL_CODE, 'Must be a 5-digit metropolitan French postal code');
