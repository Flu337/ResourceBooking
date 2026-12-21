import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import {
  at,
  bookingPayload,
  createAdmin,
  createBookingOk,
  createCategory,
  createManager,
  createResource,
  futureBase,
  registerUser,
} from '../helpers/api.js';
import { closeDatabase, resetDatabase } from '../helpers/db.js';

const app = createApp();

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await closeDatabase();
});

describe('Категории ресурсов', () => {
  it('поддерживает CRUD, поиск, пагинацию и уникальность названия без учёта регистра', async () => {
    const admin = await createAdmin(app);
    const manager = await createManager(app);
    const user = await registerUser(app);

    await request(app)
      .post('/api/v1/categories')
      .set('Authorization', user.authHeader)
      .send({ name: 'Forbidden category' })
      .expect(403);
    await request(app)
      .post('/api/v1/categories')
      .set('Authorization', manager.authHeader)
      .send({ name: 'Forbidden category' })
      .expect(403);

    const created = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', admin.authHeader)
      .send({ name: '  Meeting   Rooms ', description: 'Rooms for meetings' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.data).toMatchObject({
      name: 'Meeting Rooms',
      description: 'Rooms for meetings',
      resourcesCount: 0,
    });

    const duplicate = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', admin.authHeader)
      .send({ name: 'meeting rooms' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('CATEGORY_ALREADY_EXISTS');

    const equipment = await createCategory(app, admin, {
      name: 'Equipment',
      description: 'Shared devices',
    });
    const search = await request(app)
      .get('/api/v1/categories?search=meet&limit=1')
      .set('Authorization', user.authHeader);
    expect(search.status).toBe(200);
    expect(search.body.data).toHaveLength(1);
    expect(search.body.data[0].id).toBe(created.body.data.id);
    expect(search.body.meta.pagination).toMatchObject({ total: 1, page: 1, limit: 1 });

    const all = await request(app)
      .get('/api/v1/categories?sortBy=name&sortOrder=asc')
      .set('Authorization', user.authHeader);
    expect(all.status).toBe(200);
    expect(all.body.data.map((item: { name: string }) => item.name)).toEqual([
      'Equipment',
      'Meeting Rooms',
    ]);

    const updated = await request(app)
      .patch(`/api/v1/categories/${created.body.data.id}`)
      .set('Authorization', admin.authHeader)
      .send({ name: 'Conference Rooms', description: null });
    expect(updated.status, JSON.stringify(updated.body)).toBe(200);
    expect(updated.body.data).toMatchObject({
      name: 'Conference Rooms',
      description: null,
      resourcesCount: 0,
    });

    const renameConflict = await request(app)
      .patch(`/api/v1/categories/${equipment.id}`)
      .set('Authorization', admin.authHeader)
      .send({ name: 'conference rooms' });
    expect(renameConflict.status).toBe(409);
    expect(renameConflict.body.error.code).toBe('CATEGORY_ALREADY_EXISTS');

    await request(app)
      .delete(`/api/v1/categories/${equipment.id}`)
      .set('Authorization', user.authHeader)
      .expect(403);
    await request(app)
      .delete(`/api/v1/categories/${equipment.id}`)
      .set('Authorization', admin.authHeader)
      .expect(204);
    await request(app)
      .get(`/api/v1/categories/${equipment.id}`)
      .set('Authorization', admin.authHeader)
      .expect(404);
  });

  it('запрещает удалять категорию с ресурсами, включая архивные', async () => {
    const admin = await createAdmin(app);
    const category = await createCategory(app, admin);
    const resource = await createResource(app, admin, category.id);

    const inUse = await request(app)
      .delete(`/api/v1/categories/${category.id}`)
      .set('Authorization', admin.authHeader);
    expect(inUse.status).toBe(409);
    expect(inUse.body.error.code).toBe('CATEGORY_IN_USE');

    await request(app)
      .delete(`/api/v1/resources/${resource.id}`)
      .set('Authorization', admin.authHeader)
      .expect(204);

    const stillInUse = await request(app)
      .delete(`/api/v1/categories/${category.id}`)
      .set('Authorization', admin.authHeader);
    expect(stillInUse.status).toBe(409);
    expect(stillInUse.body.error.code).toBe('CATEGORY_IN_USE');
  });
});

describe('Ресурсы', () => {
  it('создаёт ресурс с характеристиками и ответственными, поддерживает получение, фильтры, сортировку и пагинацию', async () => {
    const admin = await createAdmin(app);
    const manager = await createManager(app);
    const regular = await registerUser(app);
    const rooms = await createCategory(app, admin, { name: 'Rooms' });
    const equipment = await createCategory(app, admin, { name: 'Equipment' });

    const forbidden = await request(app)
      .post('/api/v1/resources')
      .set('Authorization', regular.authHeader)
      .send({ name: 'Own resource', description: 'Not allowed', categoryId: rooms.id });
    expect(forbidden.status).toBe(403);

    const created = await request(app)
      .post('/api/v1/resources')
      .set('Authorization', admin.authHeader)
      .send({
        name: '  Север  ',
        description: 'Переговорная с проектором',
        categoryId: rooms.id,
        location: 'HQ, floor 3',
        capacity: 8,
        attributes: { projector: true, floor: 3, equipment: ['board', 'camera'] },
        managerIds: [manager.id],
      });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.data).toMatchObject({
      name: 'Север',
      description: 'Переговорная с проектором',
      categoryId: rooms.id,
      category: { id: rooms.id, name: 'Rooms' },
      location: 'HQ, floor 3',
      capacity: 8,
      attributes: { projector: true, floor: 3, equipment: ['board', 'camera'] },
      isActive: true,
      isArchived: false,
      createdById: admin.id,
      managers: [expect.objectContaining({ id: manager.id, assignedAt: expect.any(String) })],
    });
    const roomId = created.body.data.id as string;

    const projector = await request(app)
      .post('/api/v1/resources')
      .set('Authorization', admin.authHeader)
      .send({
        name: 'Проектор Epson',
        description: 'Портативный проектор',
        categoryId: equipment.id,
        location: 'Annex, storage',
        capacity: 2,
        attributes: { lumens: 3000 },
        isActive: false,
      });
    expect(projector.status, JSON.stringify(projector.body)).toBe(201);
    const projectorId = projector.body.data.id as string;

    const categoryAfter = await request(app)
      .get(`/api/v1/categories/${rooms.id}`)
      .set('Authorization', regular.authHeader);
    expect(categoryAfter.body.data.resourcesCount).toBe(1);

    const detail = await request(app)
      .get(`/api/v1/resources/${roomId}`)
      .set('Authorization', regular.authHeader);
    expect(detail.status).toBe(200);
    expect(detail.body.data.managers[0].id).toBe(manager.id);
    expect(detail.body.data.attributes.projector).toBe(true);

    const byCategory = await request(app)
      .get(`/api/v1/resources?categoryId=${rooms.id}`)
      .set('Authorization', regular.authHeader);
    expect(byCategory.status).toBe(200);
    expect(byCategory.body.data.map((item: { id: string }) => item.id)).toEqual([roomId]);

    const bySearch = await request(app)
      .get('/api/v1/resources?search=eps')
      .set('Authorization', regular.authHeader);
    expect(bySearch.body.data.map((item: { id: string }) => item.id)).toEqual([projectorId]);

    const byLocation = await request(app)
      .get('/api/v1/resources?location=annex')
      .set('Authorization', regular.authHeader);
    expect(byLocation.body.data.map((item: { id: string }) => item.id)).toEqual([projectorId]);

    const byCapacity = await request(app)
      .get('/api/v1/resources?capacityMin=5&capacityMax=10')
      .set('Authorization', regular.authHeader);
    expect(byCapacity.body.data.map((item: { id: string }) => item.id)).toEqual([roomId]);

    const byManager = await request(app)
      .get(`/api/v1/resources?managerId=${manager.id}`)
      .set('Authorization', regular.authHeader);
    expect(byManager.body.data.map((item: { id: string }) => item.id)).toEqual([roomId]);

    const activeOnly = await request(app)
      .get('/api/v1/resources?isActive=true')
      .set('Authorization', regular.authHeader);
    expect(activeOnly.body.data.map((item: { id: string }) => item.id)).toEqual([roomId]);

    const inactiveOnly = await request(app)
      .get('/api/v1/resources?isActive=false')
      .set('Authorization', regular.authHeader);
    expect(inactiveOnly.body.data.map((item: { id: string }) => item.id)).toEqual([projectorId]);

    const sorted = await request(app)
      .get('/api/v1/resources?sortBy=capacity&sortOrder=desc&limit=1&page=1')
      .set('Authorization', regular.authHeader);
    expect(sorted.status).toBe(200);
    expect(sorted.body.data.map((item: { id: string }) => item.id)).toEqual([roomId]);
    expect(sorted.body.meta.pagination).toMatchObject({
      page: 1,
      limit: 1,
      total: 2,
      totalPages: 2,
      hasNextPage: true,
      hasPreviousPage: false,
    });

    const secondPage = await request(app)
      .get('/api/v1/resources?sortBy=capacity&sortOrder=desc&limit=1&page=2')
      .set('Authorization', regular.authHeader);
    expect(secondPage.body.data.map((item: { id: string }) => item.id)).toEqual([projectorId]);
    expect(secondPage.body.meta.pagination.hasPreviousPage).toBe(true);
    expect(secondPage.body.meta.pagination.hasNextPage).toBe(false);

    const updated = await request(app)
      .patch(`/api/v1/resources/${projectorId}`)
      .set('Authorization', admin.authHeader)
      .send({
        name: 'Проектор обновлённый',
        description: 'Обновлённое описание',
        capacity: 4,
        location: null,
        attributes: { lumens: 3500, hdmi: true },
        isActive: true,
      });
    expect(updated.status, JSON.stringify(updated.body)).toBe(200);
    expect(updated.body.data).toMatchObject({
      name: 'Проектор обновлённый',
      description: 'Обновлённое описание',
      capacity: 4,
      location: null,
      attributes: { lumens: 3500, hdmi: true },
      isActive: true,
    });

    const badCapacity = await request(app)
      .patch(`/api/v1/resources/${projectorId}`)
      .set('Authorization', admin.authHeader)
      .send({ capacity: 0 });
    expect(badCapacity.status).toBe(422);

    const unknownCategory = await request(app)
      .post('/api/v1/resources')
      .set('Authorization', admin.authHeader)
      .send({
        name: 'Bad category resource',
        description: 'Invalid',
        categoryId: crypto.randomUUID(),
      });
    expect(unknownCategory.status).toBe(422);
    expect(unknownCategory.body.error.code).toBe('VALIDATION_ERROR');

    const badManager = await request(app)
      .put(`/api/v1/resources/${projectorId}/managers`)
      .set('Authorization', admin.authHeader)
      .send({ managerIds: [regular.id] });
    expect(badManager.status).toBe(422);
  });

  it('разграничивает управление ресурсами для ADMIN и назначенных RESOURCE_MANAGER', async () => {
    const admin = await createAdmin(app);
    const firstManager = await createManager(app);
    const secondManager = await createManager(app);
    const regular = await registerUser(app);
    const category = await createCategory(app, admin);
    const resource = await createResource(app, admin, category.id, {
      managerIds: [firstManager.id],
    });

    const updatedByManager = await request(app)
      .patch(`/api/v1/resources/${resource.id}`)
      .set('Authorization', firstManager.authHeader)
      .send({ description: 'Обновлено ответственным', capacity: 9 });
    expect(updatedByManager.status, JSON.stringify(updatedByManager.body)).toBe(200);
    expect(updatedByManager.body.data).toMatchObject({
      description: 'Обновлено ответственным',
      capacity: 9,
    });

    const managerChangesManagers = await request(app)
      .patch(`/api/v1/resources/${resource.id}`)
      .set('Authorization', firstManager.authHeader)
      .send({ managerIds: [secondManager.id] });
    expect(managerChangesManagers.status).toBe(403);

    await request(app)
      .patch(`/api/v1/resources/${resource.id}`)
      .set('Authorization', secondManager.authHeader)
      .send({ description: 'Чужое изменение' })
      .expect(403);
    await request(app)
      .delete(`/api/v1/resources/${resource.id}`)
      .set('Authorization', secondManager.authHeader)
      .expect(403);

    const reassigned = await request(app)
      .put(`/api/v1/resources/${resource.id}/managers`)
      .set('Authorization', admin.authHeader)
      .send({ managerIds: [secondManager.id] });
    expect(reassigned.status).toBe(200);
    expect(reassigned.body.data.managers.map((item: { id: string }) => item.id)).toEqual([
      secondManager.id,
    ]);

    await request(app)
      .patch(`/api/v1/resources/${resource.id}`)
      .set('Authorization', firstManager.authHeader)
      .send({ description: 'Уже не мой ресурс' })
      .expect(403);
    const updatedBySecond = await request(app)
      .patch(`/api/v1/resources/${resource.id}`)
      .set('Authorization', secondManager.authHeader)
      .send({ description: 'Новый ответственный' });
    expect(updatedBySecond.status).toBe(200);

    const ownResource = await request(app)
      .post('/api/v1/resources')
      .set('Authorization', firstManager.authHeader)
      .send({
        name: 'Ресурс менеджера',
        description: 'Создан ответственным',
        categoryId: category.id,
      });
    expect(ownResource.status, JSON.stringify(ownResource.body)).toBe(201);
    expect(ownResource.body.data.managers.map((item: { id: string }) => item.id)).toEqual([
      firstManager.id,
    ]);

    const triesAssign = await request(app)
      .post('/api/v1/resources')
      .set('Authorization', firstManager.authHeader)
      .send({
        name: 'Ресурс с чужим назначением',
        description: 'Не должно быть создано',
        categoryId: category.id,
        managerIds: [secondManager.id],
      });
    expect(triesAssign.status).toBe(403);

    const demoted = await request(app)
      .patch(`/api/v1/users/${secondManager.id}`)
      .set('Authorization', admin.authHeader)
      .send({ role: 'USER' });
    expect(demoted.status).toBe(200);
    expect(await prisma.resourceManager.count({ where: { userId: secondManager.id } })).toBe(0);
    await request(app)
      .patch(`/api/v1/resources/${resource.id}`)
      .set('Authorization', secondManager.authHeader)
      .send({ description: 'Пониженная роль не может управлять' })
      .expect(403);

    await request(app)
      .get(`/api/v1/resources/${resource.id}`)
      .set('Authorization', regular.authHeader)
      .expect(200);
  });

  it('архивирует только свободный ресурс, сохраняет историю и скрывает архив из обычного списка', async () => {
    const admin = await createAdmin(app);
    const manager = await createManager(app);
    const organizer = await registerUser(app);
    const category = await createCategory(app, admin);
    const resource = await createResource(app, admin, category.id, {
      managerIds: [manager.id],
    });
    const base = futureBase();
    const booking = await createBookingOk(app, organizer, bookingPayload(resource.id, base, 60));

    const blocked = await request(app)
      .delete(`/api/v1/resources/${resource.id}`)
      .set('Authorization', manager.authHeader);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('RESOURCE_HAS_ACTIVE_BOOKINGS');

    await request(app)
      .delete(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', organizer.authHeader)
      .expect(200);

    const archived = await request(app)
      .delete(`/api/v1/resources/${resource.id}`)
      .set('Authorization', manager.authHeader);
    expect(archived.status).toBe(204);

    await request(app)
      .get(`/api/v1/resources/${resource.id}`)
      .set('Authorization', admin.authHeader)
      .expect(404);

    const defaultList = await request(app)
      .get('/api/v1/resources')
      .set('Authorization', admin.authHeader);
    expect(defaultList.body.data).toHaveLength(0);

    const adminArchive = await request(app)
      .get('/api/v1/resources?includeDeleted=true')
      .set('Authorization', admin.authHeader);
    expect(adminArchive.status).toBe(200);
    expect(adminArchive.body.data).toHaveLength(1);
    expect(adminArchive.body.data[0]).toMatchObject({
      id: resource.id,
      isActive: false,
      isArchived: true,
      deletedAt: expect.any(String),
    });

    const managerArchive = await request(app)
      .get('/api/v1/resources?includeDeleted=true')
      .set('Authorization', manager.authHeader);
    expect(managerArchive.status).toBe(403);

    const bookingHistory = await request(app)
      .get(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', organizer.authHeader);
    expect(bookingHistory.status).toBe(200);
    expect(bookingHistory.body.data.resource).toMatchObject({
      id: resource.id,
      isArchived: true,
    });
    expect(bookingHistory.body.data.status).toBe('CANCELLED');

    const bookArchived = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', organizer.authHeader)
      .send(bookingPayload(resource.id, at(base, 120), 60));
    expect(bookArchived.status).toBe(404);
    expect(bookArchived.body.error.code).toBe('RESOURCE_NOT_FOUND');
  });
});
