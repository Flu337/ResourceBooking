import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import {
  DEFAULT_PASSWORD,
  at,
  bookingPayload,
  createAdmin,
  createBookingOk,
  createCategory,
  createResource,
  futureBase,
  login,
  registerUser,
  uniqueEmail,
} from '../helpers/api.js';
import { closeDatabase, resetDatabase } from '../helpers/db.js';

const app = createApp();

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await closeDatabase();
});

describe('Регистрация и вход', () => {
  it('регистрирует пользователя с ролью USER, нормализует данные и не раскрывает хеш пароля', async () => {
    const email = '  New.User@Example.COM ';
    const response = await request(app).post('/api/v1/auth/register').send({
      email,
      password: DEFAULT_PASSWORD,
      firstName: '  Anna ',
      lastName: '  Ivanova ',
      position: '  Business   Analyst ',
    });

    expect(response.status, JSON.stringify(response.body)).toBe(201);
    expect(response.body.success).toBe(true);
    expect(response.body.data.user).toMatchObject({
      email: 'new.user@example.com',
      firstName: 'Anna',
      lastName: 'Ivanova',
      position: 'Business Analyst',
      role: 'USER',
      isActive: true,
    });
    expect(response.body.data.user).not.toHaveProperty('passwordHash');
    expect(response.body.data.tokens).toMatchObject({ tokenType: 'Bearer' });
    expect(response.body.data.tokens.accessToken).toEqual(expect.any(String));
    expect(response.body.data.tokens.refreshToken).toEqual(expect.any(String));

    const me = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${response.body.data.tokens.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe('new.user@example.com');
    expect(me.body.data).not.toHaveProperty('passwordHash');

    const stored = await prisma.user.findUniqueOrThrow({
      where: { email: 'new.user@example.com' },
    });
    expect(stored.passwordHash).not.toBe(DEFAULT_PASSWORD);
    expect(stored.passwordHash.startsWith('$2')).toBe(true);
  });

  it('запрещает дубликат email без учёта регистра и отклоняет попытку назначить роль при регистрации', async () => {
    const existing = await registerUser(app);

    const duplicate = await request(app).post('/api/v1/auth/register').send({
      email: existing.email.toUpperCase(),
      password: DEFAULT_PASSWORD,
      firstName: 'Other',
      lastName: 'Person',
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('EMAIL_ALREADY_EXISTS');

    const injectedEmail = uniqueEmail('injected');
    const injection = await request(app).post('/api/v1/auth/register').send({
      email: injectedEmail,
      password: DEFAULT_PASSWORD,
      firstName: 'Other',
      lastName: 'Person',
      role: 'ADMIN',
    });
    expect(injection.status).toBe(422);
    expect(injection.body.error.code).toBe('VALIDATION_ERROR');
    expect(injection.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: '' })]),
    );
    expect(await prisma.user.findUnique({ where: { email: injectedEmail } })).toBeNull();
  });

  it('выполняет вход, отклоняет неверный пароль и запросы без действительного access-токена', async () => {
    const user = await registerUser(app);
    const success = await login(app, user.email.toUpperCase(), user.password);
    expect(success.status).toBe(200);
    expect(success.body.data.user.email).toBe(user.email);
    expect(success.body.data.tokens.refreshToken).not.toBe(user.refreshToken);

    const wrongPassword = await login(app, user.email, 'WrongPass123');
    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body.error.code).toBe('INVALID_CREDENTIALS');

    const noToken = await request(app).get('/api/v1/users/me');
    expect(noToken.status).toBe(401);
    expect(noToken.body.success).toBe(false);

    const tampered = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${user.accessToken.slice(0, -2)}xx`);
    expect(tampered.status).toBe(401);
    expect(tampered.body.error.code).toBe('INVALID_TOKEN');
  });

  it('отзывает сессию при выходе: access- и refresh-токены перестают работать', async () => {
    const user = await registerUser(app);
    const otherSession = await login(app, user.email, user.password);
    const otherAccess = otherSession.body.data.tokens.accessToken;

    const logout = await request(app)
      .post('/api/v1/auth/logout')
      .send({ refreshToken: user.refreshToken });
    expect(logout.status).toBe(204);

    expect(
      (await request(app).get('/api/v1/users/me').set('Authorization', user.authHeader)).status,
    ).toBe(401);
    expect(
      (
        await request(app).post('/api/v1/auth/refresh').send({
          refreshToken: user.refreshToken,
        })
      ).status,
    ).toBe(401);

    // Другая сессия не должна быть затронута выходом из первой.
    expect(
      (await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${otherAccess}`))
        .status,
    ).toBe(200);
  });

  it('ротирует refresh-токен и отзывает сессию при повторном использовании старого токена', async () => {
    const user = await registerUser(app);
    const rotated = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: user.refreshToken });
    expect(rotated.status).toBe(200);
    expect(rotated.body.data.tokens.refreshToken).not.toBe(user.refreshToken);
    const newAccess = rotated.body.data.tokens.accessToken;
    const newRefresh = rotated.body.data.tokens.refreshToken;

    expect(
      (await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${newAccess}`))
        .status,
    ).toBe(200);

    const reuse = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: user.refreshToken });
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.code).toBe('INVALID_REFRESH_TOKEN');

    // Повторное использование старого токена — признак компрометации: сессия отозвана.
    expect(
      (await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${newAccess}`))
        .status,
    ).toBe(401);
    expect(
      (await request(app).post('/api/v1/auth/refresh').send({ refreshToken: newRefresh })).status,
    ).toBe(401);
  });

  it('отзывает все сессии пользователя через logout-all', async () => {
    const user = await registerUser(app);
    const secondLogin = await login(app, user.email, user.password);
    expect(secondLogin.status).toBe(200);
    const secondAccess = secondLogin.body.data.tokens.accessToken;

    const logoutAll = await request(app)
      .post('/api/v1/auth/logout-all')
      .set('Authorization', user.authHeader);
    expect(logoutAll.status).toBe(204);

    for (const token of [user.accessToken, secondAccess]) {
      expect(
        (await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${token}`)).status,
      ).toBe(401);
    }
    expect(
      (
        await request(app)
          .post('/api/v1/auth/refresh')
          .send({ refreshToken: secondLogin.body.data.tokens.refreshToken })
      ).status,
    ).toBe(401);
  });
});

describe('Профиль и пароль', () => {
  it('редактирует профиль и запрещает занять чужой email', async () => {
    const first = await registerUser(app);
    const second = await registerUser(app);
    const newEmail = uniqueEmail('updated');

    const conflict = await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', first.authHeader)
      .send({ email: second.email.toUpperCase() });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('EMAIL_ALREADY_EXISTS');

    const updated = await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', first.authHeader)
      .send({
        email: newEmail.toUpperCase(),
        firstName: 'Updated',
        lastName: 'Name',
        middleName: 'Middle',
        position: 'Lead',
        department: 'Engineering',
        phone: '+7 (999) 123-45-67',
      });
    expect(updated.status, JSON.stringify(updated.body)).toBe(200);
    expect(updated.body.data).toMatchObject({
      email: newEmail.toLowerCase(),
      firstName: 'Updated',
      lastName: 'Name',
      middleName: 'Middle',
      position: 'Lead',
      department: 'Engineering',
      phone: '+7 (999) 123-45-67',
    });

    expect((await login(app, newEmail, first.password)).status).toBe(200);
    expect((await login(app, first.email, first.password)).status).toBe(401);
  });

  it('меняет пароль, отзывает остальные сессии и сохраняет текущую', async () => {
    const user = await registerUser(app);
    const secondSession = await login(app, user.email, user.password);
    const secondAccess = secondSession.body.data.tokens.accessToken;
    const newPassword = 'NewStrongPass2!';

    const wrongCurrent = await request(app)
      .patch('/api/v1/users/me/password')
      .set('Authorization', user.authHeader)
      .send({ currentPassword: 'NotMyPassword1', newPassword });
    expect(wrongCurrent.status).toBe(400);
    expect(wrongCurrent.body.error.code).toBe('INVALID_CURRENT_PASSWORD');

    const changed = await request(app)
      .patch('/api/v1/users/me/password')
      .set('Authorization', user.authHeader)
      .send({ currentPassword: user.password, newPassword });
    expect(changed.status).toBe(204);

    expect(
      (await request(app).get('/api/v1/users/me').set('Authorization', user.authHeader)).status,
    ).toBe(200);
    expect(
      (await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${secondAccess}`))
        .status,
    ).toBe(401);
    expect((await login(app, user.email, user.password)).status).toBe(401);
    expect((await login(app, user.email, newPassword)).status).toBe(200);

    const samePassword = await request(app)
      .patch('/api/v1/users/me/password')
      .set('Authorization', user.authHeader)
      .send({ currentPassword: newPassword, newPassword });
    expect(samePassword.status).toBe(422);
  });
});

describe('Управление пользователями и RBAC', () => {
  it('ограничивает управление пользователями ролью ADMIN и отдаёт безопасный справочник', async () => {
    const admin = await createAdmin(app);
    const user = await registerUser(app, {
      firstName: 'Directory',
      lastName: 'Person',
      position: 'Designer',
      department: 'Product',
    });
    const anotherAdmin = await createAdmin(app);

    const forbiddenList = await request(app)
      .get('/api/v1/users')
      .set('Authorization', user.authHeader);
    expect(forbiddenList.status).toBe(403);
    expect(forbiddenList.body.error.code).toBe('FORBIDDEN');

    const list = await request(app)
      .get('/api/v1/users?limit=2&sortBy=email&sortOrder=asc')
      .set('Authorization', admin.authHeader);
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(2);
    expect(list.body.meta.pagination).toMatchObject({ page: 1, limit: 2, total: 3 });
    expect(list.body.meta.pagination.totalPages).toBe(2);
    expect(list.body.meta.pagination.hasNextPage).toBe(true);

    const admins = await request(app)
      .get('/api/v1/users?role=ADMIN')
      .set('Authorization', admin.authHeader);
    expect(admins.status).toBe(200);
    expect(admins.body.data).toHaveLength(2);
    expect(admins.body.data.every((item: { role: string }) => item.role === 'ADMIN')).toBe(true);

    const directory = await request(app)
      .get('/api/v1/users/directory?search=Directory')
      .set('Authorization', admin.authHeader);
    expect(directory.status).toBe(200);
    expect(directory.body.data).toEqual([
      expect.objectContaining({
        id: user.id,
        firstName: 'Directory',
        lastName: 'Person',
        position: 'Designer',
        department: 'Product',
      }),
    ]);
    expect(directory.body.data[0]).not.toHaveProperty('email');
    expect(directory.body.data[0]).not.toHaveProperty('phone');

    const updated = await request(app)
      .patch(`/api/v1/users/${user.id}`)
      .set('Authorization', admin.authHeader)
      .send({ role: 'RESOURCE_MANAGER', firstName: 'Promoted' });
    expect(updated.status).toBe(200);
    expect(updated.body.data).toMatchObject({ role: 'RESOURCE_MANAGER', firstName: 'Promoted' });

    const me = await request(app).get('/api/v1/users/me').set('Authorization', user.authHeader);
    expect(me.status).toBe(200);
    expect(me.body.data.role).toBe('RESOURCE_MANAGER');

    const getOne = await request(app)
      .get(`/api/v1/users/${anotherAdmin.id}`)
      .set('Authorization', admin.authHeader);
    expect(getOne.status).toBe(200);
    expect(getOne.body.data.email).toBe(anotherAdmin.email);
  });

  it('не позволяет администратору деактивировать, понизить или удалить собственную учётную запись', async () => {
    const admin = await createAdmin(app);

    const deactivate = await request(app)
      .patch(`/api/v1/users/${admin.id}`)
      .set('Authorization', admin.authHeader)
      .send({ isActive: false });
    expect(deactivate.status).toBe(409);
    expect(deactivate.body.error.code).toBe('CANNOT_MODIFY_SELF_ADMIN');

    const demote = await request(app)
      .patch(`/api/v1/users/${admin.id}`)
      .set('Authorization', admin.authHeader)
      .send({ role: 'USER' });
    expect(demote.status).toBe(409);
    expect(demote.body.error.code).toBe('CANNOT_MODIFY_SELF_ADMIN');

    const remove = await request(app)
      .delete(`/api/v1/users/${admin.id}`)
      .set('Authorization', admin.authHeader);
    expect(remove.status).toBe(409);
    expect(remove.body.error.code).toBe('CANNOT_DELETE_SELF');
  });

  it('деактивирует пользователя, немедленно отзывает его сессии и позволяет восстановить доступ', async () => {
    const admin = await createAdmin(app);
    const user = await registerUser(app);

    const deactivated = await request(app)
      .patch(`/api/v1/users/${user.id}`)
      .set('Authorization', admin.authHeader)
      .send({ isActive: false });
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.data.isActive).toBe(false);

    expect(
      (await request(app).get('/api/v1/users/me').set('Authorization', user.authHeader)).status,
    ).toBe(401);
    expect((await login(app, user.email, user.password)).status).toBe(401);
    expect(
      (
        await request(app).post('/api/v1/auth/refresh').send({
          refreshToken: user.refreshToken,
        })
      ).status,
    ).toBe(401);

    const reactivated = await request(app)
      .patch(`/api/v1/users/${user.id}`)
      .set('Authorization', admin.authHeader)
      .send({ isActive: true });
    expect(reactivated.status).toBe(200);
    expect(reactivated.body.data.isActive).toBe(true);

    // Старый access-токен привязан к отозванной сессии.
    expect(
      (await request(app).get('/api/v1/users/me').set('Authorization', user.authHeader)).status,
    ).toBe(401);
    expect((await login(app, user.email, user.password)).status).toBe(200);
  });

  it('выполняет мягкое удаление, сохраняет историю и блокирует удаление при предстоящих бронированиях', async () => {
    const admin = await createAdmin(app);
    const organizer = await registerUser(app);
    const participant = await registerUser(app);
    const plainUser = await registerUser(app);
    const category = await createCategory(app, admin);
    const resource = await createResource(app, admin, category.id);
    const base = futureBase();
    await createBookingOk(
      app,
      organizer,
      bookingPayload(resource.id, at(base, 0), 60, { participantIds: [participant.id] }),
    );

    const organizerDelete = await request(app)
      .delete(`/api/v1/users/${organizer.id}`)
      .set('Authorization', admin.authHeader);
    expect(organizerDelete.status).toBe(409);
    expect(organizerDelete.body.error.code).toBe('USER_HAS_ACTIVE_BOOKINGS');

    const participantDelete = await request(app)
      .delete(`/api/v1/users/${participant.id}`)
      .set('Authorization', admin.authHeader);
    expect(participantDelete.status).toBe(409);
    expect(participantDelete.body.error.code).toBe('USER_HAS_ACTIVE_BOOKINGS');

    const deleted = await request(app)
      .delete(`/api/v1/users/${plainUser.id}`)
      .set('Authorization', admin.authHeader);
    expect(deleted.status).toBe(204);

    expect((await login(app, plainUser.email, plainUser.password)).status).toBe(401);
    const getDeleted = await request(app)
      .get(`/api/v1/users/${plainUser.id}`)
      .set('Authorization', admin.authHeader);
    expect(getDeleted.status).toBe(404);

    const archived = await request(app)
      .get(`/api/v1/users?includeDeleted=true&search=${encodeURIComponent(plainUser.email)}`)
      .set('Authorization', admin.authHeader);
    expect(archived.status).toBe(200);
    expect(archived.body.data).toHaveLength(1);
    expect(archived.body.data[0].deletedAt).toEqual(expect.any(String));

    const activeOnly = await request(app)
      .get(`/api/v1/users?search=${encodeURIComponent(plainUser.email)}`)
      .set('Authorization', admin.authHeader);
    expect(activeOnly.status).toBe(200);
    expect(activeOnly.body.data).toHaveLength(0);
    expect(await prisma.booking.count()).toBe(1);
  });
});
