import type { Express } from 'express';
import request from 'supertest';
import { expect } from 'vitest';
import { prisma } from '../../src/lib/prisma.js';

export const DEFAULT_PASSWORD = 'StrongPass1!';

let emailSequence = 0;
let resourceSequence = 0;

export function uniqueEmail(prefix = 'user'): string {
  emailSequence += 1;
  return `${prefix}.${emailSequence}.${Date.now()}@example.com`;
}

export interface TestUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: 'USER' | 'ADMIN' | 'RESOURCE_MANAGER';
  accessToken: string;
  refreshToken: string;
  authHeader: string;
  password: string;
}

export interface RegisterOverrides {
  email?: string;
  password?: string;
  firstName?: string;
  lastName?: string;
  position?: string;
  department?: string;
  role?: 'ADMIN' | 'RESOURCE_MANAGER';
}

export async function registerUser(
  app: Express,
  overrides: RegisterOverrides = {},
): Promise<TestUser> {
  const { role, ...profile } = overrides;
  const password = overrides.password ?? DEFAULT_PASSWORD;
  const email = overrides.email ?? uniqueEmail('user');
  const firstName = overrides.firstName ?? 'Test';
  const lastName = overrides.lastName ?? 'User';
  const extraProfile: Record<string, string> = {};
  if (profile.position !== undefined) extraProfile.position = profile.position;
  if (profile.department !== undefined) extraProfile.department = profile.department;

  const response = await request(app)
    .post('/api/v1/auth/register')
    .send({ email, password, firstName, lastName, ...extraProfile });
  expect(response.status, JSON.stringify(response.body)).toBe(201);

  return buildTestUser(response.body.data, role, password);
}

async function buildTestUser(
  data: { user: any; tokens: { accessToken: string; refreshToken: string } },
  role: 'ADMIN' | 'RESOURCE_MANAGER' | undefined,
  password: string,
): Promise<TestUser> {
  let user = data.user;
  if (role) {
    user = await prisma.user.update({
      where: { id: user.id },
      data: { role },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
      },
    });
  }

  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    role: user.role,
    accessToken: data.tokens.accessToken,
    refreshToken: data.tokens.refreshToken,
    authHeader: `Bearer ${data.tokens.accessToken}`,
    password,
  };
}

export function createAdmin(app: Express, overrides: RegisterOverrides = {}): Promise<TestUser> {
  return registerUser(app, {
    ...overrides,
    email: overrides.email ?? uniqueEmail('admin'),
    firstName: overrides.firstName ?? 'Admin',
    lastName: overrides.lastName ?? 'User',
    role: 'ADMIN',
  });
}

export function createManager(app: Express, overrides: RegisterOverrides = {}): Promise<TestUser> {
  return registerUser(app, {
    ...overrides,
    email: overrides.email ?? uniqueEmail('manager'),
    firstName: overrides.firstName ?? 'Resource',
    lastName: overrides.lastName ?? 'Manager',
    role: 'RESOURCE_MANAGER',
  });
}

export async function login(app: Express, email: string, password: string) {
  const response = await request(app).post('/api/v1/auth/login').send({ email, password });
  return response;
}

export async function createCategory(
  app: Express,
  admin: TestUser,
  overrides: { name?: string; description?: string | null } = {},
) {
  const response = await request(app)
    .post('/api/v1/categories')
    .set('Authorization', admin.authHeader)
    .send({
      name: overrides.name ?? `Category ${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      ...(overrides.description !== undefined ? { description: overrides.description } : {}),
    });
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return response.body.data as { id: string; name: string; resourcesCount: number };
}

export async function createResource(
  app: Express,
  admin: TestUser,
  categoryId: string,
  overrides: Record<string, unknown> = {},
) {
  resourceSequence += 1;
  const response = await request(app)
    .post('/api/v1/resources')
    .set('Authorization', admin.authHeader)
    .send({
      name: `Resource ${resourceSequence}`,
      description: 'Test resource description',
      categoryId,
      capacity: 6,
      location: 'Office, floor 2',
      attributes: { projector: true },
      ...overrides,
    });
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return response.body.data as {
    id: string;
    name: string;
    categoryId: string;
    isActive: boolean;
    managers: Array<{ id: string }>;
  };
}

export function futureBase(hoursAhead = 48): Date {
  const date = new Date(Date.now() + hoursAhead * 60 * 60 * 1000);
  date.setUTCSeconds(0, 0);
  return date;
}

export function at(base: Date, minutes: number): Date {
  return new Date(base.getTime() + minutes * 60_000);
}

export function iso(date: Date): string {
  return date.toISOString();
}

export function bookingPayload(
  resourceId: string,
  startAt: Date,
  durationMinutes = 60,
  overrides: Record<string, unknown> = {},
) {
  return {
    resourceId,
    startAt: iso(startAt),
    durationMinutes,
    purpose: 'Team planning session',
    ...overrides,
  };
}

export async function createBooking(
  app: Express,
  user: TestUser,
  payload: Record<string, unknown>,
) {
  return request(app).post('/api/v1/bookings').set('Authorization', user.authHeader).send(payload);
}

export async function createBookingOk(
  app: Express,
  user: TestUser,
  payload: Record<string, unknown>,
) {
  const response = await createBooking(app, user, payload);
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return response.body.data as { id: string; [key: string]: any };
}
