// SPDX-License-Identifier: AGPL-3.0-only
// The one place setting of a user (02-architecture §2.2): a city, and its centroid for the prayer times (D-042).
import { z } from 'zod';

/** The city's name or id. */
export const locationCitySchema = z.string().trim().min(1).max(200);

/** Two decimals: enough for the prayer times, too little to find somebody (D-042). */
const coordinateSchema = (limit: number) =>
  z
    .number()
    .min(-limit)
    .max(limit)
    .refine((degrees) => Number(degrees.toFixed(2)) === degrees);

export const latitudeSchema = coordinateSchema(90);
export const longitudeSchema = coordinateSchema(180);
